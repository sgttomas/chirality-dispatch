import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as https } from 'node:https';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { z } from 'zod';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';
import { scopeOf } from '../src/service/identity.ts';
import { sessionInspector } from '../src/threads/read.ts';
import { taskExecutor } from '../src/worker.ts';
import { certificate } from './certificate.ts';

const questionDetails = z.object({ question_id: z.uuid(), text: z.string(), expires_at: z.number() });

function assertProgress(view: Record<string, unknown>, expected: Record<string, unknown>) {
  assert.ok(typeof view.position === 'string' && view.position.length > 0);
  assert.equal(view.changes_truncated, false);
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(view[key], value, key);
}

const pair = { model: 'synthetic', effort: 'low' } as const;
const source = 'Revision: 1\nNotice: 7 days\n' + 'Large appendix. '.repeat(1500);
const comparison = 'Notice exceeds the minimum by two days.';
const question = 'Which revision of B applies?';
const checks = ['Compare notice against five days', 'Check B'];
const report = {
  findings: [{ claim: comparison + ' Detail.'.repeat(1200), citations: [] }],
  checks: [checks[0]],
  gaps: ['Only A was checked.'],
};
const answer = JSON.stringify(report);

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return '127.0.0.1:' + address.port;
}

function tool(name: string, id: string, args: object, content?: string) {
  return {
    role: 'assistant',
    content,
    tool_calls: [
      { index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
    ],
  };
}

async function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'wait-transport-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  writeFileSync(join(workspace, 'A.txt'), source);
  const tls = certificate(root);
  const trust = getCACertificates();
  setDefaultCACertificates([tls.cert]);

  // Hold individual provider replies and cleanup independently of MCP requests.
  const reading = Promise.withResolvers<void>();
  const ask = Promise.withResolvers<void>();
  const answered = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const exited = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const prompts: string[] = [];
  const replies = [
    tool('read', 'first', { path: 'A.txt' }),
    tool('ask', 'question', { question }, comparison),
    { role: 'assistant', content: answer },
    tool('ask', 'later', { question: 'Can you supply B?' }),
  ];
  const provider = createServer(async (req, res) => {
    if (req.url === '/api/status')
      return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
    if (req.url === '/admin/api/activity') return res.writeHead(404).end();
    assert.equal(req.url, '/v1/chat/completions');
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) body += chunk;
    prompts.push(body);
    const delta = replies[prompts.length - 1];
    assert.ok(delta);
    if (prompts.length === 2) {
      reading.resolve();
      await ask.promise;
    } else if (prompts.length === 3) {
      answered.resolve();
      await finish.promise;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
    for (const choice of [
      { index: 0, delta, finish_reason: null },
      { index: 0, delta: {}, finish_reason: 'tool_calls' in delta ? 'tool_calls' : 'stop' },
    ])
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'chatcmpl-test',
            object: 'chat.completion.chunk',
            created: 1,
            model: pair.model,
            choices: [choice],
            usage: choice.finish_reason
              ? { prompt_tokens: 200, cached_tokens: 150, completion_tokens: 17 }
              : undefined,
          }) +
          '\n\n',
      );
    res.end('data: [DONE]\n\n');
  });
  const baseUrl = 'http://' + (await listen(provider)) + '/v1';
  const run = taskExecutor({ baseUrl, model: pair.model, apiKey: 'synthetic' }, root);
  const launches: string[] = [];
  const ledger = new Ledger(join(root, 'journal'), { workers: 1, queue: 1 });
  ledger.throttle(0);
  const policy = {
    workspace,
    duties: 'Compare the notice periods.',
    rules: 'No edits.',
    tools: ['read' as const, 'ask' as const],
    defaults: pair,
    permitted: [pair],
    supported: [pair],
  };
  const sessions = { stateDir: root };
  const dispatch = new Dispatch(ledger, async () => assert.fail(), 60000, 0, {
    policy: () => policy,
    inspect: sessionInspector(sessions),
    execute: async (...args) => {
      launches.push(args[0].job);
      // Keep the full appendix and long answer available to the follow-up.
      args[0] = { ...args[0], limits: { contextWindow: 65536, maxTokens: 8192 } };
      const result = await run(...args);
      if (args[0].turn === 1) {
        exited.resolve();
        await release.promise;
      }
      return result;
    },
  });
  const token = randomUUID(),
    other = randomUUID();
  const file = join(root, 'token');
  writeFileSync(file, token, { mode: 0o600 });
  const identities = [token, other].map((value, i) => ({
    client: 'caller',
    project: i ? 'foreign' : 'shared',
    sha256: hash(value),
    task: { version: 1 as const, ...policy },
  }));
  const scope = scopeOf(identities[0]!);
  const service = listener(dispatch, identities, undefined, sessions);
  const requests: string[] = [];
  const server = https(tls, (req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      if (body) {
        const input = JSON.parse(body);
        if (input.method === 'tools/call') requests.push(input.params.name);
      }
    });
    service.emit('request', req, res);
  });
  const endpoint = 'https://' + (await listen(server)) + '/task/v1/mcp';
  const clients = new Set<Client>();
  t.after(async () => {
    ask.resolve();
    finish.resolve();
    release.resolve();
    await Promise.all(Array.from(clients, (c) => c.close()));
    await dispatch.stop();
    for (const s of [server, provider]) {
      s.closeAllConnections();
      s.close();
    }
    ledger.close();
    setDefaultCACertificates(trust);
    rmSync(root, { recursive: true, force: true });
  });
  async function open(mode: 'stdio' | 'https' | 'foreign') {
    const client = new Client({ name: 'caller', version: '1' });
    clients.add(client);
    await client.connect(
      mode === 'stdio'
        ? new StdioClientTransport({
            command: process.execPath,
            args: [resolve('scripts/connection/task.ts'), endpoint, file, root],
            env: { NODE_EXTRA_CA_CERTS: join(root, 'cert.pem') },
          })
        : new StreamableHTTPClientTransport(new URL(endpoint), {
            requestInit: {
              headers: { authorization: 'Bearer ' + (mode === 'foreign' ? other : token) },
              redirect: 'error',
            },
          }),
    );
    async function call(name: string, args: Record<string, unknown>) {
      const result = await client.callTool({ name, arguments: args });
      assert.ok(!result.isError && result.structuredContent, name);
      assert.deepEqual(result.content, [
        { type: 'text', text: JSON.stringify(result.structuredContent) },
      ]);
      if (name === 'wait_task') {
        const text = JSON.stringify(result.structuredContent);
        assert.ok(text.length < 4096);
        for (const marker of [token, other, 'Large appendix', 'Detail.', 'Only A was checked.'])
          assert.ok(!text.includes(marker));
      }
      return result.structuredContent as Record<string, unknown>;
    }
    return {
      client,
      call,
      close: async () => {
        await client.close();
        clients.delete(client);
      },
    };
  }
  return {
    file: join(root, 'journal'),
    ledger,
    scope,
    open,
    dispatch,
    launches,
    prompts,
    requests,
    reading,
    ask,
    answered,
    finish,
    exited,
    release,
  };
}

test(
  'HTTPS and project stdio resume independent waits across questions, cleanup and expiry',
  { timeout: 90000 },
  async (t) => {
    const f = await fixture(t);
    const { ledger, scope, open, dispatch, launches, prompts, requests } = f;
    const sender = await open('stdio');
    const { job_id, thread_id } = await sender.call('start_task', {
      brief: 'Compare the notice in A with five days, then ask for B.',
      materials: [{ path: 'A.txt', revision: '1' }],
      queue: true,
      checks,
    });
    assert.ok(typeof job_id === 'string' && thread_id);
    const job = { job_id };
    const queued = await sender.call('wait_task', { ...job, until: 'change' });
    assertProgress(queued, {
      status: 'queued',
      wait: 'changed',
      changes: ['queued'],
      history: 'empty',
    });
    await sender.close();
    assert.deepEqual(launches, []);
    ledger.throttle(1);
    dispatch.tick();
    await f.reading.promise;
    assert.ok(prompts[1]!.includes('Large appendix'));

    const a = await open('https');
    const running = await a.call('wait_task', { ...job, position: queued.position, timeout_ms: 0 });
    assertProgress(running, {
      status: 'running',
      wait: 'timeout',
      changes: ['accepted', 'running'],
      history: 'present',
    });
    const b = await open('stdio');
    const before = requests.length;
    const notified = b.call('wait_task', { ...job, position: queued.position });
    // Lose another caller's in-flight wait before Pi asks. The server stays active.
    await assert.rejects(
      a.client.callTool({ name: 'wait_task', arguments: job }, { timeout: 500 }),
      /timeout|timed out/i,
    );
    await a.close();
    f.ask.resolve();
    const waiting = await notified;
    assert.deepEqual(requests.slice(before), ['wait_task', 'wait_task']);
    assertProgress(waiting, {
      status: 'waiting',
      wait: 'question',
      changes: ['accepted', 'running', 'waiting'],
    });
    const events = ledger.taskHistory(scope, job_id);
    const asked = events.find((e) => e.kind === 'question');
    assert.ok(asked);
    assert.deepEqual(waiting.question, asked.data);
    const finding = events.find(
      (e) => e.kind === 'message' && JSON.stringify(e.data).includes(comparison),
    );
    const toolResult = events.find((e) => e.kind === 'tool_result');
    assert.ok(toolResult && JSON.stringify(toolResult).length > 20000);
    const activity = z.object({ through: z.int(), last_event: z.string() });
    const prior = activity.parse(running.last_activity);
    const current = activity.parse(waiting.last_activity);
    assert.equal(events[prior.through - 1]?.kind, prior.last_event);
    assert.equal(events[current.through - 1]?.kind, current.last_event);
    assert.ok(finding && toolResult.sequence <= prior.through && prior.through < finding.sequence);
    assert.ok(finding.sequence < asked.sequence && asked.sequence <= current.through);
    const detail = await b.call('read_thread', {
      thread_id,
      sequence: toolResult.sequence,
      assemble: true,
    });
    assert.deepEqual(detail.events, [toolResult]);
    await b.close();
    assert.equal(prompts.length, 2);
    assert.deepEqual(launches, [job_id]);

    const denied = await open('foreign');
    assert.deepEqual(await denied.call('wait_task', { ...job, position: running.position }), {
      status: 'not_found',
    });
    const c = await open('https');
    const recovered = await c.call('wait_task', { ...job, position: running.position });
    assert.deepEqual(recovered.question, waiting.question);
    assert.deepEqual(recovered.changes, ['waiting']);
    const q = questionDetails.parse(recovered.question);
    assert.equal(q.text, question);
    const completion = c.call('wait_task', {
      ...job,
      position: running.position,
      until: 'completion',
      timeout_ms: 25000,
    });
    const d = await open('stdio');
    const reply = await d.call('direct_task', {
      ...job,
      expected_turn: 1,
      action: 'answer',
      question_id: q.question_id,
      instruction_id: randomUUID(),
      text: 'Revision 2, still unavailable.',
    });
    assert.equal(reply.status, 'submitted');
    await f.answered.promise;
    assert.ok(prompts[2]!.includes('Revision 2, still unavailable.'));
    const missed = await d.call('wait_task', { ...job, position: running.position, timeout_ms: 0 });
    assertProgress(missed, {
      status: 'running',
      wait: 'changed',
      changes: ['waiting', 'running'],
    });
    assert.ok(!missed.question);
    f.finish.resolve();
    await f.exited.promise;
    const cleaning = await d.call('wait_task', { ...job, position: waiting.position, until: 'change' });
    assertProgress(cleaning, {
      status: 'cleaning',
      cleanup_pending: true,
      changes: ['running', 'cleaning'],
    });
    const settling = await d.call('task_usage', job);
    assert.deepEqual(await c.call('task_usage', job), settling);
    assert.partialDeepStrictEqual(settling, {
      job_status: 'cleaning',
      partial: true,
      history: 'present',
      gaps: [{ sequence: null, gap: 'cleanup_pending' }],
    });
    assert.ok(Array.isArray(settling.attempts) && settling.attempts.length === 3);
    for (const attempt of settling.attempts) {
      assert.partialDeepStrictEqual(attempt, {
        total_input: 200,
        cached_input: 150,
        fresh_input: 50,
        output: 17,
        gap: null,
      });
      assert.ok(!('pending' in attempt));
    }
    await d.close();
    f.release.resolve();
    const done = await completion;
    assertProgress(done, {
      ...job,
      thread_id,
      turn: 1,
      status: 'completed',
      wait: 'terminal',
      changes: ['waiting', 'running', 'cleaning', 'completed'],
      cleanup_pending: false,
      late_effects_possible: false,
    });
    assert.ok(typeof done.elapsed_ms === 'number' && done.elapsed_ms >= 0);
    await c.close();

    const reader = await open('stdio');
    const after = await reader.call('wait_task', { ...job, position: cleaning.position });
    assertProgress(after, {
      status: 'completed',
      wait: 'terminal',
      position: done.position,
      changes: ['completed'],
    });
    assert.deepEqual(after.details, { task_result: job, examine_task: job, read_thread: { thread_id } });
    assert.deepEqual(await reader.call('task_usage', job), {
      ...settling,
      job_status: 'completed',
      partial: false,
      gaps: [],
    });
    const result = await reader.call('task_result', job);
    assert.equal(result.complete, true);
    assert.equal(result.answer, answer);
    const examination = await reader.call('examine_task', job);
    assert.partialDeepStrictEqual(examination, {
      ...job,
      turn: 1,
      partial: true,
    });
    assert.deepEqual(examination.worker, report);
    assert.deepEqual(
      z
        .object({
          requested: z.array(z.string()),
          recorded: z.array(z.unknown()),
          missing: z.array(z.string()),
        })
        .parse(examination.checks),
      { requested: checks, recorded: [], missing: checks },
    );
    assert.deepEqual(launches, [job_id]);
    assert.equal(prompts.length, 3);

    const later = await reader.call('follow_up_task', {
      predecessor: job_id,
      expected_turn: 1,
      brief: 'Ask whether B is available now.',
    });
    assert.equal(later.thread_id, thread_id);
    const next = { job_id: later.job_id };
    assert.deepEqual(await reader.call('wait_task', { ...next, position: done.position }), {
      status: 'invalid_position',
    });
    const pending = await reader.call('wait_task', next);
    assertProgress(pending, {
      ...next,
      turn: 2,
      wait: 'question',
      changes: ['accepted', 'running', 'waiting'],
    });
    assert.deepEqual(await reader.call('wait_task', { ...job, position: pending.position }), {
      status: 'invalid_position',
    });
    await reader.close();
    const second = questionDetails.parse(pending.question);
    assert.equal(second.text, 'Can you supply B?');
    dispatch.tick(second.expires_at);
    const last = await open('https');
    const expired = await last.call('wait_task', {
      ...next,
      position: pending.position,
      until: 'completion',
    });
    assertProgress(expired, {
      ...next,
      thread_id,
      turn: 2,
      status: 'failed',
      wait: 'terminal',
      changes: ['draining', 'failed'],
      reason: 'question_expired',
      question_state: 'expired',
      cleanup_pending: false,
    });
    assert.ok(!expired.question);
    assert.equal((await last.call('task_result', job)).answer, answer);
    assertProgress(await last.call('wait_task', { ...job, position: done.position }), {
      ...job,
      turn: 1,
      status: 'completed',
      wait: 'terminal',
      changes: [],
      position: done.position,
    });
    assert.deepEqual(launches, [job_id, next.job_id]);
    assert.equal(prompts.length, 4);
  },
);

test(
  'project readers distinguish a missing result at a question from a pending send',
  { timeout: 30000 },
  async (t) => {
    const f = await fixture(t);
    const https = await f.open('https'),
      bridge = await f.open('stdio');
    const { job_id } = await https.call('start_task', {
      client_request_id: randomUUID(),
      brief: 'Compare.',
      queue: true,
    });
    assert.ok(typeof job_id === 'string');
    const job = { job_id };
    const db = new DatabaseSync(f.file);
    async function read() {
      const direct = await https.call('task_usage', job);
      assert.deepEqual(await bridge.call('task_usage', job), direct);
      assert.doesNotMatch(JSON.stringify(direct), /Large appendix|Detail\./);
      return z
        .looseObject({
          attempts: z.array(
            z.looseObject({
              sequence: z.number(),
              result_sequence: z.number().nullable(),
              request_id: z.string().nullable(),
            }),
          ),
        })
        .parse(direct);
    }
    try {
      f.ledger.throttle(1);
      f.dispatch.tick();
      await f.reading.promise;
      const live = await read();
      assert.partialDeepStrictEqual(live.attempts[1], { pending: true, gap: null });
      f.ask.resolve();
      assert.equal((await https.call('wait_task', job)).status, 'waiting');
      const intact = await read();
      const [first, second] = intact.attempts;
      assert.ok(first?.request_id && second?.result_sequence);
      assert.partialDeepStrictEqual(second, {
        gap: null,
        total_input: 200,
        cached_input: 150,
        fresh_input: 50,
        output: 17,
      });
      const version = () => db.prepare('PRAGMA data_version').get();
      const before = version();
      const response = f.ledger
        .taskHistory(f.scope, job_id)
        .filter((e) => e.kind === 'attempt' && (e.data as { phase: string }).phase === 'response')[1]!;
      const change = db.prepare(
        'UPDATE task_events SET entry=json_set(entry, ?, ?) WHERE job=? AND sequence=?',
      );
      change.run('$.data.attempt', 1, job_id, response.sequence);
      const wrong = await read();
      change.run('$.data.attempt', 2, job_id, response.sequence);
      change.run('$.data.requestId', first.request_id.toUpperCase(), job_id, response.sequence);
      change.run('$.data.requestId', first.request_id, job_id, second.result_sequence);
      const duplicate = await read();
      change.run('$.data.requestId', second.request_id, job_id, response.sequence);
      change.run('$.data.requestId', second.request_id, job_id, second.result_sequence);
      assert.deepEqual(await read(), intact);
      db.prepare('DELETE FROM task_events WHERE job=? AND sequence=?').run(
        job_id,
        second.result_sequence,
      );
      const lost = await read();
      assert.equal(lost.history, 'missing');
      for (const [view, gap] of [
        [lost, 'missing_result'],
        [wrong, 'inconsistent'],
        [duplicate, 'unmatched'],
      ] as const) {
        assert.equal(view.attempts.length, 2);
        assert.deepEqual(view.attempts[0], first);
        assert.ok(!view.attempts[1]?.pending);
        assert.partialDeepStrictEqual(view.attempts[1], {
          gap,
          total_input: null,
          cached_input: null,
          fresh_input: null,
          output: null,
          first_token_ms: null,
        });
      }
      assert.deepEqual(version(), before);
      assert.equal(f.prompts.length, 2);
      assert.deepEqual(f.launches, [job_id]);
    } finally {
      db.close();
    }
  },
);
