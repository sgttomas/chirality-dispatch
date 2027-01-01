import { idle, inspect, type LocalModel } from '../activity.ts';
import { setTimeout as delay } from 'node:timers/promises';

type Attribution = {
  ids?: string[];
  retriesDisabled: boolean;
  cancelled: boolean;
  witnessed: Set<string>;
};

export function groupAlive(pid: number) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

export async function drain(
  local: LocalModel,
  pid: number,
  { ids, retriesDisabled, cancelled, witnessed }: Attribution,
  timeout = 9000,
) {
  const scoped = retriesDisabled && ids?.length && (!cancelled || witnessed.has(ids.at(-1)!));
  let confirmed = 0;
  const until = Date.now() + timeout;
  do {
    if (!groupAlive(pid)) {
      const state = scoped ? await inspect(local) : undefined;
      if (state && ids) {
        if (ids.some((id) => state.allIds.has(id))) confirmed = 0;
        else if (++confirmed === 2)
          return {
            clean: true,
            groupExited: true,
            proof: 'requests' as const,
            peers: state.allIds.size,
          };
      } else {
        confirmed = 0;
        if (await idle(local))
          return { clean: true, groupExited: true, proof: 'idle' as const, peers: 0 };
      }
    }
    if (Date.now() >= until) break;
    await delay(confirmed ? 40 : 150);
  } while (Date.now() < until);
  return { clean: false, groupExited: !groupAlive(pid), proof: 'unknown' as const, peers: 0 };
}
