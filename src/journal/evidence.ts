import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { acknowledged, checkTurn, publicCounts } from '../review.ts';
import { proofLaunch, proofMode, recordedTurn, savedFollowUp, simulationMatches } from './proof.ts';
import { effectSummary } from './effects.ts';

const savedPacket = z.object({
  order: z.object({ mode: proofMode }),
  records: z
    .array(
      z.object({
        id: z.string().min(1),
        required: z.string(),
        received: z.string(),
        basis: z.string().nullable(),
      }),
    )
    .min(1)
    .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
});
function decode(raw: unknown): unknown {
  try {
    return JSON.parse(String(raw));
  } catch {
    return undefined;
  }
}

type Job = {
  id: string;
  evidence_id: string;
  scope: string;
  status: string;
  held: number;
  reason: string | null;
  input: string;
  answer: string | null;
  findings: string | null;
};
type Claim = {
  job: string;
  project: string;
  priority: string;
  predecessor: string | null;
  status: string;
  submitted: number;
  admitted: number | null;
  ended: number | null;
  sequence: number | null;
};
type Event = { seq: number; at: string; kind: string; detail: string | null };
type Task = { thread: string; turn: number; predecessor: string | null; launch: string; effort: string };

function droppedFollowUp(row: Job, events: Event[], claim?: Claim) {
  const [queued, cancelled] = events;
  if (
    row.status !== 'cancelled' ||
    row.held !== 0 ||
    row.answer !== null ||
    row.findings !== null ||
    !row.reason ||
    events.length !== 2 ||
    queued?.kind !== 'queued' ||
    cancelled?.kind !== 'cancelled' ||
    decode(cancelled.detail) !== row.reason ||
    (claim && (claim.admitted !== null || claim.sequence !== null || claim.ended === null))
  )
    return;
  const original = savedFollowUp(queued.detail);
  if (original && (!claim || claim.predecessor === null || claim.predecessor === original.parent))
    return original;
}

// A local reader must not initialize the service, migrate a historical database
// or recover a reservation. Read all parts of one evidence report together.
export class EvidenceReader {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path, { readOnly: true });
  }
  close() {
    this.db.close();
  }
  private has(table: string) {
    return !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table);
  }
  recent() {
    return this.db
      .prepare('SELECT created,id,evidence_id,status,held FROM jobs ORDER BY rowid DESC LIMIT 20')
      .all();
  }
  live() {
    return !!this.db.prepare("SELECT 1 FROM jobs WHERE held=1 OR status='queued'").get();
  }
  snapshot() {
    const row = this.db
      .prepare(
        'SELECT (SELECT count(*) FROM jobs WHERE held=1) AS held, count(ended) AS ends FROM tickets JOIN jobs ON job=id',
      )
      .get()!;
    return { held: Number(row.held), ends: Number(row.ends) };
  }
  private claims() {
    return this.db
      .prepare(`SELECT job,project,priority,predecessor,status,submitted,admitted,ended,sequence
      FROM tickets JOIN jobs ON job=id WHERE (? IS NULL OR job=?) ORDER BY tickets.rowid`);
  }
  timings() {
    return this.claims().all(null, null) as Claim[];
  }
  releases() {
    return this.db
      .prepare(
        "SELECT json_extract(detail,'$.proof') AS proof, count(*) AS count FROM events WHERE kind='cleanup' GROUP BY proof",
      )
      .all() as { proof: string | null; count: number }[];
  }
  admissions() {
    return this.db
      .prepare('SELECT job FROM tickets WHERE admitted IS NOT NULL ORDER BY sequence')
      .all()
      .map((row) => String(row.job));
  }
  read(id: string) {
    this.db.exec('BEGIN');
    try {
      const rows = this.db
        .prepare('SELECT * FROM jobs WHERE id=? OR evidence_id=?')
        .all(id, id) as Job[];
      if (rows.length !== 1) throw Error('Unknown or ambiguous evidence or job');
      return this.report(rows[0]!);
    } finally {
      this.db.exec('ROLLBACK');
    }
  }

  private report(row: Job) {
    const { id, scope, status, held, reason } = row;
    const events = this.db
      .prepare('SELECT seq,at,kind,detail FROM events WHERE job=? ORDER BY seq')
      .all(id) as Event[];
    const claim = this.has('tickets') ? (this.claims().get(id, id) as Claim | undefined) : undefined;
    const summary = { id, evidence: row.evidence_id, status, held, reason, claim, events };
    const input = decode(row.input);
    const task = this.has('task_jobs')
      ? (this.db
          .prepare('SELECT thread,turn,launch,effort,predecessor FROM task_jobs WHERE job=?')
          .get(id) as Task | undefined)
      : undefined;
    const model = this.has('job_models')
      ? this.db.prepare('SELECT model FROM job_models WHERE job=?').get(id)?.model
      : undefined;
    if (task) {
      const workspace = z.object({ brief: z.object({ workspace: z.string().min(1) }) }).safeParse(input)
        .data?.brief.workspace;
      const effects = this.has('task_effects') ? (effectSummary(this.db, id).effects ?? []) : null;
      return {
        binding:
          workspace && z.uuid().safeParse(task.thread).success
            ? { scope, thread: task.thread, workspace }
            : null,
        report: { ...summary, task: { ...task, model, effects }, verified: null, recordMatches: null },
      };
    }
    const packet = savedPacket.safeParse(input).data;
    const stored = this.has('turns')
      ? this.db.prepare('SELECT data FROM turns WHERE job=?').get(id)
      : undefined;
    const marker = this.has('mock_register')
      ? !!this.db.prepare('SELECT 1 FROM mock_register WHERE job=?').get(id)
      : undefined;
    // A missing review turn must never silently widen a narrowed check.
    // An absent packet must never select the built-in register by default.
    const interactive = packet?.order.mode === 'review';
    const dropped = interactive && marker === false ? droppedFollowUp(row, events, claim) : undefined;
    const turn = stored && recordedTurn(this.db, scope, id, stored.data, dropped);
    const launches = events.filter((e) => e.kind === 'launch');
    const launch =
      launches.length === 1 ? proofLaunch.safeParse(decode(launches[0]!.detail)).data : undefined;
    const consistent =
      (!stored || !!turn) &&
      (!launches.length ||
        (!!launch &&
          launch.mode === packet?.order.mode &&
          (model === undefined || launch.model === model))) &&
      simulationMatches(this.db, id, turn, marker, held === 1);
    const compatible = consistent && (interactive ? !!turn : !stored);
    const counts =
      packet && compatible && !turn?.effect && typeof row.answer === 'string'
        ? checkTurn(row.answer, turn, packet.records)
        : null;
    const verified = counts ? publicCounts(counts, turn?.focus) : null;
    const recordMatches = !consistent
      ? false
      : status !== 'completed'
        ? null
        : turn?.effect
          ? !!packet &&
            compatible &&
            turn.action === 'simulate_apply' &&
            turn.effect === 'applied' &&
            marker === true &&
            acknowledged(String(row.answer))
          : !!counts && isDeepStrictEqual(counts, decode(row.findings));
    return {
      binding:
        interactive && turn ? { scope, thread: turn.root } : interactive || stored ? null : undefined,
      report: {
        ...summary,
        turn,
        marker: turn?.effect || marker ? marker : undefined,
        verified,
        recordMatches,
      },
    };
  }
}
