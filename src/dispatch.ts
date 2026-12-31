import { Ledger, type Outcome, type View } from './ledger.ts';
import type { Order } from './register.ts';
export type Execute = (
  order: Order,
  signal: AbortSignal,
  record: (kind: string, detail?: unknown) => void,
) => Promise<Outcome>;

export class Dispatch {
  private ledger: Ledger;
  private execute: Execute;
  private deadlineMs: number;
  private active?: { id: string; scope: string; control: AbortController; done: Promise<void> };
  constructor(ledger: Ledger, execute: Execute, deadlineMs = 300_000) {
    this.ledger = ledger;
    this.execute = execute;
    this.deadlineMs = deadlineMs;
  }
  submit(scope: string, order: Order): View {
    const { view, created } = this.ledger.submit(scope, order);
    if (!created) return view;
    const id = view.job_id!,
      control = new AbortController();
    const deadline = setTimeout(() => this.cancel(scope, id, 'deadline'), this.deadlineMs);
    const done = Promise.resolve()
      .then(async () => {
        if (!this.ledger.start(id)) {
          this.ledger.finish(id, { clean: true });
          return;
        }
        let result: Outcome;
        try {
          result = await this.execute(order, control.signal, (kind, detail) =>
            this.ledger.event(id, kind, detail),
          );
        } catch {
          result = { clean: false };
        }
        this.ledger.finish(id, result);
      })
      .finally(() => {
        clearTimeout(deadline);
        if (this.active?.id === id) this.active = undefined;
      });
    this.active = { id, scope, control, done };
    return view;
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
    const a = this.active;
    if (a) {
      this.cancel(a.scope, a.id, 'shutdown');
      await a.done;
    }
  }
}
