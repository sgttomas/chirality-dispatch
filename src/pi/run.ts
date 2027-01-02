import { execute } from './execute.ts';
import type { TaskLaunch, TaskMessage, TaskOutcome } from './protocol.ts';

const controller = new AbortController();
const send = (message: TaskMessage) => {
  if (process.connected) process.send?.(message);
};
let launched = false;
process.on('disconnect', () => controller.abort());
process.on('message', (message: TaskLaunch | 'cancel') => {
  if (message === 'cancel') {
    controller.abort();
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
  )
    .catch((): TaskOutcome => ({ failure: 'worker_error' }))
    .then((detail) => {
      send({ kind: 'result', detail });
      if (process.connected) process.disconnect();
    });
});
