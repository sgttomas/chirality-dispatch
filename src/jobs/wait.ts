import type { Ledger } from '../ledger.ts';

export type Wait = {
  job_id: string;
  position?: string;
  timeout_ms?: number;
  until?: 'input_or_completion' | 'completion' | 'change';
};

export type Sample = { at: number; observed_requests: number | null };

export async function waitForTask(
  ledger: Ledger,
  scope: string,
  { job_id, position, timeout_ms = 20000, until = 'input_or_completion' }: Wait,
  sample: () => Sample | undefined,
  signal: AbortSignal,
) {
  const end = performance.now() + timeout_ms;
  const deadline = Date.now() + timeout_ms;
  let cursor = position;
  const changes: string[] = [];
  let truncated = false;
  for (;;) {
    signal.throwIfAborted();
    const view = ledger.taskProgress(scope, job_id, cursor);
    if (!('position' in view)) return view;
    const remaining = Math.min(deadline - Date.now(), end - performance.now());
    changes.push(...view.changes);
    truncated ||= view.changes_truncated || changes.length > 32;
    if (changes.length > 32) changes.splice(0, changes.length - 32);

    // A question can be answered by a second observer before this reader
    // wakes. Prior questions from before the initial snapshot are history.
    let wait;
    if (view.terminal) wait = 'terminal';
    else if (until === 'change' && view.position !== cursor) wait = 'changed';
    else if (until === 'input_or_completion') {
      if (view.question) wait = 'question';
      else if (cursor && view.changes.includes('waiting')) wait = 'changed';
    }
    if (!wait && remaining <= 0) wait = 'timeout';
    if (wait) {
      const reading = sample();
      const age = reading && Date.now() - reading.at;
      const resources =
        age !== undefined && age >= 0 && age <= 2000 && wait !== 'terminal' ? reading : undefined;
      return {
        ...view,
        wait,
        changes,
        changes_truncated: truncated,
        resources: resources ?? { at: null, observed_requests: null },
      };
    }
    cursor = view.position;
    await ledger.waitActivity(job_id, remaining, signal);
  }
}
