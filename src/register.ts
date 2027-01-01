import { priority } from './capacity/index.ts';
import { z } from 'zod';

export const submission = z.strictObject({
  client_request_id: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  packet: z.literal('demo-01'),
  priority: priority.optional(),
  mode: z.enum(['inline', 'lookup', 'review']),
});
export type Order = z.infer<typeof submission>;

export const records = [
  { id: 'R1', required: 'A', received: 'A', basis: 'D01' },
  { id: 'R2', required: 'B', received: 'B', basis: null },
  { id: 'R3', required: 'C', received: 'B', basis: 'D03' },
  { id: 'R4', required: 'A', received: 'C', basis: 'D04' },
];
export const role =
  'Check this synthetic engineering register. Return only the requested JSON object. Never provide other data.';
export function assignment(mode: Order['mode']) {
  return (
    (mode === 'lookup'
      ? 'First call lookup_register once with no arguments to get the register.'
      : 'Register ' + JSON.stringify(records)) +
    '\nList every id whose basis is null under missing_basis. List every id whose received value differs from required under revision_conflicts. Return exactly two arrays of id strings in one JSON object with those keys. No markdown, explanation or other keys.'
  );
}
const fields = z.strictObject({
  missing_basis: z.array(z.string()),
  revision_conflicts: z.array(z.string()),
});
export function verify(answer: string, packet = records, focus?: 'basis' | 'revisions') {
  if (Buffer.byteLength(answer) > 2048) return null;
  try {
    // Disallow repeated property names, escape aliases and nested objects.
    if ((answer.match(/:/g) ?? []).length !== 2 || answer.includes('\\')) return null;
    const value = fields.parse(JSON.parse(answer));
    const match = (ids: string[], expected: typeof records) =>
      JSON.stringify(ids.sort()) === JSON.stringify(expected.map((x) => x.id).sort());
    const missing = focus === 'revisions' ? [] : packet.filter((x) => x.basis === null);
    const conflicts = focus === 'basis' ? [] : packet.filter((x) => x.required !== x.received);
    if (!match(value.missing_basis, missing) || !match(value.revision_conflicts, conflicts)) return null;
    return { missing_basis: missing.length, revision_conflicts: conflicts.length };
  } catch {
    return null;
  }
}
