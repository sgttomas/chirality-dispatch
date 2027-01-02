import { writeFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { effectRequest, type EffectPort } from '../pi/effects.ts';
import type { TaskLaunch } from '../pi/protocol.ts';

export function effectChannel(input: TaskLaunch, home: string, signal: AbortSignal, port: EffectPort) {
  const seen = new Set<string>();
  return (message: unknown) => {
    const request = effectRequest.parse(message);
    const { nonce, call, phase } = request;
    if (
      seen.has(nonce) ||
      call.name !== input.fixture?.name ||
      call.job !== input.job ||
      call.thread !== input.thread ||
      call.launch !== input.launch ||
      call.turn !== input.turn ||
      (call.parent && call.operation !== call.parent + ':child')
    )
      throw Error('Unattributed effect');
    seen.add(nonce);
    // Only new admissions stop at withdrawal. An earlier grant can still settle.
    const accepted = phase === 'grant' ? !signal.aborted && port.grant(call) : port.receipt(call, phase);
    const file = join(home, nonce);
    writeFileSync(file + '.tmp', JSON.stringify({ request, accepted }), { mode: 0o600, flag: 'wx' });
    renameSync(file + '.tmp', file + '.reply');
  };
}
