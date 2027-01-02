import { exitedLaunch } from './release-fixture.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { hash, listener } from '../src/http.ts';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import type { EffectCall } from '../src/journal/effects.ts';
import type { TaskEntry } from '../src/journal/tasks.ts';

const pair = { model: 'synthetic', effort: 'high' } as const;
const policy = {
  workspace: '/fixture',
  tools: [],
  duties: 'Exercise.',
  rules: 'Synthetic only.',
  defaults: pair,
  supported: [pair],
  permitted: [pair],
};
const scope = JSON.stringify(['client', 'shared']);
const input = { brief: 'Check the synthetic operations.' };
const proof = { client_request_id: 'proof-001', packet: 'demo-01', mode: 'inline' } as const;

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'effect-store-'));
  const path = join(root, 'db');
  let ledger = new Ledger(path);
  const other = new Ledger(path);
  const db = new DatabaseSync(path);
  t.after(() => {
    db.close();
    other.close();
    ledger.close();
    rmSync(root, { recursive: true, force: true });
  });
  const key = randomUUID();
  const job = ledger.submitTask(scope, key, input, policy).view.job_id!;
  const { thread, launch, turn } = ledger.taskBinding(scope, job)!;
  const call = { job, thread, turn, launch, operation: 'first', name: 'mutate' };
  let sequence = 0;
  function append(origin: TaskEntry['origin'], kind: TaskEntry['kind'], data: unknown) {
    assert.ok(
      ledger.appendTask(scope, { job, thread, launch, turn, sequence: ++sequence, origin, kind, data }),
    );
  }
  function request({ operation, name, parent }: EffectCall) {
    append('pi', 'tool_call', { operation, name, parent, args: {} });
    append('tool', 'operation', { operation, name, parent, effect: 'grant_requested' });
  }
  function reopen() {
    ledger.close();
    ledger = new Ledger(path);
    assert.deepEqual(ledger.recover(), []);
    assert.deepEqual(ledger.recover(), []);
    return ledger;
  }
  return { root, ledger, db, other, job, key, call, append, request, reopen };
}

test('a grant requires one open, attributed invocation and request, committed together with its audit event', (t) => {
  const { ledger, db, other, job, call, append, request } = fixture(t);
  assert.equal(ledger.grantEffect(scope, call), false);
  assert.ok(ledger.start(job));
  assert.equal(ledger.grantEffect(scope, call), false);
  append('pi', 'tool_call', { operation: call.operation, name: call.name });
  assert.equal(ledger.grantEffect(scope, call), false);
  append('tool', 'operation', { operation: call.operation, name: call.name, effect: 'grant_requested' });
  const wrong = [
    { job: randomUUID() },
    { thread: randomUUID() },
    { launch: randomUUID() },
    { turn: 2 },
    { operation: 'other' },
    { parent: 'unrelated' },
    { name: 'different' },
  ];
  for (const delta of wrong) assert.equal(ledger.grantEffect(scope, { ...call, ...delta }), false);
  assert.equal(ledger.grantEffect('foreign', call), false);
  assert.equal(ledger.grantEffect(scope, call, Date.now() - 1), false);
  assert.equal(ledger.receiveEffect(scope, call, 'applied'), false);
  // Abort at COMMIT after both inserts have run, not at the first statement.
  db.exec(`CREATE TABLE fault(parent TEXT REFERENCES jobs(id) DEFERRABLE INITIALLY DEFERRED);
    CREATE TRIGGER reject_grant AFTER INSERT ON events WHEN NEW.kind='operation_granted'
    BEGIN INSERT INTO fault VALUES ('absent'); END;`);
  assert.throws(() => ledger.grantEffect(scope, call), /FOREIGN KEY/);
  assert.equal(other.readTask(scope, job).effects, undefined);
  assert.equal(db.prepare("SELECT 1 FROM events WHERE kind='operation_granted'").get(), undefined);
  db.exec('DROP TRIGGER reject_grant');
  assert.ok(ledger.grantEffect(scope, call));
  assert.equal(other.grantEffect(scope, call), false);
  assert.deepEqual(other.readTask(scope, job).effects, [{ ...call, status: 'in_flight' }]);
  assert.deepEqual(other.readTask('foreign', job), { status: 'not_found' });
  for (const delta of wrong)
    assert.equal(other.receiveEffect(scope, { ...call, ...delta }, 'applied'), false);
  assert.equal(other.receiveEffect('foreign', call, 'applied'), false);
  assert.equal(other.reconcileEffect(scope, call, 'applied', 'premature'), false);
  assert.ok(other.receiveEffect(scope, call, 'applied'));
  assert.equal(ledger.receiveEffect(scope, call, 'failed'), false);
  const nested = { ...call, parent: call.operation, operation: 'child' };
  const orphan = { ...nested, parent: 'absent', operation: 'orphan' };
  request(orphan);
  assert.equal(ledger.grantEffect(scope, orphan), false);
  request(nested);
  assert.equal(ledger.grantEffect(scope, { ...nested, parent: undefined }), false);
  assert.ok(ledger.grantEffect(scope, nested));
  append('tool', 'tool_result', { operation: call.operation, name: call.name });
  const stale = { ...nested, operation: 'stale' };
  request(stale);
  assert.equal(ledger.grantEffect(scope, stale), false);
  const late = { ...call, operation: 'late' };
  request(late);
  assert.equal(other.cancelTask(scope, job).status, 'draining');
  assert.equal(ledger.grantEffect(scope, late), false);
  assert.ok(ledger.receiveEffect(scope, nested, 'failed'));
  ledger.finish(job, { clean: true, answer: 'late', stop: 'stop' });
  const view = other.readTask(scope, job);
  assert.equal(view.status, 'cancelled');
  assert.equal(view.reason, 'cancel_requested');
  assert.deepEqual(view.effects, [
    { ...call, status: 'applied' },
    { ...nested, status: 'failed' },
  ]);
  assert.ok(other.submit(scope, proof).created);
});

for (const crash of [false, true])
  test('an unanswered grant holds a slot on ' + (crash ? 'service loss' : 'clean exit'), async (t) => {
    const { ledger, db, other, job, key, call, append, request, reopen } = fixture(t);
    assert.ok(ledger.start(job));
    const checks = await exitedLaunch(ledger, job, scope);
    const second = { ...call, operation: 'second' };
    const third = { ...call, operation: 'third' };
    for (const operation of [call, second, third]) {
      request(operation);
      assert.ok(ledger.grantEffect(scope, operation));
    }
    assert.ok(ledger.receiveEffect(scope, call, 'applied'));
    const text = 'A late answer is not evidence of a change.';
    append('worker', 'message', { role: 'assistant', text, stop: 'stop', hasToolCall: false });
    if (!crash) {
      ledger.taskExited(scope, job, { answer: text, stop: 'stop' });
      ledger.finish(job, { clean: true, answer: text, stop: 'stop' });
    }
    const restarted = reopen();
    const view = other.readTask(scope, job);
    assert.equal(view.status, 'unknown');
    assert.equal(view.reason, 'reconcile_locally');
    assert.equal(other.taskResult(scope, job)?.complete, false);
    assert.deepEqual(
      view.effects?.map((e) => e.status),
      ['applied', 'unknown', 'unknown'],
    );
    assert.equal(restarted.receiveEffect(scope, second, 'applied'), false);
    assert.equal(await restarted.reconcile(job, checks), false);
    assert.equal(other.submit('competitor', proof).view.status, 'busy');
    assert.deepEqual(restarted.submitTask(scope, key, input, policy), { view, created: false });
    assert.equal(restarted.grantEffect(scope, second), false);
    assert.equal(restarted.reconcileEffect('elsewhere', second, 'applied', 'wrong'), false);
    assert.equal(restarted.reconcileEffect(scope, second, 'applied', '  '), false);
    assert.equal(restarted.reconcileEffect(scope, call, 'failed', 'conflict'), false);
    assert.ok(restarted.reconcileEffect(scope, second, 'applied', 'private writer record'));
    assert.equal(await other.reconcile(job, checks), false);
    assert.equal(other.reconcileEffect(scope, second, 'failed', 'conflict'), false);
    assert.ok(other.reconcileEffect(scope, third, 'failed', 'writer refused'));
    assert.equal(other.submit('competitor', proof).view.status, 'busy');
    assert.ok(await restarted.reconcile(job, checks));
    assert.equal(await other.reconcile(job, checks), false);
    const after = other.readTask(scope, job);
    assert.equal(after.status, 'unknown');
    assert.deepEqual(
      after.effects?.map((e) => e.status),
      ['applied', 'applied', 'failed'],
    );
    assert.equal(JSON.stringify(after).includes('private writer record'), false);
    assert.equal(other.taskResult(scope, job)?.complete, false);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM events WHERE kind='operation_granted'").get()!.n,
      3,
    );
    assert.ok(other.submit('competitor', proof).created);
  });

test('a reconnect after local reconciliation keeps the exact cached answer and shows current effects', async (t) => {
  const { root, ledger, other, job, call, append, request } = fixture(t);
  assert.ok(ledger.start(job));
  request(call);
  assert.ok(ledger.grantEffect(scope, call));
  const answer = '🧭'.repeat(4100) + 'Last qualification.';
  append('worker', 'message', { role: 'assistant', hasToolCall: false, stop: 'stop', text: answer });
  ledger.finish(job, { clean: true, answer, stop: 'stop' });
  const token = randomUUID(),
    file = join(root, 'token');
  writeFileSync(file, token, { mode: 0o600 });
  const server = listener(new Dispatch(ledger, async () => assert.fail()), [
    { client: 'client', project: 'shared', sha256: hash(token), task: { version: 1, ...policy } },
  ]);
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = 'http://127.0.0.1:' + address.port + '/task/v1/mcp';
    async function retrieve() {
      const child = spawn(process.execPath, ['scripts/connection/call.ts', url, file, root]);
      let body = '';
      child.stdout.setEncoding('utf8').on('data', (chunk) => (body += chunk));
      child.stdin.end(JSON.stringify({ name: 'task_result', arguments: { job_id: job } }));
      const [code] = await once(child, 'close');
      assert.equal(code, 0);
      assert.ok(!body.includes(token) && !body.includes('private writer record'));
      assert.deepEqual(JSON.parse(body), {
        ...ledger.readTask(scope, job),
        total: answer.length,
        answer,
        complete: false,
        stop: 'stop',
        origin: 'worker',
      });
    }
    await retrieve();
    assert.equal(readdirSync(root).filter((name) => name.endsWith('.page')).length, 2);
    const history = ledger.taskHistory(scope, job);
    assert.ok(other.reconcileEffect(scope, call, 'applied', 'private writer record'));
    assert.deepEqual(ledger.readTask(scope, job).effects, [{ ...call, status: 'applied' }]);
    await retrieve();
    assert.deepEqual(ledger.taskHistory(scope, job), history);
    assert.equal(ledger.readTask(scope, job).status, 'unknown');
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
