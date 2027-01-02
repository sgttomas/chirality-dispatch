import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import type { TaskEntry } from '../src/journal/tasks.ts';
import { Ledger } from '../src/ledger.ts';
import { taskUsage } from '../src/threads/usage.ts';

const scope = 'project';
const pair = { model: 'synthetic', effort: 'low' } as const;
const policy = {
  workspace: '/synthetic',
  rules: 'No writes.',
  duties: 'Compare.',
  tools: [],
  defaults: pair,
  permitted: [pair],
  supported: [pair],
};
const fields = { model: pair.model, invocation: 1, attempt: 1 };
const request = { ...fields, phase: 'request', started_ms: 25 };
const result = {
  ...fields,
  phase: 'result',
  status: 200,
  requestId: randomUUID(),
  total_input: 200,
  cached_input: 150,
  fresh_input: 50,
  output: 17,
  first_token_ms: 0,
};

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'usage-reader-'));
  const file = join(root, 'ledger');
  const ledger = new Ledger(file, { workers: 1, queue: 1 });
  const db = new DatabaseSync(file);
  t.after(() => {
    db.close();
    ledger.close();
    rmSync(root, { recursive: true, force: true });
  });
  const id = ledger.submitTask(scope, randomUUID(), { brief: 'Compare.' }, policy).view.job_id!;
  assert.equal(ledger.start(id), true);
  const { thread, job, turn, launch } = ledger.taskBinding(scope, id)!;
  let sequence = 0;
  function append(
    data: unknown,
    kind: TaskEntry['kind'] = 'measurement',
    origin: TaskEntry['origin'] = 'provider',
  ) {
    assert.ok(
      ledger.appendTask(scope, { thread, job, turn, launch, sequence: ++sequence, origin, kind, data }),
    );
  }
  function finish() {
    const answer = 'Original answer';
    append({ role: 'assistant', text: answer, stop: 'stop', hasToolCall: false }, 'message', 'worker');
    ledger.finish(id, { clean: true, answer, stop: 'stop' });
    assert.equal(ledger.readTask(scope, id).status, 'completed');
  }
  function read(target = id) {
    const view = taskUsage(ledger, scope, target);
    assert.ok(view.status === 'ok');
    return view;
  }
  return { db, ledger, id, append, finish, read };
}

test('admission and worker clocks stay independent across missing, inverted and zero intervals', (t) => {
  t.mock.method(Date, 'now', () => 9000);
  const { ledger, db, id, append, read } = fixture(t);
  append(request);
  append(result);
  assert.equal(read().queue_ms, 0);
  const waiting = ledger.submitTask(scope, randomUUID(), { brief: 'Wait.', queue: true }, policy).view;
  assert.equal(waiting.status, 'queued');
  assert.equal(read(waiting.job_id).queue_ms, null);
  assert.equal(ledger.cancelTask(scope, waiting.job_id!).status, 'cancelled');
  assert.partialDeepStrictEqual(read(waiting.job_id), { queue_ms: null, attempts: [] });
  for (const [admitted, expected] of [
    [9750, 750],
    [8999, null],
    [null, null],
  ] as const) {
    db.prepare('UPDATE tickets SET admitted=? WHERE job=?').run(admitted, id);
    const detail = read();
    assert.equal(detail.queue_ms, expected);
    assert.equal(detail.attempts[0]!.first_token_ms, 0);
    assert.equal(detail.attempts[0]!.started_ms, 25);
  }
});

test('old payload hooks never masquerade as physical requests or provider usage', (t) => {
  const { ledger, db, id, append, finish, read } = fixture(t);
  append({ phase: 'start', attempt: 1 }, 'attempt');
  append({ phase: 'response', attempt: 1, requestId: result.requestId }, 'attempt');
  append({ phase: 'start', attempt: 2 }, 'attempt');
  finish();
  const answer = ledger.taskResult(scope, id);
  const version = db.prepare('PRAGMA data_version').get();
  const view = read();
  assert.equal(view.partial, true);
  assert.deepEqual(
    view.attempts.map((a) => [a.sequence, a.invocation, a.attempt, a.gap]),
    [
      [1, 1, null, 'missing_request'],
      [3, 2, null, 'missing_request'],
    ],
  );
  for (const row of view.attempts) {
    assert.partialDeepStrictEqual(row, {
      total_input: null,
      cached_input: null,
      fresh_input: null,
      output: null,
      first_token_ms: null,
      request_id: null,
    });
  }
  assert.deepEqual(ledger.taskResult(scope, id), answer);
  assert.deepEqual(db.prepare('PRAGMA data_version').get(), version);
  db.prepare('DELETE FROM task_events WHERE job=?').run(id);
  assert.partialDeepStrictEqual(read(), {
    history: 'missing',
    partial: true,
    attempts: [],
    gaps: [{ sequence: null, gap: 'missing_history' }],
  });
});

test('explicit boundary gaps retain their ordinals and an interrupted send stays incomplete', (t) => {
  const { append, read, finish } = fixture(t);
  append({ ...fields, attempt: undefined, phase: 'gap', gap: 'missing_request' });
  append({ ...request, invocation: 2 });
  append({ ...fields, invocation: 2, phase: 'gap', gap: 'missing_result' });
  append({ ...request, invocation: 3, attempt: 2 });
  finish();
  const view = read();
  assert.deepEqual(
    view.attempts.map((a) => [a.sequence, a.result_sequence, a.invocation, a.attempt, a.gap]),
    [
      [1, null, 1, null, 'missing_request'],
      [2, 3, 2, 1, 'missing_result'],
      [4, null, 3, 2, 'missing_result'],
    ],
  );
  assert.ok(view.attempts.every((a) => a.first_token_ms === null && a.output === null && !a.pending));
});

test('a missing request or invalid binding cannot donate a result to another observation', (t) => {
  const { ledger, db, id, append, finish, read } = fixture(t);
  append(request);
  append(result);
  append({ ...request, attempt: 2 });
  append({ ...result, attempt: 2, requestId: randomUUID() });
  finish();
  const original = read();
  assert.equal(original.partial, false);
  const row = ledger.taskHistory(scope, id)[1]!;
  const replace = db.prepare('UPDATE task_events SET entry=? WHERE job=? AND sequence=2');
  for (const change of [
    { job: randomUUID() },
    { thread: randomUUID() },
    { launch: randomUUID() },
    { turn: 2 },
    { origin: 'worker' },
    { sequence: 3 },
    { data: { ...result, model: 'other' } },
    { data: { ...result, invocation: 2 } },
    { data: { ...result, fresh_input: 51 } },
  ]) {
    replace.run(JSON.stringify({ ...row, ...change }), id);
    const damaged = read();
    assert.equal(damaged.partial, true);
    assert.equal(damaged.attempts[0]!.total_input, null);
    assert.equal(damaged.attempts[0]!.first_token_ms, null);
    assert.deepEqual(damaged.attempts[1], original.attempts[1]);
    assert.ok(!JSON.stringify(damaged).includes(result.requestId));
  }
  replace.run(JSON.stringify(row), id);
  db.prepare('DELETE FROM task_events WHERE job=? AND sequence=1').run(id);
  const missing = read();
  assert.equal(missing.history, 'missing');
  assert.partialDeepStrictEqual(missing.attempts[0], {
    gap: 'missing_request',
    first_token_ms: null,
    total_input: null,
  });
  assert.deepEqual(missing.attempts[1], original.attempts[1]);
});

test('conflicting receipt IDs and duplicate events cannot silently replace an attempt', (t) => {
  const { append, finish, read } = fixture(t);
  append(request);
  append({ phase: 'response', attempt: 1, requestId: randomUUID() }, 'attempt');
  append(result);
  append({ ...request, attempt: 2 });
  append({ ...result, attempt: 2, requestId: randomUUID() });
  append({ ...result, attempt: 2, requestId: randomUUID() });
  const third = randomUUID();
  append({ ...request, attempt: 3 });
  append({ phase: 'response', attempt: 1, requestId: third.toUpperCase() }, 'attempt');
  append({ ...result, attempt: 3, requestId: third });
  finish();
  const detail = read();
  assert.equal(detail.partial, true);
  assert.deepEqual(
    detail.attempts.map((a) => [a.attempt, a.request_id, a.total_input, a.first_token_ms, a.gap]),
    [
      [1, null, null, null, 'inconsistent'],
      [2, null, null, null, 'inconsistent'],
      [3, third, 200, 0, null],
    ],
  );
});

test('missing ordinals are explicit without inserting guesses into the attempt inventory', (t) => {
  const { append, finish, read } = fixture(t);
  append({ ...request, attempt: 3 });
  append({ ...result, attempt: 3 });
  finish();
  const view = read();
  assert.equal(view.attempts.length, 1);
  assert.equal(view.attempts[0]!.attempt, 3);
  assert.deepEqual(view.gaps, [
    { sequence: 1, gap: 'missing_attempt', from_attempt: 1, through_attempt: 2 },
  ]);
});
