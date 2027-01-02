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
import { Dispatch, type Execute } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { measurements } from '../src/inference/measurements.ts';
import { EvidenceReader } from '../src/journal/evidence.ts';
import { Ledger } from '../src/ledger.ts';
import type { Observation } from '../src/pi/protocol.ts';
import { scopeOf } from '../src/service/identity.ts';
import type { ExecuteTask } from '../src/worker.ts';
import { certificate } from './certificate.ts';
import { full, legacyDatabase, narrowed, proofTools, saved } from './legacy.ts';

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

async function fixture(t: TestContext, proof?: Execute) {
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
  const legacy = proof && legacyDatabase(join(root, 'earlier'));
  const path = legacy?.path ?? join(root, 'journal');
  const ledger = new Ledger(path, { workers: 1, queue: 1 });
  const evidence = legacy && new EvidenceReader(path);
  const clock = { now: Date.now() };
  t.mock.method(Date, 'now', () => clock.now);
  const launches: string[] = [];
  const dispatch = new Dispatch(ledger, proof ?? (async () => assert.fail()), 30000, 0, {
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
  const [owner, project] = legacy ? ['alice', 'legacy'] : ['caller', 'shared'];
  const identities = tokens.map((token, i) => ({
    client: i === 1 ? 'other' : owner,
    project: i === 2 ? 'other' : project,
    sha256: hash(token),
    task: { version: 1 as const, ...policy },
  }));
  const service = listener(dispatch, identities);
  const server = createServer(tls, (req, res) => service.emit('request', req, res));
  const clients = new Set<Client>();
  t.after(async () => {
    await Promise.all(Array.from(clients, (c) => c.close()));
    await dispatch.stop();
    evidence?.close();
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
  const base = 'https://127.0.0.1:' + address.port;
  async function open(mode: 'stdio' | 'https', who = 0, route: 'task' | 'proof' = 'task') {
    const endpoint = base + (route === 'proof' ? '/mcp' : '/task/v1/mcp');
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
          args:
            route === 'proof'
              ? [resolve('scripts/t3.ts'), endpoint, file]
              : [resolve('scripts/connection/task.ts'), endpoint, file, root],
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
              throw Error(proof ? 'Lost submission response' : 'Lost usage response');
            }
            return reply;
          },
        }),
      );
    }
    const { tools } = await client.listTools();
    if (route === 'task')
      assert.equal(tools.find((tool) => tool.name === 'task_usage')?.annotations?.readOnlyHint, true);
    async function raw(name: string, args: Record<string, unknown>) {
      const reply = await client.callTool({ name, arguments: args });
      const fields = JSON.stringify([reply.content, reply.structuredContent]);
      assert.ok(tokens.every((value) => !fields.includes(value)));
      assert.doesNotMatch(fields, /PRIVATE_ANSWER|PRIVATE_ERROR/);
      if (route === 'proof') assert.doesNotMatch(fields, /R[1-4]|Saved answer|prompt_tokens|raw marker/);
      return reply;
    }
    async function call(name: string, args: Record<string, unknown>) {
      const reply = await raw(name, args);
      assert.ok(!reply.isError && reply.structuredContent, name);
      const text = JSON.stringify(reply.structuredContent);
      assert.deepEqual(reply.content, [{ type: 'text', text }]);
      if (name === 'task_usage')
        assert.doesNotMatch(text, /raw marker|generated text|Saved answer|prompt_tokens/);
      return reply.structuredContent as Record<string, unknown>;
    }
    return {
      call,
      raw,
      names: tools.map((tool) => tool.name).sort(),
      dropNext: () => {
        drop = true;
      },
      close: async () => {
        await client.close();
        clients.delete(client);
      },
    };
  }
  return {
    open,
    ledger,
    path,
    dispatch,
    launches,
    legacy,
    evidence,
    clock,
    scope: scopeOf(identities[0]!),
  };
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

test(
  'caller transition keeps the proof and TASK registrations separate on one HTTPS service',
  { timeout: 30000 },
  async (t) => {
    const proofLaunches: string[] = [];
    const f = await fixture(t, async (order, signal, record, review) => {
      proofLaunches.push(order.client_request_id);
      if (order.client_request_id === 'bad-answer') return { clean: true, answer: 'PRIVATE_ANSWER' };
      if (order.client_request_id === 'bad-worker') throw Error('PRIVATE_ERROR');
      if (!review) return { clean: true, answer: JSON.stringify(full) };
      const answered = Promise.withResolvers<void>();
      signal.addEventListener('abort', () => answered.resolve(), { once: true });
      review.bind((control) => {
        if (control.type === 'steer') record('steer_delivered');
        if (control.type === 'answer') answered.resolve();
      });
      record('question');
      await answered.promise;
      return { clean: true, answer: JSON.stringify(narrowed) };
    });
    const { evidence } = f;
    assert.ok(f.legacy && evidence);
    assert.equal(f.scope, saved.scope);
    const prior = evidence.read(f.legacy.evidence_id).report;
    assert.partialDeepStrictEqual(prior, { recordMatches: true, verified: saved.counts });
    const sdk = await f.open('https'),
      bridge = await f.open('stdio');
    const direct = await f.open('https', 0, 'proof'),
      old = await f.open('stdio', 0, 'proof');
    const taskNames = [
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
    assert.deepEqual(sdk.names, taskNames);
    assert.deepEqual(bridge.names, [...taskNames, 'recover_task'].sort());
    for (const caller of [sdk, bridge, direct, old])
      await assert.rejects(caller.raw('unknown_operation', {}), /not found/i);
    const key = randomUUID();
    const order = { client_request_id: key, packet: 'demo-01', mode: 'lookup', priority: 'normal' };
    const request = { client_request_id: key, brief: 'Compare.' };
    for (const proof of [direct, old]) {
      assert.deepEqual(proof.names, proofTools);
      assert.deepEqual(await proof.call('submit_job', saved.order), {
        status: 'completed',
        job_id: f.legacy.job_id,
        evidence_id: f.legacy.evidence_id,
        findings: saved.counts,
      });
      assert.deepEqual(await proof.call('submit_job', { ...saved.order, priority: 'normal' }), {
        status: 'conflict',
      });
      for (const extra of [{ brief: 'Compare.' }, { model: 'other' }, { priority: 'invalid' }])
        assert.equal((await proof.raw('submit_job', { ...order, ...extra })).isError, true);
      await assert.rejects(proof.raw('task_usage', { job_id: f.legacy.job_id }), /not found/i);
    }
    for (const task of [sdk, bridge]) {
      assert.deepEqual(await task.call('task_result', { job_id: f.legacy.job_id }), {
        status: 'not_found',
      });
      assert.equal(
        (await task.raw('task_usage', { job_id: f.legacy.job_id, scope: saved.scope })).isError,
        true,
      );
      await assert.rejects(task.raw('get_job', { job_id: f.legacy.job_id }), /not found/i);
    }
    assert.deepEqual(proofLaunches, []);
    // Lose both receipts after the service handled them. The same key on the
    // two routes must recover two distinct jobs, each with a single launch.
    direct.dropNext();
    await assert.rejects(direct.call('submit_job', order), /Lost submission response/);
    sdk.dropNext();
    await assert.rejects(sdk.call('start_task', request), /Lost submission response/);
    const accepted = evidence.recent();
    assert.equal(accepted.length, 3);
    await direct.close();
    await sdk.close();
    const proof = await f.open('https', 0, 'proof'),
      tasks = await f.open('https');
    const checked = await old.call('submit_job', order);
    const task = await tasks.call('task_status', { request });
    assert.ok(typeof checked.job_id === 'string' && typeof task.job_id === 'string');
    assert.equal(task.job_id, accepted[0]!.id);
    assert.equal(checked.job_id, accepted[1]!.id);
    assert.equal(checked.evidence_id, accepted[1]!.evidence_id);
    assert.notEqual(checked.job_id, task.job_id);
    const proofId = { job_id: checked.job_id },
      taskId = { job_id: task.job_id };
    assert.partialDeepStrictEqual(checked, {
      status: 'completed',
      findings: { missing_basis: 1, revision_conflicts: 2 },
    });
    assert.deepEqual(await proof.call('get_job', proofId), checked);
    assert.deepEqual(await proof.call('submit_job', { ...order, priority: 'urgent' }), {
      status: 'conflict',
    });
    assert.deepEqual(await tasks.call('start_task', request), task);
    assert.deepEqual(await bridge.call('task_status', taskId), task);
    assert.equal((await bridge.call('task_result', taskId)).answer, 'Saved answer 1');
    const usage = await tasks.call('task_usage', taskId);
    assert.deepEqual(await bridge.call('task_usage', taskId), usage);
    const positions = f.ledger
      .taskHistory(f.scope, task.job_id)
      .filter((e) => e.kind === 'measurement')
      .map((e) => e.sequence);
    assert.deepEqual(usage.attempts, expected(1, positions));
    const denied = { status: 'not_found' };
    for (const caller of [proof, old]) {
      for (const name of ['get_job', 'cancel_job'])
        assert.deepEqual(await caller.call(name, taskId), denied);
    }
    for (const caller of [tasks, bridge]) {
      for (const name of ['task_result', 'task_usage', 'cancel_task'])
        assert.deepEqual(await caller.call(name, proofId), denied);
    }
    for (const [mode, who] of [
      ['https', 1],
      ['stdio', 2],
    ] as const) {
      const other = await f.open(mode, who, 'proof');
      const foreign = await f.open(mode, who);
      for (const name of ['get_job', 'cancel_job'])
        assert.deepEqual(await other.call(name, proofId), denied);
      for (const name of ['task_result', 'task_usage', 'cancel_task'])
        assert.deepEqual(await foreign.call(name, taskId), denied);
      assert.deepEqual((await foreign.call('find_tasks', {})).tasks, []);
    }
    // Keep a proof question open while the project bridge recovers a queued
    // submission after restart. Neither route may withdraw the other's work.
    const reviewKey = randomUUID();
    const review = await old.call('submit_job', {
      ...order,
      mode: 'review',
      client_request_id: reviewKey,
    });
    const reviewId = { job_id: review.job_id };
    assert.equal((await proof.call('get_job', reviewId)).question, 'select_records');
    const queued = await bridge.call('start_task', { brief: 'Later.', queue: true });
    assert.equal(queued.status, 'queued');
    const pending = { job_id: queued.job_id };
    await bridge.close();
    const again = await f.open('stdio');
    assert.deepEqual(await again.call('recover_task', {}), queued);
    assert.deepEqual(await again.call('cancel_task', reviewId), denied);
    assert.deepEqual(await old.call('cancel_job', pending), denied);
    assert.equal((await tasks.call('task_status', pending)).status, 'queued');
    assert.equal((await again.call('cancel_task', pending)).status, 'cancelled');
    const next = { ...reviewId, action: 'simulate_apply', client_request_id: randomUUID() };
    const child = await proof.call('follow_up', next);
    assert.equal(child.status, 'queued');
    assert.deepEqual(await old.call('follow_up', next), child);
    assert.deepEqual(await old.call('follow_up', { ...next, priority: 'normal' }), {
      status: 'conflict',
    });
    assert.equal((await old.call('cancel_job', { job_id: child.job_id })).effect, 'not_started');
    assert.equal((await old.call('steer_job', { ...reviewId, focus: 'basis' })).steering, 'requested');
    assert.equal(
      (await proof.call('answer_job', { ...reviewId, selection: 'exclude_r4' })).selection,
      'exclude_r4',
    );
    assert.deepEqual((await old.call('get_job', reviewId)).findings, { missing_basis: 1 });
    for (const [client_request_id, status] of [
      ['bad-answer', 'verification_failed'],
      ['bad-worker', 'unknown'],
    ]) {
      const receipt = await proof.call('submit_job', { ...order, client_request_id });
      const failed = await old.call('get_job', { job_id: receipt.job_id });
      assert.equal(failed.status, status);
      assert.deepEqual(await proof.call('submit_job', { ...order, client_request_id }), failed);
    }
    assert.deepEqual(proofLaunches, [key, reviewKey, 'bad-answer', 'bad-worker']);
    assert.deepEqual(f.launches, [task.job_id]);
    assert.deepEqual(evidence.read(f.legacy.job_id).report, prior);
  },
);
