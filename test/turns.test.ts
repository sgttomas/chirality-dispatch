import { exitedLaunch } from './release-fixture.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Ledger } from '../src/ledger.ts';
import type { FollowAction } from '../src/review.ts';

const input = { packet: 'demo-01', mode: 'review', client_request_id: 'review01' } as const;
export const answer = '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}';
function queue(l: Ledger, id: string, action: FollowAction = 'recheck') {
  return l.follow('a', id, 'follow01', action);
}
function setup() {
  const l = new Ledger(':memory:');
  const id = l.submit('a', input).view.job_id!;
  l.start(id);
  l.ask(id);
  return { l, id };
}
test('clarification, steering and successor are single-use and scoped; handoff owns the slot', () => {
  const { l, id } = setup();
  try {
    assert.equal(l.read('a', id).status, 'waiting');
    assert.equal(l.choose('b', id, 'selection', 'all_records').view.status, 'not_found');
    assert.equal(l.follow('b', id, 'otherkey', 'recheck').view.status, 'not_found');
    assert.equal(l.choose('a', id, 'focus', 'basis').changed, true);
    assert.equal(l.choose('a', id, 'focus', 'basis').changed, false);
    assert.equal(l.choose('a', id, 'focus', 'revisions').view.status, 'conflict');
    l.steering(id, 'queued');
    assert.equal(l.choose('a', id, 'selection', 'exclude_r4').changed, true);
    assert.equal(l.choose('a', id, 'selection', 'all_records').view.status, 'conflict');
    l.steering(id, 'delivered');
    const follow = queue(l, id);
    assert.equal(follow.view.status, 'queued');
    assert.equal(queue(l, id).view.job_id, follow.view.job_id);
    assert.equal(queue(l, id, 'simulate_apply').view.status, 'conflict');
    assert.equal(l.follow('a', id, 'otherkey', 'recheck').view.status, 'conflict');
    const next = l.finish(id, {
      clean: true,
      answer: '{"missing_basis":["R2"],"revision_conflicts":[]}',
    });
    assert.equal(next, follow.view.job_id);
    assert.equal(l.read('a', id).status, 'completed');
    assert.equal(l.read('a', next!).status, 'accepted');
    assert.equal(l.submit('b', input).view.status, 'busy');
    assert.equal(l.turn(next!)!.selection, 'exclude_r4');
    assert.equal(l.turn(next!)!.root, id);
    assert.equal(l.turn(next!)!.focus, undefined);
  } finally {
    l.close();
  }
});
test('cancel before clarification drops queued work and rejects late controls', () => {
  const { l, id } = setup();
  const child = queue(l, id, 'simulate_apply').view.job_id!;
  l.cancel('a', id);
  assert.equal(l.choose('a', id, 'selection', 'all_records').view.status, 'too_late');
  l.finish(id, { clean: true, answer });
  assert.equal(l.read('a', id).status, 'cancelled');
  assert.equal(l.read('a', child).status, 'cancelled');
  assert.equal(l.read('a', child).effect, 'not_started');
  assert.equal(l.beginEffect(child), false);
  l.close();
});
test('a steer acknowledgement alone is insufficient for verification', () => {
  const { l, id } = setup();
  l.choose('a', id, 'focus', 'basis');
  l.steering(id, 'queued');
  l.choose('a', id, 'selection', 'all_records');
  l.finish(id, { clean: true, answer: '{"missing_basis":["R2"],"revision_conflicts":[]}' });
  assert.equal(l.read('a', id).status, 'verification_failed');
  l.close();
});
for (const action of ['simulate_apply', 'simulate_failure', 'simulate_lost_receipt'] as const)
  test('stop after admission preserves independent outcome ' + action, async () => {
    const { l, id } = setup();
    l.choose('a', id, 'selection', 'all_records');
    l.finish(id, { clean: true, answer });
    const child = queue(l, id, action).view.job_id!;
    assert.ok(l.start(child));
    const checks = await exitedLaunch(l, child);
    assert.ok(l.beginEffect(child));
    assert.equal(l.beginEffect(child), false);
    l.cancel('a', child);
    l.resolveEffect(child);
    l.finish(child, { clean: true });
    const lost = action === 'simulate_lost_receipt';
    assert.equal(
      l.read('a', child).effect,
      lost ? 'unknown' : action === 'simulate_failure' ? 'failed' : 'applied',
    );
    assert.equal(l.read('a', child).status, 'cancelled');
    if (lost) {
      assert.equal(l.submit('x', input).view.status, 'busy');
      assert.ok(await l.reconcile(child, checks));
      assert.equal(l.read('a', child).effect, 'applied');
      assert.equal(await l.reconcile(child, checks), false);
    }
    assert.ok(l.submit('x', input).created);
    l.close();
  });

test('a queued cancellation leaves the review intact and repeating it cannot start new work', () => {
  const { l, id } = setup();
  const child = queue(l, id).view.job_id!;
  assert.equal(l.cancel('a', child).status, 'cancelled');
  assert.equal(l.read('a', id).next_job_id, undefined);
  assert.equal(queue(l, id).view.status, 'cancelled');
  assert.equal(l.choose('a', id, 'selection', 'all_records').changed, true);
  assert.equal(l.choose('a', id, 'focus', 'basis').view.status, 'too_late');
  assert.equal(l.finish(id, { clean: true, answer }), undefined);
  assert.equal(l.read('a', id).status, 'completed');
  l.close();
});
test('a crash during a question leaves no automatic follow-up to execute', async () => {
  const { l, id } = setup();
  const checks = await exitedLaunch(l, id);
  const child = queue(l, id).view.job_id!;
  l.recover();
  l.recover();
  assert.equal(l.read('a', id).status, 'unknown');
  assert.equal(l.read('a', child).status, 'cancelled');
  assert.equal(l.choose('a', id, 'selection', 'all_records').view.status, 'too_late');
  assert.equal(l.submit('b', input).view.status, 'busy');
  assert.ok(await l.reconcile(id, checks));
  assert.ok(l.submit('b', input).created);
  l.close();
});
test('a missing marker after an interrupted mock operation is resolved locally and never replayed', async () => {
  const { l, id } = setup();
  l.choose('a', id, 'selection', 'all_records');
  l.finish(id, { clean: true, answer });
  const job = queue(l, id, 'simulate_apply').view.job_id!;
  l.start(job);
  const checks = await exitedLaunch(l, job);
  l.beginEffect(job);
  l.recover();
  assert.equal(l.read('a', job).effect, 'unknown');
  assert.ok(await l.reconcile(job, checks));
  assert.equal(l.read('a', job).effect, 'failed');
  assert.equal(l.resolveEffect(job), 'failed');
  assert.equal(queue(l, id, 'simulate_apply').view.job_id, job);
  l.close();
});
test('revisions-only outcome never claims an unchecked basis result', () => {
  const { l, id } = setup();
  l.choose('a', id, 'focus', 'revisions');
  l.steering(id, 'delivered');
  l.choose('a', id, 'selection', 'all_records');
  l.finish(id, { clean: true, answer: '{"missing_basis":[],"revision_conflicts":["R3","R4"]}' });
  assert.deepEqual(l.read('a', id).findings, { revision_conflicts: 2 });
  l.close();
});
