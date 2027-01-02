import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setImmediate as flush } from 'node:timers/promises';
import type { ProjectPolicy } from '../src/brief/index.ts';
import { Dispatch } from '../src/dispatch.ts';
import { EvidenceReader } from '../src/journal/evidence.ts';
import { Ledger } from '../src/ledger.ts';
import type { EffectCall, ExecuteTask, Outcome } from '../src/worker.ts';
import { exitedLaunch } from './release-fixture.ts';

const original = { model: 'synthetic', effort: 'low' } as const;
const changed = { model: 'other', effort: 'high' } as const;
const success = { clean: true, answer: 'Synthetic result', stop: 'stop' };

test('operator turnover preserves the queue and uncertain claims above a reduced limit', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'dispatch-turnover-'));
  const path = join(root, 'dispatch.sqlite');
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const policy: ProjectPolicy = {
    workspace: root,
    tools: ['ask'],
    duties: 'Compare.',
    rules: 'Synthetic only.',
    defaults: original,
    permitted: [original, changed],
    supported: [original, changed],
  };

  // Count every launch and synthetic mutation independently of journal recovery.
  const scopeOf = (project: string) => JSON.stringify(['caller', project]);
  const exits = new Map<string, ReturnType<typeof exitedLaunch>>();
  const launches: {
    binding: Parameters<ExecuteTask>[0];
    signal: AbortSignal;
    finish: (o: Outcome) => void;
  }[] = [];
  const writes: EffectCall[] = [];
  const execute: ExecuteTask = async (binding, signal, record, effects) => {
    const { job, thread, turn, launch, brief } = binding;
    const identity = { job, thread, turn, launch };
    const done = Promise.withResolvers<Outcome>();
    launches.push({ binding, signal, finish: done.resolve });
    let sequence = 0;
    const emit = (origin: string, kind: string, data: unknown) =>
      record('event', { ...identity, sequence: ++sequence, origin, kind, data });
    const project = brief.input.brief;
    // The helper supplies real process-exit checks for the two prospective holds.
    if (project === 'writer' || project === 'peer')
      exits.set(job, exitedLaunch(ledger, job, scopeOf(project)));
    if (project === 'question')
      emit('pi', 'question', { question_id: randomUUID(), text: 'Which revision?' });
    if (project === 'writer') {
      for (const operation of ['confirmed', 'missing']) {
        const tool = { name: 'mutate', operation };
        emit('pi', 'tool_call', { ...tool, args: {} });
        emit('tool', 'operation', { ...tool, effect: 'grant_requested' });
        const call = { ...identity, ...tool };
        if (effects!.grant(call)) {
          writes.push(call);
          if (operation === 'confirmed') effects!.receipt(call, 'applied');
        }
      }
    }
    return done.promise;
  };
  function open(workers: number, queue: number) {
    const ledger = new Ledger(path, { workers, queue });
    const dispatch = new Dispatch(ledger, async () => assert.fail(), 300000, 1500, {
      policy: () => policy,
      execute,
    });
    return { ledger, dispatch, reader: new EvidenceReader(path) };
  }
  let { ledger, dispatch, reader } = open(3, 16);
  t.after(async () => {
    const stopping = dispatch.stop();
    for (const run of launches) run.finish({ clean: false });
    await stopping;
    reader.close();
    ledger.close();
    rmSync(root, { recursive: true, force: true });
  });

  // Reuse one request key across projects. All four omit model and effort.
  const key = randomUUID();
  const submit = (project: string) => {
    const scope = scopeOf(project);
    const input = { brief: project, queue: true };
    const receipt = dispatch.submitTask(scope, key, input);
    assert.ok(receipt.job_id);
    return { scope, input, receipt, id: receipt.job_id };
  };
  const ask = submit('question');
  const peer = submit('peer');
  const writer = submit('writer');
  const later = submit('later');
  const jobs = [ask, peer, writer, later];
  const admitted = [ask.id, peer.id, writer.id];
  const starts = () => launches.map(({ binding }) => binding.job);
  const inventory = () => jobs.map(({ id }) => reader.read(id));
  function checkInventory(statuses: string[], held: string[]) {
    const reports = inventory().map(({ report }) => report);
    const current = reports.map((r) => r.status);
    const reserved = reports.filter((r) => r.held).map((r) => r.id);
    assert.deepEqual(current, statuses);
    assert.deepEqual(reserved, held);
  }
  await flush();
  assert.deepEqual(starts(), admitted);
  const writerExit = await exits.get(writer.id)!;
  const peerExit = await exits.get(peer.id)!;
  launches[2]!.finish({ clean: true });
  await flush();
  const before = inventory();
  const frozen = ledger.taskBinding(later.scope, later.id);
  assert.equal(before[3]!.report.claim?.admitted, null);
  checkInventory(['waiting', 'running', 'unknown', 'queued'], admitted);
  assert.deepEqual(reader.admissions(), admitted);
  assert.deepEqual(ledger.readTask(writer.scope, writer.id).effects, [
    { ...writes[0], status: 'applied' },
    { ...writes[1], status: 'unknown' },
  ]);

  // Wake at the question deadline, still inside the execution and queue limits.
  now += 90000;
  assert.equal(ledger.readTask(ask.scope, ask.id).question!.expires_at, now);
  dispatch.tick();
  assert.equal(launches[0]!.signal.aborted, true);
  assert.equal(launches[1]!.signal.aborted, false);
  checkInventory(['draining', 'running', 'unknown', 'queued'], admitted);
  const stopping = dispatch.stop();
  assert.equal(launches[1]!.signal.aborted, true);
  launches[0]!.finish(success);
  launches[1]!.finish({ clean: false });
  await stopping;
  assert.equal(ledger.readTask(ask.scope, ask.id).reason, 'question_expired');
  checkInventory(['failed', 'unknown', 'unknown', 'queued'], [peer.id, writer.id]);
  const stopped = inventory();
  reader.close();
  ledger.close();

  ({ ledger, dispatch, reader } = open(1, 0));
  const scopes = new Set(jobs.map(({ scope }) => scope));
  dispatch.recover(scopes, scopes);
  dispatch.tick();
  await flush();
  assert.deepEqual(inventory(), stopped);
  policy.defaults = changed;
  for (const [i, { scope, input, receipt, id }] of jobs.entries()) {
    const { binding, report } = before[i]!;
    assert.equal(binding?.scope, scope);
    const reopened = reader.read(report.evidence);
    assert.deepEqual(reopened.binding, binding);
    assert.equal(reopened.report.id, id);
    assert.equal(ledger.readTask('unrelated', id).status, 'not_found');
    const retry = dispatch.submitTask(scope, key, input);
    assert.equal(retry.job_id, id);
    assert.equal(retry.thread_id, receipt.thread_id);
    assert.equal(retry.model, original.model);
    assert.equal(retry.effort, original.effort);
  }
  const blocked = async () => {
    dispatch.tick();
    await flush();
    const fresh = { ...later.input, ...original };
    assert.equal(dispatch.submitTask(later.scope, 'new', fresh).status, 'busy');
    assert.deepEqual(reader.admissions(), admitted);
    assert.deepEqual(starts(), admitted);
    assert.deepEqual(reader.read(later.id), before[3]);
  };
  await blocked();
  assert.equal(await ledger.reconcile(writer.id, writerExit), false);
  assert.ok(await ledger.reconcile(peer.id, peerExit));
  assert.equal(reader.snapshot().held, 1);
  await blocked();

  // The writer's own second record settles only that operation. Exit and idle are separate.
  assert.ok(
    ledger.resolveOperation(writer.id, {
      ...writes[1],
      outcome: 'applied',
      evidence: 'Synthetic writer record 2',
    }),
  );
  let idle = false;
  const checks = { exited: writerExit.exited, idle: async () => idle };
  assert.equal(await ledger.reconcile(writer.id, checks), false);
  idle = true;
  assert.equal(await ledger.reconcile(writer.id, { ...checks, exited: () => false }), false);
  await blocked();
  assert.ok(await ledger.reconcile(writer.id, checks));
  assert.equal(await ledger.reconcile(writer.id, checks), false);
  dispatch.tick();
  await flush();
  assert.deepEqual(starts(), [...admitted, later.id]);
  assert.deepEqual(launches[3]!.binding, frozen);
  assert.equal(dispatch.submitTask(peer.scope, 'new', { ...peer.input, ...original }).status, 'busy');
  launches[3]!.finish(success);
  await flush();
  checkInventory(['failed', 'unknown', 'unknown', 'completed'], []);
  assert.deepEqual(
    ledger.readTask(writer.scope, writer.id).effects,
    writes.map((call) => ({ ...call, status: 'applied' })),
  );
  assert.deepEqual(
    writes.map((call) => call.operation),
    ['confirmed', 'missing'],
  );
  assert.deepEqual(
    reader
      .read(writer.id)
      .report.events.filter((e) => e.kind.startsWith('operation_'))
      .map((e) => e.kind),
    ['operation_granted', 'operation_receipt', 'operation_granted', 'operation_reconciled'],
  );
  assert.deepEqual(reader.admissions(), [...admitted, later.id]);
  assert.deepEqual(starts(), [...admitted, later.id]);
  assert.equal(reader.timings().length, jobs.length);
});
