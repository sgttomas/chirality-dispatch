import { fork } from 'node:child_process';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Execute } from './dispatch.ts';
import type { Outcome } from './ledger.ts';
import type { Launch } from './pi-runner.ts';
export type LocalModel = Omit<Launch, 'mode' | 'session'>;

export async function idle(local: LocalModel) {
  try {
    const r = await fetch(new URL('/api/status', local.baseUrl), {
      headers: { authorization: 'Bearer ' + local.apiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    });
    if (!r.ok) return false;
    const s = (await r.json()) as {
      active_requests: number;
      waiting_requests: number;
      models_loading: number;
    };
    return s.active_requests === 0 && s.waiting_requests === 0 && s.models_loading === 0;
  } catch {
    return false;
  }
}
function groupAlive(pid: number) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}
function terminate(pid: number) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    /* recheck before releasing */
  }
}
export function piExecutor(local: LocalModel, stateDir?: string): Execute {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(local.baseUrl))
    throw Error('Only loopback inference is supported');
  return async (order, signal, event, interaction) => {
    const dir = await mkdtemp(join(tmpdir(), 'dispatch-pi-'));
    try {
      let session: Launch['session'];
      if (interaction) {
        if (!stateDir) throw Error('Session state required');
        const t = interaction.turn;
        const work = join(stateDir, 'sessions', t.root);
        if (!t.parent) await mkdir(work, { recursive: true, mode: 0o700 });
        session = { id: t.root, work, action: t.action, resume: !!t.parent };
      }
      if (signal.aborted) return { clean: true };
      const child = fork(new URL('./pi-runner.ts', import.meta.url), [], {
        cwd: dir,
        execArgv: [],
        detached: true,
        stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
        env: {
          PATH: dirname(process.execPath) + ':/usr/bin:/bin',
          HOME: dir,
          TMPDIR: dir,
          LANG: 'en_US.UTF-8',
          NO_COLOR: '1',
        },
      });
      const pid = child.pid;
      if (!pid) {
        child.on('error', () => {});
        return { clean: true, failure: 'worker_error' };
      }
      const stopped = new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
      });
      let outcome: Omit<Outcome, 'clean'> | undefined;
      child.on('message', ({ kind, detail }: { kind: string; detail: any }) => {
        if (kind === 'result') outcome = detail;
        else if (
          [
            'started',
            'tool',
            'settled',
            'model_turn',
            'session',
            'question',
            'simulate',
            'steer_queued',
            'steer_delivered',
          ].includes(kind)
        )
          event(kind, detail);
      });
      child.on('error', () => {
        if (child.exitCode === null && child.signalCode === null) terminate(pid);
      });
      let timer: NodeJS.Timeout | undefined;
      const stop = () => {
        if (child.connected) child.send('cancel', () => {});
        timer = setTimeout(() => terminate(pid), 5000);
      };
      signal.addEventListener('abort', stop, { once: true });
      event('launch', { pid, model: local.model, pi: '1.12.0', mode: order.mode });
      interaction?.bind((message) => {
        if (child.connected && !signal.aborted) child.send(message, () => {});
      });
      child.send({ ...local, mode: order.mode, session }, (error) => {
        if (error) terminate(pid);
      });
      await stopped;
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (groupAlive(pid)) terminate(pid);
      let clean = false;
      const until = Date.now() + 9000;
      while (Date.now() < until) {
        if (!groupAlive(pid) && (await idle(local))) {
          clean = true;
          break;
        }
        await delay(250);
      }
      event('cleanup', { groupExited: !groupAlive(pid), idle: clean });
      return { ...(outcome ?? { failure: 'unconfirmed' }), clean };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
}
