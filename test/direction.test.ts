import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import { z } from 'zod';
import { connect } from '../scripts/client.ts';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';
import { scopeOf } from '../src/service/identity.ts';
import type { EffectPort, ExecuteTask, TaskDirection } from '../src/worker.ts';

const choice = { model: 'synthetic', effort: 'low' } as const;
const text = 'Use the amended schedule.';
const question = { question_id: randomUUID(), text: 'Which schedule?' };
const receipt = z.object({
  status: z.string(),
  turn: z.number(),
  question: z.object({ question_id: z.uuid(), text: z.string(), expires_at: z.number() }).optional(),
  directions: z
    .array(z.object({ instruction_id: z.uuid(), order: z.number(), status: z.string() }))
    .optional(),
});
type Request = Record<string, unknown>;

async function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'task-directions-'));
  const path = join(root, 'db');
  const ledger = new Ledger(path);
  const observer = new DatabaseSync(path, { readOnly: true });
  const policy = {
    workspace: root,
    tools: ['ask' as const],
    duties: 'Compare.',
    rules: 'Synthetic only.',
    defaults: choice,
    permitted: [choice],
    supported: [choice],
  };
  const tokens = [randomUUID(), randomUUID(), randomUUID()];
  const clients = tokens.map((token, i) => ({
    client: i === 1 ? 'other' : 'caller',
    project: i === 2 ? 'other' : 'same',
    sha256: hash(token),
    task: { version: 1 as const, ...policy },
  }));
  const scope = scopeOf(clients[0]!);
  const launches: string[] = [];
  const inbox: TaskDirection[] = [];
  const cleanup = Promise.withResolvers<(() => void) | undefined>();
  let worker!: {
    signal: AbortSignal;
    effects: EffectPort;
    emit: (origin: string, kind: string, data: unknown) => void;
  };
  // Deliveries are controlled by the test, independently of the command inbox.
  const execute: ExecuteTask = async ({ job, thread, turn, launch }, signal, record, effects, bind) => {
    launches.push(job);
    let sequence = 0;
    const emit = (origin: string, kind: string, data: unknown) =>
      record('event', { job, thread, turn, launch, sequence: ++sequence, origin, kind, data });
    worker = { signal, effects: effects!, emit };
    bind!((d) => inbox.push(d));
    const afterAnswer = await cleanup.promise;
    const answer = 'Late success';
    emit('worker', 'message', { role: 'assistant', text: answer, stop: 'stop', hasToolCall: false });
    afterAnswer?.();
    record('worker_exit', { answer, stop: 'stop' });
    return { clean: true, answer, stop: 'stop' };
  };
  const dispatch = new Dispatch(ledger, async () => assert.fail(), 300000, 1500, {
    execute,
    policy: () => policy,
    questionMs: 60000,
  });
  const server = listener(dispatch, clients);
  const connections: Awaited<ReturnType<typeof connect>>[] = [];
  t.after(async () => {
    cleanup.resolve(undefined);
    await Promise.all(connections.map((c) => c.close()));
    await dispatch.stop();
    server.closeAllConnections();
    server.close();
    observer.close();
    ledger.close();
    rmSync(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  async function open(index = 0) {
    const c = await connect(url, tokens[index]!);
    connections.push(c);
    const direct = async (args: Request): Promise<string> => (await c.call('direct_task', args)).status;
    const status = async () => receipt.parse(await c.call('task_status', { job_id: job }));
    return { ...c, direct, status };
  }
  const url = 'http://127.0.0.1:' + address.port + '/task/v1/mcp';
  const a = await open(),
    b = await open();
  const start = { client_request_id: randomUUID(), brief: 'Check the schedule.' };
  const job = (await a.call('start_task', start)).job_id!;
  assert.deepEqual(launches, [job]);
  const { thread, turn, launch } = ledger.taskBinding(scope, job)!;
  const target = { job_id: job, expected_turn: turn };
  const id = { job, thread, turn, launch };
  const steer = { ...target, action: 'steer' as const, instruction_id: randomUUID(), text };
  const stop = { ...target, action: 'stop', instruction_id: randomUUID() };
  const answer = {
    ...target,
    action: 'answer',
    instruction_id: randomUUID(),
    question_id: question.question_id,
    text,
  };
  const ack = (d: TaskDirection, stage: 'queued' | 'observed') =>
    worker.emit(d.action === 'stop' ? 'worker' : 'pi', 'direction', { ...d, stage });
  const finish = async (afterAnswer?: () => void) => {
    cleanup.resolve(afterAnswer);
    await flush();
    assert.deepEqual(launches, [job]);
  };
  return {
    a,
    b,
    open,
    observer,
    policy,
    scope,
    root,
    worker,
    dispatch,
    id,
    steer,
    stop,
    answer,
    inbox,
    ack,
    finish,
  };
}

test('shared callers race at one question and only the exact instruction can be observed', async (t) => {
  const { a, b, open, worker, observer, id, steer, stop, answer, inbox, ack, finish } = await fixture(t);
  worker.emit('pi', 'question', question);
  const waiting = await b.status();
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.turn, id.turn);
  assert.equal(waiting.question?.question_id, question.question_id);
  assert.equal(waiting.question.text, question.text);
  const version = () => observer.prepare('PRAGMA data_version').get();
  const before = version();
  for (const caller of [await open(1), await open(2)]) {
    for (const command of [steer, answer, stop])
      assert.deepEqual(await caller.call('direct_task', command), { status: 'not_found' });
  }
  assert.deepEqual(version(), before);
  assert.deepEqual(await a.status(), waiting);
  assert.equal(worker.signal.aborted, false);
  assert.equal(await b.direct({ ...stop, expected_turn: 2 }), 'stale');
  assert.equal(
    await a.direct({ ...answer, instruction_id: randomUUID(), question_id: randomUUID() }),
    'stale',
  );
  assert.equal(inbox.length, 0);
  assert.deepEqual(await Promise.all([a.direct(steer), b.direct(steer)]), ['submitted', 'submitted']);
  const first = { ...id, action: 'steer' as const, instruction_id: steer.instruction_id, text };
  assert.deepEqual(inbox, [first]);
  ack(first, 'queued');
  for (const change of [
    { instruction_id: randomUUID() },
    { turn: 2 },
    { job: randomUUID() },
    { thread: randomUUID() },
    { launch: randomUUID() },
    { text: 'Wrong text' },
  ]) {
    ack({ ...first, ...change }, 'observed');
    assert.equal(await b.direct(steer), 'queued');
  }
  assert.equal(await b.direct({ ...steer, instruction_id: randomUUID() }), 'conflict');
  assert.equal(await b.direct({ ...steer, text: 'Change it.' }), 'conflict');
  assert.deepEqual(inbox, [first]);
  ack(first, 'observed');
  assert.equal(await a.direct(steer), 'observed');

  const other = { ...answer, instruction_id: randomUUID(), text: 'Use the original.' };
  const results = await Promise.all([a.direct(answer), b.direct(other)]);
  const [winner, loser] = results[0] === 'submitted' ? [answer, other] : [other, answer];
  assert.deepEqual(results.sort(), ['conflict', 'submitted']);
  const second = {
    ...id,
    action: 'answer' as const,
    instruction_id: winner.instruction_id,
    question_id: question.question_id,
    text: winner.text,
  };
  assert.deepEqual(inbox, [first, second]);
  assert.equal(await a.direct(loser), 'conflict');
  assert.equal(await b.direct({ ...winner, instruction_id: randomUUID() }), 'conflict');
  ack(second, 'queued');
  ack({ ...second, question_id: randomUUID() }, 'observed');
  assert.equal(await a.direct(winner), 'queued');
  ack(second, 'observed');
  assert.equal(await b.direct(winner), 'observed');
  assert.deepEqual(inbox, [first, second]);
  const accepted = [first, second].map(({ instruction_id }, i) => ({
    instruction_id,
    status: 'observed',
    order: i + 1,
  }));
  assert.deepEqual((await a.status()).directions, accepted);
  const page = await b.call('read_thread', { thread_id: id.thread, kind: 'direction' });
  const entries = z
    .object({
      events: z.array(z.object({ data: z.object({ instruction_id: z.uuid(), stage: z.string() }) })),
    })
    .parse(page).events;
  assert.deepEqual(
    entries.map((e) => e.data),
    [first, second].flatMap(({ instruction_id }) =>
      ['submitted', 'queued', 'observed'].map((stage) => ({ instruction_id, stage })),
    ),
  );
  await finish();
  assert.equal((await b.status()).status, 'completed');
  assert.equal(await a.direct({ ...stop, instruction_id: randomUUID() }), 'too_late');
  assert.equal(await b.direct(winner), 'observed');
});

test('a live effect can still report a receipt until interruption leaves the grant unresolved', async (t) => {
  const { a, b, worker, id, stop, observer, root, finish } = await fixture(t);
  const tool = { operation: 'first', name: 'mutate' };
  worker.emit('pi', 'tool_call', { ...tool, args: {} });
  worker.emit('tool', 'operation', { ...tool, effect: 'grant_requested' });
  assert.ok(worker.effects.grant({ ...id, ...tool }));
  const target = { predecessor: id.job, expected_turn: id.turn };
  async function check(status: string, reason: string) {
    const view = await a.call('read_thread', { thread_id: id.thread });
    assert.equal((await b.status()).status, status);
    assert.ok('continuation' in view);
    assert.deepEqual(view.continuation, { ...target, available: false, reason });
    assert.deepEqual(
      await b.call('follow_up_task', {
        ...target,
        client_request_id: randomUUID(),
        brief: 'Reconsider.',
        queue: true,
      }),
      { status: 'refused', reason },
    );
  }
  await check('running', 'predecessor_incomplete');
  worker.emit('pi', 'question', question);
  await check('waiting', 'predecessor_incomplete');
  assert.equal(await a.direct(stop), 'submitted');
  await check('draining', 'predecessor_incomplete');
  await finish();
  await check('unknown', 'reconcile_locally');
  assert.equal(
    (await a.call('start_task', { client_request_id: randomUUID(), brief: 'Compete.' })).status,
    'busy',
  );
  assert.equal(observer.prepare('SELECT count(*) AS n FROM task_jobs').get()!.n, 1);
  assert.deepEqual(
    observer
      .prepare('SELECT status FROM task_effects')
      .all()
      .map((row) => row.status),
    ['unknown'],
  );
  // Independently vary the job and effect records after the worker has exited.
  // Neither a live-looking job with an unknown effect nor a stranded grant is safe.
  const db = new DatabaseSync(join(root, 'db'));
  try {
    db.prepare("UPDATE jobs SET status='running' WHERE id=?").run(id.job);
    await check('running', 'reconcile_locally');
    db.prepare("UPDATE jobs SET status='completed', held=0 WHERE id=?").run(id.job);
    db.prepare("UPDATE task_effects SET status='in_flight' WHERE job=?").run(id.job);
    await check('completed', 'reconcile_locally');
    assert.equal(observer.prepare('SELECT count(*) AS n FROM task_jobs').get()!.n, 1);
  } finally {
    db.close();
  }
});

test('stop while steering is queued retains admitted effects and suppresses late success', async (t) => {
  const { a, b, worker, id, steer, stop, inbox, ack, finish } = await fixture(t);
  const first = { operation: 'first', name: 'mutate' };
  const second = { operation: 'second', name: 'mutate' };
  for (const tool of [first, second]) {
    worker.emit('pi', 'tool_call', { ...tool, args: {} });
    worker.emit('tool', 'operation', { ...tool, effect: 'grant_requested' });
    assert.ok(worker.effects.grant({ ...id, ...tool }));
  }
  worker.emit('pi', 'question', question);
  assert.equal((await a.status()).status, 'waiting');
  assert.ok(worker.effects.receipt({ ...id, ...first }, 'failed'));
  assert.equal(await a.direct(steer), 'submitted');
  ack(inbox[0]!, 'queued');
  assert.equal(await b.direct(steer), 'queued');
  assert.equal(await b.direct(stop), 'submitted');
  assert.equal(worker.signal.aborted, true);
  assert.equal((await a.status()).status, 'draining');
  assert.equal(
    (await a.call('start_task', { client_request_id: randomUUID(), brief: 'Compete.' })).status,
    'busy',
  );
  assert.deepEqual(
    inbox.map((d) => d.instruction_id),
    [steer.instruction_id, stop.instruction_id],
  );
  assert.equal(await a.direct(stop), 'submitted');
  assert.ok(worker.effects.receipt({ ...id, ...second }, 'applied'));
  // Receipt of stop can race the final assistant event without hiding its text.
  await finish(() => ack(inbox[1]!, 'observed'));
  const result = await b.call('task_result', { job_id: id.job });
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(
    z
      .object({
        answer: z.string(),
        complete: z.boolean(),
        effects: z.array(z.object({ status: z.string() })),
      })
      .parse(result),
    { answer: 'Late success', complete: false, effects: [{ status: 'failed' }, { status: 'applied' }] },
  );
  assert.equal(await a.direct(steer), 'undelivered');
  assert.equal(await b.direct(stop), 'observed');
  assert.equal(inbox.length, 2);
});

test('a concurrent stop closes the question regardless of which command reached it first', async (t) => {
  const { a, b, worker, answer, stop, inbox, ack, finish } = await fixture(t);
  worker.emit('pi', 'question', question);
  const [response, withdrawal] = await Promise.all([a.direct(answer), b.direct(stop)]);
  assert.equal(withdrawal, 'submitted');
  assert.ok(response === 'submitted' || response === 'too_late');
  const accepted = response === 'submitted' ? [answer, stop] : [stop];
  assert.deepEqual(
    inbox.map((d) => d.instruction_id),
    accepted.map((d) => d.instruction_id),
  );
  assert.equal(worker.signal.aborted, true);
  const draining = await b.status();
  assert.equal(draining.status, 'draining');
  assert.equal(draining.question, undefined);
  assert.deepEqual(
    draining.directions?.map((d) => d.instruction_id),
    accepted.map((d) => d.instruction_id),
  );
  assert.equal(await a.direct({ ...stop, instruction_id: randomUUID() }), 'too_late');
  ack(inbox.at(-1)!, 'observed');
  await finish();
  assert.equal((await b.status()).status, 'cancelled');
  assert.equal(await b.direct(answer), response === 'submitted' ? 'undelivered' : 'too_late');
  assert.equal(inbox.length, accepted.length);
});

for (const edge of [-1, 0, 1]) {
  test('the question deadline is checked on arrival at offset ' + edge, async (t) => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const { a, b, open, worker, answer, dispatch, inbox, ack, finish } = await fixture(t);
    worker.emit('pi', 'question', question);
    const waiting = await a.status();
    assert.equal(waiting.question!.expires_at, now + 60000);
    now = waiting.question!.expires_at + edge;
    if (edge === 0) {
      assert.equal(await (await open(1)).direct(answer), 'not_found');
      assert.equal(worker.signal.aborted, false);
    }
    if (edge > 0) dispatch.tick(now);
    if (edge < 0) {
      assert.equal(await b.direct(answer), 'submitted');
      ack(inbox[0]!, 'observed');
      now++;
      dispatch.tick(now);
      assert.equal(worker.signal.aborted, false);
      assert.equal(await a.direct(answer), 'observed');
    } else {
      assert.deepEqual(await Promise.all([a.direct(answer), b.direct(answer)]), ['expired', 'expired']);
      assert.equal(inbox.length, 0);
      assert.equal(worker.signal.aborted, true);
    }
    await finish();
    assert.equal((await b.status()).status, edge < 0 ? 'completed' : 'failed');
  });
}

test('a restart keeps the accepted order and the withheld delivery without sending either steer again', async (t) => {
  const { a, b, ack, steer, observer, policy, root, scope, id, inbox, finish } = await fixture(t);
  const after = { ...steer, instruction_id: randomUUID(), after: steer.instruction_id };
  assert.equal(await a.direct(steer), 'submitted');
  ack(inbox[0]!, 'queued');
  assert.equal(await b.direct(after), 'conflict');
  ack(inbox[0]!, 'observed');
  // A rejected instruction cannot become eligible just because time passed.
  assert.equal(await a.direct(after), 'conflict');
  const next = { ...after, instruction_id: randomUUID() };
  assert.equal(await a.direct(next), 'submitted');
  assert.equal(await b.direct({ ...next, after: randomUUID() }), 'conflict');
  assert.equal(inbox.length, 2);
  ack(inbox[1]!, 'queued');
  // Same wording and turn, but the repeated observation belongs to the earlier steer.
  ack(inbox[0]!, 'observed');
  assert.equal(await b.direct(next), 'queued');

  const file = join(root, 'interrupted.sqlite');
  observer.prepare('VACUUM INTO ?').run(file);
  const copy = new Ledger(file);
  let restarts = 0;
  const restarted = new Dispatch(copy, async () => assert.fail(), 300000, 1500, {
    policy: () => policy,
    execute: async () => {
      restarts++;
      return { clean: true };
    },
  });
  try {
    restarted.recover(new Set([scope]), new Set([scope]));
    const before = copy.taskHistory(scope, id.job);
    assert.equal(copy.readTask(scope, id.job).status, 'unknown');
    for (const [request, status] of [
      [steer, 'observed'],
      [after, 'conflict'],
      [next, 'undelivered'],
    ] as const)
      assert.equal(restarted.directTask(scope, request).status, status);
    assert.deepEqual(copy.taskHistory(scope, id.job), before);
    assert.equal(copy.taskHistory(scope, id.job).filter((e) => e.kind === 'direction').length, 5);
    await flush();
    assert.equal(restarts, 0);
  } finally {
    await restarted.stop();
    copy.close();
  }
  await finish();
  assert.equal(await a.direct(next), 'undelivered');
});

test('a failed direction commit leaves the question open and the worker untouched', async (t) => {
  const { a, b, worker, answer, root, inbox, ack, finish } = await fixture(t);
  worker.emit('pi', 'question', question);
  const before = await a.status();
  const fault = new DatabaseSync(join(root, 'db'));
  try {
    fault.exec(`CREATE TABLE fault(parent TEXT REFERENCES jobs(id) DEFERRABLE INITIALLY DEFERRED);
      CREATE TRIGGER reject_instruction AFTER INSERT ON task_directions
      BEGIN INSERT INTO fault VALUES ('missing'); END;`);
    assert.equal(await a.direct(answer), 'unavailable');
    assert.deepEqual(await b.status(), before);
    assert.deepEqual(inbox, []);
    fault.exec('DROP TRIGGER reject_instruction');
    assert.equal(await b.direct(answer), 'submitted');
    assert.equal(inbox.length, 1);
    ack(inbox[0]!, 'observed');
    assert.equal(await a.direct(answer), 'observed');
    assert.equal((await b.status()).directions?.[0]?.order, 1);
    await finish();
  } finally {
    fault.close();
  }
});
