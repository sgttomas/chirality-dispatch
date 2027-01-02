import { exitedLaunch } from './release-fixture.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Ledger } from '../src/ledger.ts';
import { verify } from '../src/register.ts';

export const order = { client_request_id: 'demo-check-001', packet: 'demo-01', mode: 'inline' } as const;
const correct = '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}';
test('verify the entire set locally, never copy arbitrary model fields', () => {
  assert.deepEqual(verify(correct), { missing_basis: 1, revision_conflicts: 2 });
  for (const value of [
    'invalid',
    '{}',
    correct.replace('R3', 'R4'),
    correct.replace('R3', 'R1'),
    correct.replace('"R4"', '"../../not-a-record"'),
    correct.replace('}', ',"raw":"SECRET"}'),
    correct.replace('"R3",', ''),
    correct + ' confidential',
    'x'.repeat(9000),
  ]) {
    assert.equal(verify(value), null);
  }
});

test('shared reservation, request replay, scope and withdrawal survive races', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dispatch-ledger-'));
  const path = join(dir, 'test.sqlite');
  const a = new Ledger(path),
    b = new Ledger(path);
  t.after(() => {
    a.close();
    b.close();
    rmSync(dir, { recursive: true });
  });
  const first = a.submit('alice', order);
  assert.ok(first.created && first.view.job_id);
  const id = first.view.job_id;
  assert.equal(b.submit('alice', order).view.job_id, id);
  assert.equal(b.submit('alice', { ...order, mode: 'lookup' }).view.status, 'conflict');
  assert.equal(b.submit('bob', order).view.status, 'busy');
  assert.equal(b.read('bob', id).status, 'not_found');
  assert.equal(b.cancel('bob', id).status, 'not_found');
  assert.ok(a.start(id));
  assert.equal(b.cancel('alice', id).status, 'draining');
  assert.equal(b.cancel('alice', id).status, 'draining');
  assert.equal(b.submit('bob', order).view.status, 'busy');
  a.finish(id, { answer: correct, clean: true });
  assert.equal(a.read('alice', id).status, 'cancelled');
  assert.equal(a.submit('alice', order).view.job_id, id);
  const next = b.submit('bob', order);
  assert.ok(next.created && next.view.job_id);
  assert.ok(b.start(next.view.job_id));
  b.finish(next.view.job_id, { answer: correct, clean: true });
  assert.equal(a.read('bob', next.view.job_id).status, 'completed');
  const raw = new DatabaseSync(path, { readOnly: true });
  assert.ok(raw.prepare('SELECT answer FROM jobs WHERE id=?').get(next.view.job_id)?.answer);
  raw.close();
});
test('restart preserves uncertainty, reconciliation stays local and never replays', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dispatch-recover-'));
  const path = join(dir, 'test.sqlite');
  let ledger = new Ledger(path);
  try {
    const id = ledger.submit('alice', order).view.job_id!;
    ledger.start(id);
    const checks = await exitedLaunch(ledger, id);
    ledger.close();
    ledger = new Ledger(path);
    ledger.recover();
    assert.equal(ledger.read('alice', id).status, 'unknown');
    assert.equal(ledger.submit('bob', order).view.status, 'busy');
    assert.equal(ledger.submit('alice', order).created, false);
    assert.ok(await ledger.reconcile(id, checks));
    assert.equal(ledger.read('alice', id).status, 'unknown');
    assert.ok(ledger.submit('bob', order).created);
  } finally {
    ledger.close();
    rmSync(dir, { recursive: true });
  }
});
