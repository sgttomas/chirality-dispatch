import { lstatSync, readFileSync } from 'node:fs';
import { config, localModel, database } from '../src/config.ts';
import { Ledger } from '../src/ledger.ts';
import { releaseChecks } from './operator/release.ts';

async function main() {
  const [, , state, job, command, ...extra] = process.argv;
  if (
    !state ||
    !job ||
    extra.length ||
    (command !== '--confirmed-exited' && command !== '--resolve-effect')
  )
    throw Error('Expected state directory, job ID and --confirmed-exited or --resolve-effect');
  const { model } = config();
  if (!lstatSync(database).isFile()) throw Error('Expected an existing journal');
  const report = command === '--resolve-effect' ? JSON.parse(readFileSync(0, 'utf8')) : undefined;
  const ledger = new Ledger(database);
  try {
    if (command === '--resolve-effect') {
      if (!ledger.resolveOperation(job, report)) throw Error('No matching unresolved operation');
      console.log('Operation decision recorded. Reservation still held.');
    } else {
      if (!(await ledger.reconcile(job, releaseChecks(localModel(model)))))
        throw Error('Cannot confirm safe release');
      console.log('Reservation released. Job status unchanged.');
    }
  } finally {
    ledger.close();
  }
}

main().catch(() => {
  console.error('Reconciliation refused. Check the local record and required evidence.');
  process.exitCode = 1;
});
