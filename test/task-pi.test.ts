import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { once } from 'node:events';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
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
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { directionChannel } from '../src/pi/directions.ts';
import { execute } from '../src/pi/execute.ts';
import taskTools, { readSource } from '../src/pi/extension.ts';
import { readMaterial } from '../src/pi/materials.ts';
import type { TaskLaunch, TaskEvent, TaskOutcome, TaskMessage } from '../src/pi/protocol.ts';
import { digest, inspectSession, latestLaunch, resumeIssue } from '../src/pi/session.ts';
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

test('Pi observes only the configured completions POST and closes an abandoned invocation first', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'task-endpoint-'));
  const env = process.env;
  t.after(() => {
    process.env = env;
    rmSync(home, { recursive: true, force: true });
  });
  process.env = {
    HOME: home,
    PI_CODING_AGENT_DIR: home,
    DISPATCH_WORKSPACE: home,
    DISPATCH_TURN: JSON.stringify({ model: 'synthetic' }),
  };
  for (const port of [80, 12345]) {
    const baseUrl = 'http://127.0.0.1:' + port + '/v1';
    const hooks = new Map<string, (...args: unknown[]) => void>();
    const entries: unknown[] = [];
    taskTools({
      on: (name: string, hook: (...args: unknown[]) => void) => hooks.set(name, hook),
      getActiveTools: () => [],
      getAllTools: () => [],
      appendEntry: (name: string, data: unknown) => {
        if (name !== 'dispatch-session') entries.push(data);
      },
    } as unknown as Parameters<typeof taskTools>[0]);
    const fire = (name: string, ...args: unknown[]) => hooks.get(name)!(...args);
    try {
      fire('session_start', {}, { cwd: home, isProjectTrusted: () => false, model: { baseUrl } });
      const endpoint = baseUrl + '/chat/completions';
      function publish(url: string, method = 'POST') {
        const request = new Request(url, { method });
        const { origin, pathname, search } = new URL(request.url);
        channel('undici:request:create').publish({
          request: { method, origin, path: pathname + search },
        });
      }
      fire('before_provider_request');
      publish(endpoint, 'GET');
      publish(endpoint + '?other');
      publish(endpoint + '/other');
      publish(endpoint.replace('127.0.0.1', '127.0.0.2'));
      publish(endpoint.replace(':' + port, ':54321'));
      fire('before_provider_request');
      publish(endpoint);
      fire('before_provider_request');
      fire('message_end', { message: { role: 'assistant', stopReason: 'error' } });
      assert.deepEqual(entries, [
        { phase: 'start', attempt: 1 },
        { phase: 'gap', invocation: 1, gap: 'missing_request', model: 'synthetic' },
        { phase: 'start', attempt: 2 },
        {
          phase: 'request',
          invocation: 2,
          attempt: 1,
          model: 'synthetic',
          started_ms: (entries[3] as { started_ms: number }).started_ms,
        },
        {
          phase: 'result',
          invocation: 2,
          attempt: 1,
          model: 'synthetic',
          status: null,
          requestId: undefined,
          total_input: null,
          cached_input: null,
          fresh_input: null,
          output: null,
          first_token_ms: null,
          gap: 'missing_headers',
        },
        { phase: 'start', attempt: 3 },
        { phase: 'gap', invocation: 3, gap: 'missing_request', model: 'synthetic' },
      ]);
      assert.equal(typeof entries[3]!.started_ms, 'number');
    } finally {
      fire('session_shutdown');
    }
  }
});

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
  const { snapshot, ...original } = outcome;
  assert.match(snapshot!, /^[0-9a-f]{64}$/);
  assert.deepEqual(original, { answer, stop: 'stop' });
  assert.deepEqual(
    events.map((e) => e.kind),
    [
      'session',
      'message',
      'attempt',
      'measurement',
      'attempt',
      'measurement',
      'message',
      'tool_call',
      'operation',
      'tool_result',
      'attempt',
      'measurement',
      'attempt',
      'measurement',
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

function successor(launch: TaskLaunch, snapshot: string, brief: string): TaskLaunch {
  return {
    ...launch,
    turn: launch.turn + 1,
    job: randomUUID(),
    launch: randomUUID(),
    brief: { ...launch.brief, input: { brief } },
    resume: { predecessor: launch.job, snapshot },
  };
}

test('a material read requires a declared path and an exact UTF-8 revision line', async (t) => {
  const { workspace } = await fixture(t, () => assert.fail('No inference needed'));
  const requested = { path: 'A.txt', revision: '1' };
  const file = join(workspace, requested.path);
  const get = (path: string) => readMaterial(workspace, path, [requested]);
  for (const path of ['AGENTS.md', './A.txt', '../A.txt', file]) {
    const result = await get(path);
    assert.deepEqual(result.details, { reason: 'undeclared_material' });
    assert.equal(result.isError, true);
  }
  for (const body of [
    '',
    'Revision: 10\nPRIVATE',
    'Revision: 1 \nPRIVATE',
    'Revision: 1\rPRIVATE',
    '\ufeffRevision: 1\nPRIVATE',
  ]) {
    writeFileSync(file, body);
    const result = await get(requested.path);
    assert.deepEqual(result.details, { ...requested, reason: 'wrong_revision' });
    assert.equal(result.isError, true);
    assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  }
  writeFileSync(file, Buffer.concat([Buffer.from('Revision: 1\n'), Buffer.of(0xff)]));
  assert.deepEqual((await get(requested.path)).details, { ...requested, reason: 'file_unavailable' });
  rmSync(file);
  assert.deepEqual((await get(requested.path)).details, { ...requested, reason: 'missing_file' });
  symlinkSync('AGENTS.md', file);
  const blocked = await get(requested.path);
  assert.deepEqual(blocked.details, { ...requested, reason: 'file_unavailable' });
  assert.ok(!JSON.stringify(blocked).includes('forbidden-project'));
});

test('a substituted material declaration stops Pi before the first request', async (t) => {
  const { setup, captures } = await fixture(t, () => assert.fail('Unexpected prompt'));
  const { home, launch } = setup();
  launch.brief.input = { brief: 'Check A.', materials: [{ path: 'A.txt', revision: '1' }] };
  const client = prepare(launch, home);
  const file = join(home, 'agent', 'materials.json');
  assert.equal(statSync(file).mode & 0o777, 0o600);
  writeFileSync(file, JSON.stringify([{ path: 'B.txt', revision: '1' }]));
  await client.start();
  try {
    await assert.rejects(verify(client, launch), { message: 'materials_changed' });
    assert.equal(captures.length, 0);
  } finally {
    await client.stop();
  }
});

test('stock Pi enforces the current material list on inherited and replacement reads', async (t) => {
  const a = { path: 'A.txt', revision: '1' };
  const b = { path: 'B.txt', revision: '2' };
  const first = 'Revision: 1\r\nEarlier text 🧭  \r\n';
  const second = 'Revision: 2\nRevised text.\n';
  const { setup, workspace, captures } = await fixture(t, (res, n) => {
    if (n === 1 || n === 3 || n === 5) {
      const paths = n === 1 ? [a.path] : [a.path, b.path];
      const tool_calls = paths.map((path, index) => ({
        ...read,
        index,
        id: 'read_' + n + '_' + index,
        function: { name: 'read', arguments: JSON.stringify({ path }) },
      }));
      stream(res, [{ role: 'assistant', tool_calls }], 'tool_calls');
    } else stream(res, [{ role: 'assistant', content: 'Checked.' }], 'stop');
  });
  writeFileSync(join(workspace, a.path), first);
  writeFileSync(join(workspace, b.path), second);
  const { launch, home } = setup();
  launch.brief.input = { brief: 'Check the given revision.', materials: [a] };
  const one = await run(home, launch);
  assert.ok(one.outcome.snapshot);
  // Concurrent reads can finish in the opposite order to their calls.
  const reads = (events: TaskEvent[]) =>
    new Map(events.filter((e) => e.kind === 'tool_result').map((e) => [e.data.operation, e.data]));
  const ok = (details: typeof a, text: string) => ({ content: [{ type: 'text', text }], details });
  assert.deepEqual(reads(one.events).get('read_1_0')?.result, ok(a, first));
  const two = successor(launch, one.outcome.snapshot, 'Check again.');
  two.brief.inheritedMaterials = [a];
  writeFileSync(join(workspace, a.path), 'Revision: 2\nPRIVATE-REPLACEMENT');
  const inherited = await run(setup().home, two);
  const gaps = reads(inherited.events);
  assert.equal(gaps.size, 2);
  for (const [id, details] of [
    ['read_3_0', { ...a, reason: 'wrong_revision' }],
    ['read_3_1', { reason: 'undeclared_material' }],
  ] as const) {
    assert.equal(gaps.get(id)?.isError, true);
    assert.deepEqual(gaps.get(id)?.result, {
      isError: true,
      details,
      content: [{ type: 'text', text: JSON.stringify(details) }],
    });
  }
  assert.doesNotMatch(JSON.stringify(captures), /PRIVATE-REPLACEMENT|Revised text/);
  assert.equal(inherited.outcome.snapshot, undefined);
  assert.equal(inherited.outcome.refusal, 'materials_incomplete');
  // The incomplete attempt left the original session intact. Probe the
  // explicit replacement list independently against that same snapshot.
  const alternate = successor(launch, one.outcome.snapshot, 'Use the new revision.');
  alternate.brief.input.materials = [b];
  const replacement = await run(setup().home, alternate);
  const results = reads(replacement.events);
  assert.equal(results.size, 2);
  assert.equal(results.get('read_5_0')?.isError, true);
  assert.equal(results.get('read_5_1')?.isError, false);
  assert.deepEqual(results.get('read_5_1')?.result, ok(b, second));
  assert.equal(captures.length, 6);
  for (const body of captures) assert.deepEqual(body.tools, captures[0].tools);
  assert.doesNotMatch(JSON.stringify(captures), /PRIVATE-REPLACEMENT/);
});

test('stock Pi appends to the bound session and rechecks the actual previous turn', async (t) => {
  const { setup, captures, workspace } = await fixture(t, (res, n) => {
    if (n === 1) stream(res, [{ role: 'assistant', tool_calls: [read] }], 'tool_calls');
    else stream(res, [{ role: 'assistant', content: 'answer ' + n }], 'stop');
  });
  const { home, launch } = setup();
  const first = await run(home, launch);
  assert.ok(first.outcome.snapshot);
  const path = join(
    launch.sessionDir,
    readdirSync(launch.sessionDir).find((f) => f.endsWith('.jsonl'))!,
  );
  let bytes = readFileSync(path);
  writeFileSync(join(workspace, 'A.txt'), 'Changed after first read');
  let next = successor(launch, first.outcome.snapshot, 'Qualify the answer.');
  for (const i of [3, 4]) {
    const { outcome, events } = await run(setup().home, next);
    assert.equal(outcome.refusal, undefined);
    assert.equal(outcome.failure, undefined);
    assert.equal(outcome.answer, 'answer ' + i);
    assert.ok(outcome.snapshot && outcome.snapshot !== next.resume!.snapshot);
    assert.equal(events.filter((e) => e.kind === 'operation').length, 0);
    assert.equal(events.filter((e) => e.kind === 'attempt').length, 2);
    assert.equal(captures.length, i);
    assert.deepEqual(captures.at(-1).tools, captures[0].tools);
    const messages = captures.at(-1).messages;
    assert.deepEqual(messages.slice(0, -2), captures.at(-2).messages);
    assert.equal(messages.at(-2).content, 'answer ' + (i - 1));
    assert.equal(JSON.stringify(messages).includes(source), true);
    const updated = readFileSync(path);
    assert.deepEqual(updated.subarray(0, bytes.length), bytes);
    assert.ok(updated.length > bytes.length);
    bytes = updated;
    assert.equal(resumeIssue({ ...next, workspace, snapshot: outcome.snapshot }), undefined);
    assert.equal(
      resumeIssue({ ...next, workspace, launch: randomUUID(), snapshot: outcome.snapshot }),
      'session_mismatch',
    );
    const stale = await run(setup().home, next);
    assert.deepEqual(stale.outcome, { refusal: 'session_mismatch' });
    assert.equal(captures.length, i);
    next = successor(next, outcome.snapshot, 'Narrow the qualification.');
  }
});

for (const point of ['getState', 'getEntries', 'append']) {
  test(
    point === 'append'
      ? 'stock Pi holds the job when the session append fails'
      : 'stock Pi withdrawal during snapshot at ' + point,
    {
      timeout: 45000,
      skip: point === 'append' && process.getuid?.() === 0,
    },
    async (t) => {
      const { setup, captures } = await fixture(t, (res, n) => {
        if (n === 1) stream(res, [{ role: 'assistant', tool_calls: [read] }], 'tool_calls');
        else
          stream(
            res,
            [{ role: 'assistant', content: n === 2 ? 'Original' : 'Late correction' }],
            'stop',
          );
      });
      const { launch } = setup();
      const { model, effort, workspace, tools, duties, rules } = launch.brief;
      const pair = { model, effort };
      const ledger = new Ledger(':memory:');
      const outcomes: TaskOutcome[] = [];
      let terminal: string | undefined;
      const dispatch = new Dispatch(ledger, async () => assert.fail(), 30000, 0, {
        policy: () => ({
          workspace,
          tools,
          duties,
          rules,
          defaults: pair,
          permitted: [pair],
          supported: [pair],
        }),
        inspect: (_, prior, snapshot) =>
          resumeIssue({ ...prior, snapshot, workspace, sessionDir: launch.sessionDir }),
        execute: async (task, signal, record) => {
          const result = await execute({ ...launch, ...task }, setup().home, signal, (event) => {
            record('event', event);
            if (task.turn === 2 && event.kind === 'message' && event.data.role === 'assistant')
              terminal = task.job;
          });
          outcomes.push(result);
          record('worker_exit', result);
          return { ...result, clean: true };
        },
      });
      t.after(async () => {
        await dispatch.stop();
        ledger.close();
      });
      async function finish(job: string) {
        for (let i = 0; i < 800; i++) {
          const view = ledger.readTask('one', job);
          if (!['accepted', 'running', 'draining', 'cleaning'].includes(view.status)) return view;
          await delay(20);
        }
        assert.fail('Worker did not exit');
      }
      const predecessor = dispatch.submitTask('one', randomUUID(), input).job_id!;
      assert.equal((await finish(predecessor)).status, 'completed');
      assert.ok(outcomes[0]!.snapshot);
      const path = join(
        launch.sessionDir,
        readdirSync(launch.sessionDir).find((f) => f.endsWith('.jsonl'))!,
      );
      const before = readFileSync(path);
      const state = RpcClient.prototype.getState;
      const entries = RpcClient.prototype.getEntries;
      t.mock.method(RpcClient.prototype, 'getState', function (this: RpcClient) {
        const pending = state.call(this);
        if (terminal && point === 'getState') dispatch.cancelTask('one', terminal);
        return pending;
      });
      t.mock.method(RpcClient.prototype, 'getEntries', async function (this: RpcClient, since?: string) {
        const loaded = await entries.call(this, since);
        if (terminal && point === 'getEntries') dispatch.cancelTask('one', terminal);
        if (terminal && point === 'append') chmodSync(path, 0o400);
        return loaded;
      });
      const job = dispatch.followTask(
        'one',
        randomUUID(),
        { brief: 'Correct.' },
        { predecessor, expected_turn: 1 },
      ).job_id!;
      const done = await finish(job);
      assert.equal(terminal, job);
      const failedWrite = point === 'append';
      assert.equal(done.status, failedWrite ? 'unknown' : 'cancelled');
      if (failedWrite) {
        assert.equal(done.reason, 'reconcile_locally');
        assert.equal(dispatch.submitTask('one', randomUUID(), input).status, 'busy');
      }
      assert.deepEqual(ledger.taskResult('one', job), {
        origin: 'worker',
        answer: 'Late correction',
        complete: false,
        stop: failedWrite ? 'stop' : 'aborted',
      });
      assert.equal(outcomes[1]!.snapshot, undefined);
      assert.equal(outcomes[1]!.failure, failedWrite ? 'unconfirmed' : 'worker_error');
      assert.ok(readFileSync(path).equals(before));
      assert.equal(ledger.taskResult('one', predecessor)?.answer, 'Original');
      assert.equal(captures.length, 3);
      assert.equal(ledger.taskHistory('one', job).filter((e) => e.kind === 'operation').length, 0);
    },
  );
}

test('resume checks current settings and the bound source again before prompting', async (t) => {
  const { setup, captures, root, workspace } = await fixture(t, (res) =>
    stream(res, [{ role: 'assistant', content: 'original' }], 'stop'),
  );
  const { home, launch } = setup();
  const { outcome } = await run(home, launch);
  assert.ok(outcome.snapshot);
  const next = successor(launch, outcome.snapshot, 'Reconsider.');
  const dir = launch.sessionDir;
  const name = readdirSync(dir).find((f) => f.endsWith('.jsonl'))!;
  const path = join(dir, name);
  const original = readFileSync(path);
  const rejected = await execute(next, setup().home, new AbortController().signal, (e) => {
    if (e.kind === 'session') rmSync(path);
  });
  assert.deepEqual(rejected, { refusal: 'session_missing' });
  assert.deepEqual(
    readdirSync(dir).filter((f) => f.endsWith('.jsonl')),
    [],
  );
  assert.equal(captures.length, 1);
  writeFileSync(path, original);
  for (const [reason, override] of [
    ['provider_retry_changed', { retry: { enabled: false, provider: { maxRetries: 2 } } }],
    ['agent_retry_changed', { retry: { enabled: true, provider: { maxRetries: 0 } } }],
    ['compaction_changed', { compaction: { enabled: true, keepRecentTokens: 0 } }],
    ['compaction_changed', { compaction: { enabled: false, keepRecentTokens: 1 } }],
    ['compaction_changed', { compaction: { enabled: false, keepRecentTokens: 0, reserveTokens: 1 } }],
    ['session_missing', {}],
    ['session_mismatch', {}],
    ['workspace_changed', {}],
  ] as const) {
    const { home } = setup();
    const client = prepare(next, home);
    const file = join(home, 'agent', 'settings.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...override }));
    if (reason === 'session_missing') rmSync(path);
    if (reason === 'session_mismatch')
      writeFileSync(path, original.toString().replace(launch.thread, randomUUID()));
    if (reason === 'workspace_changed') {
      renameSync(workspace, join(root, 'old-workspace'));
      mkdirSync(workspace);
    }
    let attempts = 0;
    client.onEvent((event) => {
      if (['compaction_start', 'compaction_end', 'message_start'].includes(event.type)) attempts++;
    });
    await client.start();
    try {
      const { entries } = await client.getEntries();
      const latest = latestLaunch(entries);
      assert.equal(latest.launch, next.launch);
      assert.equal(latest.providerRetries, reason === 'provider_retry_changed' ? 2 : 0);
      assert.equal(latest.agentRetry, reason === 'agent_retry_changed');
      assert.equal(
        (await client.getState()).autoCompactionEnabled,
        'compaction' in override && override.compaction.enabled,
      );
      await assert.rejects(verify(client, next), { message: reason });
    } finally {
      await client.stop();
    }
    assert.equal(captures.length, 1);
    assert.equal(attempts, 0);
    const files = readdirSync(dir).filter((f) => f.endsWith('.jsonl'));
    assert.deepEqual(files, reason === 'session_missing' ? [] : [name]);
    if (reason === 'session_mismatch' || reason === 'session_missing') {
      const rejected = await run(setup().home, next);
      assert.deepEqual(rejected.outcome, { refusal: reason });
      assert.deepEqual(
        readdirSync(dir).filter((f) => f.endsWith('.jsonl')),
        files,
      );
      writeFileSync(path, original);
    }
    assert.deepEqual(readFileSync(path), original);
  }
});

test('resume refuses a changed pair, tool list or prior schema before any further requests', async (t) => {
  const { setup, captures } = await fixture(t, (res) =>
    stream(res, [{ role: 'assistant', content: 'original' }], 'stop'),
  );
  const { home, launch } = setup();
  const { outcome } = await run(home, launch);
  assert.ok(outcome.snapshot);
  const next = successor(launch, outcome.snapshot, 'Reconsider.');
  const dir = launch.sessionDir;
  const path = join(dir, readdirSync(dir).find((f) => f.endsWith('.jsonl'))!);
  const original = readFileSync(path, 'utf8');
  for (const [reason, change] of [
    ['model_changed', { model: 'other' }],
    ['effort_changed', { effort: 'high' }],
    ['tools_changed', { tools: [] }],
    ['instructions_changed', { rules: 'Different project rules' }],
  ] as const) {
    const candidate = {
      ...next,
      model: 'model' in change ? change.model : next.model,
      brief: { ...next.brief, ...change },
    } as TaskLaunch;
    assert.throws(() => prepare(candidate, setup().home), { message: reason });
    assert.equal(readFileSync(path, 'utf8'), original);
  }
  // Mimic a valid older snapshot whose read tool had a different argument.
  const changed = original.replace('"required":["path"]', '"required":["filename"]');
  assert.notEqual(changed, original);
  writeFileSync(path, changed);
  const candidate = successor(launch, digest(changed), 'Reconsider.');
  const result = await run(setup().home, candidate);
  assert.deepEqual(result.outcome, { refusal: 'tools_changed' });
  assert.equal(readFileSync(path, 'utf8'), changed);
  assert.equal(captures.length, 1);
});
