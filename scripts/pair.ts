// Run on an idle qualification host. This pair goes through the actual Pi workers.
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';
import { localModel, stateDir, config } from '../src/config.ts';
import { piExecutor, idle } from '../src/worker.ts';
import { inspect } from '../src/activity.ts';
import { verify } from '../src/register.ts';
import type { Control } from '../src/review.ts';

const local = localModel(config().model);
assert.equal(local.model, 'Qwen4-35B-A3B-oQ8e-mtp');
assert.ok(await idle(local));
const tmp = mkdtempSync(join(stateDir, 'pair-'));
const run = piExecutor(local, tmp);
const time = performance.now();
function launch(index: number) {
  const abort = new AbortController();
  const root = randomUUID();
  let send: (msg: Control) => void = () => {};
  let asked = false;
  let proof: string | undefined;
  let peers = 0;
  let aborted = false;
  let ended = 0;
  const done = run(
    { mode: 'review', packet: 'demo-01', client_request_id: root },
    AbortSignal.any([abort.signal, AbortSignal.timeout(45000)]),
    (k, v: any) => {
      if (k === 'model_turn' && v.stop === 'aborted') aborted = true;
      if (k === 'cleanup') ended = performance.now();
      if (k === 'question') asked = true;
      if (k === 'cleanup') {
        proof = v.proof;
        peers = v.peers;
      }
      console.log(Math.round(performance.now() - time), index, k, k === 'cleanup' ? v : '');
    },
    {
      turn: { root, action: 'review' },
      bind(fn) {
        send = fn;
      },
    },
  );
  return {
    abort,
    done,
    ended: () => ended,
    aborted: () => aborted,
    question: () => asked,
    answer: () => send({ type: 'answer', selection: 'all_records' }),
    proof: () => proof,
    peers: () => peers,
  };
}
const a = launch(1),
  b = launch(2);
try {
  for (let i = 0; i < 600 && !(a.question() && b.question()); i++) await delay(25);
  assert.ok(a.question() && b.question());
  // Both workers have asked. Release them together, abort just one during decode.
  a.answer();
  b.answer();
  let overlap = false;
  for (let i = 0; i < 100; i++) {
    if ((await inspect(local))?.generating === 2) {
      overlap = true;
      break;
    }
    await delay(10);
  }
  await delay(65);
  const cancel = performance.now();
  if (overlap) a.abort.abort();
  const [first, second] = await Promise.all([a.done, b.done]);
  console.log({
    overlap,
    cancelMs: Math.round(a.ended() - cancel),
    aborted: a.aborted(),
    firstClean: first.clean,
    secondClean: second.clean,
    verified: verify(second.answer ?? ''),
    peerDuringRelease: a.peers(),
  });
  assert.ok(
    overlap &&
      a.aborted() &&
      first.clean &&
      second.clean &&
      verify(second.answer ?? '') &&
      !second.failure,
  );
  assert.equal(a.proof(), 'requests');
  assert.equal(b.proof(), 'requests');
} finally {
  a.abort.abort();
  b.abort.abort();
  await Promise.allSettled([a.done, b.done]);
  rmSync(tmp, { recursive: true, force: true });
}
