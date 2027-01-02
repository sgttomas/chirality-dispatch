import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { z } from 'zod';
import type { ProjectPolicy } from '../src/brief/index.ts';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';
import { threadViews } from '../src/threads/read.ts';
import type { ExecuteTask } from '../src/worker.ts';
import { proofTools } from './legacy.ts';

const pair = { model: 'first', effort: 'low' } as const;
const policy: ProjectPolicy = {
  workspace: '/synthetic',
  duties: 'Return the comparison.',
  rules: 'Read only.',
  tools: [],
  defaults: pair,
  permitted: [pair],
  supported: [pair],
};
const taskRoute = '/task/v1/mcp';
const taskTools = [
  'cancel_task',
  'direct_task',
  'examine_task',
  'find_tasks',
  'follow_up_task',
  'read_thread',
  'start_task',
  'task_result',
  'task_status',
  'task_usage',
  'wait_task',
];

async function fixture(t: TestContext, execute: ExecuteTask) {
  const root = mkdtempSync(join(tmpdir(), 'task-service-'));
  const path = join(root, 'dispatch.sqlite');
  const ledger = new Ledger(path);
  ledger.configure({ workers: 2, queue: 0 }, pair.model);
  const observer = new DatabaseSync(path, { readOnly: true });
  const snapshot = (id: string) => ({
    version: observer.prepare('PRAGMA data_version').get(),
    history: ledger.taskHistory(JSON.stringify(['caller', 'project']), id),
  });
  const tokens = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const clients = tokens.map((token, i) => ({
    client: i === 1 ? 'other' : 'caller',
    project: i === 2 ? 'other' : i === 3 ? 'legacy' : 'project',
    sha256: hash(token),
    task: i === 3 ? undefined : { version: 1 as const, ...policy },
  }));
  const launches: string[] = [];
  const dispatch = new Dispatch(
    ledger,
    async (_, signal, record) => {
      launches.push('proof');
      record('question');
      await once(signal, 'abort');
      return { clean: true };
    },
    300_000,
    1500,
    {
      execute: (...args) => {
        launches.push(args[0].job);
        return execute(...args);
      },
      policy: (scope) =>
        clients.some((c) => c.task && JSON.stringify([c.client, c.project]) === scope)
          ? policy
          : undefined,
    },
  );
  const server = listener(dispatch, clients);
  const connections: Client[] = [];
  t.after(async () => {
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
  const base = 'http://127.0.0.1:' + address.port;
  async function open(index: number, route = taskRoute) {
    const client = new Client({ name: 'task-test', version: '1' });
    connections.push(client);
    await client.connect(
      new StreamableHTTPClientTransport(new URL(base + route), {
        requestInit: { headers: { authorization: 'Bearer ' + tokens[index] }, redirect: 'error' },
      }),
    );
    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort();
    assert.deepEqual(tools, route === taskRoute ? taskTools : proofTools);
    const raw = (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args });
    const call = async (name: string, args: Record<string, unknown>) => {
      const result = await raw(name, args);
      assert.ok(!result.isError && result.structuredContent, name);
      assert.deepEqual(result.content, [
        { type: 'text', text: JSON.stringify(result.structuredContent) },
      ]);
      return z.looseObject({ status: z.string() }).parse(result.structuredContent);
    };
    return { call, raw, close: () => client.close() };
  }
  return { open, base, snapshot, launches, tokens };
}

test(
  'the connection and operation catalogue isolate every TASK and proof command',
  { timeout: 15000 },
  async (t) => {
    const { open, base, snapshot, launches, tokens } = await fixture(t, async (_, signal) => {
      await once(signal, 'abort');
      return { clean: true, stop: 'aborted' };
    });
    const client_request_id = randomUUID();
    const start = { client_request_id, brief: 'Read the timing condition.' };
    const proofStart = { client_request_id, packet: 'demo-01', mode: 'review' };
    const a = await open(0);
    const proof = await open(0, '/mcp');
    const task = await a.call('start_task', start);
    const exercise = await proof.call('submit_job', proofStart);
    assert.equal(task.status, 'accepted');
    assert.equal(exercise.status, 'accepted');
    assert.ok(typeof task.job_id === 'string' && exercise.job_id && task.job_id !== exercise.job_id);
    const taskId = { job_id: task.job_id };
    const proofId = { job_id: exercise.job_id };
    await a.close();
    const shared = await open(0);
    const running = await shared.call('start_task', start);
    assert.equal(running.status, 'running');
    assert.equal(running.thread_id, task.thread_id);
    assert.equal(running.job_id, task.job_id);
    assert.deepEqual(await shared.call('task_status', taskId), running);
    assert.equal((await shared.call('task_result', taskId)).job_id, task.job_id);
    assert.equal((await proof.call('submit_job', proofStart)).job_id, exercise.job_id);
    const before = snapshot(task.job_id);
    assert.deepEqual(await shared.call('task_status', { request: start }), running);
    assert.deepEqual(await shared.call('task_status', { request: { ...start, queue: false } }), {
      status: 'conflict',
    });
    assert.deepEqual(
      await shared.call('task_status', { request: { ...start, client_request_id: randomUUID() } }),
      { status: 'not_found' },
    );
    assert.equal((await shared.raw('task_status', { ...taskId, request: start })).isError, true);
    assert.equal((await shared.raw('task_status', {})).isError, true);
    for (const invalid of [
      {},
      { job_id: 'invalid' },
      { ...taskId, timeout_ms: -1 },
      { ...taskId, timeout_ms: 0.5 },
      { ...taskId, timeout_ms: 25001 },
      { ...taskId, until: 'answer' },
      { ...taskId, position: 1 },
    ])
      assert.equal((await shared.raw('wait_task', invalid)).isError, true);
    const taskCalls = (id: Record<string, unknown>) => ({
      task_status: id,
      task_usage: id,
      wait_task: id,
      task_result: id,
      examine_task: id,
      cancel_task: id,
      direct_task: { ...id, expected_turn: 1, instruction_id: randomUUID(), action: 'stop' },
      follow_up_task: {
        client_request_id: randomUUID(),
        predecessor: id.job_id,
        expected_turn: 1,
        brief: 'Reconsider.',
      },
      read_thread: { thread_id: id.job_id },
    });
    const proofCalls = (id: Record<string, unknown>) => ({
      get_job: id,
      cancel_job: id,
      steer_job: { ...id, focus: 'basis' },
      answer_job: { ...id, selection: 'all_records' },
      follow_up: { ...id, client_request_id: randomUUID(), action: 'recheck' },
    });
    for (const route of ['/mcp', taskRoute]) {
      const calls =
        route === taskRoute
          ? { start_task: start, find_tasks: {}, ...taskCalls(taskId) }
          : { submit_job: proofStart, ...proofCalls(proofId) };
      for (const token of [undefined, randomUUID(), ...(route === taskRoute ? [tokens[3]] : [])]) {
        for (const [name, args] of Object.entries(calls)) {
          const denied = await fetch(base + route, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              accept: 'application/json, text/event-stream',
              ...(token ? { authorization: 'Bearer ' + token } : {}),
            },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name, arguments: args },
            }),
          });
          assert.equal(denied.status, token === tokens[3] ? 403 : 401);
          assert.equal(await denied.text(), '');
        }
      }
    }
    for (const index of [0, 1, 2]) {
      const taskCaller = index === 0 ? shared : await open(index);
      const proofCaller = index === 0 ? proof : await open(index, '/mcp');
      if (index !== 0) {
        assert.deepEqual(await taskCaller.call('task_status', { request: start }), {
          status: 'not_found',
        });
        assert.deepEqual(await taskCaller.call('start_task', start), { status: 'busy' });
        assert.deepEqual(await proofCaller.call('submit_job', proofStart), { status: 'busy' });
      }
      for (const id of index === 0 ? [proofId] : [taskId, proofId])
        for (const [name, args] of Object.entries(taskCalls(id)))
          assert.deepEqual(await taskCaller.call(name, args), { status: 'not_found' });
      for (const id of index === 0 ? [taskId] : [taskId, proofId])
        for (const [name, args] of Object.entries(proofCalls(id)))
          assert.deepEqual(await proofCaller.call(name, args), { status: 'not_found' });
    }
    for (const [name, args] of Object.entries({
      start_task: { ...start, project: 'other', client: 'other' },
      follow_up_task: { ...taskCalls(taskId).follow_up_task, scope: 'foreign' },
      task_status: { ...taskId, scope: 'foreign' },
      task_usage: { ...taskId, scope: 'foreign' },
      wait_task: { ...taskId, scope: 'foreign' },
      examine_task: { ...taskId, scope: 'foreign' },
      direct_task: {
        ...taskId,
        expected_turn: 1,
        instruction_id: randomUUID(),
        action: 'answer',
        text: 'unbound',
      },
      cancel_task: { ...taskId, expected_turn: 2, instruction_id: randomUUID() },
      task_result: { ...taskId, offset: -1 },
      find_tasks: { scope: 'foreign' },
      read_thread: { thread_id: task.thread_id, sessionDir: 'elsewhere' },
    }))
      assert.equal((await shared.raw(name, args)).isError, true);
    const injected = { name: 'mutate', extension: 'fixture.ts', url: base };
    const follow = taskCalls(taskId).follow_up_task;
    assert.equal((await shared.raw('start_task', follow)).isError, true);
    for (const malformed of [
      start,
      { ...start, predecessor: task.job_id },
      { ...start, expected_turn: 1 },
      { ...follow, expected_turn: 0 },
      { ...follow, sessionDir: 'elsewhere' },
    ])
      assert.equal((await shared.raw('follow_up_task', malformed)).isError, true);
    for (const extra of [{ fixture: injected }, { tools: ['mutate'] }]) {
      assert.equal((await shared.raw('start_task', { ...start, ...extra })).isError, true);
    }
    await assert.rejects(
      shared.raw('follow_up', { ...taskId, expected_turn: 1, brief: 'Revise.' }),
      /not found/,
    );
    await assert.rejects(proof.raw('start_task', start), /not found/);
    await assert.rejects(proof.raw('examine_task', taskId), /not found/);
    await assert.rejects(proof.raw('task_usage', taskId), /not found/);
    await assert.rejects(proof.raw('find_tasks', {}), /not found/);
    await assert.rejects(proof.raw('direct_task', taskCalls(taskId).direct_task), /not found/);
    await assert.rejects(proof.raw('follow_up_task', follow), /not found/);
    await assert.rejects(proof.raw('read_thread', { thread_id: task.thread_id }), /not found/);
    assert.deepEqual(snapshot(task.job_id), before);
    assert.deepEqual(launches, [task.job_id, 'proof']);
    assert.equal((await shared.call('cancel_task', taskId)).status, 'draining');
    assert.equal((await shared.call('task_status', taskId)).status, 'cancelled');
    assert.equal((await proof.call('get_job', proofId)).status, 'waiting');
    assert.equal((await proof.call('steer_job', { ...proofId, focus: 'basis' })).focus, 'basis');
    assert.equal(
      (await proof.call('answer_job', { ...proofId, selection: 'all_records' })).status,
      'running',
    );
    assert.equal((await proof.call('cancel_job', proofId)).status, 'draining');
  },
);

test(
  'ordinary status stays small and the default result preserves generation state and exact text',
  { timeout: 15000 },
  async (t) => {
    const answer = 'X' + '🌎'.repeat(9000) + '\nSame submission only.  \n';
    const { open, snapshot, launches } = await fixture(t, async (binding, _, record) => {
      const { job, turn, thread, launch, brief } = binding;
      const stop = brief.input.brief;
      for (const [i, text] of [stop, answer].entries()) {
        record('event', {
          job,
          turn,
          thread,
          launch,
          sequence: i + 1,
          kind: 'message',
          origin: 'worker',
          data: i === 0 ? { role: 'user', text } : { role: 'assistant', text, stop },
        });
      }
      return { clean: true, answer, stop, failure: stop === 'aborted' ? 'worker_error' : undefined };
    });
    const who = await open(0);
    const again = await open(0);
    const other = await open(1);
    for (const stop of ['stop', 'length', 'aborted']) {
      const receipt = await who.call('start_task', { client_request_id: randomUUID(), brief: stop });
      assert.ok(typeof receipt.job_id === 'string');
      const id = { job_id: receipt.job_id };
      const before = snapshot(id.job_id);
      assert.deepEqual(
        before.history.filter((event) => event.kind === 'message').map((event) => event.data),
        [
          { role: 'user', text: stop },
          { role: 'assistant', text: answer, stop },
        ],
      );
      const status = await again.call('task_status', id);
      assert.equal(status.status, stop === 'stop' ? 'completed' : 'failed');
      assert.equal(status.turn, 1);
      if (stop === 'length') assert.equal(status.reason, 'incomplete');
      assert.equal('answer' in status, false);
      assert.ok(JSON.stringify(status).length < 1024);
      for (const caller of [who, again]) {
        const result = await caller.call('task_result', id);
        assert.equal(result.status, status.status);
        assert.equal(result.origin, 'worker');
        assert.equal(result.stop, stop);
        assert.equal(result.complete, stop === 'stop');
        assert.equal(result.answer, answer);
      }
      assert.deepEqual(await other.call('task_result', id), { status: 'not_found' });
      for (const offset of [2, answer.length + 1]) {
        assert.deepEqual(await again.call('task_result', { ...id, offset }), {
          status: 'invalid_position',
        });
        assert.deepEqual(await other.call('task_result', { ...id, offset }), { status: 'not_found' });
      }
      let assembled = '';
      do {
        const page = await again.call('task_result', { ...id, offset: assembled.length });
        // Old bridges compare even the last page to a saved pre-direction prefix.
        assert.equal(Object.hasOwn(page, 'turn'), false);
        assert.equal(page.offset, assembled.length);
        assert.equal(page.total, answer.length);
        assert.ok(typeof page.answer === 'string' && page.answer.length && page.answer.isWellFormed());
        assembled += page.answer;
        if (page.next === null) break;
        assert.equal(page.next, assembled.length);
        assert.ok(assembled.length < answer.length);
      } while (true);
      assert.equal(assembled, answer);
      assert.deepEqual(snapshot(id.job_id), before);
    }
    assert.equal(launches.length, 3);
  },
);

function legacyJournal(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    DROP TRIGGER task_transition;
    DROP TRIGGER task_activity_append;
    DROP TABLE task_activity;
    UPDATE task_jobs SET result=json_remove(result,'$.ending');
  `);
  return db;
}

test('older TASKs reopen with scoped search, selective history and their saved answer', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'task-index-'));
  const path = join(dir, 'db');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = new Ledger(path);
  const brief = 'Read \u0000 the quoted 100%_basis 🧭.';
  const id = old.submitTask('one', randomUUID(), { brief }, policy).view.job_id!;
  const { thread, job, launch, turn } = old.taskBinding('one', id)!;
  const entry = {
    thread,
    job,
    launch,
    turn,
    sequence: 1,
    kind: 'message' as const,
    origin: 'worker' as const,
    data: { role: 'assistant', text: 'The entire answer.', stop: 'stop' },
  };
  assert.ok(old.start(id));
  assert.ok(old.appendTask('one', entry));
  old.finish(id, { clean: true, answer: entry.data.text, stop: 'stop' });
  const expected = old.taskResult('one', id);
  old.close();

  // Recreate the earlier format, including its unmarked assistant event.
  legacyJournal(path).close();

  const current = new Ledger(path);
  try {
    const views = threadViews(current, 'one');
    for (const match of ['', '100%_basis', '\u0000 the', '🧭']) {
      const result = views.find({ brief: match });
      assert.ok('tasks' in result);
      assert.deepEqual(
        result.tasks.map((t) => t.brief),
        [brief],
      );
    }
    const page = views.read({ thread_id: thread });
    assert.ok('events' in page);
    assert.deepEqual(page.events, [entry]);
    assert.equal(page.history, 'present');
    assert.deepEqual(
      current.submitTask(
        'one',
        randomUUID(),
        { brief: 'Correct it.' },
        policy,
        {
          predecessor: id,
          expected_turn: turn,
        },
        () => assert.fail('An unbound session must never be opened'),
      ),
      {
        created: false,
        view: { status: 'refused', reason: 'session_unverified' },
      },
    );
    assert.deepEqual(current.taskResult('one', id), expected);
    assert.deepEqual(threadViews(current, 'other').find({}), { status: 'ok', tasks: [], next: null });
  } finally {
    current.close();
  }
});

for (const removal of ['terminal event', 'all events']) {
  test('migration preserves only corroborated legacy returns after losing ' + removal, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'task-migrate-'));
    const path = join(dir, 'db');
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const source = new Ledger(path);
    const cases = [
      'complete',
      'length',
      'unmarked',
      'stale',
      'stop mismatch',
      'mixed',
      'missing',
      'unverified',
      'wrong launch',
    ];
    const rows = cases.map((kind) => {
      const job = source.submitTask('one', randomUUID(), { brief: kind }, policy).view.job_id!;
      const { thread, launch, turn } = source.taskBinding('one', job)!;
      const id = { thread, launch, turn, job };
      const answer = 'Final qualification 🧭 ' + kind;
      const stop = kind === 'length' ? 'length' : 'stop';
      const data = { role: 'assistant', text: answer, stop };
      // The earlier text also matches the saved result. Only the ending can corroborate it.
      assert.ok(source.start(job));
      assert.ok(
        source.appendTask('one', { ...id, sequence: 1, kind: 'message', origin: 'worker', data }),
      );
      assert.ok(
        source.appendTask('one', {
          ...id,
          sequence: 2,
          kind: 'tool_result',
          origin: 'tool',
          data: { operation: 'read_1', name: 'read', result: 'Source.', isError: false },
        }),
      );
      assert.ok(
        source.appendTask('one', {
          ...id,
          sequence: 3,
          kind: 'message',
          origin: 'worker',
          data: kind === 'unmarked' ? data : { ...data, hasToolCall: false },
        }),
      );
      source.finish(job, { answer, stop, clean: true });
      const saved = { answer, stop, complete: stop === 'stop', origin: 'worker' };
      assert.deepEqual(source.taskResult('one', job), saved);
      const trusted = ['complete', 'unmarked', 'length'].includes(kind);
      return { kind, job, thread, saved, trusted };
    });
    source.close();
    const db = legacyJournal(path);
    for (const { kind, job } of rows) {
      if (kind === 'stale')
        db.prepare(
          "UPDATE task_events SET entry=json_set(entry,'$.data.text','newer') WHERE job=? AND sequence=3",
        ).run(job);
      if (kind === 'stop mismatch')
        db.prepare(
          "UPDATE task_events SET entry=json_set(entry,'$.data.stop','length') WHERE job=? AND sequence=3",
        ).run(job);
      if (kind === 'wrong launch')
        db.prepare(
          "UPDATE task_events SET entry=json_set(entry,'$.launch',?) WHERE job=? AND sequence=3",
        ).run(randomUUID(), job);
      if (kind === 'mixed')
        db.prepare(
          "UPDATE task_events SET entry=json_set(entry,'$.data.hasToolCall',json('true')) WHERE job=? AND sequence=3",
        ).run(job);
      if (kind === 'missing') db.prepare('DELETE FROM task_events WHERE job=? AND sequence=3').run(job);
      if (kind === 'unverified') db.prepare('DELETE FROM task_events WHERE job=?').run(job);
    }

    let current = new Ledger(path);
    try {
      for (const { job, thread, saved, trusted } of rows) {
        if (trusted) {
          const page = threadViews(current, 'one').read({ thread_id: thread });
          assert.ok('history' in page && page.history === 'present');
          assert.deepEqual(current.taskResult('one', job), saved);
        }
      }
      db.prepare('DELETE FROM task_events WHERE sequence>=?').run(removal === 'terminal event' ? 3 : 1);
      for (let pass = 0; pass <= 2; pass++) {
        if (pass) {
          current.close();
          current = new Ledger(path);
        }
        for (const { kind, job, thread, saved, trusted } of rows) {
          if (trusted) {
            const page = threadViews(current, 'one').read({ thread_id: thread });
            assert.ok('history' in page && page.history === 'missing');
          }
          assert.deepEqual(current.taskResult('one', job), trusted ? saved : undefined, kind);
          assert.equal(current.taskResult('foreign', job), undefined);
        }
      }
    } finally {
      current.close();
      db.close();
    }
  });
}

test('migration keeps a later aborted worker exit only with corroborating evidence', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'task-abort-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [stage, stop, state] of [
    ['cancel', 'stop', 'cancelled'],
    ['unmarked', 'length', 'cancelled'],
    ['deadline', 'length', 'failed'],
    ['failed', 'error', 'failed'],
    ['cleaning', 'stop', 'unknown'],
    ['draining', 'length', 'unknown'],
    ['missing exit', 'stop', 'cancelled'],
    ['wrong exit', 'stop', 'cancelled'],
    ['claimed complete', 'stop', 'cancelled'],
  ] as const) {
    const path = join(dir, stage);
    const source = new Ledger(path);
    const job = source.submitTask('one', randomUUID(), { brief: stage }, policy).view.job_id!;
    const { thread, launch, turn } = source.taskBinding('one', job)!;
    const answer = 'Partial return: ' + stage;
    assert.ok(source.start(job));
    assert.ok(
      source.appendTask('one', {
        job,
        thread,
        launch,
        turn,
        sequence: 1,
        origin: 'worker',
        kind: 'message',
        data: {
          role: 'assistant',
          text: answer,
          stop,
          ...(stage === 'unmarked' ? {} : { hasToolCall: false }),
        },
      }),
    );
    if (stage !== 'cleaning' && stage !== 'failed')
      source.cancelTask('one', job, stage === 'deadline' ? 'deadline' : 'cancel_requested');
    const outcome = { answer, stop: 'aborted', clean: true, failure: 'worker_error' as const };
    source.taskExited('one', job, outcome);
    if (stage !== 'cleaning' && stage !== 'draining') source.finish(job, outcome);
    source.close();
    const db = legacyJournal(path);
    if (stage === 'missing exit') db.exec("DELETE FROM events WHERE kind='worker_exit'");
    if (stage === 'wrong exit')
      db.exec("UPDATE events SET detail=json_set(detail,'$.stop','length') WHERE kind='worker_exit'");
    if (stage === 'claimed complete')
      db.exec("UPDATE task_jobs SET result=json_set(result,'$.complete',json('true'))");
    const valid = !['missing exit', 'wrong exit', 'claimed complete'].includes(stage);
    const expected = { answer, stop: 'aborted', complete: false, origin: 'worker' };
    let upgraded = new Ledger(path);
    try {
      upgraded.recover();
      assert.equal(upgraded.readTask('one', job).status, state);
      assert.deepEqual(upgraded.taskResult('one', job), valid ? expected : { ...expected, stop }, stage);
      db.exec('DELETE FROM task_events');
      upgraded.close();
      upgraded = new Ledger(path);
      assert.equal(upgraded.readTask('one', job).status, state);
      assert.deepEqual(upgraded.taskResult('one', job), valid ? expected : undefined, stage);
    } finally {
      upgraded.close();
      db.close();
    }
  }
});

test('migration binds explicit worker answers only to matching returns and identities', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'task-answer-'));
  const path = join(dir, 'db');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = new Ledger(path);
  const answer = '🧭'.repeat(4200) + '\u0000Final qualification.';
  const invalid: Record<string, object> = {
    job: { job: randomUUID() },
    thread: { thread: randomUUID() },
    launch: { launch: randomUUID() },
    turn: { turn: 2 },
    sequence: { sequence: 1 },
    origin: { origin: 'caller' },
    text: { data: { text: 'Different answer' } },
    mixed: { data: { hasToolCall: true } },
  };
  const stops = ['stop', 'length', 'aborted', 'error'];
  const cases = [...stops, ...Object.keys(invalid), 'saved origin', 'bad stop', 'bad completeness'];
  const rows = cases.map((kind) => {
    const trusted = stops.includes(kind);
    const stop = trusted ? kind : 'stop';
    const job = old.submitTask('one', randomUUID(), { brief: kind }, policy).view.job_id!;
    const { thread, launch, turn } = old.taskBinding('one', job)!;
    const identity = { job, thread, launch, turn };
    assert.ok(old.start(job));
    assert.ok(
      old.appendTask('one', {
        ...identity,
        sequence: 1,
        origin: 'worker',
        kind: 'message',
        data: { text: answer },
      }),
    );
    assert.ok(
      old.appendTask('one', {
        ...identity,
        sequence: 2,
        origin: 'worker',
        kind: 'answer',
        data: { text: answer },
      }),
    );
    old.finish(job, { answer, stop, clean: true });
    const saved = { answer, stop, origin: 'worker', complete: stop === 'stop' };
    assert.deepEqual(old.taskResult('one', job), saved);
    return { kind, job, thread, saved, trusted };
  });
  old.close();
  const db = legacyJournal(path);
  const changeEvent = db.prepare(
    'UPDATE task_events SET entry=json_patch(entry,?) WHERE job=? AND sequence=2',
  );
  const changeResult = db.prepare('UPDATE task_jobs SET result=json_patch(result,?) WHERE job=?');
  for (const { kind, job } of rows) {
    if (invalid[kind]) changeEvent.run(JSON.stringify(invalid[kind]), job);
    if (kind === 'saved origin') changeResult.run('{"origin":"caller"}', job);
    if (kind === 'bad stop') changeResult.run('{"stop":"toolUse","complete":false}', job);
    if (kind === 'bad completeness') changeResult.run('{"stop":"length","complete":true}', job);
  }
  const binding = db.prepare(
    "SELECT json_extract(result,'$.ending') AS ending FROM task_jobs WHERE job=?",
  );
  for (const remove of [3, 2, 1]) {
    db.prepare('DELETE FROM task_events WHERE sequence>=?').run(remove);
    const current = new Ledger(path);
    try {
      for (const { kind, job, thread, saved, trusted } of rows) {
        const result = current.taskResult('one', job);
        assert.equal(!!result, trusted, kind);
        assert.equal(binding.get(job)!.ending, trusted ? 2 : null, kind);
        if (trusted) {
          assert.deepEqual(result, saved);
          const page = threadViews(current, 'one').read({ thread_id: thread });
          assert.ok('history' in page && page.history === (remove === 3 ? 'present' : 'missing'));
        }
        assert.equal(current.taskResult('foreign', job), undefined);
      }
    } finally {
      current.close();
    }
  }
  db.close();
});

test('usage during an open request is pending and read-only across reconnect', async (t) => {
  const sent = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const { open, snapshot, launches } = await fixture(t, async (task, signal, record) => {
    const { thread, launch, turn, job } = task;
    const identity = { thread, launch, turn, job, origin: 'provider' };
    const fields = { model: pair.model, invocation: 1, attempt: 1 };
    record('event', { ...identity, sequence: 1, kind: 'attempt', data: { phase: 'start', attempt: 1 } });
    record('event', {
      ...identity,
      sequence: 2,
      kind: 'measurement',
      data: { ...fields, phase: 'request', started_ms: 500 },
    });
    sent.resolve();
    await Promise.race([finish.promise, once(signal, 'abort')]);
    record('event', {
      ...identity,
      sequence: 3,
      kind: 'measurement',
      data: {
        ...fields,
        phase: 'result',
        status: 200,
        requestId: randomUUID(),
        total_input: 22,
        cached_input: 0,
        fresh_input: 22,
        output: 3,
        first_token_ms: 10,
      },
    });
    record('event', {
      ...identity,
      origin: 'worker',
      sequence: 4,
      kind: 'message',
      data: { role: 'assistant', text: 'Done', stop: 'stop', hasToolCall: false },
    });
    return { clean: true, answer: 'Done', stop: 'stop' };
  });
  const caller = await open(0);
  const { job_id } = await caller.call('start_task', {
    client_request_id: randomUUID(),
    brief: 'Read.',
  });
  assert.ok(typeof job_id === 'string');
  await sent.promise;
  const before = snapshot(job_id);
  const live = await caller.call('task_usage', { job_id });
  assert.partialDeepStrictEqual(live, {
    job_status: 'running',
    partial: true,
    attempts: [{ pending: true, gap: null, started_ms: 500, first_token_ms: null, output: null }],
  });
  assert.deepEqual(live.gaps, []);
  await caller.close();
  const again = await open(0);
  assert.deepEqual(await again.call('task_usage', { job_id }), live);
  assert.deepEqual(snapshot(job_id), before);
  finish.resolve();
  assert.equal((await again.call('wait_task', { job_id })).status, 'completed');
  assert.partialDeepStrictEqual(await again.call('task_usage', { job_id }), {
    partial: false,
    attempts: [{ gap: null, first_token_ms: 10, output: 3 }],
  });
  assert.deepEqual(launches, [job_id]);
});
