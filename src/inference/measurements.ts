import { z } from 'zod';
import { streamUsage, unavailable } from './usage.ts';

const count = z.int().nonnegative().nullable();
const time = z.number().nonnegative().nullable();
const identity = z.strictObject({
  model: z.string().min(1),
  invocation: z.int().positive(),
  attempt: z.int().positive(),
});
export const measurement = z
  .discriminatedUnion('phase', [
    identity.extend({ phase: z.literal('request'), started_ms: time }),
    identity.extend({
      phase: z.literal('result'),
      status: z.int().min(100).max(599).nullable(),
      requestId: z.uuid().optional(),
      gap: z
        .enum(['missing_headers', 'http_error', 'unmatched', 'interrupted', 'incomplete'])
        .optional(),
      total_input: count,
      cached_input: count,
      fresh_input: count,
      output: count,
      first_token_ms: time,
    }),
    identity.omit({ attempt: true }).extend({
      phase: z.literal('gap'),
      gap: z.enum(['missing_request', 'missing_result']),
      attempt: z.int().positive().optional(),
    }),
  ])
  .refine((data) => {
    if (data.phase === 'gap') return (data.attempt === undefined) === (data.gap === 'missing_request');
    if (data.phase === 'request') return true;
    const { total_input: total, cached_input: cached, fresh_input: fresh } = data;
    if (fresh !== (total === null || cached === null ? null : total - cached)) return false;
    const fields = [total, cached, fresh, data.output, data.first_token_ms];
    const absent = fields.every((v) => v === null);
    if (data.status === null) return data.gap === 'missing_headers' && !data.requestId && absent;
    if (data.status !== 200) return data.gap === 'http_error' && absent;
    if (!data.requestId || data.gap === 'unmatched') return data.gap === 'unmatched' && absent;
    if (data.gap === 'interrupted') return fields.slice(0, 4).every((v) => v === null);
    return data.gap === (fields.includes(null) ? 'incomplete' : undefined);
  });
export type Measurement = z.infer<typeof measurement>;

// The pinned completions client serializes requests, including retries.
// A payload identifies a logical invocation, never the number of HTTP sends.
export function measurements(model: string, emit: (entry: Measurement) => void) {
  let attempt = 0;
  let invocation = 0;
  let current:
    | {
        stream: ReturnType<typeof streamUsage>;
        status: number | null;
        requestId?: string;
        unmatched: boolean;
      }
    | undefined;
  const seen = new Set<string>();
  function finish(complete: boolean) {
    if (!current) return;
    const { status, requestId, stream, unmatched } = current;
    current = undefined;
    const gap =
      status === null
        ? 'missing_headers'
        : status !== 200
          ? 'http_error'
          : !requestId || unmatched
            ? 'unmatched'
            : undefined;
    const usage = gap ? unavailable : stream.finish(complete);
    emit({
      phase: 'result',
      model,
      invocation,
      attempt,
      status,
      requestId,
      ...usage,
      gap:
        gap ??
        (!complete ? 'interrupted' : Object.values(usage).includes(null) ? 'incomplete' : undefined),
    });
  }
  function end(complete: boolean) {
    if (!invocation) return;
    if (!current) emit({ phase: 'gap', model, invocation, gap: 'missing_request' });
    else finish(complete);
    invocation = 0;
  }
  return {
    begin(index: number) {
      end(false);
      invocation = index;
    },
    request(at: number | null) {
      if (!invocation) return;
      finish(false);
      current = { stream: streamUsage(model, at), status: null, unmatched: false };
      emit({ phase: 'request', model, invocation, attempt: ++attempt, started_ms: at });
    },
    response(status: number, id: string | undefined) {
      if (!current) return;
      const requestId = z.uuid().toLowerCase().safeParse(id).data;
      current.unmatched ||= current.status !== null || !requestId || seen.has(requestId);
      if (requestId) seen.add(requestId);
      current.status = status;
      current.requestId = requestId;
    },
    frame(raw: unknown, at: number | null, matched: boolean) {
      if (!current) return;
      current.unmatched ||= !matched || current.status !== 200;
      current.stream.frame(raw, at);
    },
    end,
  };
}
