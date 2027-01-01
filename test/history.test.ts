import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { taskViews } from '../src/threads/result.ts';
import { Ledger } from '../src/ledger.ts';
import type { TaskEntry } from '../src/journal/tasks.ts';
import type { ProjectPolicy } from '../src/brief/index.ts';

const pair = { model: 'first', effort: 'low' } as const;
const policy: ProjectPolicy = {
  workspace: '/test',
  tools: ['read'],
  rules: 'Read only.',
  duties: 'Check.',
  defaults: pair,
  permitted: [pair],
  supported: [pair],
};
const text = '🚀'.repeat(5000) + '\u0000Unsupported conclusion.\nOnly if it is the same release.';

test('interleaved worker histories and independent checks survive reopen without crossing scopes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dispatch-events-'));
  const path = join(dir, 'db');
  let l = new Ledger(path, { workers: 3, queue: 0 });
  t.after(() => {
    l.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const proof = l.submit('a', { client_request_id: 'old-proof', mode: 'inline', packet: 'demo-01' }).view
    .job_id!;
  l.start(proof);
  l.finish(proof, { clean: true, answer: '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}' });
  const operations: [TaskEntry['origin'], TaskEntry['kind'], unknown][] = [
    ['caller', 'direction', { text: 'Do not resolve.' }],
    ['provider', 'attempt', { phase: 'start', attempt: 1 }],
    ['provider', 'attempt', { phase: 'response', attempt: 1, requestId: 'observed' }],
    ['pi', 'tool_call', { operation: 'one', name: 'read', args: { path: 'A' } }],
    ['tool', 'operation', { operation: 'one', name: 'read', effect: 'read' }],
    ['tool', 'tool_result', { operation: 'one', result: 'same' }],
    ['tool', 'effect', { operation: 'one', status: 'observed' }],
    ['pi', 'compaction', { phase: 'start' }],
    ['pi', 'compaction', { phase: 'end' }],
    ['worker', 'message', { text: 'same' }],
    ['worker', 'message', { text: 'same' }],
    ['worker', 'message', { text: text.slice(0, 8191) }],
    ['worker', 'message', { text: text.slice(8191) }],
    ['pi', 'error', { reason: 'missing_source' }],
    ['worker', 'check', { claim: 'all verified' }],
    ['dispatch', 'check', { test: 'reference', verified: false }],
    ['worker', 'answer', { text }],
  ];
  const cases = ['stop', 'length', 'aborted'].map((stop, i) => {
    const scope = i === 1 ? 'b' : 'a';
    const id = l.submitTask(scope, stop, { brief: stop }, policy).view.job_id!;
    const { thread, job, turn, launch } = l.taskBinding(scope, id)!;
    assert.ok(l.start(id));
    const events = operations.map(([origin, kind, data], i) => ({
      thread,
      job,
      turn,
      launch,
      sequence: i + 1,
      origin,
      kind,
      data,
    }));
    return { scope, id, events, stop };
  });
  for (const { scope, events } of cases) {
    const first = events[0]!;
    for (const change of [
      { thread: 'other' },
      { launch: 'other' },
      { turn: 2 },
      { sequence: 2 },
      { job: proof },
    ])
      assert.equal(l.appendTask(scope, { ...first, ...change }), false);
    assert.equal(l.appendTask('foreign', first), false);
  }
  for (let i = 0; i < operations.length; i++) {
    for (const { scope, events } of cases) {
      assert.ok(l.appendTask(scope, events[i]!));
      assert.equal(l.appendTask(scope, events[i]!), false);
    }
    if (i === 11) {
      l.close();
      l = new Ledger(path);
    }
  }
  for (const { id, stop } of cases) l.finish(id, { answer: text, stop, clean: true });
  l.close();
  l = new Ledger(path);
  l.recover();
  assert.deepEqual(l.taskHistory('a', proof), []);
  assert.equal(l.taskResult('a', proof), undefined);
  assert.deepEqual(l.read('a', proof).findings, { missing_basis: 1, revision_conflicts: 2 });
  for (const { id, scope, stop, events } of cases) {
    assert.deepEqual(l.taskHistory(scope, id), events);
    assert.deepEqual(l.taskHistory('foreign', id), []);
    assert.equal(l.read(scope, id).status, 'not_found');
    assert.equal(l.taskResult('foreign', id), undefined);
    assert.equal(l.readTask(scope, id).status, stop === 'stop' ? 'completed' : 'failed');
    assert.deepEqual(l.taskResult(scope, id), {
      answer: text,
      stop,
      complete: stop === 'stop',
      origin: 'worker',
    });
    assert.equal(l.appendTask(scope, { ...events[0]!, sequence: events.length + 1 }), false);
  }
});

test('a committed assistant ending survives crash or withdrawal before exit, never a tool turn', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dispatch-endings-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [key, stop, withdraw, visible] of [
    ['crash', 'stop', false, true],
    ['limit', 'length', false, true],
    ['aborted', 'aborted', true, true],
    ['cancel', 'stop', true, true],
    ['tool', 'toolUse', false, false],
    ['cancel-tool', 'toolUse', true, false],
    ['exited-tool', 'toolUse', false, false],
    ['pending', 'pending', false, false],
    ['deferred', 'deferred', false, false],
    ['new-attempt', 'stop', false, false],
  ] as const) {
    const path = join(dir, key);
    const l = new Ledger(path);
    const id = l.submitTask('one', key, { brief: key }, policy).view.job_id!;
    const { thread, job, turn, launch } = l.taskBinding('one', id)!;
    const ref = { thread, job, turn, launch };
    assert.ok(l.start(id));
    if (withdraw) l.cancelTask('one', id);
    assert.ok(
      l.appendTask('one', {
        ...ref,
        sequence: 1,
        origin: 'worker',
        kind: 'message',
        data: { role: 'assistant', text, stop },
      }),
    );
    if (key === 'new-attempt')
      assert.ok(
        l.appendTask('one', {
          ...ref,
          sequence: 2,
          origin: 'provider',
          kind: 'attempt',
          data: { phase: 'start', attempt: 2 },
        }),
      );
    if (stop === 'aborted')
      assert.ok(
        l.appendTask('one', {
          ...ref,
          sequence: 2,
          origin: 'pi',
          kind: 'error',
          data: { reason: 'worker_error' },
        }),
      );
    assert.equal(l.taskResult('one', id), undefined);
    if (key === 'exited-tool') l.taskExited('one', id, { answer: text, stop });
    if (key === 'cancel' || key === 'cancel-tool') l.finish(id, { clean: true }, false);
    l.close();
    const reopened = new Ledger(path);
    try {
      assert.deepEqual(reopened.recover(), []);
      const status = key === 'cancel' || key === 'cancel-tool' ? 'cancelled' : 'unknown';
      const views = taskViews(reopened, 'one');
      const receipt = views.status(id);
      assert.equal(receipt.status, status);
      assert.equal(reopened.submitTask('one', key, { brief: key }, policy).created, false);
      assert.equal(reopened.read('one', id).status, 'not_found');
      for (const offset of [undefined, 0]) {
        assert.deepEqual(taskViews(reopened, 'foreign').result(id, offset), { status: 'not_found' });
        const visibleResult = views.result(id, offset);
        if (!visible) assert.deepEqual(visibleResult, receipt);
        else {
          assert.ok('answer' in visibleResult, key);
          assert.equal(visibleResult.answer, offset === 0 ? text.slice(0, 4096) : text);
          assert.equal(visibleResult.complete, false);
          assert.equal(visibleResult.stop, stop);
        }
      }
      if (status === 'unknown')
        assert.equal(reopened.submitTask('one', 'other', { brief: key }, policy).view.status, 'busy');
    } finally {
      reopened.close();
    }
  }
});
