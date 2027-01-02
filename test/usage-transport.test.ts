import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { measurements } from '../src/inference/measurements.ts';
import { Ledger } from '../src/ledger.ts';
import type { Observation } from '../src/pi/protocol.ts';
import { scopeOf } from '../src/service/identity.ts';
import type { ExecuteTask } from '../src/worker.ts';
import { certificate } from './certificate.ts';

const pair = { model: 'synthetic', effort: 'low' } as const;
const requestId = (turn: number, attempt: number) =>
  '00000000-0000-4000-8000-' + String(turn * 100 + attempt).padStart(12, '0');
const hit = {
  prompt_tokens: 200,
  prompt_tokens_details: { cached_tokens: 150, cache_write_tokens: 23 },
  completion_tokens: 17,
};

// Replay the same worker clock on both launches. A payload starts one invocation,
// even if the HTTP client needs several sends before a successful response.
const execute: ExecuteTask = async ({ thread, job, turn, launch }, _, record) => {
  let sequence = 0;
  const emit = (event: Observation) =>
    record('event', { thread, job, turn, launch, sequence: ++sequence, ...event });
  if (turn === 2) {
    emit({ origin: 'pi', kind: 'compaction', data: { phase: 'start', reason: 'manual' } });
    emit({ origin: 'pi', kind: 'compaction', data: { phase: 'end', reason: 'manual', aborted: false } });
  }
  const adapter = measurements(pair.model, (data) =>
    emit({ origin: 'provider', kind: 'measurement', data }),
  );
  let invocation = 0,
    attempt = 0;
  function begin() {
    adapter.begin(++invocation);
    emit({ origin: 'provider', kind: 'attempt', data: { phase: 'start', attempt: invocation } });
  }
  function send(at: number | null, status: number | null, identified = true) {
    const id = requestId(turn, ++attempt);
    adapter.request(at);
    if (status === null) return;
    const receipt = status === 200 && identified ? id : undefined;
    emit({
      origin: 'provider',
      kind: 'attempt',
      data: { phase: 'response', attempt: invocation, requestId: receipt },
    });
    adapter.response(status, identified ? id : undefined);
  }
  function stream(
    sent: number | null,
    token: number | null,
    reports: object[],
    condition?: 'interrupted' | 'no_id' | 'no_finish' | 'no_generation',
  ) {
    begin();
    if (invocation === 1) {
      send(100, null);
      send(140, 503);
    }
    send(sent, 200, condition !== 'no_id');
    const chunk = { id: 'chatcmpl-' + attempt, model: pair.model, private: 'raw marker' };
    const frame = (delta: object, at: number | null) =>
      adapter.frame({ ...chunk, choices: [{ index: 0, delta }] }, at, true);
    frame({ role: 'assistant', content: '' }, sent);
    const end = (sent ?? token!) + 75;
    if (condition !== 'no_generation') {
      frame({ content: 'generated text' }, token);
      frame({ content: 'later text' }, end);
    }
    if (condition !== 'no_finish')
      adapter.frame({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }, end, true);
    for (const usage of reports) adapter.frame({ ...chunk, choices: [], usage }, end, true);
    adapter.end(condition !== 'interrupted');
  }
  stream(200, 213.5, [hit]);
  stream(300, 321, [hit], 'interrupted');
  stream(400, 400, [{ prompt_tokens: 200, cached_tokens: 0, completion_tokens: 4 }]);
  stream(500, 509, [{ prompt_tokens: 200, completion_tokens: 17, total_tokens: 217 }]);
  stream(600, 610, [{ cached_tokens: 150, completion_tokens: 17, total_tokens: 217 }]);
  stream(700, 711, [{ prompt_tokens: 200, cached_tokens: 150, total_tokens: 217 }]);
  stream(null, 813, [hit]);
  stream(900, null, [hit]);
  stream(1000, 1015, []);
  stream(1100, 1116, [{ prompt_tokens: 100, cached_tokens: 150, completion_tokens: 17 }]);
  stream(1200, 1217, [{ prompt_tokens: 200 }, { cached_tokens: 50 }, { completion_tokens: 8 }]);
  stream(1300, 1318, [hit, { prompt_tokens: 201 }]);
  stream(1400, 1419, [hit], 'no_id');
  stream(1500, 1520, [hit], 'no_finish');
  stream(1600, null, [{ prompt_tokens: 0, cached_tokens: 0, completion_tokens: 0 }], 'no_generation');
  stream(1700, 1722, [{ ...hit, prompt_tokens: 200 + turn }]);
  const answer = 'Saved answer ' + turn;
  emit({
    origin: 'worker',
    kind: 'message',
    data: { role: 'assistant', text: answer, stop: 'stop', hasToolCall: false },
  });
  return { clean: true, stop: 'stop', answer, snapshot: launch };
};

// Independent of the adapter. Only the thread positions come from the journal.
function expected(turn: number, positions: number[]) {
  const rows = [
    // Invocation, sent, HTTP, total, cached, fresh, output, first token, gap.
    [1, 100, null, null, null, null, null, null, 'missing_headers'],
    [1, 140, 503, null, null, null, null, null, 'http_error'],
    [1, 200, 200, 200, 150, 50, 17, 13.5, null],
    [2, 300, 200, null, null, null, null, 21, 'interrupted'],
    [3, 400, 200, 200, 0, 200, 4, 0, null],
    [4, 500, 200, 200, null, null, 17, 9, 'incomplete'],
    [5, 600, 200, null, 150, null, 17, 10, 'incomplete'],
    [6, 700, 200, 200, 150, 50, null, 11, 'incomplete'],
    [7, null, 200, 200, 150, 50, 17, null, 'incomplete'],
    [8, 900, 200, 200, 150, 50, 17, null, 'incomplete'],
    [9, 1000, 200, null, null, null, null, 15, 'incomplete'],
    [10, 1100, 200, 100, null, null, 17, 16, 'incomplete'],
    [11, 1200, 200, 200, 50, 150, 8, 17, null],
    [12, 1300, 200, null, 150, null, 17, 18, 'incomplete'],
    [13, 1400, 200, null, null, null, null, null, 'unmatched'],
    [14, 1500, 200, null, null, null, null, 20, 'incomplete'],
    [15, 1600, 200, 0, 0, 0, 0, null, 'incomplete'],
    [16, 1700, 200, turn === 1 ? 201 : 202, 150, turn === 1 ? 51 : 52, 17, 22, null],
  ] as const;
  assert.equal(positions.length, rows.length * 2);
  return rows.map(
    (
      [
        invocation,
        started_ms,
        http_status,
        total_input,
        cached_input,
        fresh_input,
        output,
        first_token_ms,
        gap,
      ],
      i,
    ) => ({
      sequence: positions[2 * i],
      result_sequence: positions[2 * i + 1],
      invocation,
      attempt: i + 1,
      request_id: http_status === null || gap === 'unmatched' ? null : requestId(turn, i + 1),
      started_ms,
      http_status,
      total_input,
      cached_input,
      fresh_input,
      output,
      first_token_ms,
      gap,
    }),
  );
}

async function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'usage-transport-'));
  const tls = certificate(root);
  const trust = getCACertificates();
  setDefaultCACertificates([tls.cert]);
  const policy = {
    workspace: root,
    tools: [],
    rules: 'No edits.',
    duties: 'Compare.',
    defaults: pair,
    supported: [pair],
    permitted: [pair],
  };
  const path = join(root, 'journal');
  const ledger = new Ledger(path, { workers: 1, queue: 1 });
  const clock = { now: Date.now() };
  t.mock.method(Date, 'now', () => clock.now);
  const launches: string[] = [];
  const dispatch = new Dispatch(ledger, async () => assert.fail(), 30000, 0, {
    policy: () => policy,
    inspect: (_, prior, snapshot) => (prior.launch === snapshot ? undefined : 'session_mismatch'),
    execute: async (...args) => {
      launches.push(args[0].job);
      const outcome = await execute(...args);
      clock.now += 1800;
      return outcome;
    },
  });
  const tokens = [randomUUID(), randomUUID(), randomUUID()];
  const identities = tokens.map((token, i) => ({
    client: i === 1 ? 'other' : 'caller',
    project: i === 2 ? 'other' : 'shared',
    sha256: hash(token),
    task: { version: 1 as const, ...policy },
  }));
  const service = listener(dispatch, identities);
  const server = createServer(tls, (req, res) => service.emit('request', req, res));
  const clients = new Set<Client>();
  t.after(async () => {
    await Promise.all(Array.from(clients, (c) => c.close()));
    await dispatch.stop();
    ledger.close();
    server.closeAllConnections();
    server.close();
    setDefaultCACertificates(trust);
    rmSync(root, { recursive: true, force: true });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const endpoint = 'https://127.0.0.1:' + address.port + '/task/v1/mcp';
  async function open(mode: 'stdio' | 'https', who = 0) {
    const client = new Client({ name: 'usage', version: '1' });
    clients.add(client);
    const token = tokens[who]!;
    let drop = false;
    if (mode === 'stdio') {
      const file = join(root, 'token-' + who);
      writeFileSync(file, token, { mode: 0o600 });
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [resolve('scripts/connection/task.ts'), endpoint, file, root],
          env: { NODE_EXTRA_CA_CERTS: join(root, 'cert.pem'), TMPDIR: root },
        }),
      );
    } else {
      await client.connect(
        new StreamableHTTPClientTransport(new URL(endpoint), {
          requestInit: { headers: { authorization: 'Bearer ' + token }, redirect: 'error' },
          fetch: async (url, options) => {
            const reply = await fetch(url, options);
            if (drop) {
              drop = false;
              await reply.arrayBuffer();
              throw Error('Lost usage response');
            }
            return reply;
          },
        }),
      );
    }
    const detail = (await client.listTools()).tools.find((tool) => tool.name === 'task_usage');
    assert.equal(detail?.annotations?.readOnlyHint, true);
    async function call(name: string, args: Record<string, unknown>) {
      const reply = await client.callTool({ name, arguments: args });
      assert.ok(!reply.isError && reply.structuredContent, name);
      const text = JSON.stringify(reply.structuredContent);
      assert.deepEqual(reply.content, [{ type: 'text', text }]);
      assert.ok(tokens.every((value) => !text.includes(value)));
      if (name === 'task_usage')
        assert.doesNotMatch(text, /raw marker|generated text|Saved answer|prompt_tokens/);
      return reply.structuredContent as Record<string, unknown>;
    }
    return {
      call,
      dropNext: () => {
        drop = true;
      },
      close: async () => {
        await client.close();
        clients.delete(client);
      },
    };
  }
  return { open, ledger, path, dispatch, launches, clock, scope: scopeOf(identities[0]!) };
}

test(
  'HTTPS and project stdio preserve the selected turn, attempts and timings across reconnect and compaction',
  { timeout: 30000 },
  async (t) => {
    const { open, ledger, path, dispatch, launches, clock, scope } = await fixture(t);
    const sender = await open('stdio');
    const first = await sender.call('start_task', { brief: 'Compare.', queue: true });
    const { thread_id, job_id } = first;
    assert.ok(typeof job_id === 'string' && thread_id);
    const original = { job_id };
    const prior = await sender.call('task_usage', original);
    const before = ledger.taskHistory(scope, job_id);
    await sender.close();

    const remote = await open('https');
    remote.dropNext();
    await assert.rejects(remote.call('task_usage', original), /Lost usage response/);
    await remote.close();
    ledger.throttle(0);
    const sdk = await open('https');
    const second = await sdk.call('follow_up_task', {
      client_request_id: randomUUID(),
      predecessor: job_id,
      expected_turn: 1,
      brief: 'Compare.',
      queue: true,
    });
    assert.equal(second.status, 'queued');
    assert.equal(second.thread_id, thread_id);
    assert.ok(typeof second.job_id === 'string' && second.job_id !== job_id);
    clock.now += 735;
    ledger.throttle(1);
    dispatch.tick();
    const bridge = await open('stdio');
    const denied = [await open('https', 1), await open('stdio', 2)];
    for (const [turn, id, queue_ms] of [
      [1, job_id, 0],
      [2, second.job_id, 735],
    ] as const) {
      const job = { job_id: id };
      const status: Record<string, unknown> = {
        status: 'completed',
        ...job,
        thread_id,
        turn,
        ...pair,
        ...(turn === 2 && { predecessor: job_id }),
      };
      const history = ledger.taskHistory(scope, id);
      const positions = history.filter((e) => e.kind === 'measurement').map((e) => e.sequence);
      const attempts = expected(turn, positions);
      const compaction =
        turn === 1
          ? []
          : [
              { sequence: before.length + 1, phase: 'start', reason: 'manual' },
              { sequence: before.length + 2, phase: 'end', reason: 'manual', aborted: false },
            ];
      const activity = await sdk.call('wait_task', job);
      assert.partialDeepStrictEqual(activity, {
        ...status,
        wait: 'terminal',
        elapsed_ms: 1800 + queue_ms,
        last_activity: { through: history.at(-1)!.sequence, last_event: 'message' },
      });
      assert.deepEqual(await sdk.call('task_status', job), status);
      const replies = await Promise.all([sdk.call('task_usage', job), bridge.call('task_usage', job)]);
      const [detail] = replies;
      assert.deepEqual(detail, replies[1]);
      assert.deepEqual(detail, {
        ...job,
        status: 'ok',
        job_status: 'completed',
        thread_id,
        turn,
        model: pair.model,
        launch: history[0]!.launch,
        history: 'present',
        partial: true,
        queue_ms,
        units: { counts: 'tokens', time: 'milliseconds' },
        attempts,
        compaction,
        gaps: [],
      });
      if (turn === 1) assert.deepEqual(detail, prior);
      for (const other of denied)
        assert.deepEqual(await other.call('task_usage', job), { status: 'not_found' });
      assert.deepEqual(await bridge.call('task_status', job), status);
      assert.deepEqual(await bridge.call('wait_task', job), activity);
      const answer = 'Saved answer ' + turn;
      for (const client of [bridge, sdk])
        assert.deepEqual(await client.call('task_result', job), {
          ...status,
          answer,
          ...(client === bridge && { total: answer.length }),
          stop: 'stop',
          complete: true,
          origin: 'worker',
        });
      assert.deepEqual(ledger.taskHistory(scope, id), history);
    }
    assert.deepEqual(ledger.taskHistory(scope, job_id), before);

    // Lose just the successful retry's result. Its header receipt survives,
    // as do the other attempts and the separately saved worker answer.
    const positions = before.filter((e) => e.kind === 'measurement').map((e) => e.sequence);
    const attempts = expected(1, positions);
    const db = new DatabaseSync(path);
    try {
      const remove = db.prepare('DELETE FROM task_events WHERE job=? AND sequence=?');
      assert.equal(remove.run(job_id, attempts[2]!.result_sequence!).changes, 1);
    } finally {
      db.close();
    }
    const damaged = attempts.map((row) =>
      row.attempt !== 3
        ? row
        : {
            ...row,
            result_sequence: null,
            request_id: null,
            http_status: null,
            total_input: null,
            cached_input: null,
            fresh_input: null,
            output: null,
            first_token_ms: null,
            gap: 'missing_result',
          },
    );
    for (const client of [sdk, bridge]) {
      assert.deepEqual(await client.call('task_usage', original), {
        ...prior,
        history: 'missing',
        partial: true,
        attempts: damaged,
        gaps: [{ sequence: null, gap: 'missing_history' }],
      });
      assert.partialDeepStrictEqual(await client.call('task_result', original), {
        ...original,
        complete: true,
        answer: 'Saved answer 1',
      });
    }
    assert.deepEqual(launches, [job_id, second.job_id]);
  },
);
