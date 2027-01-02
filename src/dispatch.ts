import type { Priority } from './capacity/index.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { Ledger, type View, type Outcome } from './ledger.ts';
import type { Order } from './register.ts';
import type { Control, Selection, Focus, FollowAction } from './review.ts';
import { recheckBrief, type ProjectPolicy, type TaskInput } from './brief/index.ts';
import type { TaskReceipt } from './journal/tasks.ts';
import type { Execute, ExecuteTask, TaskEvent, EffectCall } from './worker.ts';
export type { Execute };

type TaskRuntime = {
  policy: (scope: string) => ProjectPolicy | undefined;
  execute: ExecuteTask;
};

type Active = {
  id: string;
  scope: string;
  control: AbortController;
  task: boolean;
  expires: number;
  questionUntil?: number;
  send?: (msg: Control) => void;
  done: Promise<void>;
};
export class Dispatch {
  readonly ledger: Ledger;
  private tasks?: TaskRuntime;
  private execute: Execute;
  private deadlineMs: number;
  private active = new Map<string, Active>();
  private stopping = false;
  private unsent = new Map<string, string>();
  private simulatedLatency: number;
  constructor(
    ledger: Ledger,
    execute: Execute,
    deadlineMs = 300_000,
    simulatedLatency = 1500,
    tasks?: TaskRuntime,
  ) {
    this.tasks = tasks;
    this.ledger = ledger;
    this.execute = execute;
    this.deadlineMs = deadlineMs;
    this.simulatedLatency = simulatedLatency;
  }
  recover(authorized: Set<string>, taskScopes: Set<string>) {
    const unsent = this.ledger.recover(authorized, taskScopes);
    for (const { scope, id } of unsent) this.unsent.set(id, scope);
    this.resume(Date.now());
  }
  submitTask(scope: string, key: string, input: TaskInput): TaskReceipt {
    const policy = this.tasks?.policy(scope);
    if (!policy || this.stopping) return { status: 'unavailable' };
    const { view, created } = this.ledger.submitTask(scope, key, input, policy);
    if (created) this.launch(scope, view.job_id!);
    return view;
  }
  cancelTask(scope: string, id: string, reason?: string) {
    const view = this.ledger.cancelTask(scope, id, reason);
    if (view.status === 'draining') {
      if (this.unsent.delete(id)) {
        this.ledger.finish(id, { clean: true }, false);
        return this.ledger.readTask(scope, id);
      }
      this.active.get(id)?.control.abort();
    }
    return view;
  }
  private resume(now: number) {
    for (const [id, scope] of this.unsent) {
      if (now >= this.ledger.admittedAt(id) + this.deadlineMs) {
        this.cancelTask(scope, id, 'deadline');
      } else if (this.ledger.canResume(this.unsent.size)) {
        this.unsent.delete(id);
        this.launch(scope, id);
      }
    }
  }
  private interrupt(a: Active, reason: 'deadline' | 'shutdown') {
    if (a.task) this.cancelTask(a.scope, a.id, reason);
    else this.cancel(a.scope, a.id, reason);
  }
  // Also called after wake and after operator reconciliation. Timers alone
  // cannot enforce elapsed wall time across host suspension.
  tick(now = Date.now()) {
    this.ledger.expire(now);
    for (const a of this.active.values()) this.expireActive(a, now);
    if (!this.stopping) this.resume(now);
    while (!this.stopping) {
      const job = this.ledger.claim();
      if (!job) return;
      this.launch(job.scope, job.id);
    }
  }
  private expireActive(a?: Active, now = Date.now()) {
    if (a && now >= Math.min(a.expires, a.questionUntil ?? Infinity) && !a.control.signal.aborted)
      this.interrupt(a, 'deadline');
  }
  submit(scope: string, order: Order): View {
    if (this.stopping) return { status: 'unavailable' };
    const { view, created } = this.ledger.submit(scope, order);
    if (created) this.launch(scope, view.job_id!);
    return view;
  }
  follow(scope: string, id: string, key: string, action: FollowAction, rank?: Priority) {
    if (this.stopping) return { status: 'unavailable' } as View;
    const { view, created } = this.ledger.follow(scope, id, key, action, rank);
    if (created) this.launch(scope, view.job_id!);
    return view;
  }
  answer(scope: string, id: string, value: Selection) {
    const active = this.active.get(id);
    if (active?.scope === scope && !active.task) this.expireActive(active);
    const result = this.ledger.choose(scope, id, 'selection', value);
    const a = this.active.get(id);
    if (result.changed && a) {
      a.questionUntil = undefined;
      a.send?.({ type: 'answer', selection: value });
    }
    return result.view;
  }
  steer(scope: string, id: string, value: Focus) {
    const active = this.active.get(id);
    if (active?.scope === scope && !active.task) this.expireActive(active);
    const result = this.ledger.choose(scope, id, 'focus', value);
    if (result.changed) this.active.get(id)?.send?.({ type: 'steer', focus: value });
    return result.view;
  }
  private launch(scope: string, id: string) {
    const task = this.ledger.taskBinding(scope, id);
    const control = new AbortController();
    const a: Active = {
      id,
      scope,
      control,
      task: !!task,
      expires: this.ledger.admittedAt(id) + this.deadlineMs,
      done: Promise.resolve(),
    };
    this.active.set(id, a);
    const deadline = setTimeout(
      () => this.interrupt(a, 'deadline'),
      Math.max(0, a.expires - Date.now()),
    );
    a.done = Promise.resolve()
      .then(async () => {
        if (!this.ledger.start(id)) {
          if (
            (task ? this.ledger.readTask(scope, id) : this.ledger.read(scope, id)).status === 'draining'
          )
            this.ledger.finish(id, { clean: true }, false);
          return;
        }
        const turn = this.ledger.turn(id);
        let receipt: Promise<void> | undefined;
        const event = (kind: string, detail?: unknown) => {
          if (task) {
            if (kind === 'event') {
              const entry = detail as TaskEvent;
              if (entry.job !== id || !this.ledger.appendTask(scope, entry))
                throw Error('Out of order event');
            } else if (kind === 'worker_exit') {
              this.ledger.taskExited(scope, id, detail as Pick<Outcome, 'answer' | 'stop'>);
            } else this.ledger.event(id, kind, detail);
            return;
          }
          switch (kind) {
            case 'question':
              a.questionUntil = Date.now() + 90000;
              this.ledger.ask(id);
              break;
            case 'steer_queued':
              this.ledger.steering(id, 'queued');
              break;
            case 'steer_delivered':
              this.ledger.steering(id, 'delivered');
              break;
            case 'simulate':
              if (this.ledger.beginEffect(id)) {
                // The admitted operation has its own lifetime, independent of Pi and its cancellation.
                receipt = delay(this.simulatedLatency).then(() => {
                  const effect = this.ledger.resolveEffect(id);
                  if (!control.signal.aborted) a.send?.({ type: 'receipt', effect });
                });
              }
              break;
            default:
              this.ledger.event(id, kind, detail);
          }
        };
        let result: Outcome;
        try {
          this.expireActive(a);
          if (control.signal.aborted) result = { clean: true };
          else if (task) {
            const policy = this.tasks?.policy(scope);
            const check = policy
              ? recheckBrief(task.brief, policy)
              : { ok: false as const, reason: 'access_removed' };
            const matches = (call: EffectCall) =>
              call.job === id &&
              call.thread === task.thread &&
              call.turn === task.turn &&
              call.launch === task.launch;
            result = check.ok
              ? await this.tasks!.execute(task, control.signal, event, {
                  grant: (call) => {
                    this.expireActive(a);
                    return (
                      !control.signal.aborted &&
                      matches(call) &&
                      this.ledger.grantEffect(scope, call, a.expires)
                    );
                  },
                  receipt: (call, outcome) =>
                    matches(call) && this.ledger.receiveEffect(scope, call, outcome),
                })
              : { clean: true, refusal: check.reason };
          } else if (!this.ledger.proofModelMatches(id))
            result = { clean: true, failure: 'worker_error' };
          else
            result = await this.execute(
              this.ledger.order(id),
              control.signal,
              event,
              turn
                ? {
                    turn,
                    bind(send) {
                      a.send = send;
                    },
                  }
                : undefined,
            );
        } catch {
          result = { clean: false };
        }
        a.send = undefined;
        await receipt;
        this.expireActive(a);
        this.ledger.finish(id, result, false);
      })
      .finally(() => {
        clearTimeout(deadline);
        this.active.delete(id);
        this.tick();
      });
  }
  get(scope: string, id: string) {
    return this.ledger.read(scope, id);
  }
  cancel(scope: string, id: string, reason?: 'cancel_requested' | 'deadline' | 'shutdown') {
    const view = this.ledger.cancel(scope, id, reason);
    if (view.status === 'draining') this.active.get(id)?.control.abort();
    return view;
  }
  async stop() {
    this.stopping = true;
    for (const [id, scope] of this.unsent) this.cancelTask(scope, id, 'shutdown');
    const running = [...this.active.values()];
    for (const a of running) this.interrupt(a, 'shutdown');
    await Promise.all(running.map((a) => a.done));
  }
}
