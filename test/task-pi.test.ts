import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RpcClient } from '@earendil-works/pi-coding-agent';
import { directionChannel } from '../src/pi/directions.ts';
import { readSource } from '../src/pi/extension.ts';
import type { TaskLaunch, TaskEvent, TaskOutcome, TaskMessage } from '../src/pi/protocol.ts';
import { inspectSession } from '../src/pi/session.ts';
import { prepare, verify } from '../src/pi/startup.ts';

const parts = ['☀'.repeat(8191), '😀', ' and e\u0301. If they refer to the same release.\n'];
const answer = parts.join('');
const read = {
  index: 0,
  id: 'call_A',
  type: 'function',
  function: { name: 'read', arguments: '{"path":"A.txt"}' },
};
const source = 'Revision A says “before release”.';
const input = {
  brief: 'Compare the clauses.',
  sources: ['A.txt'],
  method: {
    name: 'comparison',
    version: '1',
    instructions: 'Quote the text.',
    resources: ['Appendix'],
    taskEligible: true as const,
  },
  checks: ['Check dates.'],
  integrator: 'team',
  output: 'One paragraph.',
  limits: ['Read only.'],
  reserved: ['Decision.'],
};

function stream(res: ServerResponse, chunks: unknown[], stop?: string) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
  const write = (delta: unknown, finish_reason: string | null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-example',
          object: 'chat.completion.chunk',
          created: 1,
          model: 'synthetic',
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    );
  for (const delta of chunks) write(delta, null);
  if (stop) {
    write({}, stop);
    res.end('data: [DONE]\n\n');
  }
}

async function fixture(t: TestContext, serve: (res: ServerResponse, index: number) => void) {
  const root = mkdtempSync(join(tmpdir(), 'task-pi-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  writeFileSync(join(workspace, 'A.txt'), source);
  writeFileSync(join(workspace, 'AGENTS.md'), 'forbidden-project');
  mkdirSync(join(workspace, '.pi'));
  writeFileSync(
    join(workspace, '.pi', 'settings.json'),
    JSON.stringify({
      retry: { enabled: true, provider: { maxRetries: 2 } },
      compaction: { enabled: true },
    }),
  );
  const captures: any[] = [];
  const server = createServer(async (req, res) => {
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer synthetic-provider');
    let text = '';
    req.setEncoding('utf8');
    for await (const c of req) text += c;
    captures.push(JSON.parse(text));
    serve(res, captures.length);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const { port } = address;
  function setup() {
    const home = mkdtempSync(join(root, 'home-'));
    const launch: TaskLaunch = {
      job: randomUUID(),
      thread: randomUUID(),
      turn: 1,
      launch: randomUUID(),
      model: 'synthetic',
      baseUrl: 'http://127.0.0.1:' + port + '/v1',
      apiKey: 'synthetic-provider',
      sessionDir: join(root, randomUUID()),
      brief: {
        model: 'synthetic',
        effort: 'low',
        workspace,
        tools: ['read'],
        duties: 'TASK duties',
        rules: 'Project rules',
        input,
      },
    };
    return { home, launch };
  }
  return { root, setup, captures, workspace };
}

async function run(
  home: string,
  launch: TaskLaunch,
  abort?: Promise<void>,
  entry = new URL('../src/pi/run.ts', import.meta.url),
) {
  const child = fork(entry, [], {
    execArgv: [],
    cwd: home,
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: {
      HOME: home,
      TMPDIR: home,
      PATH: dirname(process.execPath) + ':/usr/bin:/bin',
      CALLER_HISTORY: 'forbidden-history',
      DISPATCH_TOKEN: 'forbidden-service',
    },
  });
  const events: TaskEvent[] = [];
  const outcome: TaskOutcome = {};
  child.on('message', (msg: TaskMessage) => {
    if (msg.kind === 'event') events.push(msg.detail);
    else Object.assign(outcome, msg.detail);
  });
  const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
  try {
    child.send(launch);
    abort?.then(() => child.connected && child.send('cancel'));
    const [code] = await once(child, 'close');
    assert.equal(code, 0);
    for (const [i, e] of events.entries()) {
      assert.equal(e.launch, launch.launch);
      assert.equal(e.job, launch.job);
      assert.equal(e.thread, launch.thread);
      assert.equal(e.turn, launch.turn);
      assert.equal(e.sequence, i + 1);
    }
    return { events, outcome };
  } finally {
    clearTimeout(timer);
  }
}

test('private RPC verifies a fresh low effort session, reads one source and preserves the final qualification', async (t) => {
  const { root, workspace, setup, captures } = await fixture(t, (res, i) => {
    if (i === 1) stream(res, [{ role: 'assistant', tool_calls: [read] }], 'tool_calls');
    else
      stream(
        res,
        parts.map((content) => ({ role: 'assistant', content })),
        i === 2 ? 'stop' : 'length',
      );
  });
  const first = setup();
  const { events, outcome } = await run(first.home, first.launch);
  assert.deepEqual(outcome, { answer, stop: 'stop' });
  assert.deepEqual(
    events.map((e) => e.kind),
    [
      'session',
      'message',
      'attempt',
      'attempt',
      'message',
      'tool_call',
      'operation',
      'tool_result',
      'attempt',
      'attempt',
      'message',
    ],
  );
  assert.deepEqual(
    events.filter((e) => e.kind === 'attempt').map((e) => [e.data.attempt, e.data.phase]),
    [
      [1, 'start'],
      [1, 'response'],
      [2, 'start'],
      [2, 'response'],
    ],
  );
  assert.deepEqual(
    events
      .filter((e) => e.kind === 'operation' || e.kind === 'tool_call' || e.kind === 'tool_result')
      .map((e) => e.data.operation),
    ['call_A', 'call_A', 'call_A'],
  );
  assert.deepEqual(events.at(-1)?.data, {
    role: 'assistant',
    text: answer,
    stop: 'stop',
    hasToolCall: false,
  });
  assert.deepEqual(events[0]?.data, {
    session: first.launch.thread,
    model: 'synthetic',
    provider: 'local',
    effort: 'low',
    agentRetry: false,
    providerRetries: 0,
    compaction: false,
    contextWindow: 8192,
    maxTokens: 2048,
  });
  const next = setup();
  next.launch.brief.tools = [];
  const second = await run(next.home, next.launch);
  assert.deepEqual(second.outcome, { answer, stop: 'length' });
  assert.notEqual(first.launch.thread, next.launch.thread);
  assert.equal(second.events[0]?.kind, 'session');
  assert.deepEqual(second.events.at(-1)?.data, {
    role: 'assistant',
    text: answer,
    stop: 'length',
    hasToolCall: false,
  });
  assert.equal(captures.length, 3);
  for (const [i, body] of captures.entries()) {
    assert.equal(body.model, 'synthetic');
    assert.equal(body.reasoning_effort, 'low');
    assert.equal(body.max_tokens, 2048);
    assert.deepEqual(
      (body.tools ?? []).map((tool: any) => tool.function.name),
      i === 2 ? [] : ['read'],
    );
    assert.deepEqual(body.messages[0], { role: 'system', content: 'TASK duties\n\nProject rules' });
    const text = body.messages[1].content;
    assert.deepEqual(JSON.parse(typeof text === 'string' ? text : text[0].text), input);
    assert.doesNotMatch(JSON.stringify(body), /forbidden-|synthetic-provider|AGENTS\.md/);
    assert.equal(body.messages.length, i === 1 ? 4 : 2);
    assert.equal(JSON.stringify(body).includes(source), i === 1);
  }
  const { thread, sessionDir } = first.launch;
  const binding = { scope: 'same', workspace, thread, sessionDir };
  const path = join(sessionDir, readdirSync(sessionDir).find((p) => p.endsWith('.jsonl'))!);
  const before = readFileSync(path);
  assert.equal(inspectSession('same', binding), 'present');
  const alias = join(root, 'alias');
  symlinkSync(root, alias);
  const aliased = { ...binding, sessionDir: join(alias, basename(sessionDir)) };
  assert.equal(inspectSession('same', aliased), 'present');
  assert.equal(inspectSession('foreign', aliased), 'uncertain');
  assert.equal(inspectSession('same', { ...aliased, workspace: root }), 'uncertain');
  assert.equal(inspectSession('foreign', binding), 'uncertain');
  assert.equal(inspectSession('same', { ...binding, workspace: root }), 'uncertain');
  assert.equal(inspectSession('same', { ...binding, thread: next.launch.thread }), 'uncertain');
  assert.deepEqual(readFileSync(path), before);
  rmSync(path);
  assert.equal(inspectSession('same', binding), 'uncertain');
  assert.equal(inspectSession('same', { ...binding, expired: true }), 'expired');
  assert.equal(captures.length, 3);
  assert.equal(await readSource(workspace, 'A.txt'), source);
  symlinkSync(root, join(workspace, 'outside'));
  for (const name of ['.', join(workspace, 'A.txt'), '../workspace/A.txt', 'outside/workspace/A.txt'])
    await assert.rejects(readSource(workspace, name));
});

test('withdrawal preserves partial assistant text and reports the aborted stop', async (t) => {
  const sent = Promise.withResolvers<void>();
  const { setup, captures } = await fixture(t, (res) => {
    stream(res, [{ role: 'assistant', content: 'partial answer' }]);
    sent.resolve();
  });
  const { home, launch } = setup();
  const { outcome } = await run(
    home,
    launch,
    sent.promise.then(() => delay(300)),
  );
  assert.deepEqual(outcome, { answer: 'partial answer', stop: 'aborted', failure: 'worker_error' });
  assert.equal(captures.length, 1);
});

test('authorized startup is compared against effective state before any prompt, independently of the caller', async (t) => {
  const { setup, captures } = await fixture(t, (res) =>
    stream(res, [{ role: 'assistant', content: 'ok' }], 'stop'),
  );
  const { launch, home } = setup();
  const client = prepare(launch, home);
  const models = join(home, 'agent', 'models.json');
  const settings = join(home, 'agent', 'settings.json');
  for (const file of [models, settings]) {
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.ok(!readFileSync(file, 'utf8').includes(launch.apiKey));
  }
  const profile = JSON.parse(readFileSync(models, 'utf8')).providers.local;
  assert.equal(profile.apiKey, '$DISPATCH_INFERENCE_KEY');
  assert.equal(profile.baseUrl, launch.baseUrl);
  assert.equal(profile.models[0].thinkingLevelMap.low, 'low');
  assert.deepEqual(JSON.parse(readFileSync(settings, 'utf8')), {
    retry: { enabled: false, provider: { maxRetries: 0 } },
    compaction: { enabled: false },
    cacheWarming: 'off',
  });
  mkdirSync(join(launch.sessionDir, '.pi'));
  writeFileSync(
    join(launch.sessionDir, '.pi', 'settings.json'),
    JSON.stringify({
      retry: { enabled: true, provider: { maxRetries: 1 } },
      compaction: { enabled: true },
    }),
  );
  await client.start();
  try {
    await verify(client, launch);
    await assert.rejects(verify(client, { ...launch, model: 'wrong' }));
    await assert.rejects(verify(client, { ...launch, thread: randomUUID() }));
    await assert.rejects(verify(client, { ...launch, baseUrl: 'http://127.0.0.1:1/v1' }));
    await assert.rejects(
      verify(client, { ...launch, limits: { contextWindow: 8192, maxTokens: 1024 } }),
    );
    await assert.rejects(
      verify(client, { ...launch, limits: { contextWindow: 4096, maxTokens: 2048 } }),
    );
    await client.setThinkingLevel('high');
    await assert.rejects(verify(client, launch));
    await client.setThinkingLevel('low');
    await verify(client, launch);
    await client.setAutoCompaction(true);
    await assert.rejects(verify(client, launch));
  } finally {
    await client.stop();
  }
  for (const overrides of [
    { retry: { enabled: true, provider: { maxRetries: 0 } } },
    { retry: { enabled: false, provider: { maxRetries: 1 } } },
    { cacheWarming: 'idle' },
  ]) {
    const { launch, home } = setup();
    const client = prepare(launch, home);
    const file = join(home, 'agent', 'settings.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...overrides }));
    await client.start();
    try {
      await assert.rejects(verify(client, launch));
    } finally {
      await client.stop();
    }
  }
  assert.equal(captures.length, 0);
  for (const changes of [
    { baseUrl: 'https://example.invalid/v1' },
    { model: 'other' },
    { brief: { ...launch.brief, effort: 'unknown' } },
    { brief: { ...launch.brief, input: { brief: 'test', effort: 'high' } } },
  ]) {
    const item = setup();
    assert.throws(() => prepare({ ...item.launch, ...changes } as TaskLaunch, item.home));
  }
});

test('enabled compaction on a disposable RPC control emits the observed compaction boundaries', async (t) => {
  const { setup, captures } = await fixture(t, (res) =>
    stream(res, [{ role: 'assistant', content: 'word '.repeat(150) }], 'stop'),
  );
  const { home, launch } = setup();
  const { events } = await run(
    home,
    launch,
    undefined,
    new URL('./task-pi-control.ts', import.meta.url),
  );
  const observed = events.filter((e) => e.kind === 'compaction').map((event) => event.data);
  assert.deepEqual(observed.slice(0, 2), [
    { phase: 'start', reason: 'threshold' },
    { phase: 'end', reason: 'threshold', aborted: false },
  ]);
  assert.ok(captures.length > 2);
});

test('private provider errors stay out of IPC text and observations', async (t) => {
  const { setup, captures } = await fixture(t, (res) => {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'synthetic-provider private-diagnostic' } }));
  });
  const { home, launch } = setup();
  const response = await run(home, launch);
  assert.equal(response.outcome.failure, 'worker_error');
  assert.equal(response.outcome.stop, 'error');
  assert.doesNotMatch(JSON.stringify(response), /private-diagnostic|synthetic-provider/);
  assert.equal(captures.length, 1);
});

test('Pi steering evidence must include the exact instruction and turn even if the RPC reply is delayed', async (t) => {
  const { setup, captures } = await fixture(t, () => assert.fail('Unexpected prompt'));
  const { home, launch } = setup();
  const { job, thread, turn } = launch;
  const client = new RpcClient();
  const sent = Promise.withResolvers<string>();
  const queued = Promise.withResolvers<'queued'>();
  const stages: string[] = [];
  client.steer = async (wire) => {
    sent.resolve(wire);
    return queued.promise;
  };
  const channel = directionChannel(
    launch,
    home,
    new AbortController().signal,
    client,
    (event) => {
      assert.ok(event.kind === 'direction');
      stages.push(event.data.stage);
    },
    () => assert.fail('Unexpected channel failure'),
  );
  assert.ok(channel.verified());
  channel.started();
  const steer = {
    job,
    thread,
    turn,
    launch: launch.launch,
    action: 'steer' as const,
    instruction_id: randomUUID(),
    text: 'Check the timing.',
  };
  channel.accept(steer);
  const wire = await sent.promise;
  const observe = (content: string) =>
    channel.event({ type: 'message_end', message: { role: 'user', content, timestamp: 1 } });
  assert.deepEqual(JSON.parse(wire), steer);
  observe(steer.text);
  observe(wire.replace(steer.instruction_id, randomUUID()));
  observe(JSON.stringify({ ...JSON.parse(wire), turn: 2 }));
  assert.deepEqual(stages, []);
  observe(wire);
  assert.deepEqual(stages, ['observed']);
  queued.resolve('queued');
  await delay(0);
  observe(wire);
  assert.deepEqual(stages, ['observed']);
  assert.equal(captures.length, 0);
  channel.close();
});
