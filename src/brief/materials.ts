import { z } from 'zod';
import type { Material, ResolvedBrief } from './index.ts';

type Event = { kind: string; origin: string; sequence: number; data: unknown };

export type Gap = { reason: string; path?: string; revision?: string; tool?: string };
const operation = z.object({ operation: z.string().min(1), name: z.literal('read') });
const call = operation.extend({ args: z.object({ path: z.string() }) });
const read = operation.extend({ effect: z.literal('read') });
const result = operation.extend({
  isError: z.boolean(),
  result: z.object({
    details: z.object({
      path: z.string(),
      revision: z.string(),
      reason: z.enum(['missing_file', 'wrong_revision', 'file_unavailable']).optional(),
    }),
    content: z.tuple([z.object({ type: z.literal('text'), text: z.string() })]),
  }),
});

type Reading = Material & {
  operation: string;
  call: number;
  result: number;
  text: string;
};

export function missingTools({ input, tools }: ResolvedBrief) {
  const required = new Set(input.requiredTools);
  if (input.materials) required.add('read');
  return [...required].filter((tool) => !tools.some((name) => name === tool));
}

// Resolve only a complete, ordered read in this launch. A path or a worker
// assertion by itself gives no evidence of the bytes returned to Pi.
export function checkMaterials(brief: ResolvedBrief, events: Event[]) {
  const { input, inheritedMaterials } = brief;
  const gaps: Gap[] = missingTools(brief).map((tool) => ({ reason: 'unavailable_tool', tool }));

  const refs = input.materials ?? inheritedMaterials ?? [];
  const readings: Reading[] = [];
  const failed = new Map<string, string>();
  const groups = new Map<string, Event[]>();
  for (const e of events) {
    if (!['tool_call', 'operation', 'tool_result'].includes(e.kind)) continue;
    const op = operation.safeParse(e.data).data;
    if (!op) continue;
    const group = groups.get(op.operation) ?? [];
    group.push(e);
    groups.set(op.operation, group);
  }
  for (const [id, group] of groups) {
    const [start, access, end] = group;
    if (
      group.length !== 3 ||
      start?.kind !== 'tool_call' ||
      start.origin !== 'pi' ||
      access?.kind !== 'operation' ||
      access.origin !== 'tool' ||
      end?.kind !== 'tool_result' ||
      end.origin !== 'tool' ||
      !(start.sequence < access.sequence && access.sequence < end.sequence)
    )
      continue;
    const args = call.safeParse(start.data).data?.args;
    const ref = refs.find((m) => m.path === args?.path);
    const reply = result.safeParse(end.data).data;
    if (!ref && refs.length) gaps.push({ reason: 'undeclared_material' });
    if (!ref || !reply || !read.safeParse(access.data).success) continue;
    const { details, content } = reply.result;
    if (details.path !== ref.path || details.revision !== ref.revision) continue;
    if (reply.isError || details.reason) {
      failed.set(ref.path, details.reason ?? 'file_unavailable');
      continue;
    }
    const text = content[0].text;
    if (text.split(/\r?\n/, 1)[0] !== 'Revision: ' + ref.revision) {
      failed.set(ref.path, 'wrong_revision');
      continue;
    }
    failed.delete(ref.path);
    readings.push({ ...ref, operation: id, call: start.sequence, result: end.sequence, text });
  }
  for (const ref of refs) {
    const matches = readings.filter((r) => r.path === ref.path);
    if (failed.has(ref.path)) gaps.push({ ...ref, reason: failed.get(ref.path)! });
    else if (!matches.length && input.materials) gaps.push({ ...ref, reason: 'unread' });
    else if (matches.some((r) => r.text !== matches[0]?.text))
      gaps.push({ ...ref, reason: 'inconsistent_reads' });
  }
  return { refs, readings, gaps };
}
