import { z } from 'zod';
export { receipts } from './inference/receipts.ts';

export type LocalModel = { model: string; baseUrl: string; apiKey: string };

const count = z.number().int().nonnegative();
const rows = z.array(z.object({ request_id: z.uuid().toLowerCase() }));
const model = z.object({
  id: z.string(),
  is_loading: z.boolean(),
  active_requests: count,
  waiting_requests: count,
  waiting: rows,
  prefilling: rows,
  generating: rows,
});
const activity = z.object({
  active_models: z.object({
    models: z.array(z.object({ id: z.string() }).loose()),
    memory_pressure: z
      .object({ current_bytes: count, soft_bytes: count, pressure_level: z.string() })
      .optional(),
  }),
});
const status = z.object({
  active_requests: count,
  waiting_requests: count,
  models_loading: count,
});

export function validateEndpoint(local: LocalModel) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d*\/v1$/.test(local.baseUrl) || !new URL(local.baseUrl).hostname)
    throw Error('Only loopback inference is supported');
}

async function get(local: LocalModel, path: string, timeout: number) {
  try {
    validateEndpoint(local);
    const res = await fetch(new URL(path, local.baseUrl), {
      headers: { Authorization: 'Bearer ' + local.apiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    });
    if (res.ok) return (await res.json()) as unknown;
  } catch {
    return;
  }
}

export async function idle(local: LocalModel) {
  const result = status.safeParse(await get(local, '/api/status', 2000));
  if (!result.success) return false;
  const s = result.data;
  return s.active_requests === 0 && s.waiting_requests === 0 && s.models_loading === 0;
}

async function observations(local: LocalModel) {
  const result = activity.safeParse(await get(local, '/admin/api/activity', 1000));
  return result.data?.active_models;
}

export async function inspectMemory(local: LocalModel) {
  return (await observations(local))?.memory_pressure;
}

export async function inspect(local: LocalModel) {
  const result = await observations(local);
  const matches = result?.models.filter((m) => m.id === local.model);
  if (matches?.length !== 1) return;
  const m = model.safeParse(matches[0]).data;
  if (
    !m ||
    m.is_loading ||
    m.prefilling.length + m.generating.length !== m.active_requests ||
    m.waiting.length !== m.waiting_requests
  )
    return;
  const ids = new Set([...m.prefilling, ...m.generating, ...m.waiting].map((x) => x.request_id));
  if (ids.size !== m.active_requests + m.waiting_requests) return;
  return { ids, memory: result?.memory_pressure, generating: m.generating.length };
}
