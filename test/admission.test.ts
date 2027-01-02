import { exitedLaunch } from './release-fixture.ts';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setImmediate as flush } from 'node:timers/promises';
import { Ledger, type Outcome } from '../src/ledger.ts';
import { Dispatch, type Execute } from '../src/dispatch.ts';
import type { Order } from '../src/register.ts';
import { ceiling } from '../src/pressure.ts';
import { receipts } from '../src/activity.ts';
import type { Control } from '../src/review.ts';

const packet = (priority?: Order['priority']): Order => ({
  client_request_id: randomUUID(),
  mode: 'inline',
  packet: 'demo-01',
  priority,
});
const pass = { clean: true, answer: '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}' };
const scope = (project: string, client = 'test') => JSON.stringify([client, project]);

test('admission is atomic across connections, caps the waiting list and protects another project', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dispatch-slots-'));
  const path = join(root, 'dispatch.sqlite');
  const a = new Ledger(path, { workers: 2, queue: 4 }),
    b = new Ledger(path);
  t.after(() => {
    a.close();
    b.close();
    rmSync(root, { recursive: true, force: true });
  });
  const task = packet('normal');
  const first = a.submit(scope('one'), task);
  assert.equal(b.submit(scope('one'), task).view.job_id, first.view.job_id);
  assert.ok(b.submit(scope('two'), task).created);
  assert.equal(a.submit(scope('one'), packet()).view.status, 'busy');
  const low = packet('background');
  const waiting = b.submit(scope('one'), low).view;
  assert.equal(waiting.status, 'queued');
  assert.equal(a.submit(scope('one'), low).view.job_id, waiting.job_id);
  assert.equal(a.submit(scope('one'), { ...low, priority: 'urgent' }).view.status, 'conflict');
  assert.equal(a.submit(scope('one', 'another'), packet('urgent')).view.status, 'queued');
  assert.equal(b.submit(scope('one'), packet('urgent')).view.status, 'busy');
  assert.equal(b.submit(scope('two'), packet('normal')).view.status, 'queued');
  assert.equal(a.submit(scope('two'), packet('normal')).view.status, 'queued');
  assert.equal(b.submit(scope('three'), packet('urgent')).view.status, 'busy');
  assert.equal(b.cancel(scope('two'), waiting.job_id!).status, 'not_found');
  assert.equal(a.cancel(scope('one'), waiting.job_id!).status, 'cancelled');
  assert.equal(b.submit(scope('one'), low).view.status, 'cancelled');
  assert.equal(a.submit(scope('three'), packet('normal')).view.status, 'queued');
  assert.equal(b.claim(), undefined);
});

test('round robin across projects, priority and FIFO ageing within each project', () => {
  const l = new Ledger(':memory:', { workers: 1, queue: 32 });
  let active = l.submit('a', packet()).view.job_id!;
  const queue = (p: string, priority: Order['priority']) => l.submit(p, packet(priority)).view.job_id!;
  const oldest = queue('a', 'background');
  const urgent = queue('a', 'urgent');
  const b = queue('b', 'normal');
  const c = queue('c', 'background');
  const six = Array.from({ length: 6 }, () => queue('a', 'urgent'));
  const run = () => {
    l.start(active);
    active = l.finish(active, pass)!;
    return active;
  };
  assert.equal(run(), b);
  assert.equal(run(), c);
  assert.equal(run(), urgent);
  assert.equal(run(), six[0]);
  assert.equal(run(), six[1]);
  assert.equal(run(), six[2]);
  assert.equal(run(), oldest);
  l.close();
});
test('restart with uncertain work preserves only eligible unsent jobs', async () => {
  const l = new Ledger(':memory:', { workers: 2, queue: 10 });
  const interrupted = l.submit('a', packet()).view.job_id!;
  l.start(interrupted);
  const checks = await exitedLaunch(l, interrupted);
  l.throttle(0);
  const waiting = l.submit('a', packet('normal')).view.job_id!;
  const revoked = l.submit('revoked', packet('normal')).view.job_id!;
  l.recover(new Set(['a']));
  l.throttle(2);
  assert.equal(l.read('a', interrupted).status, 'unknown');
  assert.equal(l.read('revoked', revoked).status, 'cancelled');
  assert.equal(l.claim()?.id, waiting);
  assert.equal(l.submit('b', packet()).view.status, 'busy');
  assert.ok(await l.reconcile(interrupted, checks));
  assert.ok(l.submit('b', packet()).created);
  l.close();
});

test('parallel reviews route commands independently and serialize only their own descendants', async () => {
  const l = new Ledger(':memory:', { workers: 2, queue: 6 });
  const sent = new Map<string, Control[]>(),
    finishes = new Map<string, (result: Outcome) => void>();
  const run: Execute = async (o, signal, record, interaction) => {
    const key = o.client_request_id;
    const inbox: Control[] = [];
    sent.set(key, inbox);
    interaction?.bind((m) => inbox.push(m));
    if (interaction?.turn.action === 'review') record('question');
    return new Promise((resolve) => {
      finishes.set(key, resolve);
      signal.addEventListener('abort', () => resolve({ clean: true }), { once: true });
    });
  };
  const d = new Dispatch(l, run);
  const a = { ...packet(), mode: 'review' as const },
    b = { ...packet(), mode: 'review' as const };
  const first = d.submit('a', a).job_id!,
    other = d.submit('b', b).job_id!;
  await flush();
  const child = d.follow('a', first, 'next-key', 'recheck');
  assert.equal(child.status, 'queued');
  assert.equal(d.steer('b', first, 'basis').status, 'not_found');
  assert.equal(d.answer('a', other, 'all_records').status, 'not_found');
  d.answer('a', first, 'all_records');
  d.steer('b', other, 'basis');
  assert.deepEqual(sent.get(a.client_request_id), [{ type: 'answer', selection: 'all_records' }]);
  assert.deepEqual(sent.get(b.client_request_id), [{ type: 'steer', focus: 'basis' }]);
  d.cancel('b', other);
  await flush();
  assert.equal(d.get('b', other).status, 'cancelled');
  assert.equal(d.get('a', first).status, 'running');
  assert.equal(sent.has('next-key'), false);
  assert.equal(d.submit('c', packet()).status, 'accepted');
  finishes.get(a.client_request_id)!(pass);
  await flush();
  assert.equal(d.get('a', child.job_id!).status, 'running');
  await d.stop();
  assert.equal(d.get('a', child.job_id!).status, 'failed');
  l.close();
});

test('clock jump after suspension expires a disconnected question and drains unrelated work', async () => {
  const l = new Ledger(':memory:', { workers: 1, queue: 4 });
  const d = new Dispatch(l, async (o, signal, record) => {
    if (o.mode === 'inline') return pass;
    record('question');
    return new Promise((resolve) => signal.addEventListener('abort', () => resolve({ clean: true })));
  });
  const hold = d.submit('a', { ...packet(), mode: 'review' }).job_id!;
  const next = d.submit('b', packet('normal')).job_id!;
  await flush();
  assert.equal(d.get('a', hold).status, 'waiting');
  d.tick(Date.now() + 100000);
  await flush();
  await flush();
  assert.equal(d.get('a', hold).reason, 'deadline');
  assert.equal(d.get('b', next).status, 'completed');
  await d.stop();
  l.close();
});

test('pressure prevents new starts without revoking running work', () => {
  const l = new Ledger(':memory:', { workers: 3, queue: 4 });
  const memory = { current_bytes: 50, soft_bytes: 100, pressure_level: 'ok' };
  assert.equal(ceiling(3, 1, memory), 3);
  assert.equal(ceiling(3, 0), 1);
  assert.equal(ceiling(3, 1, { ...memory, current_bytes: 95 }), 1);
  const running = l.submit('a', packet()).view.job_id!;
  l.start(running);
  l.throttle(ceiling(3, 2, memory));
  const next = l.submit('b', packet('normal')).view.job_id!;
  assert.equal(l.read('a', running).status, 'running');
  assert.equal(l.claim(), undefined);
  l.throttle(3);
  assert.equal(l.claim()?.id, next);
  l.close();
});
test('only balanced, distinct local inference receipts qualify', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'receipts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'requests');
  const id = randomUUID();
  for (const data of [
    'start\n',
    'start\nmissing\n',
    'start\n' + id + '\nstart\n' + id + '\n',
    'start\n' + id + '\nstart\n',
  ]) {
    writeFileSync(file, data);
    assert.equal(receipts(dir), undefined);
  }
  writeFileSync(file, 'start\n' + id + '\n');
  assert.deepEqual(receipts(dir), [id]);
});

test('expired queued jobs never launch after a long suspension', async () => {
  const l = new Ledger(':memory:', { workers: 1, queue: 4 });
  let runs = 0;
  const d = new Dispatch(l, async () => {
    runs++;
    return pass;
  });
  l.throttle(0);
  const input = packet('urgent');
  const waiting = d.submit('x', input);
  l.throttle(1);
  d.tick(Date.now() + 601000);
  await flush();
  assert.equal(d.get('x', waiting.job_id!).reason, 'queue_expired');
  assert.equal(d.submit('x', input).status, 'cancelled');
  assert.equal(runs, 0);
  await d.stop();
  l.close();
});
test('a lost receipt holds only its own capacity, even after restart', async () => {
  const l = new Ledger(':memory:', { workers: 2, queue: 4 });
  const review = l.submit('a', { ...packet(), mode: 'review' }).view.job_id!;
  l.start(review);
  l.ask(review);
  l.choose('a', review, 'selection', 'all_records');
  l.finish(review, pass);
  const marker = l.follow('a', review, 'lost-marker', 'simulate_lost_receipt').view.job_id!;
  l.start(marker);
  const checks = await exitedLaunch(l, marker);
  l.beginEffect(marker);
  l.resolveEffect(marker);
  l.finish(marker, { clean: true });
  l.recover();
  assert.equal(l.read('a', marker).effect, 'unknown');
  assert.ok(l.submit('b', packet()).created);
  assert.equal(l.submit('c', packet()).view.status, 'busy');
  assert.ok(await l.reconcile(marker, checks));
  assert.equal(l.read('a', marker).effect, 'applied');
  assert.ok(l.submit('c', packet()).created);
  l.close();
});
