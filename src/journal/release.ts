import type { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { recordedTurn } from './proof.ts';
import { effectCall, effectSummary, type EffectCall, type Receipt } from './effects.ts';

// The journal knows which launch to check. Only the local operator supplies
// process observations and a fresh server-wide idle probe.
export type ReleaseChecks = {
  exited: (pid: number) => boolean;
  idle: () => Promise<boolean>;
};

const receipt = effectCall.extend({ outcome: z.enum(['applied', 'failed']) });
export const resolution = receipt.extend({ evidence: z.string().regex(/\S/) });

function parse(text: unknown) {
  try {
    return JSON.parse(String(text)) as unknown;
  } catch {
    return undefined;
  }
}

// Compare both populations. Missing rows, an orphan receipt or a summary
// claiming a result without its matching receipt cannot prove resolution.
export function consistentEffects(db: DatabaseSync, job: string) {
  const binding = db
    .prepare('SELECT thread,turn,launch FROM task_jobs WHERE job=? AND version=1')
    .get(job);
  const grants = new Map<string, { call: EffectCall; outcome?: Receipt }>();
  const records = db.prepare(`SELECT kind,detail FROM events WHERE job=? AND
    kind IN ('operation_granted','operation_receipt','operation_reconciled') ORDER BY seq`);
  for (const { kind, detail } of records.iterate(job)) {
    const data = parse(detail);
    if (kind === 'operation_granted') {
      const call = effectCall.safeParse(data).data;
      if (
        !binding ||
        !call ||
        call.job !== job ||
        call.turn !== binding.turn ||
        call.thread !== binding.thread ||
        call.launch !== binding.launch ||
        grants.has(call.operation)
      )
        return false;
      grants.set(call.operation, { call });
    } else {
      const value = (kind === 'operation_receipt' ? receipt : resolution).safeParse(data).data;
      if (!value) return false;
      const grant = grants.get(value.operation);
      const { outcome, ...call } = value;
      if ('evidence' in call) delete call.evidence;
      if (!grant || grant.outcome || !isDeepStrictEqual(grant.call, call)) return false;
      grant.outcome = outcome;
    }
  }
  const effects = effectSummary(db, job).effects ?? [];
  if (grants.size !== effects.length) return false;
  for (const { status, ...call } of effects) {
    const grant = grants.get(call.operation);
    if (
      !grant ||
      !isDeepStrictEqual(grant.call, call) ||
      (grant.outcome ? grant.outcome !== status : status !== 'unknown' && status !== 'in_flight')
    )
      return false;
    grants.delete(call.operation);
  }
  return !grants.size;
}

const proofMode = z.enum(['inline', 'lookup', 'review']);
const proofInput = z.object({ order: z.object({ mode: proofMode }) });
const launch = z.looseObject({
  pid: z.int().min(2).max(0x7fffffff),
  mode: z.union([proofMode, z.literal('task')]),
  pi: z.string().regex(/\S/),
  model: z.string().regex(/\S/),
});

export function releaseTarget(db: DatabaseSync, job: string) {
  const rows = db
    .prepare(
      `SELECT j.scope,j.status,j.evidence_id,j.input,t.version,t.thread,t.turn,t.launch,t.effort,m.model,
    e.seq,e.detail,(SELECT max(seq) FROM events WHERE job=j.id) AS through,
    p.data AS review,(SELECT count(*) FROM events WHERE job=j.id AND kind='effect_admitted') AS simulated
    FROM jobs j JOIN events e ON e.job=j.id AND e.kind='launch'
    LEFT JOIN task_jobs t ON t.job=j.id LEFT JOIN job_models m ON m.job=j.id
    LEFT JOIN turns p ON p.job=j.id
    WHERE j.id=? AND j.held=1 AND j.status IN ('unknown','cancelled','failed')`,
    )
    .all(job);
  if (rows.length !== 1) return;
  const record = rows[0]!;
  const detail = launch.safeParse(parse(record.detail)).data;
  if (!detail) return;
  if (record.thread !== null) {
    if (
      record.version !== 1 ||
      detail.mode !== 'task' ||
      detail.job !== job ||
      detail.thread !== record.thread ||
      detail.turn !== record.turn ||
      detail.launch !== record.launch ||
      detail.effort !== record.effort ||
      detail.model !== record.model
    )
      return;
  } else if (proofInput.safeParse(parse(record.input)).data?.order.mode !== detail.mode) return;
  // A marker's absence is conclusive only for a known simulated admission.
  if (detail.mode === 'review') {
    const turn = recordedTurn(db, String(record.scope), job, record.review);
    const marker = !!db.prepare('SELECT 1 FROM mock_register WHERE job=?').get(job);
    if (
      !turn ||
      turn.effect === 'in_flight' ||
      (turn.effect !== 'unknown' && marker !== (turn.effect === 'applied')) ||
      record.simulated !== Number(!!turn.effect && turn.effect !== 'not_started')
    )
      return;
  } else if (record.review !== null || record.simulated !== 0) return;
  if (!consistentEffects(db, job)) return;
  return {
    pid: detail.pid,
    sequence: record.seq,
    detail: record.detail,
    review: record.review,
    through: record.through,
    evidence: record.evidence_id,
    status: record.status,
  };
}
