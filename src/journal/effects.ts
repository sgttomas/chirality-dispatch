import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { TaskEntry } from './tasks.ts';

const identity = z
  .string()
  .regex(/\S/)
  .refine((s) => s.isWellFormed() && !s.includes('\0'));
export const effectCall = z.strictObject({
  job: z.uuid(),
  thread: z.uuid(),
  turn: z.int().positive(),
  launch: z.uuid(),
  operation: identity,
  name: identity,
  parent: identity.optional(),
});
export type EffectCall = z.infer<typeof effectCall>;
export type Receipt = 'applied' | 'failed';
export type EffectView = EffectCall & { status: 'in_flight' | Receipt | 'unknown' };

// The caller has already scoped the job. Local evidence never belongs in the receipt.
export function effectSummary(db: DatabaseSync, job: string): { effects?: EffectView[] } {
  const rows = db
    .prepare(
      `SELECT e.job,t.thread,e.turn,t.launch,e.operation,e.name,e.parent,e.status
     FROM task_effects e JOIN task_jobs t ON e.job=t.job WHERE e.job=? ORDER BY e.rowid`,
    )
    .all(job);
  if (!rows.length) return {};
  return {
    effects: rows.map(
      ({ parent, ...row }) =>
        ({
          ...row,
          ...(parent === null ? {} : { parent }),
        }) as EffectView,
    ),
  };
}

export function acceptsWorkerReceipt(state: unknown) {
  return state === 'running' || state === 'waiting' || state === 'draining' || state === 'cleaning';
}

// The ledger owns the transaction for each change, including its audit event.
export class Effects {
  private db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`CREATE TABLE IF NOT EXISTS task_effects(
      job TEXT NOT NULL REFERENCES task_jobs(job), turn INTEGER NOT NULL,
      operation TEXT NOT NULL, name TEXT NOT NULL, parent TEXT,
      status TEXT NOT NULL CHECK(status IN ('in_flight','applied','failed','unknown')),
      PRIMARY KEY(job,turn,operation),
      FOREIGN KEY(job,turn,parent) REFERENCES task_effects(job,turn,operation))`);
  }

  private bound(scope: string, call: EffectCall) {
    if (!effectCall.safeParse(call).success) return;
    return this.db
      .prepare(
        `SELECT j.status FROM task_jobs t JOIN jobs j ON j.id=t.job
       WHERE j.scope=? AND t.job=? AND t.thread=? AND t.turn=? AND t.launch=?
       AND t.version=1 AND j.held=1`,
      )
      .get(scope, call.job, call.thread, call.turn, call.launch)?.status;
  }

  grant(scope: string, call: EffectCall, expires: number) {
    if (this.bound(scope, call) !== 'running') return false;
    const { job, turn, operation, name, parent } = call;
    // Only the open invocation and its own explicit request can authorize a grant.
    const events = this.db
      .prepare(
        `SELECT entry FROM task_events WHERE job=? AND json_extract(entry,'$.data.operation')=?
       AND json_extract(entry,'$.kind') IN ('tool_call','operation','tool_result') ORDER BY sequence`,
      )
      .all(job, operation);
    if (events.length !== 2) return false;
    const [invocation, request] = events.map((row) => JSON.parse(String(row.entry)) as TaskEntry);
    if (
      invocation?.origin !== 'pi' ||
      invocation.kind !== 'tool_call' ||
      request?.origin !== 'tool' ||
      request.kind !== 'operation'
    )
      return false;
    for (const entry of [invocation, request]) {
      const data = entry.data as Partial<EffectCall> & { effect?: string };
      if (
        data.name !== name ||
        data.operation !== operation ||
        data.parent !== parent ||
        (entry === request && data.effect !== 'grant_requested')
      )
        return false;
    }
    // A parent's admission never covers a nested write. Its invocation must still be open.
    if (
      parent !== undefined &&
      !this.db
        .prepare(
          `SELECT 1 FROM task_effects WHERE job=? AND turn=? AND operation=?
       AND status IN ('in_flight','applied') AND NOT EXISTS (
         SELECT 1 FROM task_events WHERE job=? AND json_extract(entry,'$.data.operation')=?
         AND json_extract(entry,'$.kind')='tool_result')`,
        )
        .get(job, turn, parent, job, parent)
    )
      return false;
    if (!(Date.now() < expires)) return false;
    return (
      this.db
        .prepare(
          `INSERT INTO task_effects(job,turn,operation,name,parent,status) VALUES(?,?,?,?,?,'in_flight')
       ON CONFLICT(job,turn,operation) DO NOTHING`,
        )
        .run(job, turn, operation, name, parent ?? null).changes === 1
    );
  }

  settle(scope: string, call: EffectCall, outcome: Receipt, source: 'worker' | 'operator') {
    const state = this.bound(scope, call);
    const local = source === 'operator';
    if (
      (outcome !== 'applied' && outcome !== 'failed') ||
      (local ? state !== 'unknown' : !acceptsWorkerReceipt(state))
    )
      return false;
    return (
      this.db
        .prepare(
          `UPDATE task_effects SET status=? WHERE job=? AND turn=? AND operation=? AND name=?
       AND parent IS ? AND status=?`,
        )
        .run(
          outcome,
          call.job,
          call.turn,
          call.operation,
          call.name,
          call.parent ?? null,
          local ? 'unknown' : 'in_flight',
        ).changes === 1
    );
  }

  interrupt(job: string) {
    this.db
      .prepare("UPDATE task_effects SET status='unknown' WHERE job=? AND status='in_flight'")
      .run(job);
  }

  unresolved(job: string) {
    return !!this.db
      .prepare("SELECT 1 FROM task_effects WHERE job=? AND status IN ('in_flight','unknown')")
      .get(job);
  }
}
