// Isolated loopback MCP exercise with real Pi, two synthetic projects and
// credentials that expire with the private test listener.
import { once } from 'node:events';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { config, database, localModel, stateDir } from '../src/config.ts';
import { Ledger, type View } from '../src/ledger.ts';
import { Dispatch } from '../src/dispatch.ts';
import { listener, hash } from '../src/http.ts';
import { piExecutor, idle } from '../src/worker.ts';
import { connect } from './client.ts';
import { watchCapacity } from '../src/pressure.ts';

process.umask(0o077);
const local = localModel(config().model);
assert.equal(local.model, 'Qwen4-35B-A3B-oQ8e-mtp');
const db = new DatabaseSync(database, { readOnly: true });
assert.ok(
  !db.prepare("SELECT id FROM jobs WHERE held=1 OR status='queued'").get() && (await idle(local)),
);
db.close();
const dir = mkdtempSync(join(stateDir, 'projects-'));
const path = join(dir, 'proof.sqlite');
const ledger = new Ledger(path, { workers: 3, queue: 16 });
const d = new Dispatch(ledger, piExecutor(local, dir));
const unwatch = watchCapacity(d, ledger, local, 3);
const tokens = [randomUUID(), randomUUID()];
const server = listener(
  d,
  tokens.map((token, i) => ({ project: 'synthetic-' + i, client: 'proof', sha256: hash(token) })),
);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const url = 'http://127.0.0.1:' + address.port + '/mcp';
let a = await connect(url, tokens[0]!);
const b = await connect(url, tokens[1]!);
type Caller = typeof b;
async function until(c: Caller, id: string, status: View['status']) {
  for (let i = 0; i < 600; i++) {
    const v = await c.call('get_job', { job_id: id });
    if (v.status === status) return v;
    assert.ok(['running', 'accepted', 'queued', 'draining'].includes(v.status));
    await delay(60);
  }
  throw Error('Deadline');
}
const submit = (c: Caller, mode: string, priority = 'normal') =>
  c.call('submit_job', { client_request_id: randomUUID(), packet: 'demo-01', mode, priority });
try {
  const hold = (await submit(a, 'review')).job_id!;
  await until(a, hold, 'waiting');
  const child = (
    await a.call('follow_up', { job_id: hold, client_request_id: randomUUID(), action: 'recheck' })
  ).job_id!;
  await a.close();
  for (const name of ['cancel_job', 'get_job', 'answer_job', 'steer_job']) {
    const result = await b.call(name, {
      job_id: hold,
      ...(name === 'answer_job'
        ? { selection: 'all_records' }
        : name === 'steer_job'
          ? { focus: 'basis' }
          : {}),
    });
    assert.equal(result.status, 'not_found');
  }
  const batch = await Promise.all(
    Array.from({ length: 6 }, (_, i) => submit(b, 'lookup', i === 4 ? 'urgent' : 'normal')),
  );
  const removed = batch[5]!.job_id!;
  assert.equal(batch[5]!.status, 'queued');
  assert.equal((await b.call('cancel_job', { job_id: removed })).status, 'cancelled');
  for (const v of batch.slice(0, -1)) {
    const settled = await until(b, v.job_id!, 'completed');
    assert.deepEqual(settled.findings, { missing_basis: 1, revision_conflicts: 2 });
  }
  a = await connect(url, tokens[0]!);
  await until(a, hold, 'waiting');
  await a.call('steer_job', { job_id: hold, focus: 'revisions' });
  await a.call('answer_job', { job_id: hold, selection: 'all_records' });
  const narrowed = await until(a, hold, 'completed');
  assert.deepEqual(narrowed.findings, { revision_conflicts: 2 });
  const resumed = await until(a, child, 'completed');
  assert.deepEqual(resumed.findings, { missing_basis: 1, revision_conflicts: 2 });
  assert.equal(resumed.session_id, hold);
  const log = new DatabaseSync(path, { readOnly: true });
  const indices = log
    .prepare('SELECT job FROM tickets WHERE admitted IS NOT NULL ORDER BY sequence')
    .all()
    .map((r) => batch.findIndex((v) => v.job_id === r.job))
    .filter((i) => i !== -1);
  assert.equal(indices.length, 5);
  assert.ok(indices.indexOf(4) < indices.indexOf(3));
  assert.equal(log.prepare('SELECT COUNT(*) AS n FROM jobs WHERE held=1').get()?.n, 0);
  log.close();
  console.log(
    JSON.stringify({
      jobsVerified: 7,
      crossProjectDenials: 4,
      runOrder: indices,
      withdrawnBeforeStart: 1,
      sessionResumed: true,
      findings: resumed.findings,
      evidence: resumed.evidence_id,
    }),
  );
} finally {
  unwatch();
  await Promise.all([a.close(), b.close()]);
  server.close();
  server.closeAllConnections();
  await d.stop();
  ledger.close();
}
