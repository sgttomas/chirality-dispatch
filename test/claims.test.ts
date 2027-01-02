import { exitedLaunch } from './release-fixture.ts';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Worker, workerData, parentPort, isMainThread } from 'node:worker_threads';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { Ledger } from '../src/ledger.ts';
import type { ProjectPolicy, TaskInput } from '../src/brief/index.ts';

const defaults = { model: 'first', effort: 'low' } as const;
const other = { model: 'second', effort: 'high' } as const;
const pairs = [defaults, other];
const policy: ProjectPolicy = {
  defaults,
  permitted: pairs,
  supported: pairs,
  duties: 'Check.',
  rules: 'Return.',
  tools: [],
  workspace: '/synthetic',
};
const input = { brief: 'A  B\n' };
const proof = { mode: 'inline', packet: 'demo-01', client_request_id: 'shared-key' } as const;

function store(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'claims-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return join(dir, 'jobs.sqlite');
}

if (!isMainThread) {
  const { path, gate, scope, key, queue } = workerData;
  const ledger = new Ledger(path);
  parentPort!.postMessage('ready');
  Atomics.wait(new Int32Array(gate), 0, 0);
  const result = key
    ? ledger.submitTask(scope, key, queue ? { ...input, queue: true } : input, policy)
    : ledger.claim();
  ledger.close();
  parentPort!.postMessage(result);
}

async function race(path: string, ...calls: object[]) {
  const gate = new SharedArrayBuffer(4);
  const workers = calls.map(
    (call) => new Worker(new URL(import.meta.url), { workerData: { gate, path, ...call } }),
  );
  await Promise.all(workers.map((worker) => once(worker, 'message')));
  const results = Promise.all(workers.map(async (worker) => (await once(worker, 'message'))[0]));
  Atomics.store(new Int32Array(gate), 0, 1);
  Atomics.notify(new Int32Array(gate), 0);
  return results;
}
if (isMainThread)
  test('a lost receipt recovers the exact scoped input before considering new defaults', async (t) => {
    const path = store(t);
    new Ledger(path, { workers: 2, queue: 2 }).close();
    const call = { scope: 'a', key: 'shared-key' };
    const results = await race(path, call, call);
    assert.deepEqual(results.map((r) => r.created).sort(), [false, true]);
    const first = results[0].view;
    assert.deepEqual(results[1].view, first);
    const l = new Ledger(path);
    t.after(() => l.close());
    const frozen = l.taskBinding('a', first.job_id)!;
    assert.deepEqual(frozen.brief.input, input);
    for (const changed of [other, {}])
      assert.deepEqual(l.submitTask('a', call.key, input, { ...policy, defaults: changed }).view, first);
    for (const change of [
      { brief: 'A B\n' },
      { queue: false },
      { queue: true },
      { model: 'first' },
      { model: 'second' },
      { effort: 'low' },
      { effort: 'high' },
      { reserved: [] },
    ] satisfies Partial<TaskInput>[])
      assert.equal(l.submitTask('a', call.key, { ...input, ...change }, policy).view.status, 'conflict');
    assert.equal(
      l.submitTask('a', call.key, input, policy, { predecessor: 'previous', expected_turn: 1 }).view
        .status,
      'conflict',
    );
    const second = l.submitTask('b', call.key, input, policy).view;
    assert.ok(second.job_id && second.job_id !== first.job_id);
    assert.notEqual(second.thread_id, first.thread_id);
    assert.equal(l.taskBinding('b', first.job_id), undefined);
    assert.equal(l.read('a', first.job_id).status, 'not_found');
    assert.equal(l.cancel('a', first.job_id).status, 'not_found');
    assert.equal(l.cancelTask('b', first.job_id).status, 'not_found');
    assert.deepEqual(l.readTask('a', first.job_id), first);
  });

if (isMainThread)
  test('connections compete for one active and one waiting place, then one promotion', async (t) => {
    const path = store(t);
    const l = new Ledger(path, { workers: 1, queue: 1 });
    t.after(() => l.close());
    const db = new DatabaseSync(path, { readOnly: true });
    t.after(() => db.close());
    const population = () =>
      db
        .prepare("SELECT count(*) AS jobs,sum(held) AS held,sum(status='queued') AS waiting FROM jobs")
        .get();
    const calls = ['a', 'b'].map((scope) => ({ scope, key: scope }));
    const starters = await race(path, ...calls);
    assert.deepEqual(starters.map((r) => r.view.status).sort(), ['accepted', 'busy']);
    const winner = starters.findIndex((r) => r.created);
    const waiting = await race(path, ...calls.map((c) => ({ ...c, key: c.key + '2', queue: true })));
    assert.deepEqual(waiting.map((r) => r.view.status).sort(), ['busy', 'queued']);
    assert.deepEqual({ ...population() }, { jobs: 2, held: 1, waiting: 1 });
    const queued = waiting.find((r) => r.view.status === 'queued').view;
    const id = starters[winner].view.job_id;
    assert.ok(l.start(id));
    const checks = await exitedLaunch(l, id, calls[winner]!.scope);
    l.recover();
    assert.equal(l.claim(), undefined);
    assert.ok(await l.reconcile(id, checks));
    const promoted = await race(path, {}, {});
    assert.deepEqual(
      promoted.filter(Boolean).map((r) => r.id),
      [queued.job_id],
    );
    assert.deepEqual({ ...population() }, { jobs: 2, held: 1, waiting: 0 });
    const loser = calls[1 - winner]!;
    assert.equal(
      l.submitTask(loser.scope, loser.key, { ...input, queue: true }, policy).view.status,
      'queued',
    );
  });

if (isMainThread)
  test('proof and TASK share one model and pressure budget even across connections', (t) => {
    const path = store(t);
    const a = new Ledger(path),
      b = new Ledger(path);
    t.after(() => {
      a.close();
      b.close();
    });
    a.configure({ workers: 2, queue: 4 }, 'first');
    const p = a.submit('a', proof).view;
    assert.ok(p.job_id);
    assert.equal(b.readTask('a', p.job_id).status, 'not_found');
    assert.equal(b.cancelTask('a', p.job_id).status, 'not_found');
    const incompatible = { ...input, ...other };
    assert.equal(b.submitTask('a', 'k', incompatible, policy).view.status, 'busy');
    const q = b.submitTask('a', 'k', { ...incompatible, queue: true }, policy).view;
    assert.equal(q.status, 'queued');
    assert.equal(a.claim(), undefined);
    a.throttle(0);
    assert.equal(b.submitTask('a', 'shared-key', input, policy).view.status, 'busy');
    a.throttle(2);
    assert.ok(b.submitTask('a', 'shared-key', input, policy).created);
    assert.equal(b.cancelTask('a', q.job_id!).status, 'cancelled');
    assert.equal(a.claim(), undefined);
  });
