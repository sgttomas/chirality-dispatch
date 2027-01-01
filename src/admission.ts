import type { DatabaseSync } from 'node:sqlite';
import {
  capacity,
  decide,
  select,
  type Capacity,
  type Priority,
  type Snapshot,
} from './capacity/index.ts';

function project(scope: string) {
  try {
    const s = JSON.parse(scope);
    if (Array.isArray(s) && typeof s[1] === 'string') return s[1];
  } catch {
    /* standalone test scopes */
  }
  return scope;
}

// All decisions and transitions here run inside the ledger's BEGIN IMMEDIATE.
// A waiting question and an unresolved exit both continue to consume capacity.
export class Admission {
  private db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
   CREATE TABLE IF NOT EXISTS limits(id INTEGER PRIMARY KEY CHECK(id=1),workers INTEGER,queue INTEGER);
   INSERT OR IGNORE INTO limits VALUES (1,1,0);
   CREATE TABLE IF NOT EXISTS admission_state(
    id INTEGER PRIMARY KEY CHECK(id=1),ceiling INTEGER NOT NULL,until_ms INTEGER,proof_model TEXT NOT NULL);
   INSERT OR IGNORE INTO admission_state VALUES (1,4,NULL,'proof');
   CREATE TABLE IF NOT EXISTS job_models(job TEXT PRIMARY KEY REFERENCES jobs(id),model TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS tickets(
     job TEXT PRIMARY KEY REFERENCES jobs(id),project TEXT NOT NULL,priority TEXT NOT NULL,
     predecessor TEXT REFERENCES jobs(id),submitted INTEGER NOT NULL,admitted INTEGER,ended INTEGER,
     age_at INTEGER NOT NULL,sequence INTEGER UNIQUE);
   CREATE INDEX IF NOT EXISTS queue_status ON jobs(status);
   CREATE INDEX IF NOT EXISTS held_jobs ON jobs(held) WHERE held=1;
   CREATE TABLE IF NOT EXISTS rotation(project TEXT PRIMARY KEY,last INTEGER NOT NULL);
   CREATE TRIGGER IF NOT EXISTS cap_insert BEFORE INSERT ON jobs
    WHEN NEW.held=1 AND (SELECT COUNT(*) FROM jobs WHERE held=1)>=(SELECT workers FROM limits)
    BEGIN SELECT RAISE(ABORT,'No capacity'); END;
   CREATE TRIGGER IF NOT EXISTS cap_promote BEFORE UPDATE OF held ON jobs
    WHEN OLD.held=0 AND NEW.held=1 AND (SELECT COUNT(*) FROM jobs WHERE held=1)>=(SELECT workers FROM limits)
    BEGIN SELECT RAISE(ABORT,'No capacity'); END;
   DROP INDEX IF EXISTS one_active;
  `);
  }
  configure(value: Capacity, model?: string) {
    if (model) this.db.prepare('UPDATE admission_state SET proof_model=?').run(model);
    const { workers, queue } = capacity.parse(value);
    this.db.prepare('UPDATE limits SET workers=?,queue=? WHERE id=1').run(workers, queue);
  }
  throttle(max: number, until?: number) {
    this.db
      .prepare('UPDATE admission_state SET ceiling=?,until_ms=?')
      .run(Math.max(0, Math.floor(max)), until ?? null);
  }
  ceiling() {
    const row = this.db.prepare('SELECT ceiling,until_ms FROM admission_state').get()!;
    return row.until_ms !== null && Date.now() >= Number(row.until_ms)
      ? Math.min(1, Number(row.ceiling))
      : Number(row.ceiling);
  }
  proofModel() {
    return String(this.db.prepare('SELECT proof_model FROM admission_state').get()!.proof_model);
  }
  private snapshot(): Snapshot {
    const { workers, queue } = this.db.prepare('SELECT workers,queue FROM limits').get() as Capacity;
    const active = this.db
      .prepare('SELECT m.model FROM jobs j LEFT JOIN job_models m ON m.job=j.id WHERE held=1')
      .all();
    const rows = this.db
      .prepare(
        `
      SELECT j.id,j.scope,q.project,q.priority,q.age_at,q.predecessor,
             COALESCE(m.model,a.proof_model) AS model, COALESCE(r.last,0) AS last, prev.status
        FROM tickets q JOIN jobs j ON j.id=q.job CROSS JOIN admission_state a
        LEFT JOIN job_models m ON m.job=j.id
        LEFT JOIN jobs prev ON prev.id=q.predecessor
        LEFT JOIN rotation r ON r.project=q.project
        WHERE j.status='queued' ORDER BY q.rowid`,
      )
      .all();
    return {
      workers,
      queue,
      ceiling: this.ceiling(),
      serial: this.serial(),
      active: active.map((row) => row.model as string | null),
      waiting: rows.map((row) => ({
        id: String(row.id),
        scope: String(row.scope),
        project: String(row.project),
        model: String(row.model),
        priority: row.priority as Priority,
        age_at: Number(row.age_at),
        last: Number(row.last),
        dependent: row.predecessor !== null,
        ready: row.predecessor === null || row.status === 'completed',
      })),
    };
  }
  private serial() {
    return Number(this.db.prepare('SELECT COALESCE(MAX(sequence),0) AS seq FROM tickets').get()!.seq);
  }
  decide(scope: string, rank?: Priority, dependent = false, model = this.proofModel()) {
    return decide(this.snapshot(), {
      project: project(scope),
      model,
      dependent,
      queue: rank !== undefined,
    });
  }
  ticket(
    job: string,
    scope: string,
    rank: Priority | undefined,
    active: boolean,
    predecessor?: string,
    model = this.proofModel(),
  ) {
    this.db.prepare('INSERT INTO job_models VALUES (?,?)').run(job, model);
    this.db
      .prepare(
        'INSERT INTO tickets(job,project,priority,predecessor,submitted,age_at) VALUES(?,?,?,?,?,?)',
      )
      .run(job, project(scope), rank ?? 'normal', predecessor ?? null, Date.now(), this.serial());
    if (active) this.record(job, scope);
  }
  private record(job: string, scope: string) {
    const seq = this.serial() + 1;
    this.db.prepare('UPDATE tickets SET sequence=?,admitted=? WHERE job=?').run(seq, Date.now(), job);
    this.db.prepare('INSERT OR REPLACE INTO rotation VALUES (?,?)').run(project(scope), seq);
  }
  claim() {
    const h = select(this.snapshot());
    if (!h) return;
    this.db.prepare("UPDATE jobs SET status='accepted',held=1 WHERE id=? AND status='queued'").run(h.id);
    this.db.prepare('INSERT OR IGNORE INTO job_models VALUES (?,?)').run(h.id, h.model);
    this.record(h.id, h.scope);
    return { id: h.id, scope: h.scope };
  }
  end(id: string) {
    this.db.prepare('UPDATE tickets SET ended=? WHERE job=?').run(Date.now(), id);
  }
}
