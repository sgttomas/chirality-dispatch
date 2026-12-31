import { z } from 'zod';
import { records, verify } from './register.ts';
export const focus = z.enum(['basis', 'revisions']);
export const selection = z.enum(['all_records', 'exclude_r4']);
export const action = z.enum(['recheck', 'simulate_apply', 'simulate_failure', 'simulate_lost_receipt']);
export type Focus = z.infer<typeof focus>;
export type Selection = z.infer<typeof selection>;
export type FollowAction = z.infer<typeof action>;
export type Effect = 'not_started' | 'in_flight' | 'applied' | 'failed' | 'unknown';
export type Steering = 'requested' | 'queued' | 'delivered';
export type Turn = {
  root: string;
  parent?: string;
  action: 'review' | FollowAction;
  selection?: Selection;
  focus?: Focus;
  steering?: Steering;
  next?: string;
  effect?: Effect;
};
export type Control =
  | { type: 'steer'; focus: Focus }
  | { type: 'answer'; selection: Selection }
  | { type: 'receipt'; effect: Effect };
export type Interaction = { turn: Turn; bind: (send: (msg: Control) => void) => void };
export function selected(which: Selection, packet = records) {
  return which === 'exclude_r4' ? packet.filter((r) => r.id !== 'R4') : packet;
}
export const checkText =
  'Return exactly one JSON object with two arrays of id strings. missing_basis lists ids whose basis is null. revision_conflicts lists ids whose received differs from required. No markdown or explanation.';
export function task(kind: Turn['action']) {
  switch (kind) {
    case 'review':
      return (
        'Call ask_register once with {} to ask which records to inspect. Then check only the returned records. ' +
        checkText
      );
    case 'recheck':
      return (
        'Recheck BOTH categories on all records in the previous ask_register result. Ignore any earlier narrowing. ' +
        checkText
      );
    default:
      return 'This is a synthetic receipt exercise only. Call mark_reviewed once with {}. Then return exactly {"acknowledged":true}.';
  }
}
export function steeringText(which: Focus) {
  return which === 'basis'
    ? 'Change of scope. Check only missing_basis. Return revision_conflicts as an empty array.'
    : 'Change of scope. Check only revision_conflicts. Return missing_basis as an empty array.';
}
export function checkTurn(answer: string, turn?: Turn, packet = records) {
  if (!turn) return verify(answer, packet);
  if (!turn.selection || (turn.focus && turn.steering !== 'delivered')) return null;
  return verify(answer, selected(turn.selection, packet), turn.focus);
}
export function toolFor(kind: Turn['action']) {
  if (kind === 'recheck') return undefined;
  return kind === 'review' ? 'ask_register' : 'mark_reviewed';
}

// An unchecked category must not look like a verified zero.
export function publicCounts(counts: NonNullable<ReturnType<typeof verify>>, focus?: Focus) {
  if (focus === 'basis') return { missing_basis: counts.missing_basis };
  if (focus === 'revisions') return { revision_conflicts: counts.revision_conflicts };
  return { missing_basis: counts.missing_basis, revision_conflicts: counts.revision_conflicts };
}
export const acknowledged = (answer: string) =>
  /^\s*\{\s*"acknowledged"\s*:\s*true\s*\}\s*$/.test(answer);
