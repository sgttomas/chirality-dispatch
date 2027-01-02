import { randomUUID, createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import {
  resolveBrief,
  taskInput,
  type ProjectPolicy,
  type ResolvedBrief,
  type TaskInput,
} from '../brief/index.ts';
import type { Admission } from '../admission.ts';
import { changedContext, Continuations, type Inspect, type Target } from './continuation.ts';
import { Directions } from './directions.ts';
import { effectSummary, type EffectView } from './effects.ts';

const terminalStop = z.enum(['stop', 'length', 'aborted', 'error']);
const trailingKinds = "('error','check','compaction')";
const terminalMessage = z.object({
  kind: z.literal('message'),
  origin: z.literal('worker'),
  data: z.object({
    role: z.literal('assistant'),
    text: z.string(),
    stop: terminalStop,
    hasToolCall: z.literal(false).optional(),
  }),
});

// Explicit answer events carried only text. The saved result supplied the stop.
const legacyEnding = z.discriminatedUnion('kind', [
  terminalMessage,
  z.object({
    kind: z.literal('answer'),
    origin: z.literal('worker'),
    data: z.strictObject({ text: z.string() }),
  }),
]);

function requestIdentity(key: string, input: TaskInput, target?: Target) {
  // The colon is outside the proof key alphabet, preserving its unique index and old rows.
  const requestKey = 'task:' + key;
  const digest = createHash('sha256')
    .update(
      JSON.stringify({ input, predecessor: target?.predecessor, expected_turn: target?.expected_turn }),
    )
    .digest('hex');
  return { requestKey, digest };
}

export type TaskReceipt = ReturnType<Directions['summary']> & {
  turn?: number;
  predecessor?: string;
  status: string;
  job_id?: string;
  thread_id?: string;
  model?: string;
  effort?: string;
  reason?: string;
  effects?: EffectView[];
};
export type TaskSearch = {
  brief?: string;
  status?: string;
  since?: string;
  snapshot?: string;
  offset: number;
  limit: number;
};
export type ThreadRead = {
  thread_id: string;
  kind?: string;
  sequence?: number;
  after: number;
  limit: number;
};
export type Binding = {
  thread: string;
  job: string;
  turn: number;
  launch: string;
  brief: ResolvedBrief;
  predecessor?: string;
  resume?: { predecessor: string; snapshot: string };
};
export class Tasks {
  private db: DatabaseSync;
  private admission: Admission;
  readonly directions: Directions;
  readonly continuations: Continuations;
  constructor(db: DatabaseSync, admission: Admission) {
    this.db = db;
    this.admission = admission;
    // Upgrade the append trigger once. Delivery metadata can arrive after the
    // last assistant message without becoming the ending of the answer.
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='task_directions'").get())
      db.exec('DROP TRIGGER IF EXISTS task_activity_append');
    // A successor's first position starts at the previous turn's high-water mark.
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='task_snapshots'").get())
      db.exec('DROP TRIGGER IF EXISTS task_transition');
    db.exec(`
    CREATE TABLE IF NOT EXISTS task_jobs(
      job TEXT PRIMARY KEY REFERENCES jobs(id), version INTEGER NOT NULL CHECK(version=1),
      thread TEXT NOT NULL, turn INTEGER NOT NULL, launch TEXT UNIQUE NOT NULL,
      effort TEXT NOT NULL, predecessor TEXT, result TEXT, UNIQUE(thread,turn));
    CREATE TABLE IF NOT EXISTS task_events(
      job TEXT REFERENCES task_jobs(job), sequence INTEGER NOT NULL, entry TEXT NOT NULL,
      PRIMARY KEY(job,sequence));
    -- A search can span reconnects while its jobs move. Keep the state and order at
    -- each change without copying event bodies or creating a record on each read.
    CREATE TABLE IF NOT EXISTS task_activity(
      seq INTEGER PRIMARY KEY, job TEXT NOT NULL REFERENCES task_jobs(job),
      token TEXT NOT NULL UNIQUE DEFAULT (hex(randomblob(16))),
      at INTEGER NOT NULL DEFAULT (round(unixepoch('subsec')*1000)),
      status TEXT NOT NULL, through INTEGER NOT NULL, ending INTEGER);
    CREATE INDEX IF NOT EXISTS activity_job ON task_activity(job,seq);
    INSERT INTO task_activity(job,at,status,through,ending)
      SELECT t.job,unixepoch(coalesce((SELECT max(at) FROM events WHERE job=t.job),j.created))*1000,
             j.status,coalesce((SELECT max(sequence) FROM task_events WHERE job=t.job),0),
             (SELECT max(sequence) FROM task_events WHERE job=t.job
                AND json_extract(entry,'$.kind') NOT IN ${trailingKinds})
      FROM task_jobs t JOIN jobs j ON j.id=t.job
      WHERE NOT EXISTS (SELECT 1 FROM task_activity a WHERE a.job=t.job);
    CREATE TRIGGER IF NOT EXISTS task_transition AFTER INSERT ON events
    WHEN EXISTS (SELECT 1 FROM task_jobs WHERE job=NEW.job) BEGIN
      INSERT INTO task_activity(job,status,through)
        SELECT id,status,coalesce((SELECT through FROM task_activity
          WHERE job=NEW.job ORDER BY seq DESC LIMIT 1),
          (SELECT through FROM task_activity WHERE job=(SELECT predecessor FROM task_jobs WHERE job=NEW.job)
            ORDER BY seq DESC LIMIT 1),0) FROM jobs WHERE id=NEW.job;
    END;
    CREATE TRIGGER IF NOT EXISTS task_activity_append AFTER INSERT ON task_events BEGIN
      INSERT INTO task_activity(job,status,through,ending)
        SELECT id,status,NEW.sequence,
          CASE WHEN json_extract(NEW.entry,'$.kind') NOT IN ${trailingKinds}
            AND json_extract(NEW.entry,'$.kind') <> 'direction' THEN NEW.sequence END
        FROM jobs WHERE id=NEW.job;
    END;
    `);
    this.bindLegacyResults();
    this.directions = new Directions(db);
    this.continuations = new Continuations(db);
  }

  // In the same transaction as the activity backfill, bind only the recorded
  // ending. A matching earlier message cannot stand in for a missing ending.
  private bindLegacyResults() {
    const legacy = this.db
      .prepare(
        `
      SELECT job FROM task_jobs WHERE version=1 AND result IS NOT NULL
        AND json_type(result,'$.ending') IS NULL`,
      )
      .all();
    if (!legacy.length) return;
    const lookup = this.db.prepare(`
      SELECT t.thread,t.launch,t.turn,t.result,e.entry,e.sequence
      FROM task_jobs t JOIN task_events e ON e.job=t.job
      WHERE t.job=? AND e.sequence=(SELECT max(ending) FROM task_activity WHERE job=t.job)`);
    // Pi can abort after emitting the assistant message. The worker exit
    // records the override even if the service stops before cleanup finishes.
    const exit = this.db.prepare(`
      SELECT CASE WHEN json_valid(e.detail) THEN json_extract(e.detail,'$.stop') END AS stop
      FROM events e JOIN jobs j ON j.id=e.job
      WHERE e.job=? AND e.kind='worker_exit'
        AND j.status IN ('cleaning','draining','cancelled','failed','unknown')
      ORDER BY e.seq DESC LIMIT 1`);
    for (const { job } of legacy) {
      const row = lookup.get(job!);
      if (!row) continue;
      const entry: TaskEntry = JSON.parse(String(row.entry));
      const ending = legacyEnding.safeParse(entry).data;
      const saved: TaskResult = JSON.parse(String(row.result));
      if (
        !ending ||
        entry.job !== job ||
        entry.thread !== row.thread ||
        entry.turn !== row.turn ||
        entry.launch !== row.launch ||
        entry.sequence !== row.sequence ||
        saved?.origin !== 'worker' ||
        typeof saved.complete !== 'boolean' ||
        !terminalStop.safeParse(saved.stop).success ||
        (saved.complete && saved.stop !== 'stop') ||
        saved.answer !== ending.data.text
      )
        continue;
      if (
        ending.kind === 'answer' ||
        saved.stop === ending.data.stop ||
        (saved.stop === 'aborted' && !saved.complete && exit.get(job!)?.stop === 'aborted')
      )
        this.saveResult(String(job), saved);
    }
  }

  has(id: string) {
    return !!this.db.prepare('SELECT 1 FROM task_jobs WHERE job=?').get(id);
  }
  binding(scope: string, id: string): Binding | undefined {
    const row = this.db
      .prepare(
        `SELECT t.thread,t.turn,t.launch,t.job,t.predecessor,j.input
      FROM task_jobs t JOIN jobs j ON j.id=t.job WHERE j.scope=? AND j.id=? AND t.version=1`,
      )
      .get(scope, id);
    if (!row) return;
    const { brief, resume } = JSON.parse(String(row.input));
    return {
      job: id,
      thread: String(row.thread),
      turn: Number(row.turn),
      launch: String(row.launch),
      brief,
      ...(row.predecessor ? { predecessor: String(row.predecessor) } : {}),
      ...(resume ? { resume } : {}),
    };
  }
  read(scope: string, id: string): TaskReceipt {
    const row = this.db
      .prepare(
        `SELECT j.status,j.reason,t.thread,t.turn,t.predecessor,t.effort,m.model
      FROM jobs j JOIN task_jobs t ON t.job=j.id JOIN job_models m ON m.job=j.id
      WHERE j.scope=? AND j.id=? AND t.version=1`,
      )
      .get(scope, id);
    if (!row) return { status: 'not_found' };
    return {
      status: String(row.status),
      job_id: id,
      thread_id: String(row.thread),
      turn: Number(row.turn),
      ...(row.predecessor ? { predecessor: String(row.predecessor) } : {}),
      ...this.directions.summary(id),
      model: String(row.model),
      effort: String(row.effort),
      ...(row.reason ? { reason: String(row.reason) } : {}),
      ...effectSummary(this.db, id),
    };
  }
  search(scope: string, query: TaskSearch) {
    const { snapshot, status, brief, since, limit, offset } = query;
    const fence = this.db
      .prepare(
        `
      SELECT a.seq,a.token FROM task_activity a JOIN jobs j ON j.id=a.job
      WHERE j.scope=? AND (? IS NULL OR a.token=?) ORDER BY a.seq DESC LIMIT 1`,
      )
      .get(scope, snapshot ?? null, snapshot ?? null);
    if (!fence) return;
    const rows = this.db
      .prepare(
        `
      SELECT t.job,t.thread,t.turn,t.predecessor,t.effort,m.model,a.status,a.at,json_extract(j.input,'$.brief.input.brief') AS brief
      FROM jobs j JOIN task_jobs t ON t.job=j.id JOIN job_models m ON m.job=j.id
      JOIN task_activity a ON a.seq=(SELECT max(seq) FROM task_activity WHERE job=t.job AND seq<=?)
      WHERE j.scope=? AND t.version=1 AND (? IS NULL OR a.status=?) AND a.at>=?
        AND instr(lower(json_extract(j.input,'$.brief.input.brief')),lower(?))>0
      ORDER BY a.at DESC,a.seq DESC LIMIT ? OFFSET ?`,
      )
      .iterate(
        fence.seq!,
        scope,
        status ?? null,
        status ?? null,
        since ? Date.parse(since) : 0,
        brief ?? '',
        limit + 1,
        offset,
      );
    return { snapshot: String(fence.token), rows };
  }
  threadMetadata(scope: string, thread_id: string) {
    const row = this.db
      .prepare(
        `
      SELECT t.job,t.turn,j.status,json_extract(j.input,'$.brief.workspace') AS workspace,
        (SELECT count(*) FROM task_events e JOIN task_jobs p ON p.job=e.job JOIN jobs j2 ON j2.id=p.job
          WHERE p.thread=t.thread AND j2.scope=j.scope AND p.version=1) AS retained,
        (SELECT through FROM task_activity WHERE job=t.job ORDER BY seq DESC LIMIT 1) AS through
      FROM task_jobs t JOIN jobs j ON t.job=j.id
      WHERE j.scope=? AND t.thread=? AND t.version=1 ORDER BY t.turn DESC LIMIT 1`,
      )
      .get(scope, thread_id);
    if (!row) return;
    const through = Number(row.through);
    const missing = through !== row.retained || (!through && row.status === 'completed');
    return {
      job: String(row.job),
      turn: Number(row.turn),
      workspace: String(row.workspace),
      through,
      history: missing ? 'missing' : through ? 'present' : 'empty',
    };
  }
  entries(scope: string, query: ThreadRead) {
    const { thread_id, after, sequence, kind, limit } = query;
    const metadata = this.threadMetadata(scope, thread_id);
    if (!metadata) return;
    const rows = this.db
      .prepare(
        `
      SELECT e.sequence,e.entry,t.job,t.turn,t.launch FROM task_events e
      JOIN task_jobs t ON t.job=e.job JOIN jobs j ON j.id=t.job
      WHERE j.scope=? AND t.thread=? AND t.version=1 AND e.sequence>? AND e.sequence<=?
        AND (? IS NULL OR e.sequence=?) AND (? IS NULL OR json_extract(e.entry,'$.kind')=?)
      ORDER BY e.sequence LIMIT ?`,
      )
      .iterate(
        scope,
        thread_id,
        after,
        metadata.through,
        sequence ?? null,
        sequence ?? null,
        kind ?? null,
        kind ?? null,
        limit + 1,
      );
    return { ...metadata, rows };
  }
  // Worker IPC has its own sequence. Merge it with caller events under the
  // same write lock so readers always see one contiguous journal sequence.
  appendNext(scope: string, event: Omit<TaskEntry, 'sequence'>) {
    const row = this.db
      .prepare('SELECT through FROM task_activity WHERE job=? ORDER BY seq DESC LIMIT 1')
      .get(event.job);
    if (!row || !this.append(scope, { ...event, sequence: Number(row.through) + 1 }))
      throw Error('Invalid thread event');
  }
  append(scope: string, event: TaskEntry) {
    const { thread, job, turn, launch, sequence } = event;
    const row = this.db
      .prepare(
        `INSERT INTO task_events(job,sequence,entry)
      SELECT t.job,?,? FROM task_jobs t JOIN jobs j ON j.id=t.job
      WHERE j.scope=? AND t.job=? AND t.thread=? AND t.turn=? AND t.launch=?
      AND j.status IN ('running','waiting','draining') AND j.held=1
      AND ?=1+COALESCE((SELECT through FROM task_activity WHERE job=t.job ORDER BY seq DESC LIMIT 1),0)`,
      )
      .run(sequence, JSON.stringify(event), scope, job, thread, turn, launch, sequence);
    return row.changes === 1;
  }
  history(scope: string, id: string): TaskEntry[] {
    const rows = this.db
      .prepare(
        `SELECT e.sequence,e.entry FROM task_events e JOIN jobs j ON j.id=e.job
      JOIN task_jobs t ON t.job=j.id WHERE j.scope=? AND e.job=? ORDER BY e.sequence`,
      )
      .all(scope, id);
    return rows.map((row) => {
      const event: TaskEntry = JSON.parse(String(row.entry));
      if (event.sequence !== row.sequence) throw Error('Mismatched journal sequence');
      return event;
    });
  }
  result(scope: string, id: string): TaskResult | undefined {
    const row = this.db
      .prepare(
        `SELECT t.result,j.status FROM task_jobs t JOIN jobs j ON t.job=j.id
      WHERE j.scope=? AND t.job=? AND t.version=1 AND j.status IN ('completed','failed','cancelled','unknown')`,
      )
      .get(scope, id);
    if (!row) return;
    const stored: (TaskResult & { ending?: number }) | undefined = row.result
      ? JSON.parse(String(row.result))
      : undefined;
    const saved = stored?.ending === undefined ? undefined : stored;
    return this.resolveResult(
      id,
      saved,
      row.status === 'completed' && saved?.complete === true,
      saved?.ending,
    );
  }
  private ending(id: string) {
    return Number(
      this.db.prepare('SELECT max(ending) AS sequence FROM task_activity WHERE job=?').get(id)!.sequence,
    );
  }
  resolveResult(
    id: string,
    outcome: { answer?: string; stop?: string } | undefined,
    complete: boolean,
    savedEnding?: number,
  ): TaskResult | undefined {
    const stop = terminalStop.safeParse(outcome?.stop).data;
    const saved: TaskResult | undefined =
      outcome?.answer !== undefined && stop
        ? { answer: outcome.answer, stop, complete: complete && stop === 'stop', origin: 'worker' }
        : undefined;
    // The final message can precede worker exit or disappear independently of
    // the saved answer. Never promote an earlier event across a missing ending.
    const ending = this.ending(id);
    if (!ending) return saved;
    const last = this.db
      .prepare('SELECT entry FROM task_events WHERE job=? AND sequence=?')
      .get(id, ending);
    if (!last) return savedEnding === ending ? saved : undefined;
    const entry: TaskEntry = JSON.parse(String(last.entry));
    if (entry.kind === 'answer') return saved;
    const message = terminalMessage.safeParse(entry).data;
    if (!message) return;
    const data = message.data;
    if (saved && saved.answer === data.text && (saved.stop === data.stop || saved.stop === 'aborted'))
      return saved;
    // Earlier messages without a tool marker need a matching, independently saved result.
    if (data.hasToolCall === false)
      return { answer: data.text, stop: data.stop, complete: false, origin: 'worker' };
  }
  saveResult(id: string, result: TaskResult) {
    this.db
      .prepare('UPDATE task_jobs SET result=? WHERE job=?')
      .run(JSON.stringify({ ...result, ending: this.ending(id) }), id);
  }
  private prior(
    scope: string,
    { requestKey, digest }: ReturnType<typeof requestIdentity>,
  ): TaskReceipt | undefined {
    const row = this.db
      .prepare('SELECT id,digest FROM jobs WHERE scope=? AND request_key=?')
      .get(scope, requestKey);
    if (row) return row.digest === digest ? this.read(scope, String(row.id)) : { status: 'conflict' };
  }
  lookup(scope: string, key: string, input: TaskInput, target?: Target): TaskReceipt {
    return (
      this.prior(scope, requestIdentity(key, taskInput.parse(input), target)) ?? { status: 'not_found' }
    );
  }
  submit(
    scope: string,
    key: string,
    request: TaskInput,
    policy: ProjectPolicy,
    target?: Target,
    inspect?: Inspect,
  ): { view: TaskReceipt; created: boolean } {
    const input = taskInput.parse(request);
    const identity = requestIdentity(key, input, target);
    const prior = this.prior(scope, identity);
    if (prior) return { view: prior, created: false };
    const { requestKey, digest } = identity;
    const parent = target && this.binding(scope, target.predecessor);
    if (target && !parent) return { view: { status: 'not_found' }, created: false };
    if (target && parent) {
      const issue =
        parent.turn !== target.expected_turn
          ? 'stale_predecessor'
          : this.continuations.check(scope, parent, inspect);
      if (issue)
        return {
          view: { status: issue === 'stale_predecessor' ? 'conflict' : 'refused', reason: issue },
          created: false,
        };
    }
    const resolution = resolveBrief(input, policy);
    if (!resolution.ok)
      return { view: { status: 'refused', reason: resolution.reason }, created: false };
    const brief = resolution.value;
    // A correction can rely on earlier evidence without asking for another
    // read. Omitting new references must not widen the prior read boundary.
    const inherited = parent?.brief.input.materials ?? parent?.brief.inheritedMaterials;
    if (inherited && !input.materials) brief.inheritedMaterials = inherited;
    const change = parent && changedContext(parent.brief, brief);
    if (change) return { view: { status: 'refused', reason: change }, created: false };
    const resume = parent && {
      predecessor: parent.job,
      snapshot: String(
        this.db.prepare('SELECT snapshot FROM task_snapshots WHERE job=?').get(parent.job)!.snapshot,
      ),
    };
    const rank = input.queue ? 'normal' : undefined;
    const status = this.admission.decide(scope, rank, false, brief.model);
    if (status === 'busy') return { view: { status }, created: false };
    const id = randomUUID(),
      thread = parent?.thread ?? randomUUID();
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
        JSON.stringify({ version: 1, brief, resume }),
      );
    this.db
      .prepare(
        'INSERT INTO task_jobs(job,version,thread,turn,launch,effort,predecessor) VALUES (?,1,?,?,?,?,?)',
      )
      .run(id, thread, (parent?.turn ?? 0) + 1, randomUUID(), brief.effort, parent?.job ?? null);
    this.admission.ticket(id, scope, rank, created, undefined, brief.model);
    this.db.prepare('INSERT INTO events(job,kind) VALUES (?,?)').run(id, status);
    return { view: this.read(scope, id), created };
  }
}

export type TaskEntry = {
  thread: string;
  job: string;
  turn: number;
  launch: string;
  sequence: number;
  origin: 'pi' | 'worker' | 'provider' | 'tool' | 'caller' | 'dispatch';
  kind:
    | 'session'
    | 'message'
    | 'tool_call'
    | 'operation'
    | 'tool_result'
    | 'attempt'
    | 'measurement'
    | 'compaction'
    | 'error'
    | 'question'
    | 'direction'
    | 'effect'
    | 'check'
    | 'answer';
  data: unknown;
};
export type TaskResult = {
  answer: string;
  stop: string;
  complete: boolean;
  origin: 'worker';
};
