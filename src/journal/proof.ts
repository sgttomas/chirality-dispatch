import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { action, focus, selection } from '../review.ts';

export const proofMode = z.enum(['inline', 'lookup', 'review']);
export const proofLaunch = z.looseObject({
  pid: z.int().min(2).max(0x7fffffff),
  mode: proofMode,
  pi: z.string().regex(/\S/),
  model: z.string().regex(/\S/),
});
const followUp = z.strictObject({ parent: z.uuid(), action });
export function savedFollowUp(raw: unknown) {
  try {
    return followUp.safeParse(JSON.parse(String(raw))).data;
  } catch {
    return undefined;
  }
}

const savedTurn = z.object({
  root: z.uuid(),
  parent: z.uuid().optional(),
  next: z.uuid().optional(),
  action: z.union([z.literal('review'), action]),
  focus: focus.optional(),
  selection: selection.optional(),
  steering: z.enum(['requested', 'queued', 'delivered']).optional(),
  effect: z.enum(['not_started', 'in_flight', 'applied', 'failed', 'unknown']).optional(),
});

function parse(value: unknown) {
  try {
    return savedTurn.safeParse(JSON.parse(String(value))).data;
  } catch {
    return undefined;
  }
}

// A proof child must trace back to its own scoped review. Do not let a
// plausible answer or marker validate a turn borrowed from another chain.
export function recordedTurn(
  db: DatabaseSync,
  scope: string,
  id: string,
  raw: unknown,
  dropped?: z.infer<typeof followUp>,
) {
  const original = parse(raw);
  if (!original) return;
  let turn = original;
  const visited = new Set<string>();
  while (!visited.has(id)) {
    visited.add(id);
    if (turn.action.startsWith('simulate_') !== !!turn.effect) return;
    if (turn.action === 'review') return !turn.parent && turn.root === id ? original : undefined;
    if (!turn.parent || turn.root === id) return;
    const row = db
      .prepare(
        `SELECT t.data FROM turns t JOIN jobs j ON j.id=t.job
      WHERE j.scope=? AND j.id=?`,
      )
      .get(scope, turn.parent);
    const parent = parse(row?.data);
    if (!parent || parent.root !== turn.root) return;
    // dropQueued clears exactly this edge. Only the local reader can supply
    // the cancelled queue record, and it cannot excuse a broken ancestor.
    const detached =
      turn === original &&
      dropped?.parent === turn.parent &&
      dropped.action === turn.action &&
      !turn.next &&
      (!turn.effect || turn.effect === 'not_started');
    if (parent.next !== id && !detached) return;
    id = turn.parent;
    turn = parent;
  }
}

// Admission and the writer's transaction are distinct. A lost receipt
// commits both the marker and an "unknown" result. An interruption between
// admission and that transaction leaves neither.
export function simulationMatches(
  db: DatabaseSync,
  job: string,
  turn: ReturnType<typeof recordedTurn>,
  marker: boolean | undefined,
  held: boolean,
) {
  const events = db
    .prepare(
      `SELECT seq,kind,detail FROM events WHERE job=?
    AND kind IN ('effect_admitted','effect_result','effect_reconciled') ORDER BY seq LIMIT 4`,
    )
    .all(job);
  if (!turn?.effect) return !marker && !events.length;
  if (marker === undefined) return false;
  const original = db
    .prepare(
      `SELECT seq,detail FROM events WHERE job=?
    AND kind IN ('accepted','queued') ORDER BY seq LIMIT 1`,
    )
    .get(job);
  if (!original) return false;
  const request = savedFollowUp(original.detail);
  if (request?.action !== turn.action || request.parent !== turn.parent) return false;
  if (turn.effect === 'not_started') return !marker && !events.length;
  const admission = events.shift();
  if (
    admission?.kind !== 'effect_admitted' ||
    admission.detail !== null ||
    Number(admission.seq) <= Number(original.seq)
  )
    return false;

  const writer = events[0]?.kind === 'effect_result' ? events.shift() : undefined;
  if (writer) {
    const expected =
      turn.action === 'simulate_apply'
        ? 'applied'
        : turn.action === 'simulate_failure'
          ? 'failed'
          : 'unknown';
    if (writer.detail !== JSON.stringify(expected) || marker !== (expected !== 'failed')) return false;
    if (expected !== 'unknown') return !events.length && turn.effect === expected;
  } else if (marker) return false;

  if (turn.effect === 'in_flight') return held && !writer && !events.length;
  if (turn.effect === 'unknown') return held && !events.length;
  const decision = marker ? 'applied' : 'failed';
  return (
    !held &&
    turn.effect === decision &&
    events.length === 1 &&
    events[0]?.kind === 'effect_reconciled' &&
    events[0].detail === JSON.stringify(decision)
  );
}
