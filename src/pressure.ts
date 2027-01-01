import { inspectMemory, type LocalModel } from './activity.ts';
import { systemPressure } from './inference/pressure.ts';
import type { Ledger } from './ledger.ts';
import type { Dispatch } from './dispatch.ts';

export { systemPressure };
type Memory = NonNullable<Awaited<ReturnType<typeof inspectMemory>>>;
export function ceiling(workers: number, level: number, mem?: Memory, previous = 1) {
  if (level === 2 || level === 4 || (mem && mem.pressure_level !== 'ok')) return 0;
  if (!mem || !mem.soft_bytes) return Math.min(previous, 1);
  if (mem.current_bytes >= mem.soft_bytes) return 0;
  if (level !== 1) return Math.min(previous, 1);
  const fraction = mem.current_bytes / mem.soft_bytes;
  return fraction >= 0.9 ? 1 : workers;
}

export function watchCapacity(
  dispatch: Dispatch,
  ledger: Ledger,
  local: LocalModel,
  workers: number,
  observe = () => Promise.all([inspectMemory(local), systemPressure()]),
  now: () => number = Date.now,
) {
  let stopped = false,
    refreshing = false,
    last = -Infinity;
  const constrain = () => ledger.throttle(Math.min(1, ledger.ceiling()));
  constrain();
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    const started = now();
    try {
      const [memory, level] = await observe();
      if (stopped) return;
      last = now();
      if (last < started || last - started >= 1500) constrain();
      else ledger.throttle(ceiling(workers, level, memory, ledger.ceiling()), started + 5000);
    } catch {
      if (!stopped) constrain();
    } finally {
      refreshing = false;
      if (!stopped) dispatch.tick(now());
    }
  }
  const timer = setInterval(() => {
    if (now() - last >= 5000) constrain();
    dispatch.tick(now());
    if (now() - last >= 1500) void refresh();
  }, 500);
  void refresh();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
