import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { connect } from '../scripts/client.ts';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';
import { scopeOf, type Client } from '../src/service/identity.ts';
import { taskUsage } from '../src/threads/usage.ts';
import { receipts } from '../src/activity.ts';
import type { TaskEvent, TaskLaunch } from '../src/pi/protocol.ts';
import { drain } from '../src/supervision/drain.ts';
import { taskEvents } from '../src/supervision/events.ts';

const model = 'assigned';
const read = {
  index: 0,
  type: 'function',
  id: 'call_read',
  function: { name: 'read', arguments: '{"path":"A.txt"}' },
};
function frame(id: string, delta: object, finish_reason: string | null = null, usage?: object) {
  const chunk = {
    id,
    model,
    object: 'chat.completion.chunk',
    created: 1,
    choices: [{ index: 0, delta, finish_reason }],
    usage,
  };
  return 'data: ' + JSON.stringify(chunk) + '\n\n';
}
const done = 'data: [DONE]\n\n';
const hit = { prompt_tokens: 200, prompt_tokens_details: { cached_tokens: 150 }, completion_tokens: 17 };
const zero = { prompt_tokens: 252, prompt_tokens_details: { cached_tokens: 0 }, completion_tokens: 4 };
const partial = { prompt_tokens: 216, completion_tokens: 8 };

// Replay the same refused run under a deliberately false claim of disabled retries.
function attributed(task: TaskLaunch, events: TaskEvent[], ids: string[]) {
  const { thread, job, launch, turn } = task;
  const relay = taskEvents(task, () => {});
  relay.accept({
    thread,
    job,
    launch,
    turn,
    sequence: 1,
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
  events.forEach((e, i) => relay.accept({ ...e, sequence: i + 2 }));
  return relay.attributed(ids);
}

for (const lost of [true, false]) {
  const scenario = lost
    ? 'lost reply before headers and balanced receipts'
    : '503 and interrupted 200 stream';
  test('stock Pi retry, read and follow-up request with ' + scenario, { timeout: 30000 }, async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'request-retry-'));
    const workspace = mkdtempSync(join(home, 'workspace-'));
    writeFileSync(join(workspace, 'A.txt'), 'Original source');
    const attempts: { id: string; body: string; received: number; sent: number }[] = [];
    let interrupted: ServerResponse | undefined;
    let active = 1;
    const server = createServer(async (req, res) => {
      if (req.url === '/api/status') {
        res.end(JSON.stringify({ active_requests: active, waiting_requests: 0, models_loading: 0 }));
        return;
      }
      assert.equal(req.url, '/v1/chat/completions');
      const id = randomUUID();
      const record = { id, body: '', received: performance.now(), sent: 0 };
      const n = attempts.push(record);
      for await (const chunk of req) record.body += chunk;
      assert.equal(JSON.parse(record.body).model, model);
      const headers = { 'content-type': 'text/event-stream', 'x-omlx-request-id': id };
      if (n === 1) {
        await delay(30);
        record.sent = performance.now();
        if (lost) return req.socket.destroy();
        // Even a complete-looking stream in a failed response supplies no measurements.
        res.writeHead(503, { ...headers, 'retry-after-ms': '80' });
        res.end(
          frame('foreign', { content: 'unrelated' }, 'stop', {
            prompt_tokens: 999,
            prompt_tokens_details: { cached_tokens: 55 },
            completion_tokens: 40,
          }) + done,
        );
        return;
      }
      res.writeHead(200, headers);
      res.write(frame(id, { role: 'assistant', content: '' }));
      if (!lost && n === 3) {
        interrupted = res;
        return; // Destroy only once Pi reports these headers.
      }
      const tool = n === 2;
      await delay(tool ? 50 : 120);
      record.sent = performance.now();
      res.write(frame(id, tool ? { tool_calls: [read] } : { content: 'The answer.' }));
      const usage = lost ? (tool ? hit : zero) : partial;
      res.end(frame(id, {}, tool ? 'tool_calls' : 'stop', usage) + done);
    });
    t.after(() => {
      server.closeAllConnections();
      server.close();
      rmSync(home, { recursive: true, force: true });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const ledger = new Ledger(':memory:');
    t.after(() => ledger.close());
    const token = randomUUID();
    const pair = { model, effort: 'low' } as const;
    const policy = {
      workspace,
      tools: ['read' as const],
      duties: 'Read.',
      rules: 'No writes.',
      defaults: pair,
      permitted: [pair],
      supported: [pair],
    };
    const identity: Client = {
      client: 'caller',
      project: 'retry',
      sha256: hash(token),
      task: { version: 1, ...policy },
    };
    const scope = scopeOf(identity);
    const job = ledger.submitTask(scope, randomUUID(), { brief: 'Read A.txt and answer.' }, policy).view
      .job_id!;
    assert.ok(ledger.start(job));
    const task: TaskLaunch = {
      ...ledger.taskBinding(scope, job)!,
      baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
      model,
      apiKey: 'test',
      sessionDir: join(home, 'session'),
    };
    const child = fork(new URL('./request-retry-control.ts', import.meta.url), [], {
      cwd: home,
      execArgv: [],
      detached: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: { HOME: home, TMPDIR: home, PATH: dirname(process.execPath) + ':/usr/bin:/bin' },
    });
    const pid = child.pid!;
    const exit = once(child, 'close');
    t.after(() => {
      if (child.exitCode === null && child.signalCode === null) process.kill(-pid, 'SIGKILL');
    });
    const checked = once(child, 'message');
    child.send(task);
    const [result] = await Promise.race([checked, exit]);
    assert.equal(result, 'refused');
    assert.equal(attempts.length, 0);
    const events: TaskEvent[] = [];
    const replies: number[] = [];
    child.on('message', (e: TaskEvent) => {
      events.push(e);
      if (e.kind === 'message' && e.data.role === 'assistant') replies.push(performance.now());
      if (interrupted && e.kind === 'attempt' && e.data.requestId === attempts[2]?.id)
        interrupted.destroy();
    });
    child.send('exercise');
    assert.deepEqual(await exit, [0, null]);
    assert.equal(attempts.length, 3);
    assert.equal(attempts[1]!.body, attempts[0]!.body);
    const last = JSON.parse(attempts[2]!.body).messages.at(-1);
    assert.equal(last.role, 'tool');
    assert.match(JSON.stringify(last.content), /Original source/);
    assert.deepEqual(
      events.flatMap((e) => (e.kind === 'message' && e.data.role === 'assistant' ? [e.data.stop] : [])),
      ['toolUse', lost ? 'stop' : 'error'],
    );

    for (const event of events) assert.ok(ledger.appendTask(scope, event));
    const detail = taskUsage(ledger, scope, job);
    assert.ok(detail.status === 'ok');
    assert.equal(detail.attempts.length, attempts.length);
    const rows = events.filter((e) => e.kind === 'measurement');
    assert.equal(rows.length, attempts.length * 2);
    let previous = 0;
    for (const [i, wire] of attempts.entries()) {
      const request = rows[2 * i]!,
        result = rows[2 * i + 1]!;
      for (const e of [request, result]) {
        assert.ok(e.data.phase !== 'gap');
        assert.deepEqual(
          [e.launch, e.thread, e.job, e.turn, e.origin],
          [task.launch, task.thread, task.job, 1, 'provider'],
        );
        assert.deepEqual(
          [e.data.attempt, e.data.invocation, e.data.model],
          [i + 1, i === 2 ? 2 : 1, model],
        );
      }
      assert.ok(request.data.phase === 'request' && result.data.phase === 'result');
      const { started_ms } = request.data;
      assert.ok(started_ms !== null);
      // Pi and the server have different monotonic clock origins. Compare intervals only.
      if (i) {
        const prev = attempts[i - 1]!;
        assert.ok(started_ms - previous >= prev.sent - prev.received - 1);
      }
      previous = started_ms;
      const { status, requestId, total_input, cached_input, fresh_input, output, first_token_ms, gap } =
        result.data;
      assert.equal(requestId, i === 0 && lost ? undefined : wire.id);
      assert.equal(status, i === 0 ? (lost ? null : 503) : 200);
      const counts = [total_input, cached_input, fresh_input, output];
      assert.deepEqual(detail.attempts[i], {
        sequence: request.sequence,
        result_sequence: result.sequence,
        invocation: i === 2 ? 2 : 1,
        attempt: i + 1,
        request_id: requestId ?? null,
        started_ms,
        http_status: status,
        total_input,
        cached_input,
        fresh_input,
        output,
        first_token_ms,
        gap: gap ?? null,
      });
      if (i === 0 || (!lost && i === 2)) {
        assert.equal(gap, i === 2 ? 'interrupted' : lost ? 'missing_headers' : 'http_error');
        assert.deepEqual(counts, [null, null, null, null]);
        assert.equal(first_token_ms, null);
      } else {
        assert.equal(gap, lost ? undefined : 'incomplete');
        const expected = lost ? (i === 1 ? [200, 150, 50, 17] : [252, 0, 252, 4]) : [216, null, null, 8];
        assert.deepEqual(counts, expected);
        assert.ok(first_token_ms !== null && first_token_ms >= wire.sent - wire.received - 1);
        // The new request cannot precede the previous send, or its first token follow the reply.
        assert.ok(first_token_ms <= replies[i - 1]! - attempts[i - 1]!.sent + 1);
      }
    }

    // The payload hook misses the first network failure. Even balanced receipts and
    // all three measurements are insufficient until independent idle is observed.
    const ids = receipts(home);
    assert.deepEqual(ids, lost ? attempts.slice(1).map((a) => a.id) : undefined);
    if (lost) {
      assert.ok(ids);
      const hooksOnly = events.filter((e) => e.kind !== 'measurement');
      assert.equal(attributed(task, hooksOnly, ids), true);
      assert.equal(attributed(task, events, ids), false);
    }
    const evidence = { ids, retriesDisabled: false, cancelled: false, witnessed: new Set<string>() };
    assert.equal((await drain(task, pid, evidence, 0)).clean, false);
    // The read-only route must return the very same attempt inventory even
    // while the provider is still busy. No second worker is configured here.
    const transport = listener(new Dispatch(ledger, async () => assert.fail()), [identity]);
    transport.listen(0, '127.0.0.1');
    await once(transport, 'listening');
    t.after(() => {
      transport.closeAllConnections();
      transport.close();
    });
    const bound = transport.address();
    assert.ok(bound && typeof bound === 'object');
    const reader = await connect('http://127.0.0.1:' + bound.port + '/task/v1/mcp', token);
    try {
      assert.deepEqual(await reader.call('task_usage', { job_id: job }), detail);
    } finally {
      await reader.close();
    }
    assert.equal(attempts.length, 3);
    assert.equal((await drain(task, pid, evidence, 0)).clean, false);
    active = 0;
    assert.equal((await drain(task, pid, evidence, 1000)).proof, 'idle');
  });
}
