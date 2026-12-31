import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { LocalModel } from './worker.ts';

const id = z.uuid();
const count = z.number().int().nonnegative();
const rows = z.array(z.object({ request_id: id }));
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
    models: z.array(z.unknown()),
    memory_pressure: z
      .object({ current_bytes: count, soft_bytes: count, pressure_level: z.string() })
      .optional(),
  }),
});

export async function inspect(local: LocalModel) {
  try {
    const res = await fetch(new URL('/admin/api/activity', local.baseUrl), {
      headers: { Authorization: 'Bearer ' + local.apiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(1000),
    });
    if (!res.ok) return;
    const { models, memory_pressure: memory } = activity.parse(await res.json()).active_models;
    const m = model.parse(models.find((v: any) => v?.id === local.model));
    const active = new Set([...m.prefilling, ...m.generating].map((x) => x.request_id));
    const waiting = new Set(m.waiting.map((x) => x.request_id));
    if (m.is_loading || active.size !== m.active_requests || waiting.size !== m.waiting_requests) return;
    const ids = new Set([...active, ...waiting]);
    if (ids.size !== active.size + waiting.size) return;
    return { ids, memory, generating: m.generating.length };
  } catch {
    return;
  }
}

// Only trust balanced request/header pairs from this launch. An interrupted
// request without headers must fall back to the single-server idle check.
export function receipts(dir: string): string[] | undefined {
  try {
    const rows = readFileSync(join(dir, 'requests'), 'utf8').trim().split('\n');
    if (rows.length % 2 !== 0 || rows.length > 128) return;
    const ids: string[] = [];
    for (let i = 0; i < rows.length; i += 2) {
      if (rows[i] !== 'start') return;
      ids.push(id.parse(rows[i + 1]));
    }
    if (new Set(ids).size === ids.length) return ids;
  } catch {
    return;
  }
}
