import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { action, focus, selection } from '../review.ts';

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
export function recordedTurn(db: DatabaseSync, scope: string, id: string, raw: unknown) {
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
    if (!parent || parent.next !== id || parent.root !== turn.root) return;
    id = turn.parent;
    turn = parent;
  }
}
