import { config, localModel, database } from '../src/config.ts';
import { Ledger } from '../src/ledger.ts';
import { idle } from '../src/worker.ts';
if (!process.argv[3] || process.argv[4] !== '--confirmed-exited')
  throw Error(
    'Provide state directory, job ID and --confirmed-exited after inspecting the worker group',
  );
if (!(await idle(localModel(config().model)))) throw Error('Cannot confirm oMLX idle');
const ledger = new Ledger(database);
try {
  if (!ledger.reconcile(process.argv[3])) throw Error('Expected an unknown job holding a reservation');
  console.log('Reservation released. Job outcome remains unknown.');
} finally {
  ledger.close();
}
