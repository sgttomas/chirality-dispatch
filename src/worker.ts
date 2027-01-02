import { idle, inspect, receipts, validateEndpoint, type LocalModel } from './activity.ts';
import { fork } from 'node:child_process';
import { mkdtemp, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Interaction, Launch, Order } from './pi-runner.ts';
import type { TaskEvent, TaskLaunch, TaskOutcome, BindDirections } from './pi/protocol.ts';
import type { EffectPort } from './pi/effects.ts';
import { taskEvents } from './supervision/events.ts';
import { effectChannel } from './supervision/effects.ts';
import { drain, groupAlive } from './supervision/drain.ts';

export { idle, type LocalModel, type TaskEvent };
export type { TaskDirection } from './pi/protocol.ts';
export type { EffectCall, EffectPort } from './pi/effects.ts';
export type Outcome = TaskOutcome & {
  clean: boolean;
  groupExited?: boolean;
  proof?: 'requests' | 'idle' | 'unknown';
};
type RecordEvent = (kind: string, detail?: unknown) => void;
export type Execute = (
  order: Order,
  signal: AbortSignal,
  record: RecordEvent,
  interaction?: Interaction,
) => Promise<Outcome>;
type Assignment = Pick<TaskLaunch, 'launch' | 'thread' | 'job' | 'turn' | 'brief' | 'limits' | 'resume'>;
export type ExecuteTask = (
  task: Assignment,
  signal: AbortSignal,
  record: RecordEvent,
  effects?: EffectPort,
  bind?: BindDirections,
) => Promise<Outcome>;

export function piExecutor(local: LocalModel, stateDir?: string): Execute {
  validateEndpoint(local);
  return async (order, signal, event, interaction) => {
    let session: Launch['session'];
    if (interaction) {
      if (!stateDir) throw Error('Session state required');
      const t = interaction.turn;
      const work = join(stateDir, 'sessions', t.root);
      if (!t.parent) await mkdir(work, { recursive: true, mode: 0o700 });
      session = { id: t.root, work, action: t.action, resume: !!t.parent };
    }
    return supervise({ ...local, mode: order.mode, session }, signal, event, interaction);
  };
}

export function taskExecutor(
  local: LocalModel,
  stateDir: string,
  fixture?: TaskLaunch['fixture'],
): ExecuteTask {
  validateEndpoint(local);
  return async (task, signal, event, effects, bind) => {
    if (
      fixture &&
      (!effects || task.brief.tools.length || !/^http:\/\/127\.0\.0\.1:\d+\//.test(fixture.url))
    )
      throw Error('Invalid synthetic writer');
    const root = join(stateDir, 'sessions');
    await mkdir(root, { recursive: true, mode: 0o700 });
    return supervise(
      {
        ...task,
        ...local,
        model: task.brief.model,
        sessionDir: join(root, task.thread),
        fixture,
      },
      signal,
      event,
      undefined,
      fixture ? effects : undefined,
      bind,
    );
  };
}

function terminate(pid: number) {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    /* recheck before releasing */
  }
}

async function supervise(
  input: Launch | TaskLaunch,
  signal: AbortSignal,
  event: RecordEvent,
  interaction?: Interaction,
  effects?: EffectPort,
  bind?: BindDirections,
): Promise<Outcome> {
  const dir = await mkdtemp(join(tmpdir(), 'dispatch-pi-'));
  try {
    if (signal.aborted) return { clean: true };
    const runner =
      'brief' in input
        ? new URL('./pi/run.ts', import.meta.url)
        : new URL('./pi-runner.ts', import.meta.url);
    const child = fork(runner, [], {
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
      child.once('close', () => resolve());
    });
    let outcome: TaskOutcome | undefined;
    let proofVerified = false;
    let modelTurns = 0;
    let observed: number | null | undefined;
    function progress(observed_requests: number | null, at = Date.now()) {
      if (!('brief' in input) || (observed === null && observed_requests === null)) return;
      const { job, thread, turn, launch, model } = input;
      try {
        event('progress', { job, thread, turn, launch, model, at, observed_requests });
        observed = observed_requests;
      } catch {
        // A failed observation must not interrupt the supervised worker.
      }
    }
    const events =
      'brief' in input
        ? taskEvents(input, (detail) => {
            event('event', detail);
            if (detail.kind === 'attempt' && detail.data.phase === 'start') progress(null);
          })
        : undefined;
    const respond = 'brief' in input && effects ? effectChannel(input, dir, signal, effects) : undefined;
    let broken = false;
    function fail() {
      broken = true;
      if (child.exitCode === null && child.signalCode === null) terminate(pid!);
    }
    child.on('error', fail);
    child.on('message', ({ kind, detail }: { kind: string; detail: any }) => {
      if (broken) return;
      try {
        if (outcome) throw Error('Event after result');
        if (kind === 'result') outcome = detail;
        else if (kind === 'effect' && respond) respond(detail);
        else if (events) {
          if (kind !== 'event') throw Error('Unexpected worker event');
          events.accept(detail);
        } else if (kind === 'startup') {
          proofVerified = detail.providerRetries === 0;
        } else if (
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
        ) {
          if (kind === 'model_turn') modelTurns++;
          event(kind, detail);
        }
      } catch {
        fail();
      }
    });
    let timer: NodeJS.Timeout | undefined;
    const stop = () => {
      if (child.connected) child.send('cancel', () => {});
      timer = setTimeout(() => terminate(pid), 5000);
    };
    signal.addEventListener('abort', stop, { once: true });
    try {
      const facts =
        'brief' in input
          ? {
              mode: 'task',
              launch: input.launch,
              thread: input.thread,
              job: input.job,
              turn: input.turn,
              effort: input.brief.effort,
            }
          : { mode: input.mode };
      event('launch', { pid, model: input.model, pi: '1.12.0', ...facts });
      interaction?.bind((message) => {
        if (child.connected && !signal.aborted) child.send(message, () => {});
      });
      child.send(input, (error) => {
        if (error) fail();
      });
      if (events)
        bind?.((direction) => {
          if (!outcome && child.connected && !signal.aborted)
            child.send({ kind: 'direction', detail: direction }, () => {});
        });
    } catch {
      fail();
    }
    const witnessed = new Set<string>();
    let checking: Promise<void> | undefined;
    let sample = 0;
    let refreshAfter = 0;
    let refreshing = false;
    async function observe(ids: string[], witness: boolean) {
      const current = ++sample;
      const at = Date.now();
      const activity = await inspect(input);
      if (witness && activity) {
        for (const id of ids) if (activity.ids.has(id)) witnessed.add(id);
      }
      // A refresh can finish after exit or after a newer attempt. Check both
      // receipt sources again in case a start arrived during inspection.
      if (!events || current !== sample) return;
      if (!activity || !events.matching(ids) || !events.matching(receipts(dir))) return progress(null);
      let count = 0;
      for (const id of ids) {
        if (activity.ids.has(id)) count++;
        else if (activity.allIds.has(id)) return progress(null);
      }
      progress(count, at);
    }
    const monitor = setInterval(() => {
      if (checking) return;
      const ids = receipts(dir);
      if (!ids?.length) return progress(null);
      if (witnessed.has(ids.at(-1)!)) {
        // Refresh TASK status at most once a second. These samples never
        // supply cancellation witnesses or block a new attempt or exit.
        if (!events || signal.aborted || refreshing || performance.now() < refreshAfter) return;
        refreshAfter = performance.now() + 1000;
        refreshing = true;
        void observe(ids, false).finally(() => {
          refreshing = false;
        });
        return;
      }
      refreshAfter = performance.now() + 1000;
      checking = observe(ids, true).finally(() => {
        checking = undefined;
      });
    }, 50);
    await stopped;
    sample++;
    clearInterval(monitor);
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    if (groupAlive(pid)) terminate(pid);
    await checking;
    if (broken || child.exitCode !== 0 || !outcome) outcome = { failure: 'unconfirmed' };
    // Even a worker that reports its own failure can leave a measurement open.
    events?.interrupted();
    if (events) event('worker_exit', outcome);
    const ids = groupAlive(pid) ? undefined : receipts(dir);
    const cleanup = await drain(input, pid, {
      ids,
      retriesDisabled:
        (events ? events.attributed(ids) : proofVerified && modelTurns === ids?.length) &&
        outcome.failure !== 'unconfirmed',
      cancelled: signal.aborted,
      witnessed,
    });
    event('cleanup', { ...cleanup, requests: ids?.length ?? 0, witnessed: witnessed.size });
    return { ...outcome, ...cleanup };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
