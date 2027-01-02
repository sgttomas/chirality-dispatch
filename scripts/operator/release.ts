import { idle, type LocalModel } from '../../src/activity.ts';
import { groupAlive } from '../../src/supervision/drain.ts';
import type { ReleaseChecks } from '../../src/journal/release.ts';

export function releaseChecks(local: LocalModel): ReleaseChecks {
  return {
    exited(pid) {
      if (!Number.isSafeInteger(pid) || pid <= 1 || pid > 0x7fffffff || groupAlive(pid)) return false;
      try {
        process.kill(pid, 0);
        return false;
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ESRCH';
      }
    },
    // A crashed worker cannot provide a complete request inventory.
    // Active peers must drain too, even if all known receipts have gone.
    idle: () => idle(local),
  };
}
