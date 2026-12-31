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
  send?: (msg: Control) => void;
  done: Promise<void>;
};
export class Dispatch {
  private ledger: Ledger;
  private execute: Execute;
  private deadlineMs: number;
  private active?: Active;
  private stopping = false;
  private simulatedLatency: number;
  constructor(ledger: Ledger, execute: Execute, deadlineMs = 300_000, simulatedLatency = 1500) {
    this.ledger = ledger;
    this.execute = execute;
    this.deadlineMs = deadlineMs;
    this.simulatedLatency = simulatedLatency;
  }
  submit(scope: string, order: Order): View {
    if (this.stopping) return { status: 'unavailable' };
    const { view, created } = this.ledger.submit(scope, order);
    if (created) this.launch(scope, view.job_id!, order);
    return view;
  }
  follow(scope: string, id: string, key: string, action: FollowAction) {
    if (this.stopping) return { status: 'unavailable' } as View;
    const { view, created } = this.ledger.follow(scope, id, key, action);
    if (created)
      this.launch(scope, view.job_id!, { packet: 'demo-01', mode: 'review', client_request_id: key });
    return view;
  }
  answer(scope: string, id: string, value: Selection) {
    const result = this.ledger.choose(scope, id, 'selection', value);
    if (result.changed && this.active?.id === id)
      this.active.send?.({ type: 'answer', selection: value });
    return result.view;
  }
  steer(scope: string, id: string, value: Focus) {
    const result = this.ledger.choose(scope, id, 'focus', value);
    if (result.changed && this.active?.id === id) this.active.send?.({ type: 'steer', focus: value });
    return result.view;
  }
  private launch(scope: string, id: string, order: Order) {
    const control = new AbortController();
    const a: Active = { id, scope, control, done: Promise.resolve() };
    this.active = a;
    const deadline = setTimeout(() => this.cancel(scope, id, 'deadline'), this.deadlineMs);
    a.done = Promise.resolve()
      .then(async () => {
        if (!this.ledger.start(id)) {
          this.ledger.finish(id, { clean: true });
          return;
        }
        const turn = this.ledger.turn(id);
        let receipt: Promise<void> | undefined;
        const event = (kind: string, detail?: unknown) => {
          switch (kind) {
            case 'question':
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
        const next = this.ledger.finish(id, result);
        if (next) this.launch(scope, next, this.ledger.order(next));
      })
      .finally(() => {
        clearTimeout(deadline);
        if (this.active === a) this.active = undefined;
      });
  }
  get(scope: string, id: string) {
    return this.ledger.read(scope, id);
  }
  cancel(scope: string, id: string, reason?: 'cancel_requested' | 'deadline' | 'shutdown') {
    const view = this.ledger.cancel(scope, id, reason);
    if (view.status === 'draining' && this.active?.id === id) this.active.control.abort();
    return view;
  }
  async stop() {
    this.stopping = true;
    while (this.active) {
      const a = this.active;
      this.cancel(a.scope, a.id, 'shutdown');
      await a.done;
    }
  }
}
