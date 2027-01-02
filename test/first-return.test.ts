import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { once } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { hash } from '../src/http.ts';
import { Ledger, type Outcome } from '../src/ledger.ts';
import { taskViews } from '../src/threads/result.ts';
import { taskExecutor, type TaskEvent } from '../src/worker.ts';
import { validateEndpoint } from '../src/activity.ts';

const model = 'synthetic';
const pair = { model, effort: 'low' };
const key = 'synthetic-private-provider';
const token = randomUUID();
const a = 'Revision 1. The supplier sends the revised list before release.';
const b = 'Revision 1. The supplier sends the revised list within five days after release.';
const tail =
  '“before release” conflicts with “within five days after release” only for the same submission and release.';
const answer = '文'.repeat(4095) + '🚀' + 'e\u0301'.repeat(2400) + '\n' + tail;
async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return address.port;
}
function stream(res: ServerResponse, delta: object, finish: string) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
  for (const change of [
    { delta, finish_reason: null },
    { delta: {}, finish_reason: finish },
  ])
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-test',
          object: 'chat.completion.chunk',
          created: 1,
          model,
          choices: [{ index: 0, ...change }],
        }) +
        '\n\n',
    );
  res.end('data: [DONE]\n\n');
}
test('service refuses a nonlocal or malformed provider before making requests', () => {
  for (const baseUrl of [
    'http://localhost:1234/v1',
    'https://example.invalid/v1',
    'http://127.0.0.1:70000/v1',
    'http://127.0.0.1:0/v1',
    'http://127.0.0.1:1234/v1?x',
  ])
    assert.throws(() => validateEndpoint({ model, baseUrl, apiKey: key }));
});

test(
  'project stdio to the service, isolated Pi and two passages, reconnect, restart and shutdown',
  { timeout: 75000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'dispatch-trial-'));
    const workspace = join(root, 'workspace'),
      state = join(root, 'state'),
      pending = join(root, 'pending');
    const file = join(root, 'token'),
      settings = join(root, '.omlx');
    for (const dir of [workspace, state, pending, settings]) mkdirSync(dir, { mode: 0o700 });
    writeFileSync(file, token, { mode: 0o600 });
    writeFileSync(join(workspace, 'A.txt'), a);
    writeFileSync(join(workspace, 'B.txt'), b);
    const requests: string[] = [];
    let peer = true,
      uncertainReads = 0;
    const release = Promise.withResolvers<void>();
    const inference = createServer(async (req, res) => {
      assert.equal(req.headers.authorization, 'Bearer ' + key);
      if (req.url === '/admin/api/activity') {
        const other = { request_id: token };
        const active = {
          id: model,
          is_loading: false,
          active_requests: 1,
          waiting_requests: 0,
          waiting: [],
          prefilling: [],
          generating: [other],
        };
        if (requests.length === 7) {
          if (uncertainReads++ % 2 === 0) active.id = 'unrelated';
          else active.active_requests = 2;
        }
        res.end(
          JSON.stringify({
            active_models: {
              models: peer && requests.length ? [active] : [],
              memory_pressure: { pressure_level: 'ok', current_bytes: 1, soft_bytes: 10 },
            },
          }),
        );
        return;
      }
      if (req.url === '/api/status') {
        res.end(
          JSON.stringify({ active_requests: Number(peer), waiting_requests: 0, models_loading: 0 }),
        );
        return;
      }
      assert.equal(req.url, '/v1/chat/completions');
      let body = '';
      req.setEncoding('utf8');
      for await (const part of req) body += part;
      requests.push(body);
      const data = JSON.parse(body);
      assert.equal(data.model, model);
      assert.equal(data.reasoning_effort, 'low');
      assert.deepEqual(
        data.tools.map((v: { function: { name: string } }) => v.function.name),
        ['read'],
      );
      assert.ok(!body.includes(key) && !body.includes(token));
      const i = requests.length;
      if (i === 1) await release.promise;
      if (i <= 2)
        stream(
          res,
          {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'call_' + i,
                type: 'function',
                function: {
                  name: 'read',
                  arguments: JSON.stringify({ path: i === 1 ? 'A.txt' : 'B.txt' }),
                },
              },
            ],
          },
          'tool_calls',
        );
      else if (i === 3 || i === 7) stream(res, { role: 'assistant', content: answer }, 'stop');
      else if (i === 4)
        res
          .writeHead(400, { 'content-type': 'application/json' })
          .end(JSON.stringify({ error: { message: key } }));
      else if (i === 5) stream(res, { role: 'assistant', content: answer }, 'length');
      else {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write(': waiting\n\n');
      }
    });
    let child: ChildProcess | undefined, client: Client | undefined;
    async function stop(signal: NodeJS.Signals) {
      if (child && child.exitCode === null && child.signalCode === null) {
        const exit = once(child, 'exit');
        child.kill(signal);
        await exit;
      }
    }
    t.after(async () => {
      release.resolve();
      await client?.close();
      await stop('SIGTERM');
      inference.closeAllConnections();
      inference.close();
      rmSync(root, { recursive: true, force: true });
    });
    const inferencePort = await listen(inference);
    writeFileSync(
      join(settings, 'settings.json'),
      JSON.stringify({ server: { port: inferencePort }, auth: { api_key: key } }),
    );
    const probe = createServer();
    const port = await listen(probe);
    await new Promise<void>((done) => probe.close(() => done()));
    const url = 'http://127.0.0.1:' + port + '/task/v1/mcp';
    async function boot(defaults: object) {
      const task = {
        version: 1,
        workspace,
        tools: ['read'],
        duties: 'Check one assignment. Start no agents.',
        rules: 'No edits.',
        defaults,
        permitted: [pair],
        supported: [pair],
      };
      writeFileSync(
        join(state, 'config.json'),
        JSON.stringify({
          port,
          model,
          capacity: { workers: 1, queue: 2 },
          clients: [{ client: 'caller', project: 'trial', sha256: hash(token), task }],
        }),
      );
      child = spawn(process.execPath, ['src/main.ts', state], {
        env: { HOME: root, TMPDIR: root, PATH: dirname(process.execPath) + ':/usr/bin:/bin' },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      const [line] = await once(child.stdout!, 'data', { signal: AbortSignal.timeout(10000) });
      assert.match(String(line), /Dispatch ready/);
    }
    async function connect() {
      await client?.close();
      client = new Client({ name: 'trial', version: '1' });
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [resolve('scripts/connection/task.ts'), url, file, pending],
        }),
      );
    }
    async function call(name: string, args: Record<string, unknown> = {}) {
      const reply = await client!.callTool({ name, arguments: args });
      assert.ok(!JSON.stringify(reply).includes(key) && !JSON.stringify(reply).includes(token));
      assert.ok(!reply.isError && reply.structuredContent);
      return reply.structuredContent as Record<string, unknown>;
    }
    async function single(name: string, args: Record<string, unknown> = {}, credential = file) {
      const invoker = spawn(process.execPath, ['scripts/connection/call.ts', url, credential, pending]);
      let output = '',
        errors = '';
      invoker.stdout.setEncoding('utf8').on('data', (v) => (output += v));
      invoker.stderr.setEncoding('utf8').on('data', (v) => (errors += v));
      invoker.stdin.end(JSON.stringify({ name, arguments: args }));
      const [code] = await once(invoker, 'close');
      assert.equal(code, 0);
      assert.equal(errors, '');
      assert.ok(!output.includes(key) && !output.includes(token) && !output.includes(root));
      return JSON.parse(output);
    }
    async function until(ready: () => boolean | Promise<boolean>) {
      for (let i = 0; i < 300; i++) {
        if (await ready()) return;
        await delay(60);
      }
      assert.fail('Expected service transition');
    }
    await boot(pair);
    await connect();
    const input = {
      brief:
        'Compare A and B at revision 1. Quote and check the timing, state assumptions and leave resolution to the owner.',
      sources: ['A.txt', 'B.txt'],
      effort: 'low',
      queue: false,
    };
    assert.deepEqual(await single('recover_task', {}, join(root, 'missing')), { status: 'unavailable' });
    const receipt = await single('start_task', input);
    assert.equal(receipt.status, 'accepted');
    assert.equal(receipt.model, model);
    assert.equal(receipt.effort, 'low');
    const job = { job_id: receipt.job_id };
    const db = new DatabaseSync(join(state, 'dispatch.sqlite'), { readOnly: true });
    t.after(() => db.close());
    const row = db.prepare('SELECT input,status,held FROM jobs WHERE id=?');
    const get = (id: unknown) => row.get(String(id))!;
    assert.deepEqual(JSON.parse(String(get(job.job_id).input)).brief.input, input);
    assert.equal(get(job.job_id).held, 1);
    const saved = await single('recover_task');
    assert.equal(saved.job_id, job.job_id);
    assert.equal(saved.thread_id, receipt.thread_id);
    assert.equal((await call('start_task', input)).status, 'busy');
    const pendingEvents = db.prepare('SELECT count(*) AS n FROM task_events WHERE job=?');
    await until(() => requests.length === 1 && Number(pendingEvents.get(job.job_id)!.n) >= 2);
    // One reader leaves after the first event, another at the current end of the stream.
    const thread = { thread_id: receipt.thread_id };
    const first = await call('read_thread', { ...thread, limit: 1 });
    const second = await single('read_thread', thread);
    assert.ok(Array.isArray(first.events) && first.events.length === 1 && first.next);
    assert.ok(Array.isArray(second.events) && second.events.length > 1 && second.position);
    assert.equal(second.next, null);
    await client!.close();
    release.resolve();
    await until(() => get(job.job_id).status === 'completed');
    assert.equal(get(job.job_id).status, 'completed');
    assert.equal(requests.length, 3);
    for (const source of [a, b]) assert.ok(requests[2]!.includes(source));
    const events = db
      .prepare('SELECT entry FROM task_events WHERE job=? ORDER BY sequence')
      .all(String(job.job_id))
      .map((r) => JSON.parse(String(r.entry)));
    assert.deepEqual(
      events.filter((e) => e.kind === 'message').map((e) => e.origin),
      ['caller', 'worker', 'worker', 'worker'],
    );
    assert.equal(events.filter((e) => e.kind === 'attempt').length, 6);
    for (const kind of ['tool_call', 'operation', 'tool_result'])
      assert.equal(events.filter((e) => e.kind === kind).length, 2);
    assert.deepEqual(
      events.filter((e) => e.kind === 'tool_result').map((e) => e.data.result.content),
      [[{ type: 'text', text: a }], [{ type: 'text', text: b }]],
    );
    assert.equal(
      events.find((e) => e.origin === 'caller').data.text,
      JSON.stringify({ brief: input.brief, sources: input.sources }),
    );
    assert.equal(events.at(-1).data.text, answer);
    const cleanup = db
      .prepare("SELECT detail FROM events WHERE job=? AND kind='cleanup'")
      .get(String(job.job_id))!;
    assert.equal(JSON.parse(String(cleanup.detail)).proof, 'requests');
    const selection = { ...thread, sequence: events.length };
    const prefix = await single('read_thread', selection);
    assert.ok(prefix.fragment && prefix.next);
    await stop('SIGTERM');
    const sessionDir = join(state, 'sessions', receipt.thread_id);
    const session = join(sessionDir, readdirSync(sessionDir).find((p) => p.endsWith('.jsonl'))!);
    const originalSession = readFileSync(session);
    assert.ok(originalSession.includes(input.brief));
    peer = false;
    await boot({});
    await connect();
    const found = await call('find_tasks', { brief: 'revision 1' });
    assert.ok(Array.isArray(found.tasks) && found.tasks.length === 1);
    assert.equal(found.tasks[0].thread_id, thread.thread_id);
    async function remaining(reader: typeof call, session: string, cursor?: unknown) {
      const entries: unknown[] = [];
      do {
        const page = await reader('read_thread', { ...thread, cursor, assemble: true });
        assert.equal(page.session, session);
        assert.equal(page.history, 'present');
        assert.ok(Array.isArray(page.events) && page.events.length);
        entries.push(...page.events);
        assert.ok(entries.length <= events.length);
        cursor = page.next;
      } while (cursor !== null);
      return entries;
    }
    assert.deepEqual(first.events.concat(await remaining(call, 'present', first.next)), events);
    assert.deepEqual(second.events.concat(await remaining(single, 'present', second.position)), events);
    const suffix = await call('read_thread', { ...selection, cursor: prefix.next });
    assert.equal(suffix.next, null);
    const head = prefix.fragment as { text: string };
    const tail = suffix.fragment as { text: string; offset: number };
    assert.equal(tail.offset, head.text.length);
    assert.deepEqual(JSON.parse(head.text + tail.text), events.at(-1));
    const last = await call('read_thread', { ...selection, assemble: true });
    assert.deepEqual(last.events, [events.at(-1)]);
    assert.deepEqual(readFileSync(session), originalSession);
    const recovered = await call('recover_task', { attempt_id: receipt.attempt_id });
    assert.equal(recovered.job_id, job.job_id);
    assert.equal(recovered.thread_id, receipt.thread_id);
    assert.equal(recovered.status, 'completed');
    const result = await call('task_result', job);
    assert.equal(result.complete, true);
    assert.equal(result.answer, answer);
    assert.deepEqual(await call('task_result', job), result);
    rmSync(session);
    assert.deepEqual(await remaining(call, 'uncertain'), events);
    assert.deepEqual(await single('task_result', job), result);
    assert.equal(requests.length, 3);
    assert.equal((await call('start_task', input)).reason, 'missing_model');
    const explicit = { ...input, model };
    for (const stop of ['error', 'length']) {
      const { job_id } = await call('start_task', explicit);
      await until(() => get(job_id).status === 'failed');
      const partial = await call('task_result', { job_id });
      assert.equal(partial.complete, false);
      assert.equal(partial.stop, stop);
      if (stop === 'length') assert.equal(partial.answer, answer);
    }
    const shutting = await call('start_task', explicit);
    await until(() => requests.length === 6);
    await stop('SIGTERM');
    assert.equal(get(shutting.job_id).status, 'failed');
    assert.equal(get(shutting.job_id).held, 0);
    await boot(pair);
    peer = true;
    const interrupted = await call('start_task', explicit);
    await until(() => requests.length === 7);
    const queued = await call('start_task', { ...explicit, queue: true });
    assert.equal(queued.status, 'queued');
    await until(() => get(interrupted.job_id).status === 'cleaning' && uncertainReads >= 3);
    const cleaning = await call('task_result', { job_id: interrupted.job_id });
    assert.equal(cleaning.status, 'cleaning');
    assert.equal(cleaning.answer, undefined);
    await stop('SIGKILL');
    await boot(pair);
    assert.equal((await call('task_status', { job_id: interrupted.job_id })).status, 'unknown');
    assert.equal(get(interrupted.job_id).held, 1);
    const uncertain = await call('task_result', { job_id: interrupted.job_id });
    assert.equal(uncertain.status, 'unknown');
    assert.equal(uncertain.complete, false);
    assert.equal(uncertain.answer, answer);
    assert.equal((await call('cancel_task', { job_id: queued.job_id })).status, 'cancelled');
    assert.equal((await call('start_task', explicit)).status, 'busy');
    assert.equal(requests.length, 7);
  },
);

function compareSnapshots(finish?: string) {
  return async (t: TestContext) => {
    const root = mkdtempSync(join(tmpdir(), 'dispatch-snapshot-'));
    const path = join(root, 'live.sqlite');
    const ledger = new Ledger(path);
    const db = new DatabaseSync(path);
    const workspace = join(root, 'workspace');
    mkdirSync(workspace);
    writeFileSync(join(workspace, 'A.txt'), a);
    let calls = 0;
    const server = createServer(async (req, res) => {
      if (req.url === '/api/status')
        return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
      if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
      for await (const _ of req) {
      }
      calls++;
      if (finish && calls === 1) {
        stream(
          res,
          {
            role: 'assistant',
            content: 'PREPARATORY',
            tool_calls: [
              {
                index: 0,
                id: 'call_read',
                type: 'function',
                function: { name: 'read', arguments: JSON.stringify({ path: 'A.txt' }) },
              },
            ],
          },
          finish,
        );
      } else stream(res, { role: 'assistant', content: answer }, 'stop');
    });
    t.after(() => {
      db.close();
      ledger.close();
      server.closeAllConnections();
      server.close();
      rmSync(root, { recursive: true, force: true });
    });
    const port = await listen(server);
    const worker = taskExecutor(
      { baseUrl: 'http://127.0.0.1:' + port + '/v1', model, apiKey: key },
      root,
    );
    const choice = { model, effort: 'low' } as const;
    const input = { brief: 'Return the comparison.' };
    const policy = {
      workspace,
      tools: finish ? ['read' as const] : [],
      rules: 'Read only.',
      duties: 'Check.',
      defaults: choice,
      permitted: [choice],
      supported: [choice],
    };
    const id = ledger.submitTask('one', 'snapshot', input, policy).view.job_id!;
    assert.ok(ledger.start(id));
    const snapshot = db.prepare('VACUUM INTO ?');
    const outcome = await worker(
      ledger.taskBinding('one', id)!,
      AbortSignal.timeout(15000),
      (kind, detail) => {
        if (kind === 'event') {
          const event = detail as TaskEvent;
          assert.ok(ledger.appendTask('one', event));
          if (event.kind === 'message' && event.origin === 'worker')
            snapshot.run(join(root, event.data.text === 'PREPARATORY' ? 'mixed' : 'before'));
        }
        if (kind === 'worker_exit') {
          ledger.taskExited('one', id, detail as Pick<Outcome, 'answer' | 'stop'>);
          snapshot.run(join(root, 'after'));
        }
      },
    );
    ledger.finish(id, outcome);
    assert.equal(ledger.taskResult('one', id)?.complete, true);
    assert.equal(ledger.taskResult('one', id)?.answer, answer);
    if (finish) {
      const history = ledger.taskHistory('one', id);
      assert.ok(history.some((e) => e.kind === 'tool_call'));
      const toolResult = history.find((e) => e.kind === 'tool_result');
      assert.ok(toolResult);
      assert.equal((toolResult.data as { isError: boolean }).isError, finish === 'length');
      assert.equal(history.filter((e) => e.kind === 'message' && e.origin === 'worker').length, 2);
      const copy = new Ledger(join(root, 'mixed'));
      try {
        const events = copy.taskHistory('one', id);
        assert.equal(events.at(-1)?.kind, 'message');
        assert.equal(
          events.some((e) => e.kind === 'tool_call'),
          false,
        );
        assert.deepEqual(copy.recover(), []);
        const views = taskViews(copy, 'one');
        assert.equal(views.status(id).status, 'unknown');
        assert.deepEqual(views.result(id), views.status(id));
        assert.deepEqual(views.result(id, 0), views.status(id));
        assert.deepEqual(taskViews(copy, 'foreign').result(id), { status: 'not_found' });
        assert.equal(copy.read('one', id).status, 'not_found');
        assert.deepEqual(events.at(-1)?.data, {
          role: 'assistant',
          text: 'PREPARATORY',
          stop: finish === 'tool_calls' ? 'toolUse' : finish,
          hasToolCall: true,
        });
        assert.deepEqual(copy.taskHistory('one', id), events);
        assert.equal(copy.submitTask('one', 'snapshot', input, policy).created, false);
        assert.equal(copy.submitTask('one', 'new', input, policy).view.status, 'busy');
      } finally {
        copy.close();
      }
    }
    for (const stage of ['before', 'after']) {
      const copy = new Ledger(join(root, stage));
      try {
        const views = taskViews(copy, 'one');
        assert.equal(views.status(id).status, stage === 'before' ? 'running' : 'cleaning');
        assert.deepEqual(views.result(id), views.status(id));
        assert.deepEqual(copy.recover(), []);
        assert.equal(views.status(id).status, 'unknown');
        assert.deepEqual(views.result(id), {
          ...views.status(id),
          answer,
          stop: 'stop',
          complete: false,
          origin: 'worker',
        });
        let assembled = '',
          offset: number | null = 0;
        while (offset !== null) {
          const page = views.result(id, offset);
          assert.ok('next' in page);
          assert.equal(page.status, 'unknown');
          assert.equal(page.complete, false);
          assert.equal(page.stop, 'stop');
          assembled += page.answer;
          offset = page.next;
        }
        assert.equal(assembled, answer);
        assert.equal(copy.submitTask('one', 'snapshot', input, policy).created, false);
        assert.equal(copy.submitTask('one', 'new', input, policy).view.status, 'busy');
      } finally {
        copy.close();
      }
    }
    assert.equal(calls, finish ? 2 : 1);
  };
}
for (const finish of [undefined, 'stop', 'length', 'tool_calls'])
  test(
    'stock Pi snapshots either side of worker exit recover the same incomplete answer' +
      (finish ? ' after mixed ' + finish : ''),
    { timeout: 30000 },
    compareSnapshots(finish),
  );
