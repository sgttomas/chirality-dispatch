import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { Dispatch } from '../src/dispatch.ts';
import { progressView } from '../src/threads/result.ts';
import { Ledger } from '../src/ledger.ts';
import type { Wait } from '../src/jobs/wait.ts';
import type { EffectPort, ExecuteTask } from '../src/worker.ts';

const pair = { model: 'fixture', effort: 'low' } as const;
const scope = 'project';
const policy = {
  defaults: pair,
  supported: [pair],
  permitted: [pair],
  workspace: '/synthetic',
  tools: ['ask' as const],
  duties: 'Compare.',
  rules: 'Read only.',
};

async function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'wait-observer-'));
  const path = join(dir, 'ledger');
  const ledger = new Ledger(path, { workers: 1, queue: 2 });
  const db = new DatabaseSync(path);
  let now = 10000;
  t.mock.method(Date, 'now', () => now);
  let emit!: (origin: string, kind: string, data: unknown) => void;
  let sample!: (observed_requests: unknown, changes?: object) => void;
  let effects!: EffectPort;
  let control!: AbortSignal;
  let count = 0;
  const finish = Promise.withResolvers<void>();
  const execute: ExecuteTask = async ({ job, launch, thread, turn }, signal, record, port) => {
    count++;
    const identity = { job, launch, thread, turn };
    control = signal;
    effects = port!;
    let sequence = 0;
    emit = (origin, kind, data) =>
      record('event', { ...identity, origin, kind, data, sequence: ++sequence });
    sample = (observed_requests, changes) =>
      record('progress', { ...identity, model: pair.model, at: now, observed_requests, ...changes });
    await finish.promise;
    const answer = 'Late text';
    emit('worker', 'message', { role: 'assistant', text: answer, stop: 'stop', hasToolCall: false });
    return { clean: true, answer, stop: 'stop' };
  };
  const dispatch = new Dispatch(ledger, async () => assert.fail(), 300000, 0, {
    execute,
    policy: () => policy,
  });
  t.after(async () => {
    finish.resolve();
    await dispatch.stop();
    db.close();
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const job_id = dispatch.submitTask(scope, randomUUID(), { brief: 'Compare.' }).job_id!;
  await flush();
  const { job, launch, thread, turn } = ledger.taskBinding(scope, job_id)!;
  async function observe(options: Partial<Wait> = {}) {
    const view = await dispatch.waitTask(scope, { job_id, timeout_ms: 0, ...options });
    assert.ok('position' in view);
    return view;
  }
  return {
    observe,
    emit,
    sample,
    dispatch,
    ledger,
    db,
    path,
    finish,
    effects,
    control,
    job_id,
    identity: { job, launch, thread, turn },
    launches: () => count,
    at: (value: number) => (now = value),
  };
}

test('wait clocks and scoped activity samples remain independent of execution and of each observer', async (t) => {
  const f = await fixture(t);
  const { job_id, dispatch, observe, at, sample, emit, control, db } = f;
  const initial = await observe();
  assert.equal(initial.elapsed_ms, 0);
  assert.deepEqual(initial.resources, { at: null, observed_requests: null });
  const cancelled = new AbortController();
  const detached = dispatch.waitTask(scope, { job_id }, cancelled.signal);
  const watching = observe({ until: 'change', position: initial.position, timeout_ms: 5000 });
  cancelled.abort();
  await assert.rejects(detached, { name: 'AbortError' });
  at(10100);
  sample(0);
  emit('provider', 'attempt', { phase: 'response', attempt: 1 });
  const next = await watching;
  assert.equal(next.wait, 'changed');
  assert.equal(next.status, 'running');
  assert.deepEqual(next.changes, []);
  assert.equal(next.elapsed_ms, 100);
  assert.equal(next.last_activity.last_event, 'attempt');
  assert.equal(next.last_activity.through, 1);
  assert.deepEqual(next.resources, { at: 10100, observed_requests: 0 });
  assert.equal(
    next.last_activity.at,
    db.prepare('SELECT at FROM task_activity WHERE job=? ORDER BY seq DESC LIMIT 1').get(job_id)!.at,
  );
  const version = db.prepare('PRAGMA data_version').get();
  sample(2);
  assert.deepEqual((await observe()).resources, { at: 10100, observed_requests: 2 });
  for (const mismatch of [
    { job: randomUUID() },
    { launch: randomUUID() },
    { thread: randomUUID() },
    { turn: 2 },
    { model: 'other' },
    { at: 10101 },
    { observed_requests: -1 },
    { observed_requests: '0' },
  ]) {
    sample(1, mismatch);
    assert.equal((await observe()).resources.observed_requests, null);
  }
  sample(1);
  at(12101);
  assert.equal((await observe()).resources.observed_requests, null);
  const timeout = await observe({ position: next.position, until: 'change', timeout_ms: 20 });
  assert.equal(timeout.wait, 'timeout');
  assert.equal(timeout.position, next.position);
  assert.equal(control.aborted, false);
  assert.deepEqual(db.prepare('PRAGMA data_version').get(), version);
  assert.equal(f.launches(), 1);
  assert.deepEqual(
    f.ledger.taskHistory(scope, job_id).map((e) => e.kind),
    ['attempt'],
  );
});

for (const outcome of ['applied', 'unknown'] as const)
  test(
    'withdrawal retains the independently admitted effect through cleanup and reopen, ' + outcome,
    async (t) => {
      const f = await fixture(t);
      const { observe, dispatch, job_id, identity, emit, at, effects, finish } = f;
      const tool = { name: 'mutate', operation: 'receipt' };
      const call = { ...identity, ...tool };
      emit('pi', 'tool_call', tool);
      emit('tool', 'operation', { ...tool, effect: 'grant_requested' });
      assert.ok(effects.grant(call));
      const live = await observe();
      assert.equal(live.late_effects_possible, true);
      at(10123);
      dispatch.cancelTask(scope, job_id);
      const stopping = await observe({ position: live.position });
      assert.deepEqual(stopping.changes, ['draining']);
      assert.equal(stopping.reason, 'cancel_requested');
      assert.equal(stopping.cleanup_pending, true);
      assert.equal(stopping.late_effects_possible, true);
      const done = observe({ until: 'completion', position: stopping.position, timeout_ms: 5000 });
      if (outcome === 'applied') {
        assert.ok(effects.receipt(call, outcome));
        const late = await observe();
        assert.equal(late.cleanup_pending, true);
        assert.equal(late.late_effects_possible, false);
      }
      at(10500);
      finish.resolve();
      const ended = await done;
      assert.equal(ended.wait, 'terminal');
      assert.equal(ended.status, outcome === 'applied' ? 'cancelled' : 'unknown');
      assert.equal(ended.reason, outcome === 'applied' ? 'cancel_requested' : 'reconcile_locally');
      assert.equal(ended.elapsed_ms, 500);
      assert.equal(ended.cleanup_pending, outcome === 'unknown');
      assert.equal(ended.late_effects_possible, outcome === 'unknown');
      assert.deepEqual(ended.effects, [{ ...call, status: outcome }]);
      assert.ok(!('answer' in ended));
      assert.partialDeepStrictEqual(progressView(ended), {
        details: {
          task_result: { job_id },
          examine_task: { job_id },
          read_thread: { thread_id: identity.thread },
        },
      });
      assert.equal(f.ledger.taskResult(scope, job_id)?.complete, false);
      at(99999);
      const other = new Ledger(f.path);
      try {
        const resumed = new Dispatch(other, async () => assert.fail());
        assert.deepEqual(await resumed.waitTask(scope, { job_id, position: stopping.position }), ended);
        assert.deepEqual(await resumed.waitTask('denied', { job_id, position: stopping.position }), {
          status: 'not_found',
        });
      } finally {
        other.close();
      }
      assert.equal(f.launches(), 1);
    },
  );

test('a question answered before the observer wakes is visible once, independent of earlier questions', async (t) => {
  const f = await fixture(t);
  const { job_id, observe, dispatch, emit } = f;
  function askAndAnswer() {
    const question_id = randomUUID();
    emit('pi', 'question', { question_id, text: 'Which version?' });
    assert.equal(
      dispatch.directTask(scope, {
        job_id,
        expected_turn: 1,
        instruction_id: randomUUID(),
        action: 'answer',
        question_id,
        text: 'First.',
      }).status,
      'submitted',
    );
  }
  const snapshot = await observe();
  const pending = observe({ timeout_ms: 5000 });
  askAndAnswer();
  const missed = await pending;
  assert.equal(missed.wait, 'changed');
  assert.equal(missed.question_state, 'answered');
  assert.deepEqual(missed.changes, ['accepted', 'running', 'waiting', 'running']);
  const fresh = observe({ timeout_ms: 30 });
  emit('provider', 'attempt', { phase: 'start', attempt: 1 });
  assert.equal((await fresh).wait, 'timeout');
  assert.equal((await observe({ position: missed.position })).wait, 'timeout');
  assert.equal((await observe({ position: snapshot.position })).wait, 'changed');
  for (let i = 0; i < 17; i++) askAndAnswer();
  const many = await observe({ position: missed.position });
  assert.equal(many.changes_truncated, true);
  const summary = progressView(many);
  assert.ok('position' in summary);
  assert.equal(summary.directions_omitted, 14);
  assert.deepEqual(summary.directions, many.directions?.slice(-4));
  assert.ok(JSON.stringify(summary).length < 2048);
  assert.deepEqual(many.changes, Array(16).fill(['waiting', 'running']).flat());
  assert.equal(f.launches(), 1);
});
