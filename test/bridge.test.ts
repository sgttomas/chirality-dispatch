import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';
import type { ProjectPolicy } from '../src/brief/index.ts';
import { connection, pending } from '../scripts/connection/pending.ts';
import { connect } from '../scripts/client.ts';

const bridge = fileURLToPath(new URL('../scripts/connection/task.ts', import.meta.url));
const token = randomUUID();
const other = randomUUID();

function directory(t: TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'dispatch-bridge-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  for (const [name, value] of [
    ['local', token],
    ['other', other],
  ] as const)
    writeFileSync(join(path, name), value, { mode: 0o600 });
  return path;
}

async function serve(t: TestContext, server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return 'http://127.0.0.1:' + address.port + '/task/v1/mcp';
}

async function stdio(t: TestContext, url: string, path: string, file = 'local') {
  const client = new Client({ name: 'caller', version: '1' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [bridge, url, join(path, file), path],
    }),
  );
  t.after(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError && result.structuredContent);
    assert.deepEqual(result.content, [{ type: 'text', text: JSON.stringify(result.structuredContent) }]);
    for (const forbidden of [token, other, 'PRIVATE_ERROR', 'client_request_id'])
      assert.equal(JSON.stringify(result).includes(forbidden), false);
    return result.structuredContent as Record<string, unknown>;
  };
  return { client, call };
}

test('registration requires a private credential and pending directory on the authorized route', (t) => {
  const path = directory(t);
  const file = join(path, 'local');
  const url = 'https://example.invalid/task/v1/mcp';
  assert.ok(connection(url, file, path));
  for (const endpoint of [
    'http://example.invalid/task/v1/mcp',
    'http://127.1:8080/task/v1/mcp',
    'https://example.invalid/mcp',
    'https://user@example.invalid/task/v1/mcp',
    url + '?key=private',
  ])
    assert.throws(() => connection(endpoint, file, path));
  chmodSync(file, 0o644);
  assert.throws(() => connection(url, file, path));
  chmodSync(file, 0o600);
  chmodSync(path, 0o755);
  assert.throws(() => connection(url, file, path));
});

test('follow-ups have separate durable attempts and keep older assignment files readable', (t) => {
  const path = directory(t);
  const reopen = () => connection('https://example.invalid/task/v1/mcp', join(path, 'local'), path);
  const entry = { brief: 'Check again.', predecessor: randomUUID(), expected_turn: 1 };
  const original = reopen().begin({ brief: entry.brief });
  const one = reopen().begin(entry);
  const two = reopen().begin(entry);
  const materials = [{ path: 'A.txt', revision: '02' }];
  const material = reopen().begin({ brief: entry.brief, materials });
  const correction = reopen().begin({ ...entry, materials });
  assert.equal(readdirSync(path).filter((name) => name.endsWith('.followup')).length, 2);
  assert.notEqual(one.client_request_id, two.client_request_id);
  for (const request of [original, one, two, material, correction])
    assert.deepEqual(reopen().attempts(request.attempt_id), [request]);
  assert.equal(reopen().attempts().length, 5);
  const legacy = readdirSync(path).filter((name) => name.endsWith('.attempt'));
  assert.equal(legacy.length, 1);
  assert.deepEqual(JSON.parse(readFileSync(join(path, legacy[0]!), 'utf8')), original);
});

test(
  'two interrupted reads and a lost final reply retain exact repeated Unicode pages across restarts',
  { timeout: 30_000 },
  async (t) => {
    const path = directory(t);
    const job_id = randomUUID(),
      thread_id = randomUUID();
    const unit = 'A🧭㊙e\u0301'.repeat(800);
    const parts = [unit, unit, 'Qualified only if ', 'both refer to the same release.'];
    const answer = parts.join('');
    const offsets = parts.map((_, i) => parts.slice(0, i).join('').length);
    const requests: number[] = [];
    let turn: number | undefined;
    let loss = 2,
      denied = false,
      malformed = false,
      error = false;
    const url = await serve(
      t,
      createServer(async (req, res) => {
        if (req.method !== 'POST') return res.writeHead(405).end();
        assert.equal(req.headers.authorization, 'Bearer ' + token);
        let body = '';
        for await (const chunk of req) body += chunk;
        const { id, method, params } = JSON.parse(body);
        if (id === undefined) return res.writeHead(202).end();
        const send = (result: unknown) =>
          res
            .writeHead(200, { 'content-type': 'application/json' })
            .end(JSON.stringify({ jsonrpc: '2.0', id, result }));
        if (method === 'initialize')
          return send({
            protocolVersion: params.protocolVersion,
            capabilities: { tools: {} },
            serverInfo: { name: 'pages', version: '1' },
          });
        assert.equal(method, 'tools/call');
        assert.equal(params.name, 'task_result');
        assert.equal(params.arguments.job_id, job_id);
        const offset = params.arguments.offset;
        requests.push(offset);
        const index = offsets.indexOf(offset);
        assert.ok(index >= 0);
        if (index === loss) {
          loss++;
          return res.destroy();
        }
        if (error) return res.writeHead(500).end('PRIVATE_ERROR ' + token);
        const structuredContent = denied
          ? { status: 'not_found' }
          : {
              status: 'completed',
              job_id,
              thread_id,
              turn,
              answer: parts[index],
              total: answer.length,
              complete: true,
              stop: 'stop',
              offset: malformed ? offset - 1 : offset,
              next: offsets[index + 1] ?? null,
            };
        return send({
          structuredContent,
          content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
        });
      }),
    );
    for (const index of [2, 3]) {
      const { client, call } = await stdio(t, url, path);
      assert.deepEqual(await call('task_result', { job_id }), { status: 'unavailable' });
      assert.equal(requests.at(-1), offsets[index]);
      await client.close();
    }
    const original = await stdio(t, url, path);
    assert.equal((await original.call('task_result', { job_id })).answer, answer);
    await original.client.close();
    // Earlier bridges saved prefixes without a turn. Reopen on the newer service.
    turn = 1;
    const { call } = await stdio(t, url, path);
    const full = await call('task_result', { job_id });
    assert.equal(full.answer, answer);
    assert.equal(full.complete, true);
    assert.equal(full.turn, 1);
    assert.deepEqual(requests, [...offsets.slice(0, 3), offsets[2], offsets[3], offsets[3], offsets[3]]);
    const page = await call('task_result', { job_id, offset: 0 });
    assert.equal(page.answer, unit);
    assert.equal(page.next, offsets[1]);
    turn = 2;
    assert.deepEqual(await call('task_result', { job_id }), { status: 'unavailable' });
    turn = 1;
    malformed = true;
    assert.deepEqual(await call('task_result', { job_id }), { status: 'unavailable' });
    denied = true;
    assert.deepEqual(await call('task_result', { job_id }), { status: 'not_found' });
    error = true;
    assert.deepEqual(await call('task_result', { job_id }), { status: 'unavailable' });
  },
);

test(
  'concurrent identical briefs have separate recoverable attempts after lost replies and changed defaults',
  { timeout: 30_000 },
  async (t) => {
    const path = directory(t);
    const single = directory(t);
    const input = { brief: 'Compare timing in A and B at revision 1.', queue: true };
    const original = { model: 'local-choice', effort: 'low' as const };
    const replacement = { model: 'another-choice', effort: 'high' as const };
    const choices = [original, replacement];
    const policy: ProjectPolicy = {
      workspace: join(path, 'workspace'),
      tools: ['read'],
      duties: 'Return evidence.',
      rules: 'No edits.',
      defaults: original,
      permitted: choices,
      supported: choices,
    };
    const ledger = new Ledger(':memory:', { workers: 2, queue: 4 });
    const launches: string[] = [];
    const long = '🧭'.repeat(4096) + 'Only if both refer to the same release.';
    const positions: number[] = [];
    const paused = Promise.withResolvers<() => void>();
    let delayedJob: unknown;
    const dispatch = new Dispatch(
      ledger,
      async () => assert.fail('Unexpected proof work'),
      300_000,
      1500,
      {
        execute: async ({ job }) => {
          launches.push(job);
          return {
            answer: launches.length === 3 ? long : 'The same release must be intended.',
            stop: 'stop',
            clean: true,
          };
        },
        policy: () => policy,
      },
    );
    t.after(async () => {
      await dispatch.stop();
      ledger.close();
    });
    const service = await serve(
      t,
      listener(
        dispatch,
        [token, other].map((value, index) => ({
          client: 'caller',
          project: index ? 'another' : 'demo',
          sha256: hash(value),
          task: { ...policy, version: 1 as const },
        })),
      ),
    );
    const starts: string[] = [];
    const receipts = new Map<string, { job_id: string; thread_id: string }>();
    let messages = 0;
    let pendingRoot = path;
    const url = await serve(
      t,
      createServer(async (req, res) => {
        messages++;
        if (req.method !== 'POST') return res.writeHead(405).end();
        let body = '';
        for await (const chunk of req) body += chunk;
        const { params } = JSON.parse(body);
        const key = params?.name === 'start_task' ? params.arguments.client_request_id : undefined;
        if (key) {
          const files = readdirSync(pendingRoot).filter((name) => name.endsWith('.attempt'));
          const attempts = files.map((name) => {
            const raw = readFileSync(join(pendingRoot, name), 'utf8');
            assert.equal(raw.includes(token), false);
            return JSON.parse(raw);
          });
          const entry = attempts.find((a) => a.client_request_id === key);
          assert.equal(entry.status, 'pending');
          assert.deepEqual(entry.input, input);
          starts.push(key);
        }
        const response = await fetch(service, {
          method: 'POST',
          body,
          headers: {
            authorization: req.headers.authorization!,
            accept: 'application/json, text/event-stream',
            'content-type': 'application/json',
            'mcp-protocol-version': String(req.headers['mcp-protocol-version'] ?? '2025-11-25'),
          },
        });
        const data = await response.text();
        if (key && starts.length <= 2) {
          const receipt = JSON.parse(data).result.structuredContent;
          assert.equal(receipt.model, original.model);
          assert.equal(receipt.effort, original.effort);
          receipts.set(key, receipt);
          return res.destroy();
        }
        if (params?.name === 'task_result' && params.arguments.job_id === delayedJob) {
          positions.push(params.arguments.offset);
          if (positions.length === 2) {
            paused.resolve(() => res.destroy());
            return;
          }
        }
        res.writeHead(response.status, { 'content-type': 'application/json' }).end(data);
      }),
    );
    const writers = await Promise.all([stdio(t, url, path), stdio(t, url, path)]);
    const errors = await Promise.all(writers.map(({ call }) => call('start_task', input)));
    assert.deepEqual(
      errors.map((e) => e.status),
      ['unavailable', 'unavailable'],
    );
    assert.equal(new Set(errors.map((e) => e.attempt_id)).size, 2);
    assert.equal(receipts.size, 2);
    assert.equal(new Set(launches).size, 2);
    await Promise.all(writers.map((w) => w.client.close()));
    policy.defaults = replacement;
    const { call, client } = await stdio(t, url, path);
    assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), [
      'cancel_task',
      'direct_task',
      'examine_task',
      'find_tasks',
      'follow_up_task',
      'read_thread',
      'recover_task',
      'start_task',
      'task_result',
      'task_status',
      'task_usage',
      'wait_task',
    ]);
    const before = messages;
    const decision = await call('recover_task');
    assert.equal(decision.status, 'ambiguous');
    const attempts = decision.attempts as {
      attempt_id: string;
      time: string;
      brief: string;
      status: string;
    }[];
    assert.equal(attempts.length, 2);
    assert.equal(messages, before);
    const store = connection(url, join(path, 'local'), path);
    const foreign = await stdio(t, url, path, 'other');
    for (const { attempt_id, time, brief, status } of attempts) {
      assert.ok(errors.some((e) => e.attempt_id === attempt_id));
      assert.ok(Number.isFinite(Date.parse(time)));
      assert.equal(brief, input.brief);
      assert.equal(status, 'pending');
      assert.deepEqual(await foreign.call('recover_task', { attempt_id }), { status: 'not_found' });
      const key = store.attempts(attempt_id)[0]!.client_request_id;
      const entered = receipts.get(key)!;
      for (const expected of [
        { ...input, model: original.model },
        { ...input, effort: original.effort },
        { ...input, queue: false },
        { brief: input.brief },
        { ...input, brief: 'Changed brief' },
      ])
        assert.deepEqual(await call('recover_task', { attempt_id, expected }), { status: 'conflict' });
      const result = await call('recover_task', { attempt_id, expected: input });
      assert.equal(starts.at(-1), key);
      assert.equal(result.job_id, entered.job_id);
      assert.equal(result.thread_id, entered.thread_id);
      assert.equal(result.model, original.model);
      assert.equal(result.effort, original.effort);
      const job = { job_id: entered.job_id };
      assert.equal((await call('task_status', job)).status, 'completed');
      assert.equal((await call('task_result', job)).answer, 'The same release must be intended.');
      for (const operation of ['task_status', 'task_usage', 'wait_task', 'task_result', 'cancel_task'])
        assert.deepEqual(await foreign.call(operation, job), { status: 'not_found' });
    }
    assert.equal(starts.length, 4);
    assert.equal(launches.length, 2);
    pendingRoot = single;
    const sender = await stdio(t, url, single);
    const fresh = await sender.call('start_task', input);
    assert.equal(fresh.model, replacement.model);
    assert.equal(fresh.effort, replacement.effort);
    assert.equal(new Set(starts).size, 3);
    assert.equal(new Set(launches).size, 3);
    delayedJob = fresh.job_id;
    const [release] = await Promise.all([
      paused.promise,
      assert.rejects(
        sender.client.callTool(
          { name: 'task_result', arguments: { job_id: fresh.job_id } },
          { timeout: 2500 },
        ),
        /timed out|timeout/i,
      ),
    ]);
    release();
    await sender.client.close();
    const reader = await stdio(t, url, single);
    const found = await reader.call('recover_task');
    assert.equal(found.job_id, fresh.job_id);
    assert.equal(found.status, 'completed');
    const result = await reader.call('task_result', { job_id: found.job_id });
    assert.equal(result.answer, long);
    assert.equal(result.complete, true);
    assert.deepEqual(positions, [0, 4096, 4096, 8192]);
    assert.equal(starts.length, 5);
    assert.equal(launches.filter((id) => id === found.job_id).length, 1);
  },
);

test(
  'two bridges race for a successor and recover its lost receipt with the original choices',
  { timeout: 30_000 },
  async (t) => {
    const path = directory(t);
    const first = { model: 'original', effort: 'low' } as const;
    const changed = { model: 'replacement', effort: 'high' } as const;
    const policy: ProjectPolicy = {
      workspace: path,
      duties: 'Compare.',
      rules: 'No edits.',
      tools: [],
      defaults: first,
      permitted: [first, changed],
      supported: [first, changed],
    };
    const ledger = new Ledger(':memory:', { workers: 1, queue: 4 });
    const launches: { job: string; thread: string; turn: number; model: string; effort: string }[] = [];
    const original = '🧭'.repeat(4500) + 'First decision.';
    const dispatch = new Dispatch(ledger, async () => assert.fail(), 300_000, 1500, {
      policy: () => policy,
      inspect: (_scope, prior, snapshot) => (snapshot === prior.launch ? undefined : 'session_mismatch'),
      execute: async ({ job, thread, turn, launch, brief }, _, record) => {
        launches.push({ job, thread, turn, model: brief.model, effort: brief.effort });
        const answer = turn === 1 ? original : 'Revised decision.';
        record('event', {
          job,
          thread,
          turn,
          launch,
          sequence: 1,
          origin: 'worker',
          kind: 'message',
          data: { role: 'assistant', text: answer, stop: 'stop', hasToolCall: false },
        });
        return { clean: true, stop: 'stop', answer, snapshot: launch };
      },
    });
    t.after(async () => {
      await dispatch.stop();
      ledger.close();
    });
    const endpoint = await serve(
      t,
      listener(dispatch, [
        { client: 'caller', project: 'shared', sha256: hash(token), task: { ...policy, version: 1 } },
      ]),
    );
    const sdk = await connect(endpoint, token);
    t.after(() => sdk.close());
    const parent = await sdk.call('start_task', { client_request_id: randomUUID(), brief: 'Review.' });
    const predecessor = parent.job_id!;
    assert.equal((await sdk.call('task_status', { job_id: predecessor })).status, 'completed');
    const thread = launches[0]!.thread;
    const input = { predecessor, expected_turn: 1, brief: 'Reconsider.', queue: true };
    ledger.throttle(0);

    // Hold both submissions at the wire until both bridges have persisted their attempts.
    const ready = Promise.withResolvers<void>();
    const sends: string[] = [];
    const lookups: string[] = [];
    let winner: { key: string; job: string } | undefined;
    const url = await serve(
      t,
      createServer(async (req, res) => {
        if (req.method !== 'POST') return res.writeHead(405).end();
        let body = '';
        for await (const chunk of req) body += chunk;
        const { params } = JSON.parse(body);
        const key = params?.name === 'follow_up_task' ? params.arguments.client_request_id : undefined;
        if (key) {
          const entry = store.attempts().find((a) => a.client_request_id === key);
          assert.equal(entry?.status, 'pending');
          assert.deepEqual(entry.input, input);
          assert.deepEqual(params.arguments, { ...input, client_request_id: key });
          sends.push(key);
          if (sends.length === 2) ready.resolve();
          await ready.promise;
        }
        if (params?.name === 'task_status' && params.arguments.request) {
          const { client_request_id, ...saved } = params.arguments.request;
          assert.deepEqual(saved, input);
          lookups.push(client_request_id);
        }
        const response = await fetch(endpoint, {
          method: 'POST',
          body,
          headers: {
            authorization: req.headers.authorization!,
            accept: 'application/json, text/event-stream',
            'content-type': 'application/json',
            'mcp-protocol-version': String(req.headers['mcp-protocol-version'] ?? '2025-11-25'),
          },
        });
        const data = await response.text();
        if (key && !winner) {
          const result = JSON.parse(data).result.structuredContent;
          if (result.status === 'queued') {
            winner = { key, job: result.job_id };
            return res.destroy();
          }
        }
        res.writeHead(response.status, { 'content-type': 'application/json' }).end(data);
      }),
    );
    const store = connection(url, join(path, 'local'), path);
    const callers = await Promise.all([stdio(t, url, path), stdio(t, url, path)]);
    const replies = await Promise.all(callers.map((c) => c.call('follow_up_task', input)));
    assert.deepEqual(replies.map((r) => r.status).sort(), ['conflict', 'unavailable']);
    assert.equal(replies.find((r) => r.status === 'conflict')!.reason, 'stale_predecessor');
    assert.equal(new Set(sends).size, 2);
    assert.ok(winner);
    const { key, job } = winner;
    assert.notEqual(job, predecessor);
    assert.deepEqual(
      lookups,
      sends.filter((id) => id !== key),
    );
    await Promise.all(callers.map((c) => c.client.close()));
    policy.defaults = changed;
    const { call } = await stdio(t, url, path);
    const decision = await call('recover_task');
    assert.equal(decision.status, 'ambiguous');
    const attempts = decision.attempts as Record<string, unknown>[];
    assert.equal(attempts.length, 2);
    for (const a of attempts) {
      assert.equal(a.predecessor, predecessor);
      assert.equal(a.expected_turn, 1);
    }
    const attempt_id = attempts.find((a) => a.status === 'pending')!.attempt_id;
    assert.equal(attempt_id, replies.find((r) => r.status === 'unavailable')!.attempt_id);
    const request = { ...input, client_request_id: key };
    const standalone = { brief: input.brief, queue: input.queue };
    assert.deepEqual(await call('recover_task', { attempt_id, expected: standalone }), {
      status: 'conflict',
    });
    assert.deepEqual(await sdk.call('start_task', { ...standalone, client_request_id: key }), {
      status: 'conflict',
    });
    for (const change of [
      { predecessor: job },
      { expected_turn: 2 },
      { model: changed.model },
      { effort: changed.effort },
      { model: first.model },
      { queue: false },
    ]) {
      const expected = { ...input, ...change };
      assert.deepEqual(await call('recover_task', { attempt_id, expected }), { status: 'conflict' });
      assert.deepEqual(await sdk.call('follow_up_task', { ...request, ...change }), {
        status: 'conflict',
      });
    }
    assert.equal(sends.length, 2);
    const receipt = await call('recover_task', { attempt_id, expected: input });
    const queued = { ...first, status: 'queued', job_id: job, thread_id: thread, turn: 2, predecessor };
    assert.deepEqual(receipt, { ...queued, attempt_id });
    assert.deepEqual(await sdk.call('task_status', { request }), queued);
    assert.equal(sends.length, 3);
    assert.equal(sends.at(-1), key);
    assert.equal(launches.length, 1);
    ledger.throttle(1);
    dispatch.tick();
    const completed = await call('recover_task', { attempt_id });
    assert.deepEqual(completed, { ...receipt, status: 'completed' });
    // A fragment belongs to the selected job. Continuation still points at the newest turn.
    const earlier = await call('read_thread', { thread_id: thread, sequence: 1, assemble: true });
    assert.equal(earlier.job_id, predecessor);
    const entry = (earlier.events as { job: string; data: { text: string } }[])[0]!;
    assert.equal(entry.job, predecessor);
    assert.equal(entry.data.text, original);
    assert.deepEqual(earlier.continuation, { predecessor: job, expected_turn: 2, available: true });
    assert.equal(sends.length, 3);
    assert.deepEqual(launches, [
      { job: predecessor, thread, turn: 1, ...first },
      { job, thread, turn: 2, ...first },
    ]);
  },
);

async function single(url: string, path: string, name: string, args: object) {
  const client = spawn(process.execPath, ['scripts/connection/call.ts', url, join(path, 'local'), path]);
  let body = '';
  client.stdout.setEncoding('utf8').on('data', (chunk) => (body += chunk));
  client.stdin.end(JSON.stringify({ name, arguments: args }));
  const [code] = await once(client, 'close');
  assert.equal(code, 0);
  assert.ok(!body.includes(token));
  return JSON.parse(body);
}

for (const negative of ['busy', 'refused'])
  for (const delivery of ['confirmed', 'lost', 'lost twice', 'never accepted']) {
    test(
      'delayed ' + negative + ' across processes with recovery ' + delivery,
      { timeout: 30000 },
      async (t) => {
        const path = directory(t);
        const pair = { model: 'first', effort: 'low' } as const;
        const policy: ProjectPolicy = {
          workspace: path,
          duties: 'Check.',
          rules: 'Read only.',
          tools: [],
          defaults: pair,
          permitted: negative === 'refused' ? [] : [pair],
          supported: [pair],
        };
        const ledger = new Ledger(':memory:');
        if (negative === 'busy') ledger.throttle(0);
        const launches: string[] = [];
        const dispatch = new Dispatch(ledger, async () => assert.fail(), 300000, 1500, {
          policy: () => policy,
          execute: async ({ job }) => {
            launches.push(job);
            return { clean: true, answer: 'Qualified.', stop: 'stop' };
          },
        });
        t.after(async () => {
          await dispatch.stop();
          ledger.close();
        });
        const service = await serve(
          t,
          listener(dispatch, [
            { client: 'one', project: 'same', sha256: hash(token), task: { ...policy, version: 1 } },
          ]),
        );
        const delayed = Promise.withResolvers<string>();
        const release = Promise.withResolvers<void>();
        t.after(() => release.resolve());
        const keys: string[] = [];
        const lookups: string[] = [];
        let acceptedId: string | undefined;
        const url = await serve(
          t,
          createServer(async (req, res) => {
            if (req.method !== 'POST') return res.writeHead(405).end();
            let body = '';
            for await (const chunk of req) body += chunk;
            const params = JSON.parse(body).params;
            const response = await fetch(service, {
              method: 'POST',
              body,
              headers: {
                authorization: req.headers.authorization!,
                accept: 'application/json, text/event-stream',
                'content-type': 'application/json',
                'mcp-protocol-version': String(req.headers['mcp-protocol-version'] ?? '2025-11-25'),
              },
            });
            const result = await response.text();
            if (params?.name === 'task_status' && params.arguments.request) {
              lookups.push(params.arguments.request.client_request_id);
              if (delivery === 'lost twice' && lookups.length === 1) return res.destroy();
            }
            if (params?.name === 'start_task') {
              keys.push(params.arguments.client_request_id);
              if (keys.length === 1) {
                delayed.resolve(JSON.parse(result).result.structuredContent.status);
                await release.promise;
              } else if (keys.length === 2) {
                const receipt = JSON.parse(result).result.structuredContent;
                assert.equal(receipt.status, 'accepted');
                acceptedId = receipt.job_id;
                if (delivery.startsWith('lost')) return res.destroy();
              }
            }
            res.writeHead(response.status, { 'content-type': 'application/json' }).end(result);
          }),
        );
        const start = single(url, path, 'start_task', { brief: 'One job.' });
        assert.equal(await delayed.promise, negative);
        const store = connection(url, join(path, 'local'), path);
        const [attempt] = store.attempts();
        assert.equal(attempt!.status, 'pending');
        ledger.throttle(1);
        policy.permitted = [pair];
        const recovery = { attempt_id: attempt!.attempt_id };
        if (delivery !== 'never accepted') {
          const accepted = await single(url, path, 'recover_task', recovery);
          if (delivery.startsWith('lost')) {
            assert.equal(accepted.status, 'unavailable');
            assert.equal(store.attempts()[0]!.job_id, undefined);
          } else {
            assert.ok(accepted.job_id);
            assert.equal(store.attempts()[0]!.job_id, acceptedId);
          }
        }
        release.resolve();
        const late = await start;
        if (delivery === 'lost twice') {
          assert.equal(late.status, 'unavailable');
          assert.equal(store.attempts()[0]!.status, negative);
        }
        const recovered = await single(url, path, 'recover_task', recovery);
        assert.equal(late.attempt_id, attempt!.attempt_id);
        if (delivery === 'never accepted') {
          assert.equal(late.status, negative);
          assert.equal(recovered.status, negative);
          assert.deepEqual(keys, [attempt!.client_request_id]);
          assert.deepEqual(launches, []);
        } else {
          assert.ok(acceptedId);
          assert.equal(recovered.job_id, acceptedId);
          assert.equal(recovered.status, 'completed');
          assert.equal(store.attempts()[0]!.job_id, acceptedId);
          if (delivery !== 'lost twice') assert.equal(late.job_id, acceptedId);
          assert.deepEqual(keys, [attempt!.client_request_id, attempt!.client_request_id]);
          assert.deepEqual(launches, [acceptedId]);
        }
        const count = delivery === 'never accepted' || delivery === 'lost twice' ? 2 : 1;
        assert.deepEqual(lookups, Array(count).fill(attempt!.client_request_id));
        assert.deepEqual(connection(url, join(path, 'other'), path).attempts(), []);
      },
    );
  }

test('existing attempt files and concurrent refusal records preserve the original key and receipt', (t) => {
  const path = directory(t);
  const reopen = () => connection('https://example.invalid/task/v1/mcp', join(path, 'local'), path);
  const entry = pending({ brief: 'Saved assignment' });
  const job_id = randomUUID();
  const receipt = { ...entry, status: 'accepted', job_id };
  const original = entry.attempt_id + '.attempt';
  reopen().save(original, { ...entry, status: 'busy' });
  assert.equal(reopen().attempts()[0]!.status, 'busy');
  reopen().save(original, entry);
  reopen().record({ ...entry, status: 'refused', reason: 'unsupported' });
  assert.deepEqual(reopen().attempts(), [{ ...entry, status: 'refused', reason: 'unsupported' }]);
  reopen().record(receipt);
  for (const status of ['conflict', 'busy', 'refused']) {
    reopen().record({ ...entry, status });
    assert.deepEqual(reopen().attempts(), [receipt]);
    assert.deepEqual(reopen().read(original), receipt);
  }
});
