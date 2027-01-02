import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Ledger } from '../src/ledger.ts';
import type { ReleaseChecks } from '../src/journal/release.ts';
import { groupAlive } from '../src/supervision/drain.ts';

// A journal-only fixture has no provider. Give it an actual detached launcher
// which exits without dispatching any request. The CLI cases probe a server.
export async function exitedLaunch(ledger: Ledger, job: string, scope?: string): Promise<ReleaseChecks> {
  const worker = spawn(process.execPath, ['-e', ''], { detached: true, stdio: 'ignore' });
  const pid = worker.pid;
  assert.ok(pid && pid > 1);
  const task = scope ? ledger.taskBinding(scope, job) : undefined;
  if (scope) assert.ok(task);
  const detail = task
    ? {
        mode: 'task',
        thread: task.thread,
        launch: task.launch,
        job,
        turn: task.turn,
        model: task.brief.model,
        effort: task.brief.effort,
      }
    : { mode: ledger.order(job).mode, model: ledger.recordedModel(job) };
  ledger.event(job, 'launch', { pid, pi: '1.12.0', ...detail });
  await once(worker, 'close');
  assert.equal(worker.exitCode, 0);
  return {
    exited: (recorded) => recorded === pid && !groupAlive(pid),
    idle: async () => worker.exitCode === 0,
  };
}
