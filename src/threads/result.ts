import type { Ledger } from '../ledger.ts';

// Keep terminal details addressable without copying a long answer, checks
// or every steering disposition into each observer response.
export function progressView(view: ReturnType<Ledger['taskProgress']>) {
  if (!('position' in view)) return view;
  const { directions, ...summary } = view;
  return {
    ...summary,
    ...(directions && {
      directions: directions.slice(-4),
      directions_omitted: Math.max(0, directions.length - 4),
    }),
    ...(view.terminal && {
      details: {
        task_result: { job_id: view.job_id },
        examine_task: { job_id: view.job_id },
        read_thread: { thread_id: view.thread_id },
      },
    }),
  };
}

export function taskViews(ledger: Ledger, scope: string) {
  function status(id: string) {
    return ledger.readTask(scope, id);
  }
  function result(id: string, offset?: number) {
    const receipt = status(id);
    if (!receipt.job_id) return receipt;
    const saved = ledger.taskResult(scope, id);
    if (!saved) return receipt;
    if (offset === undefined) return { ...receipt, ...saved };
    const { answer } = saved;
    const total = answer.length;
    const middle = (i: number) =>
      i > 0 && /[\ud800-\udbff]/.test(answer.charAt(i - 1)) && /[\udc00-\udfff]/.test(answer.charAt(i));
    if (offset > total || middle(offset)) return { status: 'invalid_position' };
    let end = Math.min(offset + 4096, total);
    if (middle(end)) end--;
    return {
      ...receipt,
      ...saved,
      answer: answer.slice(offset, end),
      offset,
      total,
      next: end === total ? null : end,
    };
  }
  return { status, result, lookup: ledger.lookupTask.bind(ledger, scope) };
}
