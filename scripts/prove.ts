import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { connect } from './client.ts';
import type { View } from '../src/ledger.ts';

const [url, firstPath, secondPath] = process.argv.slice(2);
if (!url || !firstPath || !secondPath)
  throw Error('Expected URL and paths to two different authorized client tokens');
const client = async (file: string) => connect(url, readFileSync(file, 'utf8').trim());
const other = await client(secondPath);
let first = await client(firstPath);
async function terminal(id: string) {
  const deadline = Date.now() + 315_000;
  let view: View;
  do {
    view = await first.call('get_job', { job_id: id });
    if (!['accepted', 'running', 'draining'].includes(view.status)) return view;
    await delay(250);
  } while (Date.now() < deadline);
  throw Error('Observation deadline. Query the existing ID before any new submission.');
}
try {
  assert.deepEqual((await first.list()).sort(), [
    'answer_job',
    'cancel_job',
    'follow_up',
    'get_job',
    'steer_job',
    'submit_job',
  ]);
  for (const mode of ['inline', 'lookup', 'cancel']) {
    const order = {
      client_request_id: randomUUID(),
      packet: 'demo-01',
      mode: mode === 'cancel' ? 'lookup' : mode,
    };
    const start = await first.call('submit_job', order);
    console.log(mode, 'submission', start);
    assert.ok(start.job_id && start.status === 'accepted');
    const id = { job_id: start.job_id };
    // The second scope may have spare capacity. Only inspect the first scope's job here.
    assert.equal((await other.call('get_job', id)).status, 'not_found');
    assert.equal((await other.call('cancel_job', id)).status, 'not_found');
    await first.close();
    first = await client(firstPath);
    assert.equal((await first.call('submit_job', order)).job_id, start.job_id);
    if (mode === 'cancel') {
      // Optional delay for live qualification. Timing of cancellation is checked in the local ledger.
      await delay(Number(process.env.CANCEL_DELAY_MS ?? 100));
      const cancel = await first.call('cancel_job', id);
      console.log('withdrawal', cancel.status);
      assert.equal(cancel.status, 'draining');
    }
    const final = await terminal(start.job_id);
    console.log(mode, 'result', final);
    assert.equal(final.evidence_id, start.evidence_id);
    if (mode === 'cancel') assert.equal(final.status, 'cancelled');
    else {
      assert.equal(final.status, 'completed');
      assert.deepEqual(final.findings, { missing_basis: 1, revision_conflicts: 2 });
    }
  }
} finally {
  await Promise.all([first.close(), other.close()]);
}
