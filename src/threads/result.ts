import type { Ledger } from '../ledger.ts';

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
