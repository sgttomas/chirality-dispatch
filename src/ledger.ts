import { isDeepStrictEqual } from 'node:util';
import { consistentEffects, releaseTarget, resolution, type ReleaseChecks } from './journal/release.ts';
import { progress } from './journal/progress.ts';
import { Admission } from './admission.ts';
import type { Capacity, Priority } from './capacity/index.ts';
import type { Inspect, Target } from './journal/continuation.ts';
import type { Instruction, Submission } from './journal/directions.ts';
import { Effects, type EffectCall, type Receipt } from './journal/effects.ts';
import {
  Tasks,
  type Binding,
  type TaskEntry,
  type TaskReceipt,
  type TaskSearch,
  type ThreadRead,
} from './journal/tasks.ts';
import type { ProjectPolicy, TaskInput } from './brief/index.ts';
import {
  checkTurn,
  publicCounts,
  acknowledged,
  task,
  type Turn,
  type Selection,
  type Focus,
  type FollowAction,
  type Effect,
} from './review.ts';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { role, records, assignment, type Order } from './register.ts';

export type Outcome = {
  clean: boolean;
  answer?: string;
  stop?: string;
  refusal?: string;
  snapshot?: string;
  failure?: 'worker_error' | 'invalid_tool' | 'unconfirmed' | 'invalid_answer';
};
type Status =
  | 'waiting'
  | 'queued'
  | 'accepted'
  | 'running'
  | 'draining'
  | 'cleaning'
  | 'completed'
  | 'verification_failed'
  | 'failed'
  | 'cancelled'
  | 'unknown';
export type View = {
  status: Status | 'not_found' | 'busy' | 'conflict' | 'unavailable' | 'too_late';
  session_id?: string;
  parent_job_id?: string;
  next_job_id?: string;
  question?: 'select_records';
  choices?: Selection[];
  selection?: Selection;
  focus?: Focus;
  steering?: Turn['steering'];
  effect?: Effect;
  action?: Turn['action'];
  job_id?: string;
  evidence_id?: string;
  findings?: ReturnType<typeof publicCounts>;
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
  private admission: Admission;
  private tasks: Tasks;
  private effects: Effects;
  private observers = new Map<string, Set<() => void>>();
  constructor(path: string, limit?: Capacity) {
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

   CREATE TABLE IF NOT EXISTS turns(job TEXT PRIMARY KEY REFERENCES jobs(id),data TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS mock_register(job TEXT PRIMARY KEY REFERENCES jobs(id),applied TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
   CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, job TEXT REFERENCES jobs(id),
    at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, kind TEXT NOT NULL, detail TEXT);
  `);
    this.admission = new Admission(this.db);
    this.tasks = this.transaction(() => new Tasks(this.db, this.admission));
    this.effects = new Effects(this.db);
    if (limit) this.configure(limit);
  }
  submitTask(
    scope: string,
    key: string,
    input: TaskInput,
    policy: ProjectPolicy,
    target?: Target,
    inspect?: Inspect,
  ) {
    return this.transaction(() => this.tasks.submit(scope, key, input, policy, target, inspect));
  }
  lookupTask(scope: string, key: string, input: TaskInput, target?: Target) {
    return this.tasks.lookup(scope, key, input, target);
  }
  continuationIssue(scope: string, prior: Binding, inspect?: Inspect, successor?: Binding) {
    return this.tasks.continuations.check(scope, prior, inspect, successor);
  }
  taskBinding(scope: string, id: string) {
    return this.tasks.binding(scope, id);
  }
  appendTask(scope: string, event: TaskEntry) {
    const appended = this.tasks.append(scope, event);
    if (appended) this.notify(event.job);
    return appended;
  }
  recordWorker(scope: string, entry: TaskEntry, questionUntil: number) {
    return this.transaction(() => {
      let event = entry;
      const { job } = entry;
      let expires: number | undefined;
      if (entry.kind === 'question') {
        const task = this.tasks.binding(scope, job);
        if (entry.origin !== 'pi' || !task?.brief.tools.includes('ask'))
          throw Error('Unexpected question');
        if (this.find(job)?.status === 'draining') {
          event = {
            ...entry,
            origin: 'dispatch',
            kind: 'error',
            data: { reason: 'question_withdrawn' },
          };
        } else {
          expires = questionUntil;
          event = { ...entry, data: this.tasks.directions.ask(job, entry.data, expires) };
        }
      } else if (entry.kind === 'direction' && !this.tasks.directions.observe(entry)) {
        event = { ...entry, origin: 'dispatch', kind: 'error', data: { reason: 'unmatched_direction' } };
      }
      this.tasks.appendNext(scope, event);
      this.notify(job);
      return expires;
    });
  }
  directTask(scope: string, input: Instruction, deadline: number): Submission {
    return this.transaction(() => {
      const target = this.tasks.binding(scope, input.job_id);
      if (!target) return { view: { status: 'not_found' } };
      const row = this.find(target.job)!;
      const result = this.tasks.directions.submit(scope, target, row.status, input, deadline);
      if (result.command) {
        const { job, thread, turn, launch } = target;
        const { order } = result.view;
        this.tasks.appendNext(scope, {
          job,
          thread,
          turn,
          launch,
          origin: 'caller',
          kind: 'direction',
          data: { ...input, order, stage: 'submitted' },
        });
        this.notify(job);
        if (input.action === 'stop') this.withdraw(row, 'cancel_requested');
      }
      return result;
    });
  }
  taskProgress(scope: string, id: string, position?: string) {
    return progress(this.db, this.tasks, scope, id, position);
  }
  // Wake after a local append. The observer resumes on a later microtask,
  // outside the writer transaction, and always reads the committed journal.
  private notify(job: string) {
    this.observers.get(job)?.forEach((wake) => wake());
  }
  waitActivity(job: string, remaining: number, signal: AbortSignal) {
    return new Promise<void>((resolve) => {
      const pending = this.observers.get(job) ?? new Set<() => void>();
      this.observers.set(job, pending);
      const wake = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', wake);
        pending.delete(wake);
        if (!pending.size) this.observers.delete(job);
        resolve();
      };
      // Other SQLite connections cannot send a local notification.
      const timer = setTimeout(wake, Math.min(1000, remaining));
      pending.add(wake);
      signal.addEventListener('abort', wake, { once: true });
    });
  }
  taskHistory(scope: string, id: string) {
    return this.tasks.history(scope, id);
  }
  // Read the ticket and selected events from one snapshot. Large tool results,
  // messages and other turns need not enter the usage view.
  taskUsageSource(scope: string, id: string) {
    this.db.exec('BEGIN');
    try {
      const job = this.db
        .prepare(
          `
        SELECT j.status,t.thread,t.turn,t.launch,m.model,q.submitted,q.admitted,
          (SELECT max(e.sequence) FROM task_events e WHERE e.job=t.job
           AND json_extract(e.entry,'$.sequence')=e.sequence
           AND json_extract(e.entry,'$.job')=t.job AND json_extract(e.entry,'$.thread')=t.thread
           AND json_extract(e.entry,'$.turn')=t.turn AND json_extract(e.entry,'$.launch')=t.launch
           AND ((json_extract(e.entry,'$.origin')='worker' AND json_extract(e.entry,'$.kind')='message'
                 AND json_extract(e.entry,'$.data.role')='assistant')
             OR (json_extract(e.entry,'$.origin'),json_extract(e.entry,'$.kind')) IN
                (('worker','answer'),('pi','tool_call'),('pi','question'),('tool','tool_result'))))
          AS closed_through,
          CASE WHEN j.status='draining' THEN EXISTS(
            SELECT 1 FROM events WHERE job=t.job AND kind='worker_exit') END AS exited
        FROM jobs j JOIN task_jobs t ON t.job=j.id JOIN job_models m ON m.job=j.id
        LEFT JOIN tickets q ON q.job=j.id
        WHERE j.scope=? AND j.id=? AND t.version=1`,
        )
        .get(scope, id);
      if (!job) return;
      const thread = String(job.thread);
      const events = this.db
        .prepare(
          `
        SELECT sequence,entry FROM task_events WHERE job=?
        AND json_extract(entry,'$.kind') IN ('measurement','attempt','compaction')
        ORDER BY sequence`,
        )
        .all(id);
      return {
        thread,
        turn: Number(job.turn),
        launch: String(job.launch),
        model: String(job.model),
        status: String(job.status),
        submitted: job.submitted,
        admitted: job.admitted,
        history: this.threadHistory(scope, thread) ?? 'missing',
        closedThrough: Number(job.closed_through ?? 0),
        exitedWhileDraining: job.exited === 1,
        events,
      };
    } finally {
      this.db.exec('ROLLBACK');
    }
  }
  taskResult(scope: string, id: string) {
    return this.tasks.result(scope, id);
  }
  readTask(scope: string, id: string) {
    return this.tasks.read(scope, id);
  }
  searchTasks(scope: string, query: TaskSearch) {
    return this.tasks.search(scope, query);
  }
  threadHistory(scope: string, thread: string) {
    return this.tasks.threadMetadata(scope, thread)?.history;
  }
  threadEntries(scope: string, query: ThreadRead) {
    return this.tasks.entries(scope, query);
  }
  grantEffect(scope: string, call: EffectCall, expires = Infinity) {
    return this.transaction(() => {
      if (!this.effects.grant(scope, call, expires)) return false;
      this.event(call.job, 'operation_granted', call);
      return true;
    });
  }
  receiveEffect(scope: string, call: EffectCall, outcome: Receipt) {
    return this.transaction(() => {
      if (!this.effects.settle(scope, call, outcome, 'worker')) return false;
      this.event(call.job, 'operation_receipt', { ...call, outcome });
      return true;
    });
  }
  // The operator selects a local job. An effect decision must also name the
  // complete recorded call and can never clear the reservation.
  resolveOperation(id: string, report: unknown) {
    const value = resolution.safeParse(report).data;
    if (!value || value.job !== id) return false;
    const row = this.find(id);
    if (!row) return false;
    const { outcome, evidence, ...call } = value;
    return this.reconcileEffect(row.scope, call, outcome, evidence);
  }
  reconcileEffect(scope: string, call: EffectCall, outcome: Receipt, evidence: string) {
    return this.transaction(() => {
      if (
        !evidence.trim() ||
        !consistentEffects(this.db, call.job) ||
        !this.effects.settle(scope, call, outcome, 'operator')
      )
        return false;
      this.event(call.job, 'operation_reconciled', { ...call, outcome, evidence });
      return true;
    });
  }
  configure(limit: Capacity, model?: string) {
    this.transaction(() => this.admission.configure(limit, model));
  }
  ceiling() {
    return this.admission.ceiling();
  }
  throttle(max: number, until?: number) {
    this.admission.throttle(max, until);
  }
  claim() {
    return this.transaction(() => this.reserve());
  }
  expire(now: number) {
    const expired = this.db.prepare(
      "SELECT j.id FROM jobs j JOIN tickets t ON j.id=t.job WHERE status='queued' AND submitted<=?",
    );
    const ids = expired.all(now - 600000);
    if (ids.length)
      this.transaction(() => {
        for (const row of ids) this.dropQueued(String(row.id), 'queue_expired');
      });
  }
  private reserve() {
    const head = this.admission.claim();
    if (head) this.event(head.id, 'accepted');
    return head;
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
    this.notify(id);
  }
  private find(id: string) {
    return this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id) as Row | undefined;
  }
  admittedAt(id: string) {
    const ticket = this.db.prepare('SELECT admitted FROM tickets WHERE job=?').get(id);
    if (ticket?.admitted == null) throw Error('No admission');
    return Number(ticket.admitted);
  }
  canResume(unsent: number) {
    const { workers, held } = this.db
      .prepare('SELECT workers,(SELECT COUNT(*) FROM jobs WHERE held=1) AS held FROM limits')
      .get()!;
    return Number(held) - unsent < Math.min(this.ceiling(), Number(workers));
  }
  recordedModel(id: string) {
    return this.db.prepare('SELECT model FROM job_models WHERE job=?').get(id)?.model;
  }
  proofModelMatches(id: string) {
    const model = this.recordedModel(id);
    return model === undefined || model === this.admission.proofModel();
  }
  order(id: string): Order {
    const row = this.db.prepare('SELECT input FROM jobs WHERE id=?').get(id)!;
    return JSON.parse(String(row.input)).order;
  }
  turn(id: string): Turn | undefined {
    const t = this.db.prepare('SELECT data FROM turns WHERE job=?').get(id);
    return t ? JSON.parse(String(t.data)) : undefined;
  }
  private save(id: string, t: Turn) {
    this.db
      .prepare('INSERT INTO turns VALUES (?,?) ON CONFLICT(job) DO UPDATE SET data=excluded.data')
      .run(id, JSON.stringify(t));
  }
  private view(row: Row): View {
    const t = this.turn(row.id);
    return {
      status: row.status,
      ...(t
        ? {
            session_id: t.root,
            parent_job_id: t.parent,
            next_job_id: t.next,
            action: t.action,
            selection: t.selection,
            focus: t.focus,
            steering: t.steering,
            effect: t.effect,
          }
        : {}),
      ...(row.status === 'waiting'
        ? { question: 'select_records' as const, choices: ['all_records', 'exclude_r4'] as Selection[] }
        : {}),
      job_id: row.id,
      evidence_id: row.evidence_id,
      ...(row.findings ? { findings: publicCounts(JSON.parse(row.findings), t?.focus) } : {}),
      ...(row.reason ? { reason: row.reason } : {}),
    };
  }
  submit(scope: string, order: Order): { view: View; created: boolean } {
    const digest = createHash('sha256')
      .update(JSON.stringify([order.packet, order.mode, ...(order.priority ? [order.priority] : [])]))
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
      const state = this.admission.decide(scope, order.priority);
      if (state === 'busy') return { view: { status: state }, created: false };
      const id = randomUUID();
      this.db
        .prepare(
          'INSERT INTO jobs(id,scope,request_key,digest,evidence_id,status,held,input) VALUES (?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          scope,
          order.client_request_id,
          digest,
          randomUUID(),
          state,
          Number(state === 'accepted'),
          JSON.stringify({
            order,
            role,
            records,
            task: order.mode === 'review' ? task('review') : assignment(order.mode),
          }),
        );
      this.admission.ticket(id, scope, order.priority, state === 'accepted');
      if (order.mode === 'review') this.save(id, { root: id, action: 'review' });
      this.event(id, state);
      return { view: this.view(this.find(id)!), created: state === 'accepted' };
    });
  }
  follow(
    scope: string,
    parent: string,
    key: string,
    action: FollowAction,
    rank?: Priority,
  ): { view: View; created: boolean } {
    return this.transaction(() => {
      const prev = this.find(parent),
        p = this.turn(parent);
      if (!p || prev?.scope !== scope) return { view: { status: 'not_found' }, created: false };
      const digest = createHash('sha256')
        .update(JSON.stringify(['follow', parent, action, ...(rank ? [rank] : [])]))
        .digest('hex');
      const prior = this.db
        .prepare('SELECT * FROM jobs WHERE scope=? AND request_key=?')
        .get(scope, key) as Row | undefined;
      if (prior)
        return {
          view: prior.digest === digest ? this.view(prior) : { status: 'conflict' },
          created: false,
        };
      if (p.next) return { view: { status: 'conflict' }, created: false };
      if (!['completed', 'accepted', 'waiting', 'running'].includes(prev.status))
        return { view: { status: 'too_late' }, created: false };
      const dependent = prev.status !== 'completed';
      const state = this.admission.decide(scope, rank, dependent);
      if (state === 'busy') return { view: { status: state }, created: false };
      const queued = state === 'queued',
        id = randomUUID();
      const order: Order = { packet: 'demo-01', mode: 'review', client_request_id: key, priority: rank };
      this.db
        .prepare(
          'INSERT INTO jobs(id,scope,request_key,digest,evidence_id,status,held,input) VALUES (?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          scope,
          key,
          digest,
          randomUUID(),
          state,
          Number(!queued),
          JSON.stringify({ order, role, records, task: task(action) }),
        );
      this.admission.ticket(id, scope, rank, !queued, dependent ? parent : undefined);
      this.save(parent, { ...p, next: id });
      this.save(id, {
        root: p.root,
        parent,
        action,
        selection: p.selection,
        effect: action === 'recheck' ? undefined : 'not_started',
      });
      this.event(id, state, { parent, action });
      return { view: this.view(this.find(id)!), created: !queued };
    });
  }
  ask(id: string) {
    this.transaction(() => {
      if (
        this.turn(id)?.action === 'review' &&
        this.db.prepare("UPDATE jobs SET status='waiting' WHERE id=? AND status='running'").run(id)
          .changes
      )
        this.event(id, 'question', 'select_records');
    });
  }
  choose(
    scope: string,
    id: string,
    ...choice: ['focus', Focus] | ['selection', Selection]
  ): { view: View; changed: boolean } {
    return this.transaction(() => {
      const row = this.find(id),
        t = this.turn(id);
      if (row?.scope !== scope || !t) return { view: { status: 'not_found' }, changed: false };
      const [kind, value] = choice;
      if (t[kind])
        return { view: t[kind] === value ? this.view(row) : { status: 'conflict' }, changed: false };
      if (row.status !== 'waiting') return { view: { status: 'too_late' }, changed: false };
      if (kind === 'focus') {
        t.focus = value;
        t.steering = 'requested';
      } else {
        t.selection = value;
        this.db.prepare("UPDATE jobs SET status='running' WHERE id=?").run(id);
      }
      this.save(id, t);
      this.event(id, kind, value);
      return { view: this.view(this.find(id)!), changed: true };
    });
  }
  steering(id: string, state: 'queued' | 'delivered') {
    const t = this.turn(id);
    if (t?.focus && t.steering !== 'delivered') {
      t.steering = state;
      this.save(id, t);
      this.event(id, 'steer_' + state);
    }
  }
  beginEffect(id: string) {
    return this.transaction(() => {
      const t = this.turn(id),
        row = this.find(id);
      if (t?.effect !== 'not_started' || row?.status !== 'running' || !row.held) return false;
      this.save(id, { ...t, effect: 'in_flight' });
      this.event(id, 'effect_admitted');
      return true;
    });
  }
  resolveEffect(id: string): Effect {
    return this.transaction(() => {
      const t = this.turn(id);
      if (!t?.effect) throw Error('No simulated operation');
      if (t.effect !== 'in_flight') return t.effect;
      if (t.action !== 'simulate_failure')
        this.db.prepare('INSERT INTO mock_register(job) VALUES (?)').run(id);
      t.effect =
        t.action === 'simulate_failure'
          ? 'failed'
          : t.action === 'simulate_lost_receipt'
            ? 'unknown'
            : 'applied';
      this.save(id, t);
      this.event(id, 'effect_result', t.effect);
      return t.effect;
    });
  }
  private dropQueued(id: string, reason: string) {
    if (
      !this.db
        .prepare("UPDATE jobs SET status='cancelled',reason=? WHERE id=? AND status='queued'")
        .run(reason, id).changes
    )
      return;
    this.admission.end(id);
    this.event(id, 'cancelled', reason);
    const t = this.turn(id);
    if (t?.parent) {
      const p = this.turn(t.parent);
      if (p?.next === id) this.save(t.parent, { ...p, next: undefined });
    }
  }
  read(scope: string, id: string): View {
    const row = this.find(id);
    return row?.scope === scope && !this.tasks.has(id) ? this.view(row) : { status: 'not_found' };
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
  private withdraw(row: Row, reason: string) {
    const { id } = row;
    if (row.status === 'queued') this.dropQueued(id, reason);
    if (
      row.status === 'accepted' ||
      row.status === 'running' ||
      row.status === 'waiting' ||
      row.status === 'cleaning'
    ) {
      this.db.prepare("UPDATE jobs SET status='draining', reason=? WHERE id=?").run(reason, id);
      if (this.tasks.has(id)) this.tasks.directions.closeQuestion(id, reason);
      this.event(id, 'draining', reason);
    }
  }
  cancelTask(scope: string, id: string, reason = 'cancel_requested'): TaskReceipt {
    return this.transaction(() => {
      const row = this.find(id);
      if (row?.scope !== scope || !this.tasks.has(id)) return { status: 'not_found' };
      this.withdraw(row, reason);
      return this.tasks.read(scope, id);
    });
  }
  cancel(
    scope: string,
    id: string,
    reason: 'cancel_requested' | 'deadline' | 'shutdown' = 'cancel_requested',
  ): View {
    return this.transaction(() => {
      const row = this.find(id);
      if (row?.scope !== scope || this.tasks.has(id)) return { status: 'not_found' };
      this.withdraw(row, reason);
      return this.view(this.find(id)!);
    });
  }
  taskExited(scope: string, id: string, result: Pick<Outcome, 'answer' | 'stop'>) {
    this.transaction(() => {
      const row = this.find(id);
      if (
        row?.scope !== scope ||
        !row.held ||
        !this.tasks.has(id) ||
        !['running', 'waiting', 'draining'].includes(row.status)
      )
        throw Error('Unexpected worker exit');
      const provisional = this.tasks.resolveResult(id, result, false);
      if (provisional) this.tasks.saveResult(id, provisional);
      this.tasks.directions.finish(id);
      if (row.status === 'running' || row.status === 'waiting')
        this.db.prepare("UPDATE jobs SET status='cleaning' WHERE id=?").run(id);
      this.event(id, 'worker_exit', { stop: result.stop });
    });
  }
  finish(id: string, result: Outcome, handoff = true): string | undefined {
    return this.transaction(() => {
      const row = this.find(id);
      if (!row?.held || row.status === 'unknown') return;
      const t = this.turn(id);
      if (t?.effect === 'in_flight') {
        t.effect = 'unknown';
        this.save(id, t);
      }
      const isTask = this.tasks.has(id);
      const taskResult = isTask
        ? this.tasks.resolveResult(id, result, !result.failure && !result.refusal)
        : undefined;
      let state: Status,
        reason: string | null = null,
        findings = null;
      if (isTask) {
        this.tasks.directions.finish(id);
        this.effects.interrupt(id);
      }
      if (!result.clean || result.failure === 'unconfirmed' || (isTask && this.effects.unresolved(id))) {
        state = 'unknown';
        reason = 'reconcile_locally';
      } else if (row.status === 'draining') {
        state = row.reason === 'cancel_requested' ? 'cancelled' : 'failed';
        reason = row.reason;
      } else if (isTask) {
        state = taskResult?.complete ? 'completed' : 'failed';
        if (!taskResult?.complete) reason = result.refusal ?? result.failure ?? 'incomplete';
      } else if (t?.effect === 'unknown') {
        state = 'unknown';
        reason = 'receipt_missing';
      } else if (t?.effect === 'failed') {
        state = 'failed';
        reason = 'simulated_failure';
      } else if (result.failure === 'invalid_tool' || result.failure === 'invalid_answer') {
        state = 'verification_failed';
        reason = result.failure;
      } else if (result.failure || result.answer === undefined) {
        state = 'failed';
        reason = 'worker_error';
      } else if (t?.effect) {
        state =
          t.effect === 'applied' && acknowledged(result.answer) ? 'completed' : 'verification_failed';
        if (state !== 'completed') reason = 'invalid_receipt';
      } else {
        findings = checkTurn(result.answer, t);

        state = findings ? 'completed' : 'verification_failed';
        if (!findings) reason = 'invalid_answer';
      }
      if (taskResult) this.tasks.saveResult(id, { ...taskResult, complete: state === 'completed' });
      this.db
        .prepare('UPDATE jobs SET status=?,held=?,reason=?,answer=?,findings=? WHERE id=?')
        .run(
          state,
          Number(state === 'unknown' || t?.effect === 'unknown'),
          reason,
          isTask ? null : (result.answer ?? null),
          findings ? JSON.stringify(findings) : null,
          id,
        );
      this.admission.end(id);
      this.event(id, state, reason);
      if (isTask && state === 'completed' && result.snapshot)
        this.tasks.continuations.save(row.scope, this.tasks.binding(row.scope, id)!, result.snapshot);
      if (t?.next) {
        const next = this.turn(t.next)!;
        if (state !== 'completed') {
          this.dropQueued(t.next, 'parent_not_verified');
          return;
        }
        this.save(t.next, { ...next, selection: t.selection });
      }
      if (handoff) return this.reserve()?.id;
    });
  }
  // Only called by the sole listening service after it owns its listening socket.
  recover(authorized?: Set<string>, taskScopes = authorized) {
    return this.transaction(() => {
      const unsent: { scope: string; id: string }[] = [];
      for (const row of this.db
        .prepare(
          "SELECT id,scope,status FROM jobs WHERE held=1 AND status IN ('accepted','running','waiting','draining','cleaning')",
        )
        .all()) {
        const id = String(row.id);
        if (row.status === 'accepted' && this.tasks.has(id)) {
          if (taskScopes && !taskScopes.has(String(row.scope))) {
            this.db
              .prepare("UPDATE jobs SET status='failed',held=0,reason='access_removed' WHERE id=?")
              .run(id);
            this.admission.end(id);
            this.event(id, 'failed', 'access_removed');
          } else unsent.push({ id, scope: String(row.scope) });
          continue;
        }
        this.db
          .prepare("UPDATE jobs SET status='unknown',reason='reconcile_locally' WHERE id=?")
          .run(id);
        this.tasks.directions.finish(id);
        this.effects.interrupt(id);
        const t = this.turn(id);
        if (t?.effect === 'in_flight') this.save(id, { ...t, effect: 'unknown' });
        if (t?.next) this.dropQueued(t.next, 'restart_unconfirmed');
        this.admission.end(id);
        this.event(id, 'restart_unconfirmed');
      }
      for (const row of this.db.prepare("SELECT id,scope FROM jobs WHERE status='queued'").all()) {
        const permitted = this.tasks.has(String(row.id)) ? taskScopes : authorized;
        if (permitted && !permitted.has(String(row.scope)))
          this.dropQueued(String(row.id), 'access_removed');
      }
      return unsent;
    });
  }
  async reconcile(id: string, checks: ReleaseChecks) {
    const target = releaseTarget(this.db, id);
    if (
      !target ||
      this.effects.unresolved(id) ||
      checks?.exited(target.pid) !== true ||
      (await checks.idle()) !== true
    )
      return false;
    // Do not hold a write lock during the probe. Compare the launch and
    // evidence again under the lock before consuming this one reservation.
    return this.transaction(() => {
      if (
        !isDeepStrictEqual(target, releaseTarget(this.db, id)) ||
        this.effects.unresolved(id) ||
        checks.exited(target.pid) !== true
      )
        return false;
      if (
        !this.db
          .prepare(
            "UPDATE jobs SET held=0 WHERE id=? AND held=1 AND status IN ('unknown','cancelled','failed')",
          )
          .run(id).changes
      )
        return false;
      const t = this.turn(id);
      if (t?.effect === 'unknown') {
        t.effect = this.db.prepare('SELECT job FROM mock_register WHERE job=?').get(id)
          ? 'applied'
          : 'failed';
        this.save(id, t);
        this.event(id, 'effect_reconciled', t.effect);
      }
      this.event(id, 'operator_confirmed_idle', {
        pid: target.pid,
        launchSequence: target.sequence,
        groupExited: true,
        serverIdle: true,
      });
      return true;
    });
  }
}
