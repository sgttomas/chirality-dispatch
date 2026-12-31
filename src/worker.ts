import { inspect, receipts } from './activity.ts';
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
      const witnessed = new Set<string>();
      let checking: Promise<void> | undefined;
      const monitor = setInterval(() => {
        if (checking) return;
        const ids = receipts(dir);
        if (!ids?.length || witnessed.has(ids.at(-1)!)) return;
        checking = inspect(local)
          .then((activity) => {
            if (!activity) return;
            for (const id of ids) if (activity.ids.has(id)) witnessed.add(id);
          })
          .finally(() => {
            checking = undefined;
          });
      }, 50);
      await stopped;
      clearInterval(monitor);
      await checking;
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      if (groupAlive(pid)) terminate(pid);
      const ids = receipts(dir);
      const scoped = ids?.length && (!signal.aborted || witnessed.has(ids.at(-1)!));
      let clean = false,
        confirmed = 0,
        peers = 0,
        proof = 'unknown';
      const until = Date.now() + 9000;
      while (Date.now() < until) {
        if (!groupAlive(pid)) {
          const state = scoped ? await inspect(local) : undefined;
          if (state && ids) {
            if (ids.some((id) => state.ids.has(id))) confirmed = 0;
            else if (++confirmed === 2) {
              clean = true;
              peers = state.ids.size;
              proof = 'requests';
              break;
            }
          } else {
            confirmed = 0;
            if (await idle(local)) {
              clean = true;
              proof = 'idle';
              break;
            }
          }
        }
        await delay(confirmed ? 40 : 150);
      }
      event('cleanup', {
        groupExited: !groupAlive(pid),
        clean,
        proof,
        peers,
        requests: ids?.length ?? 0,
        witnessed: witnessed.size,
      });
      return { ...(outcome ?? { failure: 'unconfirmed' }), clean };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  };
}
