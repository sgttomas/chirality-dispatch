import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { spawn, fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { inspect, inspectMemory, receipts } from '../src/activity.ts';
import { systemPressure } from '../src/inference/pressure.ts';
import type { Observation, TaskLaunch } from '../src/pi/protocol.ts';
import { taskEvents } from '../src/supervision/events.ts';
import { drain } from '../src/supervision/drain.ts';
import { taskExecutor, type LocalModel, type TaskEvent } from '../src/worker.ts';

test(
  'only a timely successful sysctl observation supplies a known pressure level',
  { timeout: 5000 },
  async () => {
    for (const stdout of ['1\n', '2', '4\n', '0', '3', '8', '2.0', '4 invalid', '1\n1', '']) {
      const level = await systemPressure('darwin', async (path, args, options) => {
        assert.equal(path, '/usr/sbin/sysctl');
        assert.deepEqual(args, ['-n', 'kern.memorystatus_vm_pressure_level']);
        assert.equal(options.timeout, 1000);
        assert.equal(options.killSignal, 'SIGKILL');
        return { stdout };
      });
      assert.equal(level, ['1\n', '2', '4\n'].includes(stdout) ? Number(stdout) : 0);
    }
    for (const code of [1, 'ENOENT', 'ETIMEDOUT'])
      assert.equal(
        await systemPressure('darwin', async () => {
          throw Object.assign(Error(), { code, stdout: '1\n' });
        }),
        0,
      );
    for (const elapsed of [1001, -1]) {
      let now = 0;
      assert.equal(
        await systemPressure(
          'darwin',
          async () => {
            now += elapsed;
            return { stdout: '1' };
          },
          () => now,
        ),
        0,
      );
    }
    assert.equal(await systemPressure('linux', async () => ({ stdout: '1' })), 0);
    assert.equal(await systemPressure('darwin', () => new Promise(() => {})), 0);
  },
);

function scratch(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'test-drain-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

async function serve(t: TestContext, handler: RequestListener) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { model: 'assigned', baseUrl: 'http://127.0.0.1:' + address.port + '/v1', apiKey: 'test' };
}

const memory = { current_bytes: 24, soft_bytes: 64, pressure_level: 'ok' };
function activity(ids: string[], key = 'generating') {
  return {
    id: 'assigned',
    is_loading: false,
    active_requests: key === 'waiting' ? 0 : ids.length,
    waiting_requests: key === 'waiting' ? ids.length : 0,
    waiting: [],
    generating: [],
    prefilling: [],
    [key]: ids.map((request_id) => ({ request_id })),
  };
}
function reply(res: ServerResponse, models: unknown[]) {
  res.end(JSON.stringify({ active_models: { models, memory_pressure: memory } }));
}
function status(res: ServerResponse, active_requests: number) {
  res.end(JSON.stringify({ active_requests, waiting_requests: 0, models_loading: 0 }));
}

test('drain requires group exit, complete launch evidence and consecutive exclusions on the right model', async (t) => {
  const home = scratch(t);
  const id = randomUUID(),
    peer = randomUUID();
  let models: unknown[] = [];
  let sample = 0,
    late = false,
    blocked = true;
  const local = await serve(t, (req, res) => {
    if (req.url === '/api/status') return status(res, Number(blocked));
    sample++;
    reply(res, late && sample > 1 ? [activity([id, peer])] : models);
  });
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
    detached: true,
    stdio: 'ignore',
  });
  await once(child, 'spawn');
  const pid = child.pid!;
  t.after(() => {
    if (child.signalCode === null && child.exitCode === null) child.kill();
  });
  const evidence = { ids: [id], retriesDisabled: true, cancelled: false, witnessed: new Set<string>() };
  models = [activity([peer])];
  assert.deepEqual(await drain(local, pid, evidence, 0), {
    groupExited: false,
    clean: false,
    peers: 0,
    proof: 'unknown',
  });
  const exit = once(child, 'exit');
  child.kill();
  await exit;
  assert.throws(() => process.kill(-pid, 0), { code: 'ESRCH' });
  for (const bad of [
    [],
    [{ ...activity([]), id: 'wrong' }],
    [activity([]), activity([id])],
    [{ ...activity([]), active_requests: 1 }],
    [activity([peer, peer])],
    [{ ...activity([peer]), waiting: [{ request_id: peer }], waiting_requests: 1 }],
    [{ ...activity([]), is_loading: true }],
    [{ id: 'assigned' }],
  ]) {
    models = bad;
    assert.deepEqual(await inspectMemory(local), memory);
    assert.equal(await inspect(local), undefined);
    assert.equal((await drain(local, pid, evidence, 0)).clean, false);
  }
  for (const phase of ['waiting', 'prefilling', 'generating']) {
    models = [activity([id, peer], phase)];
    assert.equal((await drain(local, pid, evidence, 200)).clean, false);
  }
  models = [activity([peer])];
  sample = 0;
  late = true;
  assert.equal((await drain(local, pid, evidence, 250)).clean, false);
  assert.ok(sample >= 2);
  late = false;
  const valid = 'start\n' + id + '\n';
  for (const invalid of [
    '',
    'start\n',
    valid.trim(),
    valid + 'start\n',
    valid + valid,
    valid + 'start\n' + id.toUpperCase() + '\n',
  ]) {
    writeFileSync(join(home, 'requests'), invalid);
    const ids = receipts(home);
    assert.equal(ids, undefined);
    assert.equal((await drain(local, pid, { ...evidence, ids }, 0)).clean, false);
  }
  const cancelled = { ...evidence, cancelled: true };
  assert.equal((await drain(local, pid, cancelled, 200)).clean, false);
  cancelled.witnessed.add(id);
  assert.deepEqual(await drain(local, pid, cancelled, 2000), {
    clean: true,
    groupExited: true,
    proof: 'requests',
    peers: 1,
  });
  blocked = false;
  models = [activity([])];
  assert.equal((await drain(local, pid, { ...evidence, ids: undefined }, 2000)).proof, 'idle');
});

test('a peer on the selected model cannot hide a worker receipt under another model', async (t) => {
  const id = randomUUID(),
    peer = randomUUID(),
    other = randomUUID();
  const elsewhere = (ids: string[], phase = 'generating') => ({ ...activity(ids, phase), id: 'other' });
  const clear = [activity([peer]), elsewhere([other])];
  let models: unknown[] = clear;
  let observations = 0;
  let transition = false;
  let active = 2;
  const local = await serve(t, (req, res) => {
    if (req.url === '/api/status') return status(res, active);
    observations++;
    reply(res, transition && observations !== 2 ? clear : models);
  });
  const child = spawn(process.execPath, ['-e', ''], { detached: true, stdio: 'ignore' });
  await once(child, 'close');
  const pid = child.pid!;
  const evidence = { ids: [id], retriesDisabled: true, cancelled: false, witnessed: new Set<string>() };
  for (const phase of ['generating', 'waiting', 'prefilling']) {
    models = [activity([peer]), elsewhere([id.toUpperCase()], phase)];
    assert.equal((await drain(local, pid, evidence, 250)).clean, false, phase);
    assert.equal((await inspect(local))?.ids.has(id), false);
  }
  for (const invalid of [
    [activity([peer]), elsewhere([peer.toUpperCase()])],
    [activity([peer]), elsewhere([]), elsewhere([])],
    [activity([peer]), { id: 'other' }],
    [activity([peer]), { ...elsewhere([]), active_requests: 1 }],
    [activity([peer]), { ...elsewhere([]), is_loading: true }],
  ]) {
    models = invalid;
    assert.equal(await inspect(local), undefined);
    assert.equal((await drain(local, pid, evidence, 250)).clean, false);
  }
  models = [elsewhere([id]), activity([peer])];
  transition = true;
  observations = 0;
  const released = await drain(local, pid, evidence, 2000);
  assert.equal(observations, 4);
  assert.deepEqual(released, { clean: true, groupExited: true, proof: 'requests', peers: 2 });
  transition = false;
  models = [activity([]), { id: 'other' }];
  active = 0;
  assert.equal((await drain(local, pid, evidence, 1000)).proof, 'idle');
});

function assignment(local: LocalModel, workspace: string): TaskLaunch {
  return {
    ...local,
    sessionDir: join(workspace, 'session'),
    thread: randomUUID(),
    launch: randomUUID(),
    job: randomUUID(),
    turn: 1,
    brief: {
      model: local.model,
      effort: 'low',
      tools: ['read'],
      duties: 'Read the requested source.',
      rules: 'No writes.',
      workspace,
      input: { brief: 'Read A.txt, then give your answer.' },
    },
  };
}

test('gaps close only their own pending request or invocation, exactly once', (t) => {
  const model = 'assigned';
  const task = assignment({ model, baseUrl: 'http://127.0.0.1:80/v1', apiKey: 'fixture' }, scratch(t));
  const { thread, launch, job, turn } = task;
  const identity = { thread, launch, job, turn };
  const start: Observation = {
    origin: 'provider',
    kind: 'attempt',
    data: { phase: 'start', attempt: 1 },
  };
  const fields = { model, invocation: 1 };
  const request: Observation = {
    origin: 'provider',
    kind: 'measurement',
    data: { ...fields, phase: 'request', attempt: 1, started_ms: 0 },
  };
  const missing: Observation = {
    origin: 'provider',
    kind: 'measurement',
    data: { ...fields, phase: 'gap', gap: 'missing_request' },
  };
  const lost: Observation = {
    origin: 'provider',
    kind: 'measurement',
    data: { ...fields, phase: 'gap', gap: 'missing_result', attempt: 1 },
  };
  const result: Observation = {
    origin: 'provider',
    kind: 'measurement',
    data: {
      ...fields,
      phase: 'result',
      attempt: 1,
      status: null,
      gap: 'missing_headers',
      total_input: null,
      cached_input: null,
      fresh_input: null,
      output: null,
      first_token_ms: null,
    },
  };
  function replay(...entries: Observation[]) {
    const events: TaskEvent[] = [];
    const relay = taskEvents(task, (e) => events.push(e));
    const accept = (e: Observation) => relay.accept({ ...identity, sequence: events.length + 1, ...e });
    accept({
      kind: 'session',
      origin: 'pi',
      data: {
        session: thread,
        model,
        effort: 'low',
        provider: 'local',
        agentRetry: false,
        providerRetries: 0,
        compaction: false,
        contextWindow: 8192,
        maxTokens: 2048,
      },
    });
    entries.forEach(accept);
    return { events, accept, relay };
  }
  for (const [prefix, expected] of [
    [[start], missing],
    [[start, request], lost],
  ] as const) {
    const { events, relay } = replay(...prefix);
    relay.interrupted();
    relay.interrupted();
    assert.equal(events.length, prefix.length + 2);
    assert.deepEqual(events.at(-1), { ...identity, sequence: events.length, ...expected });
    assert.equal(relay.attributed([]), false);
  }
  for (const prefix of [[], [start, missing], [start, request, lost], [start, request, result]]) {
    const { events, accept, relay } = replay(...prefix);
    for (const gap of [missing, lost]) assert.throws(() => accept(gap));
    relay.interrupted();
    assert.equal(events.length, prefix.length + 1);
  }
  assert.throws(() => replay(start, lost));
  assert.throws(() => replay(start, request, missing));
  assert.throws(() => replay(start, missing, request));
  assert.throws(() => replay(start, request, lost, result));
  assert.throws(() => replay(start, request, { ...lost, data: { ...lost.data, attempt: 99 } }));
  assert.throws(() => replay(start, { ...missing, data: { ...missing.data, invocation: 2 } }));
  const second = { ...start, data: { ...start.data, attempt: 2 } };
  assert.throws(() => replay(second, missing));
  assert.throws(() => replay(start, second));
  assert.throws(() => replay(start, request, second));
  const retry = { ...request, data: { ...request.data, attempt: 2 } };
  assert.throws(() => replay(start, request, result, retry, lost));
  const retried = replay(start, request, result, retry);
  retried.relay.interrupted();
  assert.deepEqual(retried.events.at(-1)?.data, { ...lost.data, attempt: 2 });
  const failed = replay(start, { kind: 'error', origin: 'pi', data: { reason: 'worker_error' } });
  failed.relay.interrupted();
  assert.deepEqual(failed.events.at(-1)?.data, missing.data);
  const { relay, events } = replay(start, request, result, second);
  relay.interrupted();
  assert.deepEqual(events.at(-1)?.data, { ...missing.data, invocation: 2 });
});

function stream(res: ServerResponse, id: string, tool: boolean) {
  const delta = tool
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: 'call_read',
            type: 'function',
            function: { name: 'read', arguments: '{"path":"A.txt"}' },
          },
        ],
      }
    : { role: 'assistant', content: 'The complete answer.' };
  res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': id });
  for (const choice of [
    { delta, finish_reason: null },
    { delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' },
  ])
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-test',
          object: 'chat.completion.chunk',
          created: 1,
          model: 'assigned',
          choices: [{ index: 0, ...choice }],
        }) +
        '\n\n',
    );
  res.end('data: [DONE]\n\n');
}

test(
  'a headerless request still running beside a peer invalidates balanced receipts under provider retries',
  { timeout: 45000 },
  async (t) => {
    const peer = randomUUID();
    let attempts: string[] = [];
    let lost: string | undefined;
    let pending: ServerResponse | undefined;
    let failFirst = true;
    let afterExit = false,
      postExitSamples = 0;
    const local = await serve(t, async (req, res) => {
      const running = [...(pending ? [peer] : []), ...(lost ? [lost] : [])];
      if (afterExit && postExitSamples < 2) {
        if (req.url === '/api/status') return status(res, 2);
        if (req.url === '/admin/api/activity') {
          postExitSamples++;
          return reply(res, [activity(running), { ...activity([attempts[0]!]), id: 'other' }]);
        }
      }
      if (req.url === '/api/status') return status(res, running.length);
      if (req.url === '/admin/api/activity') {
        if (afterExit) postExitSamples++;
        return reply(res, [activity(running)]);
      }
      let body = '';
      for await (const chunk of req) body += chunk;
      if (JSON.parse(body).user === 'peer') {
        pending = res;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': peer });
        res.write(': peer\n\n');
        return;
      }
      const id = randomUUID();
      attempts.push(id);
      if (failFirst && attempts.length === 1) {
        lost = id;
        req.socket.destroy();
        return;
      }
      stream(res, id, attempts.length === (failFirst ? 2 : 1));
    });
    const response = await fetch(local.baseUrl + '/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ model: 'assigned', user: 'peer', messages: [], stream: true }),
    });
    assert.equal(response.headers.get('x-omlx-request-id'), peer);
    for (const retries of [1, 0]) {
      attempts = [];
      const home = scratch(t),
        workspace = scratch(t);
      writeFileSync(join(workspace, 'A.txt'), 'Original source');
      const task = assignment(local, workspace);
      const child = fork(new URL('./supervision-control.ts', import.meta.url), [], {
        cwd: home,
        detached: true,
        execArgv: [],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: { HOME: home, TMPDIR: home, PATH: dirname(process.execPath) + ':/usr/bin:/bin' },
      });
      const pid = child.pid!;
      const exit = once(child, 'close');
      t.after(() => {
        if (child.exitCode === null && child.signalCode === null) process.kill(-pid, 'SIGKILL');
      });
      const checked = once(child, 'message');
      child.send({ task, retries });
      const [result] = await Promise.race([checked, exit]);
      assert.deepEqual(result, { verified: retries === 0 });
      assert.equal(attempts.length, 0);
      child.send('exercise');
      assert.deepEqual(await exit, [0, null]);
      assert.throws(() => process.kill(-pid, 0), { code: 'ESRCH' });
      assert.equal(attempts.length, retries ? 3 : 1);
      assert.equal(lost, attempts[0]);
      assert.deepEqual((await inspect(local))?.ids, new Set([peer, lost]));
      const ids = receipts(home);
      assert.deepEqual(ids, retries ? attempts.slice(1) : undefined);
      const evidence = {
        ids,
        retriesDisabled: result.verified,
        cancelled: false,
        witnessed: new Set<string>(),
      };
      assert.equal((await drain(local, pid, evidence, 400)).clean, false);
      if (retries)
        assert.equal(
          (await drain(local, pid, { ...evidence, retriesDisabled: true }, 2000)).proof,
          'requests',
        );
      lost = undefined;
    }
    failFirst = false;
    attempts = [];
    const state = scratch(t),
      workspace = scratch(t);
    writeFileSync(join(workspace, 'A.txt'), 'Original source');
    const job = assignment(local, workspace);
    const events: TaskEvent[] = [];
    let launched = 0;
    const result = await taskExecutor({ ...local, model: 'different' }, state)(
      job,
      AbortSignal.timeout(15000),
      (kind, detail) => {
        if (kind === 'event') events.push(detail as TaskEvent);
        if (kind === 'launch') launched = (detail as { pid: number }).pid;
        if (kind === 'worker_exit') afterExit = true;
        if (kind === 'cleanup') assert.equal(postExitSamples, 4);
      },
    );
    assert.ok(launched > 1);
    assert.throws(() => process.kill(-launched, 0), { code: 'ESRCH' });
    assert.equal(attempts.length, 2);
    assert.equal(result.proof, 'requests');
    assert.equal(result.groupExited, true);
    assert.equal(result.answer, 'The complete answer.');
    assert.equal(result.stop, 'stop');
    assert.deepEqual((await inspect(local))?.ids, new Set([peer]));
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
      events.flatMap((e) =>
        e.kind === 'attempt' && e.data.phase === 'response' ? [e.data.requestId] : [],
      ),
      attempts,
    );
    assert.deepEqual(
      events.flatMap((e) => (e.kind === 'operation' ? [e.data] : [])),
      [{ name: 'read', operation: 'call_read', effect: 'read' }],
    );
    assert.deepEqual(
      events.flatMap((e) =>
        e.kind === 'session' ? [[e.data.model, e.data.effort, e.data.providerRetries]] : [],
      ),
      [['assigned', 'low', 0]],
    );
    for (const [index, e] of events.entries()) {
      assert.deepEqual(
        [e.job, e.thread, e.turn, e.launch, e.sequence],
        [job.job, job.thread, job.turn, job.launch, index + 1],
      );
    }
    // A plausible report from a different request is still unusable.
    const report = events[5]!;
    assert.ok(report.kind === 'measurement' && report.data.phase === 'result');
    const prefix = events.slice(0, 5);
    for (const changed of [
      { model: 'other' },
      { attempt: 2 },
      { invocation: 2 },
      { requestId: randomUUID() },
    ]) {
      const invalid = taskEvents(job, () => {});
      for (const e of prefix) invalid.accept(e);
      assert.throws(() => invalid.accept({ ...report, data: { ...report.data, ...changed } }));
      assert.equal(invalid.attributed(attempts), false);
    }
    const forwarded: TaskEvent[] = [];
    const relay = taskEvents(job, (e) => forwarded.push(e));
    for (const e of events) relay.accept(e);
    assert.equal(relay.attributed(attempts), true);
    assert.equal(relay.attributed([attempts[1]!, attempts[0]!]), false);
    const stamp = { job: job.job, thread: job.thread, launch: job.launch, turn: job.turn };
    const compaction: TaskEvent = {
      ...stamp,
      sequence: events.length + 1,
      origin: 'pi',
      kind: 'compaction',
      data: { phase: 'start', reason: 'threshold' },
    };
    for (const field of ['thread', 'launch', 'job', 'turn', 'sequence'])
      assert.throws(() => relay.accept({ ...compaction, [field]: 'different' }));
    relay.accept(compaction);
    assert.deepEqual(forwarded, [...events, compaction]);
    pending!.end('data: [DONE]\n\n');
    await response.text();
  },
);

test(
  'withdrawal while the worker group is suspended waits for process and peer evidence',
  { timeout: 30000 },
  async (t) => {
    const id = randomUUID(),
      peer = randomUUID();
    const observed = Promise.withResolvers<void>();
    const disconnected = Promise.withResolvers<void>();
    let active = true;
    const local = await serve(t, async (req, res) => {
      if (req.url === '/api/status') return status(res, active ? 2 : 1);
      if (req.url === '/admin/api/activity') {
        reply(res, [activity(active ? [id, peer] : [peer])]);
        observed.resolve();
        return;
      }
      for await (const _ of req) {
      }
      res.once('close', () => disconnected.resolve());
      res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': id });
      res.write(': started\n\n');
    });
    const job = assignment(local, scratch(t));
    const abort = new AbortController();
    let pid = 0,
      cleaned = false;
    const running = taskExecutor(local, scratch(t))(
      job,
      AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]),
      (kind, detail) => {
        if (kind === 'launch') pid = (detail as { pid: number }).pid;
        if (kind === 'cleanup') cleaned = true;
      },
    );
    await observed.promise;
    assert.ok(pid > 1);
    process.kill(-pid, 'SIGSTOP');
    try {
      abort.abort();
      await delay(120);
      assert.equal(cleaned, false);
      process.kill(-pid, 0);
    } finally {
      process.kill(-pid, 'SIGCONT');
    }
    await disconnected.promise;
    await delay(120);
    assert.equal(cleaned, false);
    active = false;
    const result = await running;
    assert.equal(result.clean, true);
    assert.equal(result.proof, 'requests');
    assert.equal(result.stop, 'aborted');
    assert.throws(() => process.kill(-pid, 0), { code: 'ESRCH' });
  },
);

test(
  'a killed TASK leaves an explicit request gap before worker exit',
  { timeout: 20000 },
  async (t) => {
    const id = randomUUID();
    let calls = 0;
    const local = await serve(t, async (req, res) => {
      if (req.url === '/api/status') return status(res, 0);
      if (req.url === '/admin/api/activity') return reply(res, [activity([id])]);
      assert.equal(req.url, '/v1/chat/completions');
      for await (const _ of req) {
      }
      calls++;
      res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': id });
      res.write(': open\n\n');
    });
    const task = assignment(local, scratch(t));
    const events: TaskEvent[] = [];
    let pid = 0;
    const outcome = await taskExecutor(local, scratch(t))(
      task,
      AbortSignal.timeout(15000),
      (kind, detail) => {
        if (kind === 'launch') pid = (detail as { pid: number }).pid;
        if (kind === 'event') {
          const event = detail as TaskEvent;
          events.push(event);
          if (event.kind === 'attempt' && event.data.phase === 'response') {
            assert.equal(event.data.requestId, id);
            assert.ok(pid > 1);
            process.kill(-pid, 'SIGKILL');
          }
        }
        if (kind === 'worker_exit') assert.equal(events.at(-1)?.kind, 'measurement');
      },
    );
    assert.equal(calls, 1);
    assert.equal(outcome.failure, 'unconfirmed');
    assert.equal(outcome.proof, 'idle');
    const rows = events.filter((e) => e.kind === 'measurement');
    assert.equal(rows.length, 2);
    assert.equal(rows[0]!.data.phase, 'request');
    assert.deepEqual(rows[1]!.data, {
      phase: 'gap',
      gap: 'missing_result',
      invocation: 1,
      attempt: 1,
      model: task.model,
    });
    assert.deepEqual(
      events.map((e) => e.sequence),
      events.map((_, i) => i + 1),
    );
  },
);
