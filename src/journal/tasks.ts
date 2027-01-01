import { randomUUID, createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import {
  resolveBrief,
  taskInput,
  type ProjectPolicy,
  type ResolvedBrief,
  type TaskInput,
} from '../brief/index.ts';
import type { Admission } from '../admission.ts';

export type TaskReceipt = {
  status: string;
  job_id?: string;
  thread_id?: string;
  model?: string;
  effort?: string;
  reason?: string;
};
export type Binding = {
  thread: string;
  job: string;
  turn: number;
  launch: string;
  brief: ResolvedBrief;
};
export class Tasks {
  private db: DatabaseSync;
  private admission: Admission;
  constructor(db: DatabaseSync, admission: Admission) {
    this.db = db;
    this.admission = admission;
    db.exec(`
    CREATE TABLE IF NOT EXISTS task_jobs(
      job TEXT PRIMARY KEY REFERENCES jobs(id), version INTEGER NOT NULL CHECK(version=1),
      thread TEXT NOT NULL, turn INTEGER NOT NULL, launch TEXT UNIQUE NOT NULL,
      effort TEXT NOT NULL, predecessor TEXT, result TEXT, UNIQUE(thread,turn));
    `);
  }
  has(id: string) {
    return !!this.db.prepare('SELECT 1 FROM task_jobs WHERE job=?').get(id);
  }
  binding(scope: string, id: string): Binding | undefined {
    const row = this.db
      .prepare(
        `SELECT t.thread,t.turn,t.launch,t.job,j.input
      FROM task_jobs t JOIN jobs j ON j.id=t.job WHERE j.scope=? AND j.id=? AND t.version=1`,
      )
      .get(scope, id);
    if (!row) return;
    return {
      job: id,
      thread: String(row.thread),
      turn: Number(row.turn),
      launch: String(row.launch),
      brief: JSON.parse(String(row.input)).brief,
    };
  }
  read(scope: string, id: string): TaskReceipt {
    const row = this.db
      .prepare(
        `SELECT j.status,j.reason,t.thread,t.effort,m.model
      FROM jobs j JOIN task_jobs t ON t.job=j.id JOIN job_models m ON m.job=j.id
      WHERE j.scope=? AND j.id=? AND t.version=1`,
      )
      .get(scope, id);
    if (!row) return { status: 'not_found' };
    return {
      status: String(row.status),
      job_id: id,
      thread_id: String(row.thread),
      model: String(row.model),
      effort: String(row.effort),
      ...(row.reason ? { reason: String(row.reason) } : {}),
    };
  }
  submit(
    scope: string,
    key: string,
    request: TaskInput,
    policy: ProjectPolicy,
    predecessor?: string,
  ): { view: TaskReceipt; created: boolean } {
    const input = taskInput.parse(request);
    const digest = createHash('sha256').update(JSON.stringify({ input, predecessor })).digest('hex');
    // The colon is outside the proof key alphabet, preserving its unique index and old rows.
    const requestKey = 'task:' + key;
    const prior = this.db
      .prepare('SELECT id,digest FROM jobs WHERE scope=? AND request_key=?')
      .get(scope, requestKey);
    if (prior)
      return {
        view: prior.digest === digest ? this.read(scope, String(prior.id)) : { status: 'conflict' },
        created: false,
      };
    if (predecessor !== undefined)
      return { view: { status: 'refused', reason: 'continuation_unavailable' }, created: false };
    const resolution = resolveBrief(input, policy);
    if (!resolution.ok)
      return { view: { status: 'refused', reason: resolution.reason }, created: false };
    const brief = resolution.value;
    const rank = input.queue ? 'normal' : undefined;
    const status = this.admission.decide(scope, rank, false, brief.model);
    if (status === 'busy') return { view: { status }, created: false };
    const id = randomUUID(),
      thread = randomUUID();
    const created = status === 'accepted';
    this.db
      .prepare(
        'INSERT INTO jobs(id,scope,request_key,digest,evidence_id,status,held,input) VALUES (?,?,?,?,?,?,?,?)',
      )
      .run(
        id,
        scope,
        requestKey,
        digest,
        randomUUID(),
        status,
        Number(created),
        JSON.stringify({ version: 1, brief }),
      );
    this.db
      .prepare('INSERT INTO task_jobs(job,version,thread,turn,launch,effort) VALUES (?,1,?,1,?,?)')
      .run(id, thread, randomUUID(), brief.effort);
    this.admission.ticket(id, scope, rank, created, undefined, brief.model);
    this.db.prepare('INSERT INTO events(job,kind) VALUES (?,?)').run(id, status);
    return { view: this.read(scope, id), created };
  }
}
