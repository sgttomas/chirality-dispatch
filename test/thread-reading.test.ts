import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import type { TaskEntry } from '../src/journal/tasks.ts';
import { Ledger } from '../src/ledger.ts';
import { scopeOf } from '../src/service/identity.ts';

const choice = { model: 'synthetic', effort: 'low' } as const;
function policyFor(workspace: string) {
  return {
    workspace,
    duties: 'Compare.',
    rules: 'No edits.',
    tools: ['read' as const],
    defaults: choice,
    supported: [choice],
    permitted: [choice],
  };
}
const brief = 'Compare release dates';
const source = 'Source 🧭e\u0301 '.repeat(2200) + 'End of evidence.';
const answer = 'A potential conflict.\nOnly for the same submission and release.\n';
const read = { name: 'read', operation: 'lookup' };
const stream: Pick<TaskEntry, 'kind' | 'origin' | 'data'>[] = [
  { kind: 'message', origin: 'caller', data: { role: 'user', text: brief } },
  { kind: 'tool_call', origin: 'pi', data: { ...read, args: { path: 'A.txt' } } },
  { kind: 'operation', origin: 'tool', data: { ...read, effect: 'read' } },
  { kind: 'tool_result', origin: 'tool', data: { ...read, result: source, isError: false } },
  { kind: 'compaction', origin: 'pi', data: { phase: 'end', reason: 'threshold' } },
  { kind: 'error', origin: 'pi', data: { reason: 'missing_material' } },
  {
    kind: 'message',
    origin: 'worker',
    data: { role: 'assistant', text: answer, stop: 'stop', hasToolCall: false },
  },
];

type Args = Record<string, unknown>;
type Call = (name: string, args: Args) => Promise<Args>;

// Assemble from the wire contract independently of the project bridge.
async function range(call: Call, args: Args) {
  const events: unknown[] = [];
  let cursor = args.cursor,
    text = '';
  for (let i = 0; i < 30; i++) {
    const page = await call('read_thread', { ...args, cursor });
    assert.equal(page.status, 'ok');
    assert.equal(page.thread_id, args.thread_id);
    assert.ok(Array.isArray(page.events));
    if (page.fragment) {
      assert.deepEqual(page.events, []);
      const part = page.fragment as { sequence: number; offset: number; total: number; text: string };
      assert.equal(part.sequence, 4);
      assert.equal(part.offset, text.length);
      assert.ok(part.text.length && part.text.isWellFormed());
      text += part.text;
      assert.ok(text.length <= part.total);
      if (text.length === part.total) {
        events.push(JSON.parse(text));
        text = '';
      }
    } else {
      assert.equal(text, '');
      events.push(...page.events);
    }
    if (page.next === null) {
      assert.equal(text, '');
      assert.ok(typeof page.position === 'string');
      return { events, position: page.position };
    }
    assert.ok(typeof page.next === 'string' && page.next !== cursor);
    cursor = page.next;
  }
  assert.fail('Thread pages did not terminate');
}

test(
  'independent scoped readers find active and past TASKs after a lost receipt and read exact ranges',
  { timeout: 15000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'task-readers-'));
    const path = join(root, 'dispatch.sqlite');
    const ledger = new Ledger(path, { workers: 2, queue: 1 });
    const db = new DatabaseSync(path);
    const policy = policyFor(root);
    const tokens = [randomUUID(), randomUUID(), randomUUID()];
    const clients = tokens.map((token, i) => ({
      client: i === 1 ? 'other' : 'caller',
      project: i === 2 ? 'other' : 'same',
      sha256: hash(token),
      task: { ...policy, version: 1 as const },
    }));
    const scope = scopeOf(clients[0]!);
    const launches: string[] = [];
    const dispatch = new Dispatch(ledger, async () => assert.fail(), 30000, 1500, {
      policy: () => policy,
      execute: async ({ job }, signal) => {
        launches.push(job);
        await once(signal, 'abort');
        return { clean: true };
      },
    });
    let expired = false;
    const server = listener(dispatch, clients, undefined, {
      stateDir: root,
      expired: (who, thread) => expired && who === scope && thread === past.thread,
    });
    const connections: Client[] = [];
    const release = Promise.withResolvers<void>();
    t.after(async () => {
      release.resolve();
      await Promise.all(connections.map((client) => client.close()));
      await dispatch.stop();
      server.closeAllConnections();
      server.close();
      db.close();
      ledger.close();
      rmSync(root, { recursive: true, force: true });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const endpoint = new URL('http://127.0.0.1:' + addr.port + '/task/v1/mcp');
    async function open(index: number) {
      const client = new Client({ name: 'reader', version: '1' });
      connections.push(client);
      await client.connect(
        new StreamableHTTPClientTransport(endpoint, {
          requestInit: { headers: { authorization: 'Bearer ' + tokens[index] }, redirect: 'error' },
          async fetch(url, init) {
            const res = await fetch(url, init);
            if (String(init?.body).includes('"start_task"')) await release.promise;
            return res;
          },
        }),
      );
      const call: Call = async (name, args) => {
        const result = await client.callTool({ name, arguments: args });
        assert.ok(!result.isError && result.structuredContent);
        assert.ok(!JSON.stringify(result).includes(root));
        return result.structuredContent as Args;
      };
      return { client, call };
    }

    const key = randomUUID();
    const proof = ledger.submit(scope, { packet: 'demo-01', mode: 'inline', client_request_id: key })
      .view.job_id!;
    assert.ok(ledger.start(proof));
    ledger.finish(proof, {
      clean: true,
      answer: '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}',
    });
    function seed(index: number, description = brief) {
      const who = scopeOf(clients[index]!);
      const job = ledger.submitTask(who, randomUUID(), { brief: description }, policy).view.job_id!;
      assert.ok(ledger.start(job));
      const { thread, turn, launch } = ledger.taskBinding(who, job)!;
      const events = stream.map((item, i) => ({ thread, job, turn, launch, sequence: i + 1, ...item }));
      events[0]!.data = { role: 'user', text: description };
      for (const event of events) assert.ok(ledger.appendTask(who, event));
      ledger.finish(job, { clean: true, answer, stop: 'stop' });
      return { job, thread, events };
    }
    const past = seed(0);
    const different = seed(0, 'Check exclusions');
    const foreign = [seed(1), seed(2)];
    const at = db.prepare('UPDATE task_activity SET at=? WHERE job=?');
    const cutoff = '2020-01-02T00:00:00.000Z';
    at.run(Date.parse(cutoff) - 1, past.job);
    at.run(Date.parse(cutoff), different.job);
    const { client, call: a } = await open(0);
    const { call: b } = await open(0);
    await assert.rejects(
      client.callTool(
        { name: 'start_task', arguments: { client_request_id: key, brief } },
        { timeout: 1000 },
      ),
      /timed out|timeout/i,
    );
    release.resolve();
    assert.equal(launches.length, 1);
    const active = launches[0]!;
    const version = () => db.prepare('PRAGMA data_version').get();
    const before = version();
    const ids = async (call: Call, args: Args) => {
      const found = await call('find_tasks', args);
      assert.equal(found.status, 'ok');
      assert.ok(Array.isArray(found.tasks) && found.next === null);
      assert.ok(!JSON.stringify(found).includes('End of evidence.'));
      return found.tasks.map((task) => task.job_id);
    };
    for (const reader of [a, b]) {
      assert.deepEqual(await ids(reader, {}), [active, different.job, past.job]);
      assert.deepEqual(await ids(reader, { brief: 'release' }), [active, past.job]);
      assert.deepEqual(await ids(reader, { status: 'completed' }), [different.job, past.job]);
      assert.deepEqual(await ids(reader, { since: cutoff }), [active, different.job]);
      assert.deepEqual(await ids(reader, { brief, status: 'running', since: cutoff }), [active]);
    }
    const search = await a('find_tasks', { limit: 1 });
    assert.ok(search.next);
    assert.deepEqual(await ids(b, { cursor: search.next }), [different.job, past.job]);
    const thread = { thread_id: past.thread };
    const one = await a('read_thread', { ...thread, limit: 1 });
    assert.deepEqual(one.events, past.events.slice(0, 1));
    assert.ok(one.next);
    const bad = { status: 'invalid_position' };
    assert.deepEqual(await b('find_tasks', { cursor: search.next, brief }), bad);
    assert.deepEqual(await b('read_thread', { ...thread, cursor: search.next }), bad);
    assert.deepEqual(await b('read_thread', { ...thread, cursor: one.next, kind: 'message' }), bad);
    assert.deepEqual(await b('read_thread', { thread_id: different.thread, cursor: one.next }), bad);
    const absent = { status: 'not_found' };
    for (const [i, other] of foreign.entries()) {
      const { call: denied } = await open(i + 1);
      assert.deepEqual(await ids(denied, { brief }), [other.job]);
      assert.deepEqual(await denied('find_tasks', { cursor: search.next }), bad);
      assert.deepEqual(await denied('read_thread', { ...thread, cursor: one.next }), absent);
      assert.deepEqual(await denied('read_thread', { thread_id: other.thread, cursor: one.next }), bad);
      assert.deepEqual(await a('read_thread', { thread_id: other.thread }), absent);
    }
    for (const thread_id of [proof, past.job, randomUUID()]) {
      assert.deepEqual(await a('read_thread', { thread_id, cursor: one.next }), absent);
    }
    const id = { job_id: past.job };
    assert.ok(JSON.stringify(await a('task_status', id)).length < 1024);
    const full = await range(a, { ...thread, limit: 2 });
    assert.deepEqual(full.events, past.events);
    assert.deepEqual((await range(b, { ...thread, cursor: one.next })).events, past.events.slice(1));
    assert.deepEqual((await range(a, { ...thread, cursor: full.position })).events, []);
    assert.deepEqual((await range(b, { ...thread, kind: 'message' })).events, [
      past.events[0],
      past.events.at(-1),
    ]);
    const tool = { ...thread, sequence: 4 };
    const fragment = await b('read_thread', tool);
    assert.ok(fragment.fragment && fragment.next);
    assert.deepEqual(await b('read_thread', { ...thread, sequence: 5, cursor: fragment.next }), bad);
    assert.deepEqual((await range(b, tool)).events, [past.events[3]]);
    assert.deepEqual(version(), before);

    const newer = seed(0);
    assert.deepEqual(await ids(a, { cursor: search.next }), [different.job, past.job]);
    assert.deepEqual(await ids(a, { status: 'completed' }), [newer.job, different.job, past.job]);
    const { thread: liveThread, turn, launch } = ledger.taskBinding(scope, active)!;
    const live = { thread_id: liveThread, kind: 'message' };
    const initial = await a('read_thread', live);
    assert.equal(initial.history, 'empty');
    assert.deepEqual(initial.events, []);
    const event = { job: active, thread: liveThread, turn, launch, sequence: 1, ...stream[0]! };
    assert.ok(ledger.appendTask(scope, event));
    assert.deepEqual((await range(b, { ...live, cursor: initial.position })).events, [event]);
    assert.deepEqual(await ids(a, {}), [active, newer.job, different.job, past.job]);
    expired = true;
    const unavailable = await b('read_thread', thread);
    assert.equal(unavailable.session, 'expired');
    assert.equal(unavailable.history, 'present');
    assert.equal((await b('task_result', id)).answer, answer);
    db.prepare('DELETE FROM task_events WHERE job=? AND sequence=4').run(past.job);
    assert.equal((await a('read_thread', thread)).history, 'missing');
    assert.equal((await b('task_result', id)).answer, answer);
    const previous = { job_id: different.job };
    const intact = await a('task_result', previous);
    assert.equal(intact.complete, true);
    assert.equal(intact.answer, answer);
    const remove = db.prepare('DELETE FROM task_events WHERE job=? AND sequence>=?');
    for (const start of [different.events.length, 1]) {
      remove.run(different.job, start);
      assert.equal((await a('read_thread', { thread_id: different.thread })).history, 'missing');
      assert.deepEqual(await b('task_result', previous), intact);
    }
    assert.deepEqual(launches, [active]);
  },
);

test('an interrupted turn cannot promote earlier text when the unsaved ending disappears', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'thread-ending-'));
  const path = join(root, 'trial.sqlite');
  let ledger = new Ledger(path);
  const db = new DatabaseSync(path);
  t.after(() => {
    db.close();
    ledger.close();
    rmSync(root, { recursive: true, force: true });
  });
  const job = ledger.submitTask('one', randomUUID(), { brief }, policyFor(root)).view.job_id!;
  assert.ok(ledger.start(job));
  const { thread, turn, launch } = ledger.taskBinding('one', job)!;
  for (const [i, text] of ['Earlier text', answer].entries())
    assert.ok(
      ledger.appendTask('one', {
        job,
        thread,
        turn,
        launch,
        sequence: i + 1,
        kind: 'message',
        origin: 'worker',
        data: { role: 'assistant', text, stop: 'stop', hasToolCall: false },
      }),
    );
  ledger.close();
  ledger = new Ledger(path);
  assert.deepEqual(ledger.recover(), []);
  assert.equal(ledger.readTask('one', job).status, 'unknown');
  assert.deepEqual(ledger.taskResult('one', job), {
    answer,
    complete: false,
    stop: 'stop',
    origin: 'worker',
  });
  db.prepare('DELETE FROM task_events WHERE job=? AND sequence=2').run(job);
  assert.equal(ledger.taskResult('one', job), undefined);
});
