import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { inspect } from './activity.ts';
import type { LocalModel } from './worker.ts';
import type { Ledger } from './ledger.ts';
import type { Dispatch } from './dispatch.ts';

const run = promisify(execFile);
export async function systemPressure() {
  if (process.platform !== 'darwin') return 1;
  try {
    const { stdout } = await run('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], {
      timeout: 1000,
    });
    return Number(stdout.trim());
  } catch {
    return 0;
  }
}
type Memory = { current_bytes: number; soft_bytes: number; pressure_level: string };
export function ceiling(workers: number, level: number, mem?: Memory) {
  if (level > 1 || (mem && mem.pressure_level !== 'ok')) return 0;
  if (!mem || level !== 1 || !mem.soft_bytes) return 1;
  const fraction = mem.current_bytes / mem.soft_bytes;
  return fraction >= 1 ? 0 : fraction >= 0.9 ? 1 : workers;
}

// Refresh on an independent timer so slow telemetry cannot postpone deadlines.
export function watchCapacity(dispatch: Dispatch, ledger: Ledger, local: LocalModel, workers: number) {
  let stopped = false,
    refreshing = false,
    last = 0;
  ledger.throttle(1);
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    try {
      const [s, level] = await Promise.all([inspect(local), systemPressure()]);
      if (stopped) return;
      last = Date.now();
      ledger.throttle(ceiling(workers, level, s?.memory));
      dispatch.tick();
    } finally {
      refreshing = false;
    }
  }
  const timer = setInterval(() => {
    if (Date.now() - last > 5000) ledger.throttle(1);
    dispatch.tick();
    if (Date.now() - last >= 1500) void refresh();
  }, 500);
  void refresh();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
