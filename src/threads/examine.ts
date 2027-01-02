import { z } from 'zod';
import type { Ledger } from '../ledger.ts';
import type { Binding } from '../journal/tasks.ts';
import { materialRecord, type Reading } from '../journal/materials.ts';

const text = z.string().regex(/\S/);
const citation = z.strictObject({
  path: text,
  revision: text,
  line: z.int().positive(),
  quote: text,
  turn: z.int().positive().optional(),
  operation: text.optional(),
});
const report = z.strictObject({
  findings: z.array(z.strictObject({ claim: text, citations: z.array(citation) })),
  checks: z.array(text),
  gaps: z.array(text),
});

function workerReport(answer?: string) {
  if (!answer) return;
  try {
    return report.safeParse(JSON.parse(answer)).data;
  } catch {
    // Ordinary answers stay available verbatim through task_result.
  }
}

function reference({ text: _text, ...link }: Reading) {
  return link;
}

type RecordOfTurn = ReturnType<typeof materialRecord>;

function uniqueRead(record: RecordOfTurn | undefined, path: string) {
  const reads = record?.readings.filter((r) => r.path === path);
  if (!reads?.length || reads.some((r) => r.text !== reads[0]!.text)) return;
  return reads[0];
}

function inventory(current: RecordOfTurn, previous?: RecordOfTurn) {
  const paths = new Set([...current.refs, ...(previous?.refs ?? [])].map((ref) => ref.path));
  return [...paths].map((path) => {
    const before = uniqueRead(previous, path);
    const after = uniqueRead(current, path);
    const change =
      !after || (previous && !before)
        ? 'unchecked'
        : !before
          ? 'initial'
          : before.text === after.text
            ? 'unchanged'
            : 'changed';
    return {
      path,
      change,
      requested_revision: current.refs.find((ref) => ref.path === path)?.revision,
      previous: before && reference(before),
      reads: current.readings.filter((r) => r.path === path).map(reference),
    };
  });
}

// Validate evidence against the saved tool reply for the named turn. Never
// open a current workspace path or substitute a later turn's similar text.
export function examine(ledger: Ledger, scope: string, id: string) {
  const task = ledger.taskBinding(scope, id);
  if (!task) return { status: 'not_found' };
  const receipt = ledger.readTask(scope, id);
  const saved = ledger.taskResult(scope, id);
  const worker = workerReport(saved?.answer);
  const history = ledger.threadHistory(scope, task.thread) ?? 'missing';
  const events = ledger.taskHistory(scope, id);
  const current = materialRecord(task, events);
  const turns = new Map([[task.turn, current]]);
  const needed = new Set([task.turn - 1]);
  for (const finding of worker?.findings ?? [])
    for (const c of finding.citations) if (c.turn) needed.add(c.turn);
  let prior: Binding = task;
  while (prior.predecessor && prior.turn > 1 && needed.size) {
    const parent = ledger.taskBinding(scope, prior.predecessor);
    if (!parent || parent.thread !== task.thread || parent.turn !== prior.turn - 1) break;
    if (needed.delete(parent.turn))
      turns.set(parent.turn, materialRecord(parent, ledger.taskHistory(scope, parent.job)));
    prior = parent;
  }
  const recorded = events.flatMap((e) => {
    if (e.kind !== 'check' || e.origin !== 'dispatch') return [];
    const check = z.object({ test: text, verified: z.boolean() }).safeParse(e.data).data;
    return check ? [{ ...check, sequence: e.sequence, origin: e.origin }] : [];
  });
  const checks = task.brief.input.checks ?? [];
  const citations = (worker?.findings ?? []).flatMap((finding, i) =>
    finding.citations.map((c) => {
      const turn = c.turn ?? task.turn;
      const matches = turns
        .get(turn)
        ?.readings.filter((r) => r.path === c.path && (!c.operation || r.operation === c.operation));
      const read = matches?.length === 1 ? matches[0] : undefined;
      const passage = read?.text.split(/\r?\n/)[c.line - 1];
      const status = !read
        ? matches && matches.length > 1
          ? 'ambiguous'
          : 'unresolved'
        : read.revision !== c.revision
          ? 'different_revision'
          : passage === undefined
            ? 'missing_line'
            : passage.includes(c.quote)
              ? 'matched'
              : 'different_quote';
      return { finding: i + 1, reported: c, status, source: read && reference(read), passage };
    }),
  );
  const review = receipt.status === 'unknown' || receipt.effects?.some((e) => e.status === 'unknown');
  return {
    status: 'ok',
    job_id: id,
    thread_id: task.thread,
    turn: task.turn,
    predecessor: task.predecessor,
    job_status: receipt.status,
    reason: receipt.reason,
    complete: saved?.complete ?? false,
    history,
    partial:
      history === 'missing' || !saved?.complete || current.gaps.length > 0 || !!worker?.gaps.length,
    ...(review ? { action: 'reconcile_locally' } : {}),
    worker: worker ?? { format: 'unstructured' },
    files: inventory(current, turns.get(task.turn - 1)),
    gaps: current.gaps,
    checks: {
      requested: checks,
      recorded,
      missing: checks.filter((name) => !recorded.some((c) => c.test === name)),
      quotations: {
        origin: 'dispatch',
        citations,
        uncited: worker?.findings.flatMap((f, i) => (f.citations.length ? [] : [i + 1])) ?? [],
      },
    },
  };
}
