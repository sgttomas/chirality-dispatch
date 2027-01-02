import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ProjectPolicy, ResolvedBrief } from '../brief/index.ts';
import { acceptsWorkerReceipt } from './effects.ts';
import type { Binding } from './tasks.ts';

export type Target = { predecessor: string; expected_turn: number };
export type Inspect = (scope: string, prior: Binding, snapshot: string) => string | undefined;

export function changedContext(previous: ResolvedBrief, current: ProjectPolicy | ResolvedBrief) {
  if (previous.workspace !== current.workspace) return 'workspace_changed';
  if (
    previous.tools.length !== current.tools.length ||
    previous.tools.some((name, i) => name !== current.tools[i])
  )
    return 'tools_changed';
  if (previous.rules !== current.rules || previous.duties !== current.duties)
    return 'instructions_changed';
  if ('model' in current && previous.model !== current.model) return 'model_changed';
  if ('effort' in current && previous.effort !== current.effort) return 'effort_changed';
}

// The Pi snapshot and the matching journal prefix are committed with the result.
// A surviving answer alone cannot authorize a new worker.
export class Continuations {
  private db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
      CREATE TABLE IF NOT EXISTS task_snapshots(
        job TEXT PRIMARY KEY REFERENCES task_jobs(job), snapshot TEXT NOT NULL, journal TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_successor ON task_jobs(predecessor)
        WHERE predecessor IS NOT NULL;`);
  }

  private journal(scope: string, thread: string, turn: number) {
    const hash = createHash('sha256');
    const jobs = this.db.prepare(`
      SELECT t.job,t.turn,t.launch,t.predecessor,t.result,j.input,j.status,t.effort,m.model,
        (SELECT through FROM task_activity WHERE job=t.job ORDER BY seq DESC LIMIT 1) AS through
      FROM task_jobs t JOIN jobs j ON j.id=t.job JOIN job_models m ON m.job=t.job
      WHERE j.scope=? AND t.thread=? AND t.turn<=? ORDER BY t.turn`);
    const events = this.db.prepare(
      'SELECT sequence,entry FROM task_events WHERE job=? ORDER BY sequence',
    );
    let sequence = 0,
      previous = null,
      count = 0;
    for (const row of jobs.iterate(scope, thread, turn)) {
      if (
        row.turn !== ++count ||
        row.predecessor !== previous ||
        row.status !== 'completed' ||
        !row.result
      )
        return;
      previous = row.job;
      hash.update(JSON.stringify(row));
      const start = sequence;
      for (const event of events.iterate(row.job!)) {
        if (event.sequence !== ++sequence) return;
        hash.update(String(event.entry));
      }
      if (start === sequence || row.through !== sequence) return;
    }
    if (count === turn) return hash.digest('hex');
  }

  save(scope: string, task: Binding, snapshot: string) {
    const journal = this.journal(scope, task.thread, task.turn);
    if (journal)
      this.db.prepare('INSERT INTO task_snapshots VALUES (?,?,?)').run(task.job, snapshot, journal);
  }

  check(scope: string, prior: Binding, inspect?: Inspect, successor?: Binding) {
    const row = this.db
      .prepare(
        `
      SELECT j.status,j.held,s.snapshot,s.journal,
        (SELECT job FROM task_jobs WHERE thread=t.thread ORDER BY turn DESC LIMIT 1) AS latest
      FROM jobs j JOIN task_jobs t ON t.job=j.id LEFT JOIN task_snapshots s ON s.job=t.job
      WHERE j.scope=? AND j.id=?`,
      )
      .get(scope, prior.job);
    if (!row || row.latest !== (successor?.job ?? prior.job)) return 'stale_predecessor';
    const live = row.held === 1 && acceptsWorkerReceipt(row.status);
    if (
      row.status === 'unknown' ||
      this.db
        .prepare(
          "SELECT 1 FROM task_effects WHERE job=? AND (status='unknown' OR (status='in_flight' AND ?=0))",
        )
        .get(prior.job, Number(live))
    )
      return 'reconcile_locally';
    if (row.status !== 'completed' || row.held) return 'predecessor_incomplete';
    if (
      this.db
        .prepare(
          "SELECT 1 FROM task_directions WHERE job=? AND ordinal IS NOT NULL AND status<>'observed'",
        )
        .get(prior.job)
    )
      return 'direction_unconfirmed';
    if (!row.snapshot) return 'session_unverified';
    if (
      successor &&
      (successor.turn !== prior.turn + 1 ||
        successor.thread !== prior.thread ||
        successor.resume?.predecessor !== prior.job ||
        successor.resume.snapshot !== row.snapshot)
    )
      return 'stale_predecessor';
    if (row.journal !== this.journal(scope, prior.thread, prior.turn)) return 'history_changed';
    if (!inspect) return 'session_unavailable';
    try {
      return inspect(scope, prior, String(row.snapshot));
    } catch {
      return 'session_unavailable';
    }
  }
}
