import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { connect } from '../scripts/client.ts';
import { releaseChecks } from '../scripts/operator/release.ts';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';
import { EvidenceReader } from '../src/journal/evidence.ts';
import { exitedLaunch } from './release-fixture.ts';

const pair = { model: 'synthetic', effort: 'low' } as const;
const scope = JSON.stringify(['fixture', 'local']);
const quiet = { active_requests: 0, waiting_requests: 0, models_loading: 0 };
const order = { client_request_id: 'synthetic-check', packet: 'demo-01', mode: 'inline' } as const;
const evidence = 'Local fixture writer record';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return address.port;
}

async function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'dispatch-release-'));
  const token = randomUUID();
  const policy = {
    workspace: root,
    tools: [],
    duties: 'Check.',
    rules: 'Synthetic.',
    defaults: pair,
    permitted: [pair],
    supported: [pair],
  };
  const clients = [
    {
      client: 'fixture',
      project: 'local',
      sha256: hash(token),
      task: { version: 1 as const, ...policy },
    },
  ];
  const settings = { response: quiet as unknown, probes: 0 };
  const provider = createServer((req, res) => {
    assert.equal(req.url, '/api/status');
    assert.equal(req.headers.authorization, 'Bearer synthetic');
    settings.probes++;
    if (settings.response === 'reset') return res.destroy();
    if (settings.response === 'redirect') return res.writeHead(302, { location: '/other' }).end();
    res.end(settings.response === 'malformed' ? '{' : JSON.stringify(settings.response));
  });
  const port = await listen(provider);
  mkdirSync(join(root, '.omlx'));
  writeFileSync(
    join(root, '.omlx/settings.json'),
    JSON.stringify({ server: { port }, auth: { api_key: 'synthetic' } }),
  );
  writeFileSync(join(root, 'config.json'), JSON.stringify({ port: 49001, model: pair.model, clients }));
  const database = join(root, 'dispatch.sqlite');
  const ledger = new Ledger(database);
  ledger.configure({ workers: 1, queue: 0 }, pair.model);
  const db = new DatabaseSync(database);
  const worker = spawn(process.execPath, ['-e', 'process.stdin.resume()'], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  const closed = once(worker, 'close');
  const pid = worker.pid;
  assert.ok(pid && pid > 1);
  async function exit() {
    if (!worker.stdin.writableEnded) worker.stdin.end();
    await closed;
    assert.equal(worker.exitCode, 0);
  }
  t.after(async () => {
    await exit();
    db.close();
    ledger.close();
    provider.closeAllConnections();
    provider.close();
    rmSync(root, { recursive: true, force: true });
  });
  const held = (id: string) => db.prepare('SELECT held FROM jobs WHERE id=?').get(id)!.held;
  async function command(job: string, action = '--confirmed-exited', report?: unknown) {
    const child = spawn(process.execPath, ['scripts/reconcile.ts', root, job, action], {
      env: { HOME: root, TMPDIR: root, PATH: dirname(process.execPath) + ':/usr/bin:/bin' },
    });
    let output = '';
    child.stdout.on('data', (s) => (output += s));
    child.stderr.on('data', (s) => (output += s));
    child.stdin.end(report === undefined ? '' : JSON.stringify(report));
    const [code] = await once(child, 'close');
    assert.ok(code === 0 || code === 1, output);
    assert.ok(!output.includes(evidence));
    return code === 0;
  }
  return { ledger, db, settings, pid, exit, held, command, policy, clients, token, database };
}

test('the local command requires worker exit followed by independent idle and consumes the hold once', async (t) => {
  const { ledger, pid, settings, held, exit, command, db } = await fixture(t);
  const id = ledger.submit(scope, order).view.job_id!;
  assert.ok(ledger.start(id));
  ledger.event(id, 'launch', { pid, mode: order.mode, pi: '1.12.0', model: pair.model });
  assert.equal(await command(id), false);
  ledger.recover();
  assert.equal(await command(id, '--unconfirmed'), false);
  assert.equal(await command(id), false);
  assert.equal(settings.probes, 0);
  assert.equal(held(id), 1);
  await exit();
  for (const response of [
    { ...quiet, active_requests: 1 },
    { ...quiet, waiting_requests: 1 },
    { ...quiet, models_loading: 1 },
    { active_requests: 0 },
    { ...quiet, waiting_requests: '0' },
    'malformed',
    'redirect',
    'reset',
  ]) {
    settings.response = response;
    assert.equal(await command(id), false);
    assert.equal(held(id), 1);
  }
  assert.equal(settings.probes, 8);
  const setLaunch = db.prepare("UPDATE events SET detail=? WHERE job=? AND kind='launch'");
  const recorded = { pid, mode: order.mode, pi: '1.12.0', model: pair.model };
  for (const mode of [undefined, 'unknown', 'lookup', 'task']) {
    setLaunch.run(JSON.stringify({ ...recorded, mode }), id);
    assert.equal(await command(id), false);
    assert.equal(held(id), 1);
  }
  assert.equal(settings.probes, 8);
  setLaunch.run(JSON.stringify(recorded), id);
  settings.response = quiet;
  const race = await Promise.all([command(id), command(id)]);
  assert.deepEqual(race.sort(), [false, true]);
  assert.equal(await command(id), false);
  assert.equal(held(id), 0);
  assert.equal(ledger.read(scope, id).status, 'unknown');
  assert.equal(
    db
      .prepare("SELECT COUNT(*) AS n FROM events WHERE job=? AND kind='operator_confirmed_idle'")
      .get(id)!.n,
    1,
  );
});

test('local resolution matches admitted identities, keeps evidence private and never replays a tool', async (t) => {
  const { ledger, db, settings, held, pid, exit, command, policy, clients, token, database } =
    await fixture(t);
  const key = randomUUID();
  const input = { brief: 'Compare.' };
  const job = ledger.submitTask(scope, key, input, policy).view.job_id!;
  assert.ok(ledger.start(job));
  const { thread, launch, turn } = ledger.taskBinding(scope, job)!;
  const identity = { thread, launch, turn, job };
  ledger.event(job, 'launch', { pid, mode: 'task', pi: '1.12.0', ...identity, ...pair });
  const calls = [
    { operation: 'a', name: 'mutate' },
    { operation: 'b', parent: 'a', name: 'mutate' },
    { operation: 'c', name: 'mutate' },
  ];
  let sequence = 0;
  for (const tool of calls) {
    assert.ok(
      ledger.appendTask(scope, {
        ...identity,
        sequence: ++sequence,
        kind: 'tool_call',
        origin: 'pi',
        data: { ...tool, args: {} },
      }),
    );
    assert.ok(
      ledger.appendTask(scope, {
        ...identity,
        sequence: ++sequence,
        kind: 'operation',
        origin: 'tool',
        data: { ...tool, effect: 'grant_requested' },
      }),
    );
    assert.ok(ledger.grantEffect(scope, { ...identity, ...tool }));
  }
  const first = { ...identity, ...calls[0]! };
  const nested = { ...identity, ...calls[1]! };
  const last = { ...identity, ...calls[2]! };
  assert.ok(ledger.receiveEffect(scope, first, 'applied'));
  const history = ledger.taskHistory(scope, job);
  const decision = { ...nested, outcome: 'failed', evidence };
  const resolve = (changes: object = {}) =>
    command(job, '--resolve-effect', { ...decision, ...changes });
  assert.equal(await resolve(), false);
  ledger.recover();
  await exit();
  const server = listener(new Dispatch(ledger, async () => assert.fail()), clients);
  const endpoint = 'http://127.0.0.1:' + (await listen(server));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const project = await connect(endpoint + '/task/v1/mcp', token);
  const proof = await connect(endpoint + '/mcp', token);
  t.after(async () => {
    await project.close();
    await proof.close();
  });
  for (const client of [project, proof]) {
    for (const name of ['evidence', 'reconcile', 'resolve_effect', 'release_task']) {
      assert.ok(!(await client.list()).includes(name));
      await assert.rejects(client.call(name, { job_id: job, ...decision }));
    }
  }
  assert.equal(await command(job), false);
  assert.ok(!ledger.reconcileEffect(scope, { ...nested, parent: undefined }, 'failed', evidence));
  for (const mismatch of [
    { job: randomUUID() },
    { thread: randomUUID() },
    { launch: randomUUID() },
    { turn: 2 },
    { name: 'other' },
    { operation: 'missing' },
    { parent: 'different' },
    { evidence: ' ' },
    { outcome: 'completed' },
  ])
    assert.equal(await resolve(mismatch), false);
  assert.equal(await resolve(), true);
  assert.equal(await resolve(), false);
  assert.equal(await command(job), false);
  assert.equal(settings.probes, 0);
  assert.equal(held(job), 1);
  assert.equal(await command(job, '--resolve-effect', { ...last, outcome: 'applied', evidence }), true);
  assert.equal(held(job), 1);
  const view = ledger.readTask(scope, job);
  assert.equal(view.status, 'unknown');
  assert.deepEqual(view.effects, [
    { ...first, status: 'applied' },
    { ...nested, status: 'failed' },
    { ...last, status: 'applied' },
  ]);
  assert.deepEqual(await project.call('task_status', { job_id: job }), view);
  assert.ok(
    !JSON.stringify(await project.call('read_thread', { thread_id: thread })).includes(evidence),
  );
  const inspection = await project.call('examine_task', { job_id: job });
  assert.equal(inspection.status, 'ok');
  assert.equal(inspection.action, 'reconcile_locally');
  assert.ok(!JSON.stringify(inspection).includes(evidence));
  assert.ok(!JSON.stringify(view).includes(evidence));
  assert.equal(ledger.submit(scope, order).view.status, 'busy');
  assert.equal(await command(job), true);
  assert.equal(await command(job), false);
  assert.equal(held(job), 0);
  assert.deepEqual(ledger.readTask(scope, job), view);
  const reopened = new Ledger(database);
  try {
    assert.deepEqual(reopened.recover(), []);
    assert.deepEqual(reopened.submitTask(scope, key, input, policy), { created: false, view });
    assert.deepEqual(reopened.taskHistory(scope, job), history);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM events WHERE kind='operation_granted'").get()!.n,
      3,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM events WHERE kind='operation_reconciled'").get()!.n,
      2,
    );
    assert.ok(reopened.submit(scope, order).created);
  } finally {
    reopened.close();
  }
});

function completedReview(ledger: Ledger) {
  const review = ledger.submit(scope, { ...order, mode: 'review' }).view.job_id!;
  assert.ok(ledger.start(review));
  ledger.ask(review);
  ledger.choose(scope, review, 'selection', 'all_records');
  ledger.finish(review, {
    clean: true,
    answer: '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}',
  });
  assert.equal(ledger.read(scope, review).status, 'completed');
  return review;
}

for (const fault of [
  'missing marker',
  'contradictory result',
  'missing result',
  'missing admission',
  'duplicate result',
  'wrong action',
  'wrong model',
  'detached',
  'intact',
]) {
  test('a simulated lost receipt must match the committed writer evidence: ' + fault, async (t) => {
    const { ledger, db, held, pid, exit, command, settings, database } = await fixture(t);
    const review = completedReview(ledger);
    const job = ledger.follow(scope, review, randomUUID(), 'simulate_lost_receipt').view.job_id!;
    assert.ok(ledger.start(job));
    ledger.event(job, 'launch', { pid, mode: 'review', pi: '1.12.0', model: pair.model });
    assert.ok(ledger.beginEffect(job));
    assert.equal(ledger.resolveEffect(job), 'unknown');
    ledger.recover();
    await exit();
    const writers = db.prepare("SELECT detail FROM events WHERE job=? AND kind='effect_result'");
    assert.deepEqual(
      writers.all(job).map((r) => r.detail),
      ['"unknown"'],
    );
    assert.ok(db.prepare('SELECT 1 FROM mock_register WHERE job=?').get(job));
    if (fault === 'missing marker') db.prepare('DELETE FROM mock_register WHERE job=?').run(job);
    if (fault === 'contradictory result')
      db.prepare("UPDATE events SET detail=? WHERE job=? AND kind='effect_result'").run('"failed"', job);
    if (fault === 'missing result')
      db.prepare("DELETE FROM events WHERE job=? AND kind='effect_result'").run(job);
    if (fault === 'missing admission')
      db.prepare("DELETE FROM events WHERE job=? AND kind='effect_admitted'").run(job);
    if (fault === 'duplicate result') ledger.event(job, 'effect_result', 'unknown');
    if (fault === 'wrong action')
      db.prepare(
        "UPDATE events SET detail=json_set(detail,'$.action','simulate_failure') WHERE job=? AND kind='accepted'",
      ).run(job);
    if (fault === 'wrong model')
      db.prepare(
        "UPDATE events SET detail=json_set(detail,'$.model','changed') WHERE job=? AND kind='launch'",
      ).run(job);
    if (fault === 'detached')
      db.prepare("UPDATE turns SET data=json_remove(data,'$.next') WHERE job=?").run(review);
    const before = writers.all(job);
    const reader = new EvidenceReader(database);
    t.after(() => reader.close());
    const intact = fault === 'intact';
    assert.equal(await command(job), intact);
    assert.equal(reader.read(job).report.recordMatches, intact ? null : false);
    assert.equal(held(job), intact ? 0 : 1);
    assert.equal(ledger.read(scope, job).status, 'unknown');
    assert.equal(ledger.read(scope, job).effect, intact ? 'applied' : 'unknown');
    assert.deepEqual(writers.all(job), before);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM events WHERE job=? AND kind='effect_reconciled'").get(job)!
        .n,
      Number(intact),
    );
    assert.equal(await command(job), false);
    assert.equal(settings.probes, Number(intact));
  });
}

test('a failure interrupted before writing cannot be reconciled from an unexpected marker', async (t) => {
  const { ledger, db, held, pid, exit, command, settings, database } = await fixture(t);
  const review = completedReview(ledger);
  const job = ledger.follow(scope, review, randomUUID(), 'simulate_failure').view.job_id!;
  assert.ok(ledger.start(job));
  ledger.event(job, 'launch', { pid, mode: 'review', pi: '1.12.0', model: pair.model });
  assert.ok(ledger.beginEffect(job));
  ledger.recover();
  await exit();
  const reader = new EvidenceReader(database);
  t.after(() => reader.close());
  db.prepare('INSERT INTO mock_register(job) VALUES (?)').run(job);
  assert.equal(await command(job), false);
  assert.equal(settings.probes, 0);
  assert.equal(reader.read(job).report.recordMatches, false);
  assert.equal(held(job), 1);
  assert.equal(ledger.read(scope, job).effect, 'unknown');
  db.prepare('DELETE FROM mock_register WHERE job=?').run(job);
  assert.ok(await command(job));
  assert.equal(reader.read(job).report.recordMatches, null);
  assert.equal(held(job), 0);
  assert.equal(ledger.read(scope, job).effect, 'failed');
  assert.equal(ledger.read(scope, job).status, 'unknown');
});

test('only a proof simulation can resolve an unknown effect by marker absence', async (t) => {
  const { ledger, db, held, pid, exit, command, database } = await fixture(t);
  const review = completedReview(ledger);
  const job = ledger.follow(scope, review, 'proof-simulation', 'simulate_apply').view.job_id!;
  assert.ok(ledger.start(job));
  ledger.event(job, 'launch', { pid, mode: 'review', pi: '1.12.0', model: pair.model });
  assert.ok(ledger.beginEffect(job));
  ledger.recover();
  assert.equal(await command(job), false);
  assert.equal(ledger.read(scope, job).effect, 'unknown');
  await exit();
  const event = db.prepare('UPDATE events SET kind=? WHERE job=? AND kind=?');
  event.run('unavailable', job, 'effect_admitted');
  assert.equal(await command(job), false);
  assert.equal(held(job), 1);
  event.run('effect_admitted', job, 'unavailable');
  const revise = db.prepare("UPDATE turns SET data=json_set(data,'$.effect',?) WHERE job=?");
  revise.run('applied', job);
  assert.equal(await command(job), false);
  assert.equal(held(job), 1);
  revise.run('unknown', job);
  assert.ok(await command(job));
  assert.equal(ledger.read(scope, job).effect, 'failed');
  assert.equal(ledger.read(scope, job).status, 'unknown');
  assert.equal(held(job), 0);
  assert.equal(ledger.resolveEffect(job), 'failed');
  const reader = new EvidenceReader(database);
  try {
    assert.equal(reader.read(job).report.recordMatches, null);
  } finally {
    reader.close();
  }
});

test('missing, ambiguous or stale launch and operation records cannot authorize release', async (t) => {
  const { ledger, db, policy, held, database } = await fixture(t);
  const job = ledger.submitTask(scope, randomUUID(), { brief: 'Check.' }, policy).view.job_id!;
  ledger.start(job);
  const checks = await exitedLaunch(ledger, job, scope);
  const { thread, launch, turn } = ledger.taskBinding(scope, job)!;
  const identity = { thread, launch, turn, job };
  const tool = { operation: 'first', name: 'mutate' };
  assert.ok(
    ledger.appendTask(scope, { ...identity, sequence: 1, kind: 'tool_call', origin: 'pi', data: tool }),
  );
  assert.ok(
    ledger.appendTask(scope, {
      ...identity,
      sequence: 2,
      kind: 'operation',
      origin: 'tool',
      data: { ...tool, effect: 'grant_requested' },
    }),
  );
  assert.ok(ledger.grantEffect(scope, { ...identity, ...tool }));
  ledger.recover();
  const original = db.prepare("SELECT detail FROM events WHERE kind='operation_granted'").get()!.detail!;
  const grant = db.prepare("UPDATE events SET detail=? WHERE kind='operation_granted'");
  grant.run('{}');
  assert.equal(ledger.reconcileEffect(scope, { ...identity, ...tool }, 'applied', evidence), false);
  grant.run(original);
  assert.ok(ledger.reconcileEffect(scope, { ...identity, ...tool }, 'applied', evidence));
  const update = db.prepare("UPDATE events SET detail=? WHERE kind='launch'");
  const previous = JSON.parse(
    String(db.prepare("SELECT detail FROM events WHERE kind='launch'").get()!.detail),
  );
  for (const change of [
    { launch: randomUUID() },
    { turn: 2 },
    ...[0, 1, -1, 1.1, '5', 2 ** 32, null].map((pid) => ({ pid })),
  ]) {
    update.run(JSON.stringify({ ...previous, ...change }));
    assert.equal(await ledger.reconcile(job, checks), false);
  }
  update.run(JSON.stringify(previous));
  assert.equal(
    await ledger.reconcile(job, {
      ...checks,
      idle: async () => {
        ledger.event(job, 'late');
        return true;
      },
    }),
    false,
  );
  let exits = 0;
  assert.equal(await ledger.reconcile(job, { ...checks, exited: () => ++exits === 1 }), false);
  assert.equal(exits, 2);
  for (const sql of [
    "DELETE FROM events WHERE kind='launch'",
    "DELETE FROM events WHERE kind='operation_reconciled'",
    'DELETE FROM task_effects',
    "UPDATE task_effects SET status='failed'",
    `UPDATE task_effects SET turn=2;
     UPDATE events SET detail=json_set(detail,'$.turn',2)
       WHERE kind IN ('operation_granted','operation_reconciled')`,
    "INSERT INTO events(job,kind,detail) SELECT job,kind,detail FROM events WHERE kind='launch'",
  ]) {
    const copy = database + randomUUID();
    db.prepare('VACUUM INTO ?').run(copy);
    const damaged = new DatabaseSync(copy);
    damaged.exec(sql);
    damaged.close();
    const reopened = new Ledger(copy);
    try {
      assert.equal(await reopened.reconcile(job, checks), false);
    } finally {
      reopened.close();
    }
  }
  assert.equal(held(job), 1);
  assert.ok(await ledger.reconcile(job, checks));
});

test('an inaccessible process group is not proof of exit', (t) => {
  const checks = releaseChecks({
    model: 'synthetic',
    apiKey: 'local',
    baseUrl: 'http://127.0.0.1:1/v1',
  });
  let probes = 0;
  t.mock.method(process, 'kill', () => {
    probes++;
    throw Object.assign(Error(), { code: 'EPERM' });
  });
  for (const pid of [0, 1, -1, NaN, 1.5, 2 ** 32]) assert.equal(checks.exited(pid), false);
  assert.equal(probes, 0);
  assert.equal(checks.exited(process.pid), false);
  assert.equal(probes, 1);
});
