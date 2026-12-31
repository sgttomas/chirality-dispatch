import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Dispatch, type Execute } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { listener, hash } from '../src/http.ts';
import { connect } from '../scripts/client.ts';

const order = { packet: 'demo-01', mode: 'lookup', client_request_id: 'client001' } as const;
test(
  'MCP authentication, reconnect, atomic retries, competing clients and scoped cancellation',
  { timeout: 12000 },
  async (t) => {
    const tokens = [randomUUID(), randomUUID(), randomUUID()];
    const ledger = new Ledger(':memory:');
    let calls = 0;
    let resolve!: () => void;
    let started!: () => void;
    const ready = new Promise<void>((r) => {
      started = r;
    });
    const execute: Execute = async (_, signal) => {
      calls++;
      started();
      await new Promise<void>((r) => {
        resolve = r;
        signal.addEventListener('abort', () => r(), { once: true });
      });
      return { clean: true, answer: '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}' };
    };
    const d = new Dispatch(ledger, execute);
    const server = listener(
      d,
      tokens.map((token, i) => ({
        client: i === 1 ? 'bob' : 'alice',
        project: i === 2 ? 'other' : 'demo',
        sha256: hash(token),
      })),
    );
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
      await d.stop();
      server.closeAllConnections();
      server.close();
      ledger.close();
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const url = 'http://127.0.0.1:' + addr.port + '/mcp';
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { origin: 'https://browser.invalid' } })).status, 403);
    await assert.rejects(connect(url, randomUUID()));
    const a = await connect(url, tokens[0]!);
    t.after(() => a.close());
    assert.deepEqual((await a.list()).sort(), [
      'answer_job',
      'cancel_job',
      'follow_up',
      'get_job',
      'steer_job',
      'submit_job',
    ]);
    await assert.rejects(a.call('submit_job', { ...order, model: 'extra' }));
    const first = await a.call('submit_job', order);
    assert.equal(first.status, 'accepted');
    await ready;
    await a.close();
    const id = { job_id: first.job_id! };
    const b = await connect(url, tokens[1]!);
    t.after(() => b.close());
    const other = await connect(url, tokens[2]!);
    t.after(() => other.close());
    for (const client of [b, other]) {
      assert.equal((await client.call('cancel_job', id)).status, 'not_found');
      assert.equal((await client.call('get_job', id)).status, 'not_found');
      assert.equal((await client.call('submit_job', order)).status, 'busy');
    }
    const again = await connect(url, tokens[0]!);
    t.after(() => again.close());
    assert.equal((await again.call('submit_job', order)).job_id, first.job_id);
    assert.equal((await again.call('get_job', id)).status, 'running');
    assert.equal((await again.call('submit_job', { ...order, mode: 'inline' })).status, 'conflict');
    assert.equal(calls, 1);
    resolve();
    const value = await again.call('get_job', id);
    assert.equal(value.status, 'completed');
    assert.deepEqual(value.findings, { missing_basis: 1, revision_conflicts: 2 });
    const second = await b.call('submit_job', order);
    assert.equal(second.status, 'accepted');
    const key = { job_id: second.job_id };
    assert.equal((await b.call('cancel_job', key)).status, 'draining');
    assert.equal((await b.call('get_job', key)).status, 'cancelled');
    assert.equal(calls, 2);
  },
);
test('deadline waits for cleanup; failed cleanup holds the slot', async () => {
  const ledger = new Ledger(':memory:');
  const d = new Dispatch(
    ledger,
    (_order, signal) => new Promise((r) => signal.addEventListener('abort', () => r({ clean: false }))),
    20,
  );
  const job = d.submit('client', order);
  await delay(50);
  assert.equal(d.get('client', job.job_id!).status, 'unknown');
  assert.equal(d.submit('other', order).status, 'busy');
  ledger.close();
});
test('worker errors and malformed results stay local', async () => {
  for (const run of [
    async () => {
      throw Error('PRIVATE DETAIL');
    },
    async () => ({ clean: true, answer: 'PRIVATE DETAIL' }),
    async () => ({ clean: true, failure: 'invalid_tool' as const }),
  ]) {
    const ledger = new Ledger(':memory:');
    const d = new Dispatch(ledger, run);
    const id = d.submit('caller', order).job_id!;
    await delay(1);
    const v = d.get('caller', id);
    assert.ok(['verification_failed', 'unknown'].includes(v.status));
    assert.doesNotMatch(JSON.stringify(v), /PRIVATE DETAIL/);
    ledger.close();
  }
});
