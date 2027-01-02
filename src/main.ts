import { watchCapacity } from './pressure.ts';
import { config, localModel, database, stateDir } from './config.ts';
import { Dispatch } from './dispatch.ts';
import { Ledger } from './ledger.ts';
import { listener } from './http.ts';
import { piExecutor, taskExecutor } from './worker.ts';
import { sessionInspector } from './threads/read.ts';
import { scopeOf } from './service/identity.ts';
import type { ProjectPolicy } from './brief/index.ts';

process.umask(0o077);
const cfg = config();
const ledger = new Ledger(database);
const local = localModel(cfg.model);
const policies = new Map<string, ProjectPolicy>();
for (const client of cfg.clients) {
  if (client.task) {
    const { version, ...policy } = client.task;
    policies.set(scopeOf(client), policy);
  }
}
const dispatch = new Dispatch(ledger, piExecutor(local, stateDir), 300_000, 1500, {
  policy: (scope) => policies.get(scope),
  execute: taskExecutor(local, stateDir),
  inspect: sessionInspector({ stateDir }),
});
let unwatch: (() => void) | undefined;
const server = listener(dispatch, cfg.clients, cfg.publicHost, { stateDir });
server.listen(cfg.port, '127.0.0.1', () => {
  ledger.configure(cfg.capacity, cfg.model);
  unwatch = watchCapacity(dispatch, ledger, local, cfg.capacity.workers);
  dispatch.recover(new Set(cfg.clients.map(scopeOf)), new Set(policies.keys()));
  console.log('Dispatch ready');
});
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  unwatch?.();
  const drained = dispatch.stop();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await drained;
  ledger.close();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
