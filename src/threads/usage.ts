import { z } from 'zod';
import type { Ledger } from '../ledger.ts';
import type { TaskEntry } from '../journal/tasks.ts';
import { measurement } from '../pi/protocol.ts';

const compactionEvent = z.strictObject({
  phase: z.enum(['start', 'end']),
  reason: z.string().optional(),
  aborted: z.boolean().optional(),
});
const hook = z.strictObject({
  phase: z.enum(['start', 'response']),
  attempt: z.int().positive(),
  requestId: z.uuid().optional(),
});
type Reading = z.infer<typeof measurement>;
type Result = Extract<Reading, { phase: 'result' }>;
type Attempt = {
  sequence: number;
  invocation: number;
  attempt: number | null;
  started_ms: number | null;
  result_sequence: number | null;
  receipt?: string | null;
  result?: Result;
  gap?: 'missing_request' | 'missing_result' | 'inconsistent';
};

function display(row: Attempt, canStream: boolean, seen: Set<string>) {
  const { sequence, invocation, attempt, started_ms, result_sequence } = row;
  const response = row.gap ? undefined : row.result;
  // A surviving receipt or result can rule out reuse even if its counterpart was lost.
  const id = response?.requestId?.toLowerCase() ?? (row.gap === 'inconsistent' ? null : row.receipt);
  const repeated = id && seen.has(id) && response?.status === 200;
  if (id) seen.add(id);
  const result = repeated ? undefined : response;
  const pending = !row.gap && !response && canStream;
  let gap = repeated ? 'unmatched' : (row.gap ?? result?.gap ?? null);
  if (!gap && !result && !pending) gap = attempt === null ? 'missing_request' : 'missing_result';
  if (!gap && result && started_ms === null) gap = 'incomplete';
  return {
    sequence,
    result_sequence,
    invocation,
    attempt,
    started_ms,
    request_id: response?.requestId ?? null,
    http_status: response?.status ?? null,
    total_input: result?.total_input ?? null,
    cached_input: result?.cached_input ?? null,
    fresh_input: result?.fresh_input ?? null,
    output: result?.output ?? null,
    first_token_ms: started_ms === null ? null : (result?.first_token_ms ?? null),
    gap,
    ...(pending && { pending: true }),
  };
}

export function taskUsage(ledger: Ledger, scope: string, job_id: string) {
  const source = ledger.taskUsageSource(scope, job_id);
  if (!source) return { status: 'not_found' } as const;
  const { thread, turn, launch, model, submitted, admitted, history } = source;
  const active = ['running', 'waiting', 'draining'].includes(source.status);
  const queue_ms =
    typeof admitted === 'number' &&
    typeof submitted === 'number' &&
    Number.isSafeInteger(admitted) &&
    Number.isSafeInteger(submitted) &&
    submitted >= 0 &&
    admitted >= submitted
      ? admitted - submitted
      : null;
  const compaction: (z.infer<typeof compactionEvent> & { sequence: number })[] = [];
  const gaps: {
    sequence: number | null;
    gap: string;
    from_attempt?: number;
    through_attempt?: number;
  }[] = [];
  const invocations = new Map<number, number>();
  const measured = new Set<number>();
  const requests = new Map<number, Attempt>();
  const rows: Attempt[] = [];
  let open: Attempt | undefined;
  let lastInvocation = 0;
  let lastAttempt = 0;
  for (const event of source.events) {
    const sequence = Number(event.sequence);
    const entry: TaskEntry = JSON.parse(String(event.entry));
    const invalid = () => gaps.push({ sequence, gap: 'invalid_event' });
    if (
      entry.thread !== thread ||
      entry.job !== job_id ||
      entry.turn !== turn ||
      entry.launch !== launch ||
      entry.sequence !== sequence
    ) {
      invalid();
      continue;
    }
    if (entry.kind === 'compaction') {
      const change = compactionEvent.safeParse(entry.data).data;
      if (change && entry.origin === 'pi') compaction.push({ sequence, ...change });
      else invalid();
      continue;
    }
    if (entry.origin !== 'provider') {
      invalid();
      continue;
    }
    // Payload hooks predate measurements. They identify invocations, never the
    // physical attempt count or the request that supplied a retry's token data.
    if (entry.kind === 'attempt') {
      const data = hook.safeParse(entry.data).data;
      if (!data) {
        invalid();
        continue;
      }
      // Only the current serial send can have produced this response. A
      // contradictory invocation cannot turn it into an unrelated legacy hook.
      if (data.phase === 'start') open = undefined;
      if (open) {
        if (open.invocation !== data.attempt || open.receipt !== undefined) open.gap = 'inconsistent';
        else open.receipt = data.requestId?.toLowerCase() ?? null;
      } else if (!invocations.has(data.attempt)) invocations.set(data.attempt, sequence);
      continue;
    }
    const data = measurement.safeParse(entry.data).data;
    if (!data || data.model !== model) {
      invalid();
      continue;
    }
    const { invocation, attempt } = data;
    measured.add(invocation);
    const row: Attempt = {
      sequence,
      invocation,
      attempt: attempt ?? null,
      started_ms: null,
      result_sequence: null,
    };
    if (attempt === undefined) {
      open = undefined;
      rows.push({ ...row, gap: 'missing_request' });
      continue;
    }
    const prior = requests.get(attempt);
    if (!prior) {
      open = data.phase === 'request' ? row : undefined;
      requests.set(attempt, row);
      rows.push(row);
      if (attempt > lastAttempt + 1)
        gaps.push({
          sequence,
          gap: 'missing_attempt',
          from_attempt: lastAttempt + 1,
          through_attempt: attempt - 1,
        });
      if (data.phase !== 'request') {
        row.result_sequence = sequence;
        row.gap = 'missing_request';
        if (data.phase === 'gap') gaps.push({ sequence, gap: data.gap });
        else row.receipt = data.requestId?.toLowerCase();
      } else {
        row.started_ms = data.started_ms;
        if (attempt <= lastAttempt || invocation < lastInvocation) row.gap = 'inconsistent';
      }
      lastAttempt = Math.max(lastAttempt, attempt);
      lastInvocation = Math.max(lastInvocation, invocation);
    } else if (
      prior.invocation !== invocation ||
      prior.result_sequence !== null ||
      attempt !== lastAttempt ||
      data.phase === 'request'
    ) {
      prior.gap = 'inconsistent';
      if (data.phase === 'request') prior.started_ms = null;
      invalid();
    } else {
      open = undefined;
      prior.result_sequence = sequence;
      if (data.phase === 'gap') prior.gap ??= 'missing_result';
      else if (
        data.status === 200 &&
        prior.receipt !== undefined &&
        (data.requestId?.toLowerCase() ?? null) !== prior.receipt
      )
        prior.gap = 'inconsistent';
      else prior.result = data;
    }
  }
  for (const [invocation, sequence] of invocations) {
    if (measured.has(invocation)) continue;
    rows.push({
      sequence,
      invocation,
      attempt: null,
      started_ms: null,
      result_sequence: null,
    });
  }
  rows.sort((a, b) => a.sequence - b.sequence);
  // A question or a completed assistant/tool step closes earlier sends only.
  const seen = new Set<string>();
  const streaming =
    source.status === 'running' || (source.status === 'draining' && !source.exitedWhileDraining);
  const latest = streaming ? rows.at(-1) : undefined;
  const attempts = rows.map((row) =>
    display(row, row === latest && row.sequence > source.closedThrough, seen),
  );
  if (history === 'missing') gaps.push({ sequence: null, gap: 'missing_history' });
  // Complete observations alone cannot establish the final inventory.
  if (source.status === 'cleaning') gaps.push({ sequence: null, gap: 'cleanup_pending' });
  if (source.status === 'unknown') gaps.push({ sequence: null, gap: 'outcome_unknown' });
  if (!attempts.length && !active && !['accepted', 'queued'].includes(source.status))
    gaps.push({ sequence: null, gap: 'no_observations' });
  return {
    status: 'ok' as const,
    job_id,
    thread_id: thread,
    turn,
    launch,
    model,
    job_status: source.status,
    history,
    queue_ms,
    units: { counts: 'tokens', time: 'milliseconds' },
    compaction,
    attempts,
    gaps,
    partial:
      active ||
      queue_ms === null ||
      !attempts.length ||
      gaps.length > 0 ||
      attempts.some((a) => a.gap !== null),
  };
}
