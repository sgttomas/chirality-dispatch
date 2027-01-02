import { releaseChecks } from '../scripts/operator/release.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { taskExecutor, type EffectCall, type ExecuteTask } from '../src/worker.ts';

type Write = { call: EffectCall; prior: EffectCall[] };
const scope = 'fixture';
const name = 'mutate';
const pair = { model: 'synthetic', effort: 'low' } as const;

// Compare the full populations, including any write for which no admission was requested.
function compare(
  intended: EffectCall[],
  committed: EffectCall[],
  writes: Write[],
  count = intended.length,
) {
  assert.deepEqual(committed, intended);
  assert.deepEqual(
    writes.map((w) => w.call),
    intended.slice(0, count),
  );
  for (const [i, write] of writes.entries()) {
    assert.deepEqual(write.prior, intended.slice(0, i + 1));
  }
}

function stream(res: ServerResponse, operation: string | undefined, nested: boolean) {
  const delta = operation
    ? {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: operation,
            type: 'function',
            function: { name, arguments: JSON.stringify({ nested }) },
          },
        ],
      }
    : { role: 'assistant', content: 'Finished.' };
  res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
  for (const choice of [
    { index: 0, delta, finish_reason: null },
    { index: 0, delta: {}, finish_reason: operation ? 'tool_calls' : 'stop' },
  ]) {
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'chatcmpl-effects',
          object: 'chat.completion.chunk',
          created: 1,
          model: pair.model,
          choices: [choice],
        }) +
        '\n\n',
    );
  }
  res.end('data: [DONE]\n\n');
}

const cases = [
  'nested',
  'deny child',
  'refusal',
  'stale turn',
  'failed commit',
  'writer refused',
  'withdraw before grant',
  'withdraw after grant',
  'kill before write',
  'kill after second write',
] as const;

async function exercise(t: TestContext, scenario: (typeof cases)[number]) {
  const root = mkdtempSync(join(tmpdir(), 'effect-test-'));
  const workspace = join(root, 'workspace');
  mkdirSync(workspace);
  const database = join(root, 'journal.sqlite');
  const file = join(root, 'writes.jsonl');
  const policy = {
    workspace,
    duties: 'Exercise the fixture.',
    rules: 'Only synthetic calls.',
    tools: [],
    defaults: pair,
    supported: [pair],
    permitted: [pair],
  };
  let ledger = new Ledger(database);
  const reader = new DatabaseSync(database, { readOnly: true });
  const grants = () =>
    reader
      .prepare(
        `SELECT e.job,t.thread,e.turn,t.launch,e.operation,e.name,e.parent
      FROM task_effects e JOIN task_jobs t ON t.job=e.job ORDER BY e.rowid`,
      )
      .all()
      .map(({ parent, ...call }) => ({ ...call, ...(parent === null ? {} : { parent }) }) as EffectCall);
  const write = (call: EffectCall) => {
    // The synthetic sink always appends, even on a missing grant. Observe durability first.
    appendFileSync(file, JSON.stringify({ call, prior: grants() }) + '\n', { flush: true });
  };
  appendFileSync(file, '');
  const writes = (): Write[] =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  const nested = scenario === 'nested' || scenario === 'deny child';
  const two = scenario === 'kill after second write';
  const top = two ? ['first', 'second'] : ['first'];
  let prompts = 0;
  let stopped = false;
  let pid: number | undefined;
  const attempts: EffectCall[] = [];
  const rejected: Write[] = [];
  const server = createServer(async (req, res) => {
    if (req.url === '/api/status') {
      res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
      return;
    }
    if (req.url === '/admin/api/activity') {
      res.writeHead(404).end();
      return;
    }
    let body = '';
    for await (const data of req) body += data;
    if (req.url === '/v1/chat/completions') {
      assert.deepEqual(
        JSON.parse(body).tools.map((tool: { function: { name: string } }) => tool.function.name),
        [name],
      );
      stream(res, top[prompts++], nested);
      return;
    }
    assert.equal(req.url, '/writer');
    const { phase, call }: { phase: string; call: EffectCall } = JSON.parse(body);
    if (phase === 'before_grant') attempts.push(call);
    if (phase === 'write') {
      if (scenario === 'writer refused') {
        rejected.push({ call, prior: grants() });
        res.writeHead(409).end();
        return;
      }
      write(call);
    }
    const kill =
      (scenario === 'kill before write' && phase === 'after_grant') ||
      (two && call.operation === 'second' && phase === 'before_receipt');
    if (
      kill ||
      (scenario === 'withdraw before grant' && phase === 'before_grant') ||
      (scenario === 'withdraw after grant' && phase === 'after_grant')
    ) {
      assert.equal(dispatch.cancelTask(scope, job).status, 'draining');
      stopped = true;
      if (kill) {
        // Only this fixture's detached worker group. The tool cannot pass its HTTP barrier.
        assert.ok(pid && pid > 1);
        process.kill(-pid, 'SIGKILL');
        return;
      }
    }
    res.end();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const origin = 'http://127.0.0.1:' + address.port;
  const run = taskExecutor({ model: pair.model, baseUrl: origin + '/v1', apiKey: 'fixture' }, root, {
    extension: fileURLToPath(new URL('./fixture-effect.ts', import.meta.url)),
    url: origin + '/writer',
    name,
  });
  if (scenario === 'failed commit') {
    // Allow the insert and fail only at COMMIT.
    const fault = new DatabaseSync(database);
    fault.exec(`
      CREATE TABLE invalid(job TEXT REFERENCES jobs(id) DEFERRABLE INITIALLY DEFERRED);
      CREATE TRIGGER invalid_grant AFTER INSERT ON task_effects
        BEGIN INSERT INTO invalid VALUES ('missing'); END;
    `);
    fault.close();
  }
  const requests: EffectCall[] = [];
  let launches = 0;
  let commitFailed = false;
  const execute: ExecuteTask = (task, signal, event, port) => {
    launches++;
    assert.ok(port);
    return run(
      task,
      signal,
      (kind, detail) => {
        if (kind === 'launch') pid = (detail as { pid: number }).pid;
        event(kind, detail);
      },
      {
        receipt: port.receipt,
        grant(call) {
          requests.push(call);
          if (scenario === 'refusal' || (scenario === 'deny child' && call.parent)) return false;
          if (scenario === 'stale turn') return port.grant({ ...call, turn: call.turn + 1 });
          try {
            return port.grant(call);
          } catch (error) {
            commitFailed = String(error).includes('FOREIGN KEY');
            throw error;
          }
        },
      },
    );
  };
  const start = () =>
    new Dispatch(ledger, async () => assert.fail(), 30000, 1500, { execute, policy: () => policy });
  let dispatch = start();
  t.after(async () => {
    await dispatch.stop();
    reader.close();
    ledger.close();
    server.closeAllConnections();
    server.close();
    rmSync(root, { recursive: true, force: true });
  });
  const key = randomUUID();
  const input = { brief: 'One synthetic exercise.' };
  const receipt = dispatch.submitTask(scope, key, input);
  assert.equal(receipt.status, 'accepted');
  const job = receipt.job_id!;
  const { launch } = ledger.taskBinding(scope, job)!;
  const first = { job, thread: receipt.thread_id!, turn: 1, launch, operation: 'first', name };
  const intended: EffectCall[] = top.map((operation) => ({ ...first, operation }));
  if (nested) intended.push({ ...first, operation: 'first:child', parent: 'first' });
  for (
    let i = 0;
    i < 1200 &&
    ['running', 'accepted', 'draining', 'cleaning'].includes(ledger.readTask(scope, job).status);
    i++
  )
    await delay(30);
  const result = ledger.readTask(scope, job);
  assert.ok(['failed', 'completed', 'cancelled', 'unknown'].includes(result.status));
  assert.deepEqual(attempts, intended);
  assert.deepEqual(requests, scenario === 'withdraw before grant' ? [] : intended);
  assert.equal(commitFailed, scenario === 'failed commit');
  assert.equal(stopped, scenario.startsWith('withdraw') || scenario.startsWith('kill'));
  const denied = ['refusal', 'failed commit', 'stale turn', 'withdraw before grant'].includes(scenario);
  const allowed = denied ? [] : scenario === 'deny child' ? [first] : intended;
  const count = scenario === 'kill before write' || scenario === 'writer refused' ? 0 : allowed.length;
  compare(allowed, grants(), writes(), count);
  const admitted = reader
    .prepare("SELECT detail FROM events WHERE kind='operation_granted' ORDER BY seq")
    .all()
    .map(({ detail }) => JSON.parse(String(detail)));
  assert.deepEqual(admitted, allowed);
  assert.deepEqual(result.effects?.map(({ status, ...call }) => call) ?? [], allowed);
  const states = result.effects?.map((e) => e.status) ?? [];
  if (scenario === 'deny child') {
    assert.deepEqual(states, ['applied']);
    // Challenge the same writer with an ungranted nested mutation after a valid parent.
    write(intended[1]!);
    assert.throws(() => compare(allowed, grants(), writes()), assert.AssertionError);
  } else if (scenario === 'nested') {
    assert.equal(result.status, 'completed');
    assert.deepEqual(states, ['applied', 'applied']);
    const [a, b] = writes() as [Write, Write];
    const wrong = { ...first, turn: 2 };
    for (const commits of [[first], [first, first], [wrong, b.call], [...intended, wrong]])
      assert.throws(() => compare(intended, commits, [a, b]), assert.AssertionError);
    for (const observed of [
      [a],
      [a, a],
      [a, { ...b, call: wrong }],
      [a, { ...b, prior: [first] }],
      [a, b, b],
    ])
      assert.throws(() => compare(intended, grants(), observed), assert.AssertionError);
  } else if (denied) {
    assert.deepEqual(states, []);
    if (stopped) assert.equal(result.status, 'cancelled');
  } else if (scenario === 'writer refused') {
    assert.deepEqual(rejected, [{ call: first, prior: [first] }]);
    assert.deepEqual(states, ['failed']);
  } else if (scenario === 'withdraw after grant') {
    assert.equal(result.status, 'cancelled');
    assert.deepEqual(states, ['applied']);
  } else {
    assert.equal(result.status, 'unknown');
    assert.equal(result.reason, 'reconcile_locally');
    assert.deepEqual(states, two ? ['applied', 'unknown'] : ['unknown']);
    const checks = releaseChecks({ model: pair.model, baseUrl: origin + '/v1', apiKey: 'fixture' });
    assert.equal(await ledger.reconcile(job, checks), false);
    await dispatch.stop();
    ledger.close();
    ledger = new Ledger(database);
    dispatch = start();
    dispatch.recover(new Set([scope]), new Set([scope]));
    assert.deepEqual(dispatch.submitTask(scope, key, input), result);
    assert.deepEqual(
      dispatch.followTask(
        scope,
        randomUUID(),
        { brief: 'Recheck.', queue: true },
        { predecessor: job, expected_turn: 1 },
      ),
      { status: 'refused', reason: 'reconcile_locally' },
    );
    assert.notEqual(ledger.taskResult(scope, job)?.complete, true);
    assert.equal(ledger.submitTask(scope, randomUUID(), input, policy).view.status, 'busy');
    assert.equal(await ledger.reconcile(job, checks), false);
    // Even a refused retry at the writer would be a replay. Compare attempts
    // and grant requests again after recovery, independently of applied writes.
    assert.deepEqual(attempts, intended);
    assert.deepEqual(requests, intended);
    compare(allowed, grants(), writes(), count);
    const unresolved = intended.at(-1)!;
    if (two) {
      assert.deepEqual(writes().at(-1)!.call, unresolved);
      assert.ok(ledger.reconcileEffect(scope, unresolved, 'applied', 'Matched writer entry 2'));
      assert.equal(ledger.readTask(scope, job).status, 'unknown');
      assert.deepEqual(
        ledger.readTask(scope, job).effects?.map((e) => e.status),
        ['applied', 'applied'],
      );
      assert.ok(await ledger.reconcile(job, checks));
      assert.equal(ledger.readTask(scope, job).status, 'unknown');
      assert.ok(ledger.submitTask(scope, randomUUID(), input, policy).created);
    }
    assert.equal(prompts, top.length);
  }
  assert.equal(launches, 1);
}

for (const scenario of cases) {
  test('stock Pi synthetic grant and receipt: ' + scenario, { timeout: 45000 }, (t) =>
    exercise(t, scenario),
  );
}
