import { execute } from './execute.ts';
import type { TaskLaunch, TaskMessage, TaskOutcome, TaskDirection } from './protocol.ts';

const controller = new AbortController();
const send = (message: TaskMessage) => {
  if (process.connected) process.send?.(message);
};
let launched = false;
let direct: ((direction: TaskDirection) => void) | undefined;
process.on('disconnect', () => controller.abort());
process.on(
  'message',
  (message: TaskLaunch | 'cancel' | { kind: 'direction'; detail: TaskDirection }) => {
    if (message === 'cancel') {
      controller.abort();
      return;
    }
    if ('kind' in message) {
      direct?.(message.detail);
      return;
    }
    if (launched) return;
    launched = true;
    void execute(
      message,
      process.cwd(),
      controller.signal,
      (detail) => send({ kind: 'event', detail }),
      (detail) => send({ kind: 'effect', detail }),
      (sendDirection) => {
        direct = sendDirection;
      },
    )
      .catch((): TaskOutcome => ({ failure: 'worker_error' }))
      .then((detail) => {
        send({ kind: 'result', detail });
        if (process.connected) process.disconnect();
      });
  },
);
