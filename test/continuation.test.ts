import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { parseSessionEntries } from '@earendil-works/pi-coding-agent';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { hash } from '../src/http.ts';
import type { TaskEntry } from '../src/journal/tasks.ts';
import type { Identity } from '../src/pi/protocol.ts';

const pair = { model: 'synthetic', effort: 'low' };
const question = 'Which batch?';
const original = 'A'.repeat(4095) + '🧭' + 'B'.repeat(4200) + '\nSend after release.\n';
const corrected = (source: string, answer: string) =>
  'C'.repeat(8400) + '\nCorrection for ' + answer + ' — ' + source + '\n';
const summary = 'Send before release for Batch G.';

type Message = { role: string; content: string | { text: string }[] };
type Prompt = {
  messages: Message[];
  tools: { function: { name: string } }[];
  model: string;
  reasoning_effort: string;
};
function text(m: Message) {
  return typeof m.content === 'string' ? m.content : m.content.map((v) => v.text).join('');
}
async function listen(server: Server, port = 0) {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return addr.port;
}

function provider(cold: boolean) {
  const requests: Prompt[] = [];
  const server = createServer(async (req, res) => {
    if (req.url === '/api/status')
      return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
    if (req.url === '/admin/api/activity') return res.writeHead(404).end();
    assert.equal(req.url, '/v1/chat/completions');
    let raw = '';
    req.setEncoding('utf8');
    for await (const part of req) raw += part;
    const request: Prompt = JSON.parse(raw);
    requests.push(request);
    const call = !cold && requests.length <= 2;
    const read = requests.length === 1;
    // A restarted provider has no cache. It can quote only what the resumed prompt supplies.
    const evidence = request.messages.filter((m) => m.role === 'tool').map(text);
    const delta = call
      ? {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: read ? 'source' : 'clarification',
              type: 'function',
              function: {
                name: read ? 'read' : 'ask',
                arguments: JSON.stringify(read ? { path: 'A.txt' } : { question }),
              },
            },
          ],
        }
      : {
          role: 'assistant',
          content: !cold
            ? original
            : requests.length === 1
              ? corrected(evidence[0]!, evidence[1]!)
              : summary,
        };
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
    for (const choice of [
      { index: 0, delta, finish_reason: null },
      { index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' },
    ])
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'chatcmpl-test',
            object: 'chat.completion.chunk',
            created: 1,
            model: pair.model,
            choices: [choice],
          }) +
          '\n\n',
      );
    res.end('data: [DONE]\n\n');
  });
  async function close() {
    if (!server.listening) return;
    const stopped = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await stopped;
  }
  return { server, requests, close };
}

type Reply = {
  status: string;
  reason?: string;
  job_id: string;
  thread_id: string;
  turn: number;
  predecessor?: string;
  question?: { question_id: string; text: string };
  directions?: { instruction_id: string; status: string }[];
  answer?: string;
  complete?: boolean;
  stop?: string;
  events: TaskEntry[];
  fragment?: { sequence: number; text: string; offset: number };
  position: string;
  next: string | null;
  session: string;
  history: string;
  continuation: { predecessor: string; expected_turn: number; available: boolean };
  tasks: { job_id: string; thread_id: string; turn: number; predecessor?: string }[];
};
type Call = (name: string, args: Record<string, unknown>) => Promise<Reply>;
async function wait(call: Call, job_id: string, status: string) {
  const end = Date.now() + 30000;
  for (;;) {
    const receipt = await call('task_status', { job_id });
    if (receipt.status === status) return receipt;
    assert.ok(
      Date.now() < end && ['accepted', 'running', 'waiting', 'cleaning'].includes(receipt.status),
      receipt.reason ?? receipt.status,
    );
    await delay(50);
  }
}

async function history(call: Call, thread_id: string, cursor?: string) {
  const events: TaskEntry[] = [];
  for (let i = 0; i < 40; i++) {
    const page = await call('read_thread', { thread_id, cursor, assemble: true, limit: 5 });
    assert.equal(page.status, 'ok');
    assert.equal(page.session, 'present');
    assert.equal(page.history, 'present');
    events.push(...page.events);
    if (page.next === null) return { events, position: page.position };
    assert.notEqual(page.next, cursor);
    cursor = page.next;
  }
  assert.fail('Thread pages did not terminate');
}

test(
  'a cold service and stock Pi resume the winning correction with earlier evidence and stable positions',
  { timeout: 90000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'task-continuation-'));
    const workspace = join(root, 'workspace'),
      state = join(root, 'state'),
      settings = join(root, '.omlx');
    for (const dir of [workspace, state, settings]) mkdirSync(dir, { mode: 0o700 });
    const source = 'Revision 1. Send before release. Record ' + randomUUID();
    writeFileSync(join(workspace, 'A.txt'), source);
    const token = randomUUID(),
      foreign = randomUUID(),
      file = join(root, 'token');
    writeFileSync(file, token, { mode: 0o600 });
    const initial = provider(false),
      cold = provider(true);
    const clients: Client[] = [];
    let child: ChildProcess | undefined;
    async function stop() {
      if (!child || child.exitCode !== null || child.signalCode !== null) return;
      const exit = once(child, 'exit');
      child.kill('SIGTERM');
      await exit;
    }
    t.after(async () => {
      await Promise.all(clients.map((c) => c.close()));
      await stop();
      await initial.close();
      await cold.close();
      rmSync(root, { recursive: true, force: true });
    });
    const inferencePort = await listen(initial.server);
    writeFileSync(
      join(settings, 'settings.json'),
      JSON.stringify({ server: { port: inferencePort }, auth: { api_key: 'synthetic' } }),
    );
    const probe = createServer();
    const port = await listen(probe);
    await new Promise<void>((done) => probe.close(() => done()));
    const task = {
      version: 1,
      workspace,
      tools: ['ask', 'read'],
      duties: 'Check release timing.',
      rules: 'No edits.',
      defaults: pair,
      permitted: [pair],
      supported: [pair],
    };
    writeFileSync(
      join(state, 'config.json'),
      JSON.stringify({
        port,
        model: pair.model,
        clients: [token, foreign].map((value, i) => ({
          client: 'caller',
          project: i ? 'other' : 'shared',
          sha256: hash(value),
          task,
        })),
      }),
    );
    async function boot() {
      child = spawn(process.execPath, ['src/main.ts', state], {
        env: { HOME: root, TMPDIR: root, PATH: dirname(process.execPath) + ':/usr/bin:/bin' },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      const [line] = await once(child.stdout!, 'data', { signal: AbortSignal.timeout(15000) });
      assert.match(String(line), /Dispatch ready/);
    }
    const url = 'http://127.0.0.1:' + port + '/task/v1/mcp';
    async function open(denied = false): Promise<Call> {
      const client = new Client({ name: 'continuation', version: '1' });
      clients.push(client);
      await client.connect(
        denied
          ? new StreamableHTTPClientTransport(new URL(url), {
              requestInit: { headers: { authorization: 'Bearer ' + foreign } },
            })
          : new StdioClientTransport({
              command: process.execPath,
              args: [resolve('scripts/connection/task.ts'), url, file, root],
            }),
      );
      return async (name, args) => {
        const reply = await client.callTool({ name, arguments: args });
        assert.ok(!reply.isError && reply.structuredContent, name);
        return reply.structuredContent as Reply;
      };
    }

    await boot();
    const a = await open();
    const input = { brief: 'Read A.txt once. Ask which batch and report when to send.' };
    const first = await a('start_task', input);
    assert.equal(first.status, 'accepted');
    const { thread_id, job_id } = first;
    const waiting = await wait(a, job_id, 'waiting');
    assert.equal(waiting.question?.text, question);
    const target = { job_id, expected_turn: 1 };
    const steer = {
      ...target,
      action: 'steer',
      instruction_id: randomUUID(),
      text: 'Keep the condition.',
    };
    const answer = {
      ...target,
      action: 'answer',
      instruction_id: randomUUID(),
      text: 'Batch G',
      question_id: waiting.question!.question_id,
    };
    assert.equal((await a('direct_task', steer)).status, 'submitted');
    assert.equal((await a('direct_task', answer)).status, 'submitted');
    const completed = await wait(a, job_id, 'completed');
    assert.deepEqual(
      completed.directions?.map((d) => [d.instruction_id, d.status]),
      [
        [steer.instruction_id, 'observed'],
        [answer.instruction_id, 'observed'],
      ],
    );
    const previous = await a('task_result', { job_id });
    assert.equal(previous.answer, original);
    assert.equal(previous.complete, true);
    const before = await history(a, thread_id);
    const last = before.events.at(-1)!;
    const selection = { thread_id, sequence: last.sequence };
    const head = await a('read_thread', selection);
    assert.ok(head.fragment && head.next);
    assert.deepEqual(head.continuation, { predecessor: job_id, expected_turn: 1, available: true });
    const dir = join(state, 'sessions', thread_id);
    const session = () => {
      const files = readdirSync(dir).filter((name) => name.endsWith('.jsonl'));
      assert.equal(files.length, 1);
      return parseSessionEntries(readFileSync(join(dir, files[0]!), 'utf8'));
    };
    const prior = session();
    assert.equal(prior[0]?.id, thread_id);
    assert.equal(initial.requests.length, 3);

    await stop();
    await initial.close();
    await listen(cold.server, inferencePort);
    await boot();
    const [b, denied] = await Promise.all([open(), open(true)]);
    const follow = {
      predecessor: job_id,
      expected_turn: 1,
      brief: 'Correct the timing using the previous evidence.',
    };
    assert.deepEqual(await denied('follow_up_task', { ...follow, client_request_id: randomUUID() }), {
      status: 'not_found',
    });
    assert.deepEqual(await denied('read_thread', { thread_id, cursor: before.position }), {
      status: 'not_found',
    });
    const stale = await b('follow_up_task', { ...follow, expected_turn: 2 });
    assert.equal(stale.status, 'conflict');
    assert.equal(stale.reason, 'stale_predecessor');
    assert.deepEqual(session(), prior);
    assert.equal(cold.requests.length, 0);

    const other = { ...follow, brief: 'Recheck the date against the earlier quotation.' };
    const contenders = await Promise.all([a('follow_up_task', follow), b('follow_up_task', other)]);
    const winner = contenders.findIndex((r) => r.status === 'accepted');
    assert.ok(winner >= 0, contenders.map((r) => r.reason ?? r.status).join(', '));
    const second = contenders[winner]!,
      loser = contenders[1 - winner]!;
    assert.equal(loser.status, 'conflict');
    assert.equal(loser.reason, 'stale_predecessor');
    assert.equal(second.thread_id, thread_id);
    assert.notEqual(second.job_id, job_id);
    assert.equal(second.turn, 2);
    assert.equal(second.predecessor, job_id);
    await wait(b, second.job_id, 'completed');
    const result = await b('task_result', { job_id: second.job_id });
    assert.equal(result.answer, corrected(source, answer.text));
    assert.equal(result.turn, 2);
    assert.equal(result.stop, 'stop');
    assert.equal(result.complete, true);
    assert.deepEqual(await b('task_result', { job_id }), previous);
    assert.equal((await a('direct_task', answer)).status, 'observed');

    // A selection left mid-event before the restart must still end in turn one.
    const tail = await b('read_thread', { ...selection, cursor: head.next });
    assert.equal(tail.job_id, job_id);
    assert.deepEqual(tail.continuation, {
      predecessor: second.job_id,
      expected_turn: 2,
      available: true,
    });
    assert.equal(tail.next, null);
    assert.equal(tail.fragment?.offset, head.fragment.text.length);
    assert.deepEqual(JSON.parse(head.fragment.text + tail.fragment!.text), last);
    const delta = await history(a, thread_id, before.position);
    const all = await history(b, thread_id);
    assert.equal(delta.position, all.position);
    assert.deepEqual([...before.events, ...delta.events], all.events);
    assert.ok(delta.events.length && delta.events.every((e) => e.turn === 2 && e.job === second.job_id));
    assert.ok(before.events.every((e) => e.turn === 1 && e.job === job_id));
    assert.ok(all.events.every((e, i) => e.thread === thread_id && e.sequence === i + 1));
    assert.deepEqual((await history(a, thread_id, all.position)).events, []);
    assert.equal(cold.requests.length, 1);

    // Continue from a non-initial predecessor with a second saved snapshot.
    const final = { brief: 'Summarize the corrected timing.' };
    const third = await a('follow_up_task', {
      ...final,
      predecessor: second.job_id,
      expected_turn: 2,
    });
    assert.equal(third.status, 'accepted', third.reason);
    assert.equal(third.predecessor, second.job_id);
    assert.equal(third.thread_id, thread_id);
    assert.equal(third.turn, 3);
    await wait(b, third.job_id, 'completed');
    assert.equal((await b('task_result', { job_id: third.job_id })).answer, summary);
    assert.deepEqual(await a('task_result', { job_id: second.job_id }), result);
    const finalDelta = await history(b, thread_id, all.position);
    assert.ok(
      finalDelta.events.length && finalDelta.events.every((e) => e.turn === 3 && e.job === third.job_id),
    );
    const full = await history(a, thread_id);
    assert.deepEqual([...all.events, ...finalDelta.events], full.events);
    assert.ok(full.events.every((e, i) => e.sequence === i + 1));
    const found = await b('find_tasks', {});
    assert.deepEqual(
      found.tasks.map((task) => [task.thread_id, task.turn, task.job_id, task.predecessor]),
      [
        [thread_id, 3, third.job_id, second.job_id],
        [thread_id, 2, second.job_id, job_id],
        [thread_id, 1, job_id, undefined],
      ],
    );
    assert.deepEqual((await denied('find_tasks', {})).tasks, []);
    const db = new DatabaseSync(join(state, 'dispatch.sqlite'), { readOnly: true });
    try {
      const rows = db
        .prepare(
          'SELECT e.entry FROM task_events e JOIN task_jobs t ON t.job=e.job ORDER BY t.turn,e.sequence',
        )
        .all();
      assert.deepEqual(
        full.events,
        rows.map((r) => JSON.parse(String(r.entry))),
      );
      const launches = db
        .prepare("SELECT detail FROM events WHERE kind='launch' ORDER BY seq")
        .all()
        .map((r) => JSON.parse(String(r.detail)));
      assert.deepEqual(
        launches.map((l) => [l.job, l.thread, l.turn, l.launch]),
        [
          [job_id, thread_id, 1, before.events[0]!.launch],
          [second.job_id, thread_id, 2, delta.events[0]!.launch],
          [third.job_id, thread_id, 3, finalDelta.events[0]!.launch],
        ],
      );
      assert.equal(new Set(launches.map((l) => l.launch)).size, 3);
    } finally {
      db.close();
    }

    const after = session();
    assert.deepEqual(after.slice(0, prior.length), prior);
    const markers = after.flatMap((e) =>
      e.type === 'custom' && e.customType === 'dispatch-session' ? [e.data as Identity] : [],
    );
    assert.deepEqual(
      markers.map((m) => [m.thread, m.job, m.turn, m.launch]),
      [before, delta, finalDelta].map(({ events: [e] }) => [e!.thread, e!.job, e!.turn, e!.launch]),
    );
    assert.equal(after.filter((e) => e.type === 'custom' && e.customType === 'dispatch-read').length, 1);
    assert.equal(
      after.filter((e) => e.type === 'custom' && e.customType === 'dispatch-answer').length,
      1,
    );
    assert.equal(cold.requests.length, 2);
    const resumed = cold.requests[0]!,
      previousPrompt = initial.requests[2]!;
    assert.equal(resumed.model, pair.model);
    assert.equal(resumed.reasoning_effort, pair.effort);
    assert.deepEqual(
      resumed.tools.map((t) => t.function.name),
      ['ask', 'read'],
    );
    assert.deepEqual(resumed.tools, previousPrompt.tools);
    assert.deepEqual(resumed.messages.slice(0, -2), previousPrompt.messages);
    assert.deepEqual(
      resumed.messages.map((m) => m.role),
      ['system', 'user', 'assistant', 'tool', 'assistant', 'tool', 'user', 'assistant', 'user'],
    );
    assert.deepEqual(JSON.parse(text(resumed.messages[1]!)), input);
    assert.equal(text(resumed.messages[3]!), source);
    assert.equal(text(resumed.messages[5]!), answer.text);
    assert.equal(JSON.parse(text(resumed.messages[6]!)).instruction_id, steer.instruction_id);
    assert.equal(text(resumed.messages[7]!), original);
    assert.deepEqual(JSON.parse(text(resumed.messages[8]!)), {
      brief: winner === 0 ? follow.brief : other.brief,
    });
    const lastPrompt = cold.requests[1]!;
    assert.deepEqual(lastPrompt.messages.slice(0, -2), resumed.messages);
    assert.equal(text(lastPrompt.messages.at(-2)!), result.answer);
    assert.deepEqual(JSON.parse(text(lastPrompt.messages.at(-1)!)), final);
  },
);
