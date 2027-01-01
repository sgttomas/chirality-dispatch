import type { Priority } from './capacity/index.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { Ledger, type Outcome, type View } from './ledger.ts';
import type { Order } from './register.ts';
import type { Control, Interaction, Selection, Focus, FollowAction } from './review.ts';
export type Execute = (
  order: Order,
  signal: AbortSignal,
  record: (kind: string, detail?: unknown) => void,
  interaction?: Interaction,
) => Promise<Outcome>;

type Active = {
  id: string;
  scope: string;
  control: AbortController;
  expires: number;
  questionUntil?: number;
  send?: (msg: Control) => void;
  done: Promise<void>;
};
export class Dispatch {
  private ledger: Ledger;
  private execute: Execute;
  private deadlineMs: number;
  private active = new Map<string, Active>();
  private stopping = false;
  private simulatedLatency: number;
  constructor(ledger: Ledger, execute: Execute, deadlineMs = 300_000, simulatedLatency = 1500) {
    this.ledger = ledger;
    this.execute = execute;
    this.deadlineMs = deadlineMs;
    this.simulatedLatency = simulatedLatency;
  }
  // Also called after wake and after operator reconciliation. Timers alone
  // cannot enforce elapsed wall time across host suspension.
  tick(now = Date.now()) {
    this.ledger.expire(now);
    for (const a of this.active.values()) this.expireActive(a, now);
    while (!this.stopping) {
      const job = this.ledger.claim();
      if (!job) return;
      this.launch(job.scope, job.id, this.ledger.order(job.id));
    }
  }
  private expireActive(a?: Active, now = Date.now()) {
    if (a && now >= Math.min(a.expires, a.questionUntil ?? Infinity) && !a.control.signal.aborted)
      this.cancel(a.scope, a.id, 'deadline');
  }
  submit(scope: string, order: Order): View {
    if (this.stopping) return { status: 'unavailable' };
    const { view, created } = this.ledger.submit(scope, order);
    if (created) this.launch(scope, view.job_id!, order);
    return view;
  }
  follow(scope: string, id: string, key: string, action: FollowAction, rank?: Priority) {
    if (this.stopping) return { status: 'unavailable' } as View;
    const { view, created } = this.ledger.follow(scope, id, key, action, rank);
    if (created)
      this.launch(scope, view.job_id!, { packet: 'demo-01', mode: 'review', client_request_id: key });
    return view;
  }
  answer(scope: string, id: string, value: Selection) {
    this.expireActive(this.active.get(id));
    const result = this.ledger.choose(scope, id, 'selection', value);
    const a = this.active.get(id);
    if (result.changed && a) {
      a.questionUntil = undefined;
      a.send?.({ type: 'answer', selection: value });
    }
    return result.view;
  }
  steer(scope: string, id: string, value: Focus) {
    this.expireActive(this.active.get(id));
    const result = this.ledger.choose(scope, id, 'focus', value);
    if (result.changed) this.active.get(id)?.send?.({ type: 'steer', focus: value });
    return result.view;
  }
  private launch(scope: string, id: string, order: Order) {
    const control = new AbortController();
    const a: Active = {
      id,
      scope,
      control,
      expires: Date.now() + this.deadlineMs,
      done: Promise.resolve(),
    };
    this.active.set(id, a);
    const deadline = setTimeout(() => this.cancel(scope, id, 'deadline'), this.deadlineMs);
    a.done = Promise.resolve()
      .then(async () => {
        if (!this.ledger.start(id)) {
          this.ledger.finish(id, { clean: true }, false);
          return;
        }
        const turn = this.ledger.turn(id);
        let receipt: Promise<void> | undefined;
        const event = (kind: string, detail?: unknown) => {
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
          result = await this.execute(
            order,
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
        if (Date.now() >= a.expires) this.cancel(scope, id, 'deadline');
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
    const running = [...this.active.values()];
    for (const a of running) this.cancel(a.scope, a.id, 'shutdown');
    await Promise.all(running.map((a) => a.done));
  }
}
