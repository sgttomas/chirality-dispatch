// Live synthetic proof. Only approved status fields are printed.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { connect, connectStdio } from './client.ts';
import type { View } from '../src/ledger.ts';

const [endpoint, file, exercise = 'review', parent] = process.argv.slice(2);
if (!endpoint || !file) throw Error('Expected MCP URL, token file and optional exercise');
const open = async () =>
  process.env.DISPATCH_STDIO === '1'
    ? connectStdio(endpoint, file)
    : connect(endpoint, readFileSync(file, 'utf8').trim());
let client = await open();
const wait = async (id: string, until: (v: View) => boolean) => {
  const end = Date.now() + 320_000;
  while (Date.now() < end) {
    const v = await client.call('get_job', { job_id: id });
    if (until(v)) {
      console.log(JSON.stringify(v));
      return v;
    }
    if (!['running', 'accepted', 'queued', 'draining', 'waiting'].includes(v.status)) {
      console.log(JSON.stringify(v));
      throw Error('Unexpected state');
    }
    await delay(125);
  }
  throw Error('Query original job before retrying');
};
async function newWork(name: string, args: Record<string, string>) {
  const request = { ...args, client_request_id: randomUUID() };
  console.log('Request', request.client_request_id);
  const v = await client.call(name, request);
  console.log(JSON.stringify(v));
  assert.ok(v.job_id && ['accepted', 'queued'].includes(v.status));
  return v.job_id;
}
try {
  assert.deepEqual((await client.list()).sort(), [
    'answer_job',
    'cancel_job',
    'follow_up',
    'get_job',
    'steer_job',
    'submit_job',
  ]);
  if (exercise === 'review' || exercise === 'unsteered' || exercise === 'withdraw_question') {
    const id = await newWork('submit_job', { packet: 'demo-01', mode: 'review' });
    await wait(id, (v) => v.status === 'waiting' && v.question === 'select_records');
    const child = await newWork('follow_up', { job_id: id, action: 'recheck' });
    if (exercise === 'withdraw_question') {
      await client.call('cancel_job', { job_id: id });
      await wait(id, (v) => v.status === 'cancelled');
      await wait(child, (v) => v.status === 'cancelled');
    } else {
      await client.close();
      client = await open();
      const steered = exercise === 'review';
      if (steered) {
        const r = await client.call('steer_job', { job_id: id, focus: 'basis' });
        assert.equal(r.steering, 'requested');
        await wait(id, (v) => v.steering === 'queued' || v.steering === 'delivered');
      }
      const selected = steered ? 'exclude_r4' : 'all_records';
      assert.equal(
        (await client.call('answer_job', { job_id: id, selection: selected })).selection,
        selected,
      );
      const one = await wait(id, (v) => v.status === 'completed');
      if (steered) assert.equal(one.steering, 'delivered');
      assert.deepEqual(
        one.findings,
        steered ? { missing_basis: 1 } : { missing_basis: 1, revision_conflicts: 2 },
      );
      const two = await wait(child, (v) => v.status === 'completed');
      assert.equal(two.session_id, one.session_id);
      assert.deepEqual(two.findings, { missing_basis: 1, revision_conflicts: steered ? 1 : 2 });
    }
  } else {
    if (
      !parent ||
      ![
        'simulate_apply',
        'simulate_failure',
        'simulate_lost_receipt',
        'cancel_admitted',
        'recheck',
      ].includes(exercise)
    )
      throw Error('Specify an exercise and verified parent');
    const job_id = await newWork('follow_up', {
      job_id: parent,
      action: exercise === 'cancel_admitted' ? 'simulate_apply' : exercise,
    });
    if (exercise === 'cancel_admitted') {
      await wait(job_id, (v) => v.effect === 'in_flight');
      await client.call('cancel_job', { job_id });
      await wait(job_id, (v) => v.status === 'cancelled' && v.effect === 'applied');
    } else if (exercise === 'simulate_failure')
      await wait(job_id, (v) => v.status === 'failed' && v.effect === 'failed');
    else if (exercise === 'simulate_lost_receipt')
      await wait(job_id, (v) => v.status === 'unknown' && v.effect === 'unknown');
    else
      await wait(
        job_id,
        (v) => v.status === 'completed' && (exercise === 'recheck' || v.effect === 'applied'),
      );
  }
} finally {
  await client.close();
}
