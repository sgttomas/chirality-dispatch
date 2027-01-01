// Isolated, synthetic, local capacity run. Use on a quiescent Pro only.
import { strict as assert } from 'node:assert';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { config, database, localModel, stateDir } from '../src/config.ts';
import { inspect } from '../src/activity.ts';
import { capacity } from '../src/capacity/index.ts';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { idle, piExecutor } from '../src/worker.ts';
import { systemPressure, watchCapacity } from '../src/pressure.ts';

process.umask(0o077);
const local = localModel(config().model);
assert.equal(local.model, 'Qwen4-35B-A3B-oQ8e-mtp');
const workers = Number(process.argv[3]);
const cold = process.argv[4] === 'cold';
const count = cold ? 1 : Number(process.argv[4] ?? 24);
assert.ok(Number.isInteger(count) && count >= 1 && count <= 48);
const limit = capacity.parse({ workers, queue: 64 });
const prod = new DatabaseSync(database, { readOnly: true });
const live = () => prod.prepare("SELECT id FROM jobs WHERE held=1 OR status='queued'").get();
const status = async () => {
  const r = await fetch(new URL('/api/status', local.baseUrl), {
    headers: { authorization: 'Bearer ' + local.apiKey },
    redirect: 'error',
    signal: AbortSignal.timeout(3000),
  });
  assert.ok(r.ok);
  return (await r.json()) as {
    model_memory_used: number;
    loaded_models: string[];
    total_requests: number;
    active_requests: number;
  };
};
assert.ok(!live() && (await idle(local)) && (await systemPressure()) === 1, 'Host busy');
const start = await status();
assert.equal(start.loaded_models.includes(local.model), !cold, 'Check cold/warm state');
const dir = mkdtempSync(join(stateDir, 'bench-'));
const path = join(dir, 'measure.sqlite');
const ledger = new Ledger(path, limit);
const dispatch = new Dispatch(ledger, piExecutor(local, dir));
const db = new DatabaseSync(path, { readOnly: true });
const unwatch = watchCapacity(dispatch, ledger, local, workers);
const summary = (values: number[]) => {
  const s = values.slice().sort((a, b) => a - b);
  const q = (f: number) => s[Math.ceil(s.length * f) - 1];
  return { p50: q(0.5), p95: q(0.95), max: q(1) };
};
try {
  if (!cold) {
    const a = await inspect(local);
    assert.ok(a?.memory?.pressure_level === 'ok' && a.memory.current_bytes < 0.9 * a.memory.soft_bytes);
    await delay(200);
  }
  const inputs = Array.from({ length: count }, (_, i) => ({
    scope: JSON.stringify(['proof', 'p' + (i % 4)]),
    mode: i % 2 ? ('lookup' as const) : ('inline' as const),
  }));
  const t0 = Date.now();
  const jobs = inputs.map(({ scope, mode }) =>
    dispatch.submit(scope, {
      client_request_id: randomUUID(),
      mode,
      packet: 'demo-01',
      priority: 'normal',
    }),
  );
  assert.ok(jobs.every((v) => v.job_id));
  let peakFootprint = 0,
    peak = 0,
    maxHeld = 0,
    maxActive = 0,
    osLevel = 1,
    pressure = 0,
    samples = 0;
  const snapshot = db.prepare(
    'SELECT SUM(held) AS held,COUNT(ended) AS ends FROM tickets JOIN jobs ON job=id',
  );
  while (true) {
    const { held, ends } = snapshot.get()!;
    maxHeld = Math.max(maxHeld, Number(held));
    if (ends === count) break;
    const s = await status();
    samples++;
    peak = Math.max(peak, s.model_memory_used);
    maxActive = Math.max(maxActive, s.active_requests);
    if (samples % 4 === 1) {
      osLevel = Math.max(osLevel, await systemPressure());
      const m = (await inspect(local))?.memory;
      if (m?.soft_bytes) {
        pressure = Math.max(pressure, m.current_bytes / m.soft_bytes);
        peakFootprint = Math.max(peakFootprint, m.current_bytes);
      }
      assert.ok(!live() && osLevel === 1 && pressure < 0.9, 'Stop load on pressure or live traffic');
    }
    assert.ok(Date.now() - t0 < 200_000, 'time limit');
    await delay(100);
  }
  const after = await status();
  const rows = db
    .prepare('SELECT status,submitted,admitted,ended FROM tickets JOIN jobs ON job=id')
    .all() as { status: string; submitted: number; admitted: number; ended: number }[];
  const verified = rows.filter((row) => row.status === 'completed').length;
  const ms = Math.max(...rows.map((r) => r.ended)) - t0;
  const result = {
    cold,
    workers,
    count,
    verified,
    ms,
    verifiedPerMinute: +((60000 * verified) / ms).toFixed(2),
    requests: after.total_requests - start.total_requests,
    maxHeld,
    maxActive,
    peakMiB: Math.round(peak / 1048576),
    footprintMiB: Math.round(peakFootprint / 1048576),
    peakSoftPercent: Math.round(100 * pressure),
    osLevel,
    samples,
    queueMs: summary(rows.map((r) => r.admitted - r.submitted)),
    serviceMs: summary(rows.map((r) => r.ended - r.admitted)),
    endToEndMs: summary(rows.map((r) => r.ended - r.submitted)),
    releases: db
      .prepare(
        "SELECT json_extract(detail,'$.proof') AS proof, count(*) AS count FROM events WHERE kind='cleanup' GROUP BY proof",
      )
      .all(),
  };
  writeFileSync(join(dir, 'summary.json'), JSON.stringify(result));
  console.log(JSON.stringify(result));
  assert.equal(verified, count);
  assert.ok(maxHeld <= workers);
} finally {
  unwatch();
  await dispatch.stop();
  prod.close();
  db.close();
  ledger.close();
}
