import { z } from 'zod';
import type { DatabaseSync } from 'node:sqlite';

export const priority = z.enum(['background', 'normal', 'urgent']);
export type Priority = z.infer<typeof priority>;
export const capacity = z.strictObject({
  workers: z.number().int().min(1).max(4),
  queue: z.number().int().min(0).max(128),
});
export type Capacity = z.infer<typeof capacity>;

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
  private ceiling = Infinity;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(`
   CREATE TABLE IF NOT EXISTS limits(id INTEGER PRIMARY KEY CHECK(id=1),workers INTEGER,queue INTEGER);
   INSERT OR IGNORE INTO limits VALUES (1,1,0);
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
  configure(value: Capacity) {
    const { workers, queue } = capacity.parse(value);
    this.db.prepare('UPDATE limits SET workers=?,queue=? WHERE id=1').run(workers, queue);
  }
  throttle(max: number) {
    this.ceiling = Math.max(0, Math.floor(max));
  }
  private space() {
    const { workers, queue } = this.db
      .prepare('SELECT workers,queue FROM limits WHERE id=1')
      .get() as Capacity;
    const used = Number(this.db.prepare('SELECT COUNT(*) AS count FROM jobs WHERE held=1').get()!.count);
    return { workers, queue, free: used < Math.min(workers, this.ceiling) };
  }
  private serial() {
    return Number(this.db.prepare('SELECT COALESCE(MAX(sequence),0) AS seq FROM tickets').get()!.seq);
  }
  private head() {
    // Least recently served project first. Every three intervening starts
    // promote a waiting job one level. Original insertion order breaks ties.
    return this.db
      .prepare(
        `SELECT j.id,j.scope FROM tickets q
    JOIN jobs j ON j.id=q.job
    LEFT JOIN jobs prev ON prev.id=q.predecessor
    LEFT JOIN rotation r ON r.project=q.project
    WHERE j.status='queued' AND (q.predecessor IS NULL OR prev.status='completed')
    ORDER BY COALESCE(r.last,0),MIN(2,
     CASE q.priority WHEN 'urgent' THEN 2 WHEN 'normal' THEN 1 ELSE 0 END
       + CAST((?-q.age_at)/3 AS INTEGER)) DESC, q.rowid LIMIT 1`,
      )
      .get(this.serial()) as { id: string; scope: string } | undefined;
  }
  decide(scope: string, rank?: Priority, dependent = false): 'accepted' | 'queued' | 'busy' {
    const { free, queue, workers } = this.space();
    if (!dependent && free && !this.head()) return 'accepted';
    // One dependency per active chain remains available independently of
    // the general waiting list, including in fail-fast single-slot mode.
    const pending = Number(
      this.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status='queued'").get()!.n,
    );
    if (pending >= queue + workers) return 'busy';
    if (dependent) return 'queued';
    if (!rank || !queue) return 'busy';
    const counts = this.db
      .prepare(
        `SELECT COUNT(*) AS total, COUNT(*) FILTER(WHERE q.project=?) AS own
   FROM jobs j JOIN tickets q ON q.job=j.id
   WHERE j.status='queued' AND q.predecessor IS NULL`,
      )
      .get(project(scope))!;
    return Number(counts.total) >= queue || Number(counts.own) >= Math.ceil(queue / 2)
      ? 'busy'
      : 'queued';
  }
  ticket(job: string, scope: string, rank: Priority | undefined, active: boolean, predecessor?: string) {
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
    if (!this.space().free) return;
    const h = this.head();
    if (!h) return;
    this.db.prepare("UPDATE jobs SET status='accepted',held=1 WHERE id=? AND status='queued'").run(h.id);
    this.record(h.id, h.scope);
    return h;
  }
  end(id: string) {
    this.db.prepare('UPDATE tickets SET ended=? WHERE job=?').run(Date.now(), id);
  }
}
