import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseSessionEntries } from '@earendil-works/pi-coding-agent';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Dispatch } from '../src/dispatch.ts';
import { listener, hash } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';
import { taskExecutor, type Outcome } from '../src/worker.ts';

const pair = { model: 'synthetic', effort: 'low' } as const;
const question = 'Which revision should I use?';
const brief = 'Ask for the current revision and compare.';
const answer = 'Qualified comparison.';
const bridge = fileURLToPath(new URL('../scripts/connection/task.ts', import.meta.url));
type Message = { role: string; content: string | { text: string }[] };
type Summary = { instruction_id: string; action: string; status: string; order: number };
type Reply = {
  status: string;
  reason?: string;
  job_id: string;
  thread_id: string;
  turn: number;
  question?: { question_id: string; text: string; expires_at: number };
  directions?: Summary[];
  answer?: string;
  complete?: boolean;
  events: {
    job: string;
    thread: string;
    turn: number;
    origin: string;
    data: { stage: string; instruction_id: string };
  }[];
  next: string | null;
};

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return 'http://127.0.0.1:' + addr.port;
}

function messageText(content: Message['content']) {
  return typeof content === 'string' ? content : content.map((c) => c.text).join('');
}

async function fixture(t: TestContext, questions = 1) {
  const root = mkdtempSync(join(tmpdir(), 'direction-pi-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const prompts: Message[][] = [];
  const inference = createServer(async (req, res) => {
    if (req.url === '/api/status')
      return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
    if (req.url === '/admin/api/activity') return res.writeHead(404).end();
    assert.equal(req.url, '/v1/chat/completions');
    let body = '';
    req.setEncoding('utf8');
    for await (const part of req) body += part;
    const request = JSON.parse(body);
    assert.deepEqual(
      request.tools.map((tool: { function: { name: string } }) => tool.function.name),
      ['ask'],
    );
    prompts.push(request.messages);
    const ask = prompts.length <= questions;
    const delta = ask
      ? {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'question_' + prompts.length,
              type: 'function',
              function: { name: 'ask', arguments: JSON.stringify({ question }) },
            },
          ],
        }
      : { role: 'assistant', content: answer };
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
    for (const choice of [
      { index: 0, delta, finish_reason: null },
      { index: 0, delta: {}, finish_reason: ask ? 'tool_calls' : 'stop' },
    ])
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'chatcmpl-fixture',
            object: 'chat.completion.chunk',
            created: 1,
            model: pair.model,
            choices: [choice],
          }) +
          '\n\n',
      );
    res.end('data: [DONE]\n\n');
  });
  const baseUrl = (await listen(inference)) + '/v1';
  const run = taskExecutor({ baseUrl, model: pair.model, apiKey: 'synthetic' }, root);
  const launches: { job: string; thread: string; turn: number; launch: string }[] = [];
  const outcomes: Outcome[] = [];
  const policy = {
    workspace,
    duties: 'Compare.',
    rules: 'Use only the answer.',
    tools: ['ask' as const],
    defaults: pair,
    permitted: [pair],
    supported: [pair],
  };
  const ledger = new Ledger(join(root, 'db'));
  const dispatch = new Dispatch(ledger, async () => assert.fail(), 45000, 1500, {
    policy: () => policy,
    questionMs: 30000,
    execute: async (...args) => {
      const { job, thread, turn, launch } = args[0];
      launches.push({ job, thread, turn, launch });
      const result = await run(...args);
      outcomes.push(result);
      return result;
    },
  });
  const token = randomUUID(),
    foreign = randomUUID(),
    file = join(root, 'token');
  writeFileSync(file, token, { mode: 0o600 });
  const service = listener(
    dispatch,
    [token, foreign].map((value, i) => ({
      client: 'caller',
      project: i ? 'other' : 'shared',
      sha256: hash(value),
      task: { ...policy, version: 1 as const },
    })),
    undefined,
    { stateDir: root },
  );
  const clients = new Set<Client>();
  t.after(async () => {
    await Promise.all(Array.from(clients, (c) => c.close()));
    await dispatch.stop();
    for (const server of [service, inference]) {
      server.closeAllConnections();
      server.close();
    }
    ledger.close();
    rmSync(root, { recursive: true, force: true });
  });
  const endpoint = (await listen(service)) + '/task/v1/mcp';
  async function open(denied = false) {
    const client = new Client({ name: 'test', version: '1' });
    clients.add(client);
    await client.connect(
      denied
        ? new StreamableHTTPClientTransport(new URL(endpoint), {
            requestInit: { headers: { authorization: 'Bearer ' + foreign } },
          })
        : new StdioClientTransport({ command: process.execPath, args: [bridge, endpoint, file, root] }),
    );
    async function call(name: string, args: Record<string, unknown>) {
      const result = await client.callTool({ name, arguments: args });
      assert.ok(!result.isError && result.structuredContent, name);
      return result.structuredContent as Reply;
    }
    return {
      call,
      direct: (input: Record<string, unknown>) => call('direct_task', input),
      close: async () => {
        await client.close();
        clients.delete(client);
      },
    };
  }
  const [a, b, denied] = await Promise.all([open(), open(), open(true)]);
  const { job_id, thread_id } = await a.call('start_task', { brief });
  assert.ok(job_id && thread_id);
  const wait = async (accept: (view: Reply) => boolean) => {
    const end = Date.now() + 20000;
    for (;;) {
      const view = await b.call('task_status', { job_id });
      if (accept(view)) return view;
      assert.ok(
        Date.now() < end &&
          ['accepted', 'running', 'draining', 'waiting', 'cleaning'].includes(view.status),
        view.status,
      );
      await delay(30);
    }
  };
  const waiting = await wait((v) => v.status === 'waiting');
  assert.equal(waiting.turn, 1);
  assert.equal(waiting.question?.text, question);
  assert.ok(
    waiting.question && waiting.question.question_id && waiting.question.expires_at > Date.now(),
  );
  assert.equal(prompts.length, 1);
  const target = { job_id, expected_turn: waiting.turn };
  const reply = {
    ...target,
    action: 'answer',
    question_id: waiting.question.question_id,
    text: 'Revision 1',
    instruction_id: randomUUID(),
  };
  const steer = {
    ...target,
    action: 'steer',
    instruction_id: randomUUID(),
    text: 'Check both quotations 🧭.',
  };
  const stop = { ...target, action: 'stop', instruction_id: randomUUID() };
  const session = () => {
    const dir = join(root, 'sessions', thread_id);
    const files = readdirSync(dir).filter((file) => file.endsWith('.jsonl'));
    assert.equal(files.length, 1);
    return parseSessionEntries(readFileSync(join(dir, files[0]!), 'utf8'));
  };
  function checkedExit() {
    assert.equal(launches.length, 1);
    assert.equal(launches[0]!.job, job_id);
    assert.equal(launches[0]!.thread, thread_id);
    assert.equal(launches[0]!.turn, 1);
    assert.equal(outcomes.length, 1);
    assert.ok(outcomes[0]!.groupExited && outcomes[0]!.clean);
    return launches[0]!;
  }
  return {
    open,
    a,
    b,
    denied,
    job: { job_id, thread_id },
    prompts,
    session,
    checkedExit,
    wait,
    commands: { reply, steer, stop },
    expire: () => dispatch.tick(waiting.question!.expires_at),
  };
}

test(
  'two project bridges race to answer one stock Pi question and observe the winning instructions',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t);
    const { a, b, wait, open, denied, prompts } = f;
    const { reply, steer, stop } = f.commands;
    const { job_id, thread_id } = f.job;
    const held = await a.call('task_status', { job_id });
    const history = await b.call('read_thread', { thread_id, kind: 'question' });
    assert.deepEqual(
      history.events.map((e) => e.data),
      [held.question],
    );
    for (const command of [reply, steer, stop])
      assert.deepEqual(await denied.direct(command), { status: 'not_found' });
    assert.deepEqual(await b.call('task_status', { job_id }), held);
    assert.equal(
      (await a.direct({ ...reply, expected_turn: 2, instruction_id: randomUUID() })).status,
      'stale',
    );
    assert.equal((await a.direct(steer)).status, 'submitted');
    const queued = await wait((v) => v.directions?.[0]?.status === 'queued');
    assert.equal(queued.status, 'waiting');
    assert.equal((await b.direct(steer)).status, 'queued');
    assert.equal(prompts.length, 1);
    assert.ok(!JSON.stringify(prompts).includes(steer.instruction_id));
    assert.ok(!JSON.stringify(f.session()).includes(steer.instruction_id));
    const choices = [reply, { ...reply, instruction_id: randomUUID(), text: 'Revision 2' }];
    const responses = await Promise.all([a.direct(choices[0]!), b.direct(choices[1]!)]);
    assert.deepEqual(responses.map((r) => r.status).sort(), ['conflict', 'submitted']);
    const winner = choices[responses.findIndex((r) => r.status === 'submitted')]!;
    const done = await wait((v) => v.status === 'completed');
    assert.deepEqual(
      done.directions?.map((d) => [d.instruction_id, d.status]),
      [
        [steer.instruction_id, 'observed'],
        [winner.instruction_id, 'observed'],
      ],
    );
    assert.ok(done.directions![0]!.order < done.directions![1]!.order);
    await a.close();
    const again = await open();
    assert.equal((await again.direct(winner)).status, 'observed');
    assert.equal((await again.direct({ ...winner, text: 'Changed' })).status, 'conflict');
    assert.equal((await again.direct(stop)).status, 'too_late');
    const result = await b.call('task_result', { job_id });
    assert.equal(result.answer, answer);
    assert.equal(result.complete, true);
    const identity = f.checkedExit();
    const expectedSteer = {
      ...identity,
      action: 'steer',
      text: steer.text,
      instruction_id: steer.instruction_id,
    };
    const expectedAnswer = {
      ...identity,
      action: 'answer',
      text: winner.text,
      instruction_id: winner.instruction_id,
      question_id: reply.question_id,
    };
    const transcript = await again.call('read_thread', { thread_id, kind: 'direction' });
    assert.equal(transcript.next, null);
    assert.ok(
      transcript.events.every((e) => e.job === job_id && e.thread === thread_id && e.turn === 1),
    );
    assert.deepEqual(
      transcript.events.map((e) => [e.origin, e.data]),
      [
        ['caller', { ...steer, order: 1, stage: 'submitted' }],
        ['pi', { ...expectedSteer, stage: 'queued' }],
        ['caller', { ...winner, order: 2, stage: 'submitted' }],
        ['pi', { ...expectedAnswer, stage: 'queued' }],
        ['pi', { ...expectedAnswer, stage: 'observed' }],
        ['pi', { ...expectedSteer, stage: 'observed' }],
      ],
    );
    // The real Pi session and the second provider request are independent of journal projections.
    const entries = f.session();
    const custom = (name: string) =>
      entries.flatMap((e) => (e.type === 'custom' && e.customType === name ? [e.data] : []));
    assert.deepEqual(custom('dispatch-answer'), [expectedAnswer]);
    assert.deepEqual(custom('dispatch-question'), [{ question_id: reply.question_id, text: question }]);
    const users = entries.flatMap((e) =>
      e.type === 'message' && e.message.role === 'user' ? [e.message.content] : [],
    );
    assert.equal(users.length, 2);
    const last = users[1]!;
    assert.deepEqual(
      JSON.parse(
        typeof last === 'string' ? last : last.map((c) => (c.type === 'text' ? c.text : '')).join(''),
      ),
      expectedSteer,
    );
    assert.equal(prompts.length, 2);
    const messages = prompts[1]!;
    assert.deepEqual(
      messages.map((m) => m.role),
      ['system', 'user', 'assistant', 'tool', 'user'],
    );
    assert.equal(messageText(messages[3]!.content), winner.text);
    assert.deepEqual(JSON.parse(messageText(messages[4]!.content)), expectedSteer);
  },
);

test(
  'an identical question in one stock Pi turn needs its own instruction',
  { timeout: 60000 },
  async (t) => {
    const f = await fixture(t, 2);
    const { a, b, wait, prompts } = f;
    const { reply } = f.commands;
    const both = await Promise.all([a.direct(reply), b.direct(reply)]);
    assert.ok(both.some((r) => r.status === 'submitted'));
    assert.ok(both.every((r) => ['submitted', 'queued', 'observed'].includes(r.status)));
    const next = await wait(
      (v) => v.status === 'waiting' && v.question?.question_id !== reply.question_id,
    );
    assert.ok(next.question && next.question.text === question);
    assert.equal(next.turn, reply.expected_turn);
    assert.equal((await a.direct(reply)).status, 'observed');
    assert.equal((await b.direct({ ...reply, instruction_id: randomUUID() })).status, 'conflict');
    const second = {
      ...reply,
      question_id: next.question.question_id,
      text: 'Revision 2',
      instruction_id: randomUUID(),
    };
    assert.equal(
      (await b.direct({ ...second, instruction_id: reply.instruction_id })).status,
      'conflict',
    );
    assert.equal(
      (await a.call('task_status', { job_id: f.job.job_id })).question?.question_id,
      second.question_id,
    );
    assert.equal((await b.direct(second)).status, 'submitted');
    const done = await wait((v) => v.status === 'completed');
    assert.deepEqual(
      done.directions?.map((d) => [d.instruction_id, d.status]),
      [
        [reply.instruction_id, 'observed'],
        [second.instruction_id, 'observed'],
      ],
    );
    f.checkedExit();
    assert.equal(prompts.length, 3);
    assert.deepEqual(
      prompts[2]!.filter((m) => m.role === 'tool').map((m) => messageText(m.content)),
      [reply.text, second.text],
    );
  },
);

for (const action of ['stop', 'expire'])
  test('stock Pi leaves a queued steer unobserved on ' + action, { timeout: 60000 }, async (t) => {
    const f = await fixture(t);
    const { a, b, wait, prompts } = f;
    const { reply, steer, stop } = f.commands;
    const { job_id, thread_id } = f.job;
    assert.equal((await a.direct(steer)).status, 'submitted');
    await wait((v) => v.directions?.[0]?.status === 'queued');
    if (action === 'stop') assert.equal((await b.direct(stop)).status, 'submitted');
    else f.expire();
    assert.equal((await a.direct(reply)).status, action === 'stop' ? 'too_late' : 'expired');
    const done = await wait((v) => v.status === (action === 'stop' ? 'cancelled' : 'failed'));
    assert.equal(done.reason, action === 'stop' ? 'cancel_requested' : 'question_expired');
    assert.equal(done.directions?.[0]?.status, 'undelivered');
    if (action === 'stop') assert.equal((await a.direct(stop)).status, 'observed');
    const result = await b.call('task_result', { job_id });
    assert.notEqual(result.complete, true);
    const transcript = await b.call('read_thread', { thread_id, kind: 'direction' });
    const identity = f.checkedExit();
    assert.deepEqual(
      transcript.events.filter((e) => e.data.stage === 'observed').map((e) => [e.origin, e.data]),
      action === 'stop'
        ? [
            [
              'worker',
              { ...identity, action: 'stop', instruction_id: stop.instruction_id, stage: 'observed' },
            ],
          ]
        : [],
    );
    assert.equal(prompts.length, 1);
    const entries = f.session();
    assert.equal(
      entries.some((e) => e.type === 'custom' && e.customType === 'dispatch-answer'),
      false,
    );
    assert.ok(!JSON.stringify(entries).includes(steer.instruction_id));
  });
