import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { decide, select, type Snapshot, type Ticket } from '../src/capacity/index.ts';

const request = { project: 'a', model: 'one', queue: true };
const empty: Snapshot = { workers: 2, queue: 4, ceiling: 2, serial: 0, active: [], waiting: [] };

function ticket(id: string, project: string, fields: Partial<Ticket> = {}): Ticket {
  return {
    id,
    project,
    scope: JSON.stringify([id, project]),
    model: 'one',
    priority: 'normal',
    age_at: 0,
    last: 0,
    dependent: false,
    ready: true,
    ...fields,
  };
}

test('admission and promotion respect held models, both active bounds and queue consent', () => {
  const cases: [Snapshot['active'], number, string[]][] = [
    [[], 2, ['one', 'two']],
    [[], 0, []],
    [['one'], 2, ['one']],
    [['two'], 2, ['two']],
    [['one'], 1, []],
    [['one'], 0, []],
    [[null], 2, []],
    [['one', 'one'], 3, []],
  ];
  for (const [active, ceiling, allowed] of cases) {
    for (const model of ['one', 'two']) {
      const canRun = allowed.includes(model);
      const job = ticket('waiting', 'b', { model });
      for (const queue of [0, 1]) {
        const snapshot = { ...empty, active: Object.freeze(active), ceiling, queue };
        assert.equal(
          decide(snapshot, { ...request, model, queue: false }),
          canRun ? 'accepted' : 'busy',
        );
        assert.equal(
          decide(snapshot, { ...request, model }),
          canRun ? 'accepted' : queue ? 'queued' : 'busy',
        );
        const backlog = { ...snapshot, waiting: Object.freeze([job]) };
        assert.equal(select(backlog), canRun ? job : undefined);
        assert.equal(decide(backlog, { ...request, model }), 'busy');
      }
    }
  }
});

test('every held slot must establish compatibility before another start', () => {
  const candidate = ticket('waiting', 'a');
  for (const peer of ['one', 'two', null]) {
    const snapshot = { ...empty, workers: 3, ceiling: 3, active: ['one', peer] };
    assert.equal(decide(snapshot, request), peer === 'one' ? 'accepted' : 'queued');
    assert.equal(select({ ...snapshot, waiting: [candidate] }), peer === 'one' ? candidate : undefined);
  }
});

test('ordinary, project and combined waiting limits include ready dependencies only in the total', () => {
  const a = ticket('first', 'a');
  const b = ticket('second', 'b');
  const child = ticket('successor', 'a', { dependent: true, ready: false });
  const ready = ticket('verified', 'a', { dependent: true });
  const cases: [number, Ticket[], boolean, boolean][] = [
    [0, [], false, true],
    [0, [ready], false, true],
    [0, [child, ready], false, false],
    [1, [], true, true],
    [1, [b], false, true],
    [2, [a], false, true],
    [2, [b], true, true],
    [3, [a], true, true],
    [3, [a, ticket('other client', 'a')], false, true],
    [3, [a, b, ticket('third', 'c')], false, true],
    [3, [a, b, ready, child], true, true],
    [3, [a, b, ready, child, ticket('third', 'c')], false, false],
  ];
  for (const [queue, waiting, ordinary, dependent] of cases) {
    const snapshot = { ...empty, queue, waiting, active: ['one', 'one'] };
    assert.equal(decide(snapshot, request), ordinary ? 'queued' : 'busy');
    assert.equal(decide(snapshot, { ...request, queue: false }), 'busy');
    const follow = { ...request, queue: false, dependent: true };
    assert.equal(decide(snapshot, follow), dependent ? 'queued' : 'busy');
  }
  assert.equal(decide({ ...empty, queue: 0 }, { ...request, dependent: true }), 'queued');
});

test('a project with sustained urgent demand alternates with another eligible project', () => {
  const blocked = ticket('child', 'c', { dependent: true, ready: false });
  const otherModel = ticket('other', 'd', { model: 'two' });
  const busy = (n: number) => ticket(`a${n}`, 'a', { priority: 'urgent', last: n, age_at: n });
  const quiet = (n: number) => ticket(`b${n}`, 'b', { priority: 'background', last: n, age_at: n });
  let waiting = [blocked, otherModel, busy(0), quiet(0)];
  const active = ['one'];
  const starts: string[] = [];
  for (let serial = 0; serial < 12; serial++) {
    const snapshot = { ...empty, active, waiting, serial };
    const next = select(snapshot);
    assert.ok(next);
    starts.push(next.id);
    assert.equal(decide(snapshot, { ...request, queue: false }), 'busy');
    assert.equal(select({ ...snapshot, active: [...active, next.model] }), undefined);
    waiting = waiting.filter((item) => item !== next);
    waiting.push(next.project === 'a' ? busy(serial + 1) : quiet(serial + 1));
  }
  assert.deepEqual(starts, ['a0', 'b0', 'a1', 'b2', 'a3', 'b4', 'a5', 'b6', 'a7', 'b8', 'a9', 'b10']);
  assert.equal(select({ ...empty, waiting, serial: 12 }), otherModel);
  const delayed = { ...empty, active, waiting: [blocked, otherModel] };
  assert.equal(select(delayed), undefined);
  assert.equal(decide(delayed, request), 'accepted');
  assert.equal(select({ ...delayed, waiting: [{ ...blocked, ready: true }, otherModel] })?.id, 'child');
});

test('independent compatible starts fill separate slots without displacing earlier claims', () => {
  const a = ticket('first', 'a');
  const b = ticket('second', 'b');
  const c = ticket('third', 'c');
  assert.equal(select({ ...empty, waiting: [a, b, c] }), a);
  const second = { ...empty, active: [a.model], waiting: [b, c], serial: 1 };
  assert.equal(select(second), b);
  assert.equal(select({ ...second, active: [a.model, b.model], waiting: [c], serial: 2 }), undefined);
});

test('proof priority ages once every three starts and ties keep insertion order', () => {
  const old = ticket('old', 'a', { priority: 'background' });
  for (const [priority, threshold] of [
    ['normal', 3],
    ['urgent', 6],
  ] as const) {
    const newer = ticket('newer', 'a', { priority, age_at: threshold - 1 });
    const waiting = [old, newer];
    assert.equal(select({ ...empty, waiting, serial: threshold - 1 }), newer);
    assert.equal(select({ ...empty, waiting, serial: threshold }), old);
  }
});
