import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execute = promisify(execFile);
type Probe = (
  path: string,
  args: string[],
  options: { timeout: number; killSignal: 'SIGKILL' },
) => Promise<{ stdout: string }>;

export async function systemPressure(
  host: NodeJS.Platform = process.platform,
  run: Probe = execute,
  now: () => number = Date.now,
): Promise<number> {
  if (host !== 'darwin') return 0;
  const timeout = 1000;
  const start = now();
  let timer: NodeJS.Timeout | undefined;
  try {
    const reply = await Promise.race([
      run('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], {
        timeout,
        killSignal: 'SIGKILL',
      }),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), timeout);
      }),
    ]);
    const elapsed = now() - start;
    if (!reply || elapsed < 0 || elapsed >= timeout || !/^[124]\n?$/.test(reply.stdout)) return 0;
    return Number(reply.stdout);
  } catch {
    return 0;
  } finally {
    clearTimeout(timer);
  }
}
