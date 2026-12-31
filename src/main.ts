import { watchCapacity } from './pressure.ts';
import { config, localModel, database, stateDir } from './config.ts';
import { Dispatch } from './dispatch.ts';
import { Ledger } from './ledger.ts';
import { listener } from './http.ts';
import { piExecutor } from './worker.ts';

process.umask(0o077);
const cfg = config();
const ledger = new Ledger(database);
const local = localModel(cfg.model);
const dispatch = new Dispatch(ledger, piExecutor(local, stateDir));
let unwatch: (() => void) | undefined;
const server = listener(dispatch, cfg.clients, cfg.publicHost);
server.listen(cfg.port, '127.0.0.1', () => {
  ledger.configure(cfg.capacity);
  ledger.recover(new Set(cfg.clients.map((c) => JSON.stringify([c.client, c.project]))));
  unwatch = watchCapacity(dispatch, ledger, local, cfg.capacity.workers);
  console.log('Dispatch ready');
});
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  unwatch?.();
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  await dispatch.stop();
  ledger.close();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
