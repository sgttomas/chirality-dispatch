import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { role, records, assignment, verify, type Order } from './register.ts';

export type Outcome = {
  clean: boolean;
  answer?: string;
  failure?: 'worker_error' | 'invalid_tool' | 'unconfirmed' | 'invalid_answer';
};
type Status =
  | 'accepted'
  | 'running'
  | 'draining'
  | 'completed'
  | 'verification_failed'
  | 'failed'
  | 'cancelled'
  | 'unknown';
export type View = {
  status: Status | 'not_found' | 'busy' | 'conflict' | 'unavailable';
  job_id?: string;
  evidence_id?: string;
  findings?: NonNullable<ReturnType<typeof verify>>;
  reason?: string;
};
type Row = {
  id: string;
  scope: string;
  digest: string;
  evidence_id: string;
  status: Status;
  reason: string | null;
  findings: string | null;
  held: number;
};
export class Ledger {
  private db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`
   PRAGMA busy_timeout=5000;
   PRAGMA journal_mode=WAL;
   PRAGMA synchronous=FULL;
   CREATE TABLE IF NOT EXISTS jobs(
    id TEXT PRIMARY KEY, scope TEXT NOT NULL, request_key TEXT NOT NULL, digest TEXT NOT NULL,
    evidence_id TEXT NOT NULL UNIQUE, status TEXT NOT NULL, held INTEGER NOT NULL CHECK(held IN (0,1)),
    input TEXT NOT NULL, answer TEXT, reason TEXT, findings TEXT,
    created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(scope,request_key));
   CREATE UNIQUE INDEX IF NOT EXISTS one_active ON jobs(held) WHERE held=1;
   CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, job TEXT REFERENCES jobs(id),
    at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, kind TEXT NOT NULL, detail TEXT);
  `);
  }
  close() {
    this.db.close();
  }
  private transaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }
  event(id: string, kind: string, detail?: unknown) {
    this.db
      .prepare('INSERT INTO events(job,kind,detail) VALUES (?,?,?)')
      .run(id, kind, detail === undefined ? null : JSON.stringify(detail));
  }
  private find(id: string) {
    return this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id) as Row | undefined;
  }
  private view(row: Row): View {
    return {
      status: row.status,
      job_id: row.id,
      evidence_id: row.evidence_id,
      ...(row.findings ? { findings: JSON.parse(row.findings) } : {}),
      ...(row.reason ? { reason: row.reason } : {}),
    };
  }
  submit(scope: string, order: Order): { view: View; created: boolean } {
    const digest = createHash('sha256')
      .update(JSON.stringify([order.packet, order.mode]))
      .digest('hex');
    return this.transaction(() => {
      const prior = this.db
        .prepare('SELECT * FROM jobs WHERE scope=? AND request_key=?')
        .get(scope, order.client_request_id) as Row | undefined;
      if (prior)
        return {
          view: prior.digest === digest ? this.view(prior) : { status: 'conflict' },
          created: false,
        };
      if (this.db.prepare('SELECT id FROM jobs WHERE held=1').get())
        return { view: { status: 'busy' }, created: false };
      const id = randomUUID();
      this.db
        .prepare(
          "INSERT INTO jobs(id,scope,request_key,digest,evidence_id,status,held,input) VALUES (?,?,?,?,?,'accepted',1,?)",
        )
        .run(
          id,
          scope,
          order.client_request_id,
          digest,
          randomUUID(),
          JSON.stringify({ order, role, records, task: assignment(order.mode) }),
        );
      this.event(id, 'accepted');
      return { view: this.view(this.find(id)!), created: true };
    });
  }
  read(scope: string, id: string): View {
    const row = this.find(id);
    return row?.scope === scope ? this.view(row) : { status: 'not_found' };
  }
  start(id: string): boolean {
    return this.transaction(() => {
      if (
        !this.db.prepare("UPDATE jobs SET status='running' WHERE id=? AND status='accepted'").run(id)
          .changes
      )
        return false;
      this.event(id, 'running');
      return true;
    });
  }
  cancel(
    scope: string,
    id: string,
    reason: 'cancel_requested' | 'deadline' | 'shutdown' = 'cancel_requested',
  ): View {
    return this.transaction(() => {
      const row = this.find(id);
      if (row?.scope !== scope) return { status: 'not_found' };
      if (row.status === 'accepted' || row.status === 'running') {
        this.db.prepare("UPDATE jobs SET status='draining', reason=? WHERE id=?").run(reason, id);
        this.event(id, 'draining', reason);
      }
      return this.view(this.find(id)!);
    });
  }
  finish(id: string, result: Outcome) {
    this.transaction(() => {
      const row = this.find(id);
      if (!row?.held || row.status === 'unknown') return;
      let state: Status,
        reason: string | null = null,
        findings = null;
      if (!result.clean || result.failure === 'unconfirmed') {
        state = 'unknown';
        reason = 'reconcile_locally';
      } else if (row.status === 'draining') {
        state = row.reason === 'cancel_requested' ? 'cancelled' : 'failed';
        reason = row.reason;
      } else if (result.failure === 'invalid_tool' || result.failure === 'invalid_answer') {
        state = 'verification_failed';
        reason = result.failure;
      } else if (result.failure || result.answer === undefined) {
        state = 'failed';
        reason = 'worker_error';
      } else {
        findings = verify(result.answer);
        state = findings ? 'completed' : 'verification_failed';
        if (!findings) reason = 'invalid_answer';
      }
      this.db
        .prepare('UPDATE jobs SET status=?,held=?,reason=?,answer=?,findings=? WHERE id=?')
        .run(
          state,
          Number(state === 'unknown'),
          reason,
          result.answer?.slice(0, 8192) ?? null,
          findings ? JSON.stringify(findings) : null,
          id,
        );
      this.event(id, state, reason);
    });
  }
  // Only called by the sole listening service after it owns its listening socket.
  recover() {
    this.transaction(() => {
      for (const row of this.db
        .prepare("SELECT id FROM jobs WHERE held=1 AND status!='unknown'")
        .all()) {
        const id = String(row.id);
        this.db
          .prepare("UPDATE jobs SET status='unknown',reason='reconcile_locally' WHERE id=?")
          .run(id);
        this.event(id, 'restart_unconfirmed');
      }
    });
  }
  reconcile(id: string) {
    return this.transaction(() => {
      if (
        !this.db.prepare("UPDATE jobs SET held=0 WHERE id=? AND held=1 AND status='unknown'").run(id)
          .changes
      )
        return false;
      this.event(id, 'operator_confirmed_idle');
      return true;
    });
  }
}
