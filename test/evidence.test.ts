import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { EvidenceReader } from '../src/journal/evidence.ts';
import { Ledger } from '../src/ledger.ts';
import { inspectEvidenceSession } from '../src/pi/session.ts';
import { full, legacyDatabase, saved } from './legacy.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'dispatch-evidence-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, path: join(root, 'dispatch.sqlite') };
}
function inspect(root: string, id: string, expected: number = 0) {
  const result = spawnSync(process.execPath, ['scripts/evidence.ts', root, id], {
    encoding: 'utf8',
    env: { ...process.env, HOME: root },
    timeout: 15000,
  });
  assert.equal(result.status, expected, result.stderr);
  return JSON.parse(result.stdout);
}
const order = () => ({
  client_request_id: randomUUID(),
  mode: 'inline' as const,
  packet: 'demo-01' as const,
});

test('the historical reader opens a database without turns cold and never falls back to a different packet', (t) => {
  const { root } = fixture(t);
  const { path, job_id, evidence_id } = legacyDatabase(root);
  const bytes = readFileSync(path);
  const report = inspect(root, job_id);
  assert.equal(report.recordMatches, true);
  assert.equal(report.session, 'none');
  assert.deepEqual(report.verified, saved.counts);
  assert.deepEqual(inspect(root, evidence_id), report);
  assert.deepEqual(readFileSync(path), bytes);
  assert.deepEqual(readdirSync(root), ['dispatch.sqlite']);
  const db = new DatabaseSync(path);
  try {
    const update = db.prepare('UPDATE jobs SET input=?,answer=?,findings=? WHERE id=?');
    const answer = JSON.stringify(full);
    const counts = JSON.stringify({ missing_basis: 1, revision_conflicts: 2 });
    for (const invalid of [
      '{',
      JSON.stringify({ order: saved.order }),
      JSON.stringify({ order: saved.order, records: null }),
    ]) {
      update.run(invalid, answer, counts, job_id);
      const failed = inspect(root, evidence_id, 1);
      assert.equal(failed.recordMatches, false);
      assert.equal(failed.verified, null);
    }
  } finally {
    db.close();
  }
});

test('removing only the copied Pi session leaves narrowed evidence and the saved marker intact', (t) => {
  const { root, path } = fixture(t);
  const ledger = new Ledger(path);
  const scope = saved.scope;
  const review = ledger.submit(scope, { ...order(), mode: 'review' }).view;
  const job = review.job_id!;
  assert.ok(ledger.start(job));
  ledger.ask(job);
  ledger.choose(scope, job, 'focus', 'revisions');
  ledger.steering(job, 'delivered');
  ledger.choose(scope, job, 'selection', 'all_records');
  ledger.finish(job, { clean: true, answer: JSON.stringify({ ...full, missing_basis: [] }) });
  const follow = ledger.follow(scope, job, randomUUID(), 'simulate_apply').view;
  assert.ok(ledger.start(follow.job_id!));
  assert.ok(ledger.beginEffect(follow.job_id!));
  assert.equal(ledger.resolveEffect(follow.job_id!), 'applied');
  ledger.finish(follow.job_id!, { clean: true, answer: '{"acknowledged":true}' });
  ledger.close();

  const sessionDir = join(root, 'sessions', job);
  mkdirSync(sessionDir, { recursive: true });
  const pi = SessionManager.create(sessionDir, sessionDir, { id: job });
  pi.appendMessage({ role: 'user', content: 'Earlier private request', timestamp: 1 });
  const binding = { scope, thread: job, sessionDir };
  assert.equal(inspectEvidenceSession('other', binding), 'uncertain');
  assert.equal(inspectEvidenceSession(scope, { ...binding, expired: true }), 'expired');
  // Keep the original cwd in the Pi header when copying to the earlier schema.
  const archive = mkdtempSync(join(tmpdir(), 'dispatch-archive-'));
  t.after(() => rmSync(archive, { recursive: true, force: true }));
  renameSync(root, join(archive, 'source'));
  legacyDatabase(root, join(archive, 'source'));

  const session = pi.getSessionFile()!;
  const bytes = readFileSync(session);
  const before = inspect(root, review.evidence_id!);
  assert.deepEqual(before.verified, { revision_conflicts: 2 });
  assert.equal(before.recordMatches, true);
  assert.equal(before.session, 'present');
  const simulated = inspect(root, follow.job_id!);
  assert.equal(simulated.marker, true);
  assert.equal(simulated.turn.effect, 'applied');
  assert.equal(simulated.recordMatches, true);
  assert.equal(simulated.verified, null);
  assert.deepEqual(readFileSync(session), bytes);
  rmSync(session);
  assert.deepEqual(inspect(root, job), { ...before, session: 'missing' });
  assert.deepEqual(readdirSync(sessionDir), []);
  const db = new DatabaseSync(path);
  try {
    db.prepare("UPDATE turns SET data=json_set(data,'$.root',?) WHERE job=?").run(
      randomUUID(),
      follow.job_id!,
    );
    const disconnected = inspect(root, follow.job_id!, 1);
    assert.equal(disconnected.recordMatches, false);
    assert.equal(disconnected.session, 'uncertain');
    db.prepare("UPDATE turns SET data=json_set(data,'$.root',?) WHERE job=?").run(randomUUID(), job);
    const wrongRoot = inspect(root, job, 1);
    assert.equal(wrongRoot.recordMatches, false);
    assert.equal(wrongRoot.session, 'uncertain');
    db.prepare('DELETE FROM turns WHERE job=?').run(job);
    const incomplete = inspect(root, job, 1);
    assert.equal(incomplete.recordMatches, false);
    assert.equal(incomplete.verified, null);
  } finally {
    db.close();
  }
});

test('benchmark and project views preserve claim order, wall times, queueing and a held job without a ticket', (t) => {
  const { root } = fixture(t);
  const { path, job_id } = legacyDatabase(root);
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const ledger = new Ledger(path, { workers: 1, queue: 8 });
  const reader = new EvidenceReader(path);
  t.after(() => {
    reader.close();
    ledger.close();
  });
  assert.equal(reader.live(), false);
  assert.deepEqual(reader.snapshot(), { held: 0, ends: 0 });
  const first = ledger.submit('one', order()).view.job_id!;
  now = 1010;
  const late = ledger.submit('two', { ...order(), priority: 'normal' }).view.job_id!;
  now = 1020;
  const urgent = ledger.submit('two', { ...order(), priority: 'urgent' }).view.job_id!;
  now = 1030;
  const cancelled = ledger.submit('two', { ...order(), priority: 'background' }).view.job_id!;
  assert.deepEqual(reader.snapshot(), { held: 1, ends: 0 });
  assert.deepEqual(reader.admissions(), [first]);
  assert.equal(reader.read(late).report.status, 'queued');
  now = 1040;
  ledger.cancel('two', cancelled);
  for (const [job, end, proof] of [
    [first, 1070, 'requests'],
    [urgent, 1090, 'idle'],
    [late, 1140, 'requests'],
  ] as const) {
    assert.ok(ledger.start(job));
    now = end;
    ledger.event(job, 'cleanup', { proof });
    ledger.finish(job, { clean: true, answer: JSON.stringify(full) });
  }
  assert.deepEqual(reader.admissions(), [first, urgent, late]);
  assert.deepEqual(
    reader
      .timings()
      .map(({ job, status, submitted, admitted, ended, sequence }) => [
        job,
        status,
        submitted,
        admitted,
        ended,
        sequence,
      ]),
    [
      [first, 'completed', 1000, 1000, 1070, 1],
      [late, 'completed', 1010, 1090, 1140, 3],
      [urgent, 'completed', 1020, 1070, 1090, 2],
      [cancelled, 'cancelled', 1030, null, 1040, null],
    ],
  );
  assert.deepEqual(
    reader.releases().map(({ proof, count }) => [proof, count]),
    [
      ['idle', 1],
      ['requests', 2],
    ],
  );
  assert.deepEqual(reader.snapshot(), { held: 0, ends: 4 });
  assert.equal(reader.live(), false);
  // A hold from a pre-ticket ledger is still a reservation.
  const db = new DatabaseSync(path);
  db.prepare("UPDATE jobs SET status='unknown',held=1 WHERE id=?").run(job_id);
  db.close();
  assert.deepEqual(reader.snapshot(), { held: 1, ends: 4 });
  assert.equal(reader.read(job_id).report.held, 1);
  assert.equal(reader.read(urgent).report.claim?.priority, 'urgent');
  assert.ok(reader.live());
  assert.equal(reader.recent().length, 5);
});

test('local TASK evidence preserves the launch and each operation without claiming verification or replaying work', (t) => {
  const { root, path } = fixture(t);
  const ledger = new Ledger(path);
  const pair = { model: 'synthetic', effort: 'low' as const };
  const scope = saved.scope;
  const policy = {
    workspace: root,
    tools: [],
    rules: 'Read.',
    duties: 'Check.',
    defaults: pair,
    supported: [pair],
    permitted: [pair],
  };
  const id = ledger.submitTask(scope, randomUUID(), { brief: 'Private brief.' }, policy).view.job_id!;
  const { job, thread, turn, launch } = ledger.taskBinding(scope, id)!;
  assert.ok(ledger.start(job));
  const base = { job, thread, turn, launch };
  const calls = ['first', 'second'].map((operation) => ({ ...base, operation, name: 'mutate' }));
  let sequence = 0;
  for (const call of calls) {
    const { name, operation } = call;
    assert.ok(
      ledger.appendTask(scope, {
        ...base,
        sequence: ++sequence,
        origin: 'pi',
        kind: 'tool_call',
        data: { name, operation },
      }),
    );
    assert.ok(
      ledger.appendTask(scope, {
        ...base,
        sequence: ++sequence,
        origin: 'tool',
        kind: 'operation',
        data: { name, operation, effect: 'grant_requested' },
      }),
    );
    assert.ok(ledger.grantEffect(scope, call));
  }
  assert.ok(ledger.receiveEffect(scope, calls[0]!, 'applied'));
  ledger.finish(job, { clean: true, answer: 'Private answer.', stop: 'stop' });
  ledger.close();
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const evidence = String(db.prepare('SELECT evidence_id FROM jobs WHERE id=?').get(job)!.evidence_id);
    const version = db.prepare('PRAGMA data_version').get();
    const report = inspect(root, evidence);
    assert.equal(report.status, 'unknown');
    assert.equal(report.held, 1);
    assert.equal(report.reason, 'reconcile_locally');
    assert.equal(report.recordMatches, null);
    assert.equal(report.verified, null);
    assert.equal(report.session, 'missing');
    assert.deepEqual(report.task, {
      thread,
      turn,
      launch,
      ...pair,
      predecessor: null,
      effects: [
        { ...calls[0], status: 'applied' },
        { ...calls[1], status: 'unknown' },
      ],
    });
    assert.doesNotMatch(JSON.stringify(report), /Private brief|Private answer/);
    assert.deepEqual(inspect(root, job), report);
    assert.deepEqual(db.prepare('PRAGMA data_version').get(), version);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM events WHERE kind='operation_granted'").get()!.n,
      2,
    );
  } finally {
    db.close();
  }
});
