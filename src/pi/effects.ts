import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { randomUUID } from 'node:crypto';
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

const identity = z.strictObject({
  job: z.uuid(),
  thread: z.uuid(),
  turn: z.int().positive(),
  launch: z.uuid(),
});
export const effectRequest = z.strictObject({
  nonce: z.uuid(),
  phase: z.enum(['grant', 'applied', 'failed']),
  call: identity.extend({
    operation: z.string().min(1),
    name: z.string().min(1),
    parent: z.string().min(1).optional(),
  }),
});
export type EffectRequest = z.infer<typeof effectRequest>;
export type EffectCall = EffectRequest['call'];
export type EffectPort = {
  grant(call: EffectCall): boolean;
  receipt(call: EffectCall, outcome: 'applied' | 'failed'): boolean;
};

export function bindEffect(operation: string, name: string, parent?: string): EffectCall {
  const binding = identity.parse(JSON.parse(process.env.DISPATCH_EFFECT_BINDING!));
  return { ...binding, operation, name, ...(parent === undefined ? {} : { parent }) };
}

// Pi records each request on its ordered event stream. Only a matching reply
// from the supervisor in the private launch directory can release this call.
async function exchange(pi: ExtensionAPI, call: EffectCall, phase: EffectRequest['phase']) {
  const request = effectRequest.parse({ call, phase, nonce: randomUUID() });
  const path = join(process.env.HOME!, request.nonce + '.reply');
  pi.appendEntry('dispatch-effect', request);
  // The supervisor may disappear while Pi is blocked inside a tool.
  const timeout = AbortSignal.timeout(15_000);
  while (!timeout.aborted) {
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await delay(20);
      continue;
    }
    await unlink(path);
    if (!isDeepStrictEqual(JSON.parse(text), { request, accepted: true }))
      throw Error('Effect request refused or unconfirmed');
    return;
  }
  throw Error('Effect request unconfirmed');
}

// Throwing from the writer leaves the outcome uncertain. Only an explicit
// negative receipt from the writer can establish a failed change.
export async function runEffect(
  pi: ExtensionAPI,
  call: EffectCall,
  write: () => Promise<'applied' | 'failed'>,
) {
  await exchange(pi, call, 'grant');
  const outcome = await write();
  await exchange(pi, call, outcome);
  return outcome;
}
