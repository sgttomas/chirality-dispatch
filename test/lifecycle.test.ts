import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setImmediate as flush, setTimeout as delay } from 'node:timers/promises';
import { watchCapacity, ceiling } from '../src/pressure.ts';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import type { ProjectPolicy } from '../src/brief/index.ts';
import type { ExecuteTask, Outcome } from '../src/worker.ts';

const first = { model: 'one', effort: 'low' } as const;
const second = { model: 'two', effort: 'high' } as const;
const options = [first, second];
const project: ProjectPolicy = {
  defaults: first,
  permitted: options,
  supported: options,
  workspace: '/synthetic',
  tools: [],
  duties: 'Check.',
  rules: 'No edits.',
};
const queued = { brief: 'Read both.', queue: true };
const success = { clean: true, stop: 'stop', answer: 'A claim.' };
const scopes = new Set(['one', 'two', 'three']);
function fixture(t: TestContext, path = ':memory:', workers = 2) {
  const ledger = new Ledger(path, { workers, queue: 4 });
  const policy = new Map([...scopes].map((s) => [s, structuredClone(project)]));
  const starts: Parameters<ExecuteTask>[0][] = [];
  const releases = new Map<string, (value: Outcome) => void>();
  const dispatch = new Dispatch(ledger, async () => assert.fail('Unexpected proof'), 300000, 1500, {
    policy: (s) => policy.get(s),
    execute: async (binding, signal) => {
      starts.push(binding);
      return new Promise((resolve) => {
        releases.set(binding.job, resolve);
        signal.addEventListener('abort', () => setImmediate(() => resolve(success)), { once: true });
      });
    },
  });
  t.after(async () => {
    await dispatch.stop();
    ledger.close();
  });
  return { ledger, dispatch, policy, starts, releases };
}

test('queued choices are frozen but current permission, workspace and support still apply', async (t) => {
  const { ledger, dispatch, policy, starts, releases } = fixture(t);
  const running = dispatch.submitTask('one', 'a', queued);
  const busy = dispatch.submitTask('two', 'b', { brief: 'Decline', ...second });
  assert.deepEqual(busy, { status: 'busy' });
  const later = dispatch.submitTask('two', 'b', { ...queued, ...second });
  const withdrawn = dispatch.submitTask('two', 'c', { ...queued, ...second });
  assert.equal(dispatch.cancelTask('two', withdrawn.job_id!).status, 'cancelled');
  const peer = dispatch.submitTask('three', 'd', queued);
  assert.equal(peer.status, 'accepted');
  await flush();
  assert.deepEqual(
    starts.map((b) => b.job),
    [running.job_id, peer.job_id],
  );
  releases.get(running.job_id!)!(success);
  await flush();
  assert.equal(ledger.readTask('two', later.job_id!).status, 'queued');
  releases.get(peer.job_id!)!(success);
  await flush();
  assert.equal(starts[2]?.brief.model, 'two');
  assert.equal(starts[2]?.brief.effort, 'high');
  const waiting = [...scopes].map((s) => dispatch.submitTask(s, 'waiting', queued));
  policy.get('one')!.defaults = second;
  policy.get('two')!.permitted = [second];
  policy.get('three')!.supported = [second];
  releases.get(later.job_id!)!(success);
  await flush();
  assert.equal(starts.length, 4);
  assert.equal(starts[3]?.job, waiting[0]!.job_id);
  assert.equal(starts[3]?.brief.model, 'one');
  assert.equal(starts[3]?.brief.effort, 'low');
  for (const [i, scope, reason] of [
    [1, 'two', 'disallowed'],
    [2, 'three', 'unsupported'],
  ] as const) {
    const retry = dispatch.submitTask(scope, 'waiting', queued);
    assert.equal(retry.job_id, waiting[i]!.job_id);
    assert.equal(retry.reason, reason);
    assert.equal(retry.model, 'one');
  }
  const changed = dispatch.submitTask('one', 'workspace', { ...queued, ...second });
  policy.get('one')!.workspace = '/changed';
  releases.get(waiting[0]!.job_id!)!(success);
  await flush();
  assert.equal(ledger.readTask('one', changed.job_id!).reason, 'context_changed');
  assert.equal(starts.length, 4);
});

test('late success cannot reverse withdrawal, execution expiry or queue expiry', async (t) => {
  const { ledger, dispatch, starts } = fixture(t);
  const withdrawn = dispatch.submitTask('one', 'a', queued).job_id!;
  const expires = dispatch.submitTask('two', 'b', queued).job_id!;
  const waiting = dispatch.submitTask('three', 'c', queued).job_id!;
  await flush();
  ledger.throttle(0);
  assert.equal(dispatch.cancelTask('one', withdrawn).status, 'draining');
  dispatch.tick(Date.now() + 301000);
  assert.equal(ledger.readTask('two', expires).status, 'draining');
  assert.equal(ledger.readTask('three', waiting).status, 'queued');
  await flush();
  assert.equal(ledger.readTask('one', withdrawn).status, 'cancelled');
  assert.equal(ledger.readTask('two', expires).reason, 'deadline');
  assert.equal(ledger.taskResult('two', expires)?.complete, false);
  ledger.throttle(2);
  dispatch.tick(Date.now() + 601000);
  assert.equal(ledger.readTask('three', waiting).reason, 'queue_expired');
  assert.equal(starts.length, 2);
});

const memory = { current_bytes: 10, soft_bytes: 100, pressure_level: 'ok' };
const local = { model: 'one', apiKey: 'fixture', baseUrl: 'http://127.0.0.1:1/v1' };
test('critical followed by unavailable, stale or delayed observations cannot admit a waiting job', async (t) => {
  const { dispatch, ledger, starts, releases } = fixture(t);
  const held = dispatch.submitTask('one', 'hold', queued).job_id!;
  await flush();
  releases.get(held)!({ clean: false });
  await flush();
  assert.equal(ledger.readTask('one', held).status, 'unknown');
  let now = Date.now();
  async function sample(level: number, elapsed = 0, fail = false) {
    const stop = watchCapacity(
      dispatch,
      ledger,
      local,
      2,
      async () => {
        now += elapsed;
        if (fail) throw Error('unavailable');
        return [memory, level];
      },
      () => now,
    );
    await flush();
    stop();
  }
  await sample(4);
  assert.equal(ledger.ceiling(), 0);
  const waiting = dispatch.submitTask('two', 'wait', queued);
  assert.equal(waiting.status, 'queued');
  for (const [level, elapsed, fail] of [
    [0, 0, false],
    [1, 5500, false],
    [1, 0, true],
    [2, 0, false],
  ] as const) {
    await sample(level, elapsed, fail);
    assert.equal(ledger.ceiling(), 0);
    assert.equal(starts.length, 1);
    assert.equal(ledger.readTask('two', waiting.job_id!).status, 'queued');
  }
  await sample(1);
  assert.deepEqual(
    starts.map((s) => s.job),
    [held, waiting.job_id],
  );
  assert.equal(dispatch.submitTask('three', 'busy', { brief: 'Now' }).status, 'busy');
  assert.equal(ledger.readTask('one', held).status, 'unknown');
  assert.equal(ceiling(2, 0, undefined, 0), 0);
  ledger.throttle(2, Date.now() - 1);
  assert.equal(ledger.ceiling(), 1);
});

test('a stalled refresh never blocks wall-clock expiration or evicts a peer', async (t) => {
  const { dispatch, ledger, starts, releases } = fixture(t);
  const old = dispatch.submitTask('one', 'old', queued).job_id!;
  await flush();
  const now = Date.now() + 301000;
  const stop = watchCapacity(
    dispatch,
    ledger,
    local,
    2,
    () => new Promise(() => {}),
    () => now,
  );
  t.after(stop);
  await delay(700);
  assert.equal(ledger.readTask('one', old).reason, 'deadline');
  stop();
  const peer = dispatch.submitTask('two', 'peer', queued).job_id!;
  await flush();
  ledger.throttle(ceiling(2, 4, memory));
  assert.equal(ledger.readTask('two', peer).status, 'running');
  releases.get(peer)!(success);
  await flush();
  assert.equal(ledger.readTask('two', peer).status, 'completed');
  assert.equal(starts.length, 2);
});

test('only provably unsent work can start after restart; ambiguous attempts retain their slot', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dispatch-lifetime-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'state.sqlite');
  const original = new Ledger(path, { workers: 3, queue: 4 });
  const submit = (scope: string) => original.submitTask(scope, 'key', queued, project).view.job_id!;
  const uncertain = submit('one'),
    drain = submit('two'),
    unsent = submit('three');
  assert.ok(original.start(uncertain));
  assert.ok(original.start(drain));
  original.cancelTask('two', drain);
  const lost = submit('revoked');
  const waiting = original.submitTask('one', 'later', queued, project).view.job_id!;
  original.close();
  const { ledger, dispatch, starts, releases, policy } = fixture(t, path, 3);
  policy.get('three')!.defaults = second;
  dispatch.recover(scopes, scopes);
  await flush();
  for (const [scope, id] of [
    ['one', uncertain],
    ['two', drain],
  ] as const) {
    assert.equal(ledger.readTask(scope, id).status, 'unknown');
    assert.equal(dispatch.submitTask(scope, 'key', queued).reason, 'reconcile_locally');
  }
  assert.equal(ledger.readTask('revoked', lost).reason, 'access_removed');
  assert.deepEqual(
    starts.map((s) => s.job),
    [unsent],
  );
  assert.equal(starts[0]!.brief.effort, 'low');
  releases.get(unsent)!(success);
  await flush();
  assert.deepEqual(
    starts.map((s) => s.job),
    [unsent, waiting],
  );
  assert.equal(dispatch.submitTask('three', 'busy', { brief: 'Now', ...first }).status, 'busy');
});

test('restart cannot launch an unsent reservation past a stop, a lost scope or its original deadline', async (t) => {
  const { ledger, dispatch, starts } = fixture(t, ':memory:', 4);
  const reserve = (scope: string) => ledger.submitTask(scope, 'ready', queued, project).view.job_id!;
  const timer = reserve('one'),
    cancelled = reserve('two'),
    revoked = reserve('three');
  ledger.throttle(0);
  dispatch.recover(scopes, new Set(['one', 'two']));
  await flush();
  assert.equal(starts.length, 0);
  assert.equal(ledger.readTask('three', revoked).reason, 'access_removed');
  assert.equal(dispatch.cancelTask('two', cancelled).status, 'cancelled');
  ledger.throttle(1);
  dispatch.tick(ledger.admittedAt(timer) + 300000);
  await flush();
  assert.equal(ledger.readTask('one', timer).reason, 'deadline');
  assert.equal(starts.length, 0);
  assert.equal(ceiling(4, 0, { ...memory, current_bytes: 100 }, 1), 0);
});
