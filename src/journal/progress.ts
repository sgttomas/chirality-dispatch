import type { DatabaseSync } from 'node:sqlite';
import type { Tasks } from './tasks.ts';

// task_activity records both lifecycle transitions and thread appends.
// Never acknowledge a position on behalf of another observer.
export function progress(db: DatabaseSync, tasks: Tasks, scope: string, job: string, position?: string) {
  db.exec('BEGIN');
  try {
    const receipt = tasks.read(scope, job);
    if (!receipt.thread_id) return { status: 'not_found' } as const;
    if (position !== undefined && !position.startsWith('wait.'))
      return { status: 'invalid_position' } as const;
    const anchor =
      position === undefined
        ? undefined
        : db
            .prepare('SELECT seq,status FROM task_activity WHERE job=? AND token=?')
            .get(job, position.slice(5));
    if (position !== undefined && !anchor) return { status: 'invalid_position' } as const;
    const current = db
      .prepare(
        `
      SELECT a.token,a.at,a.through,j.held,t.submitted,t.ended,
        (SELECT state FROM task_questions WHERE job=a.job ORDER BY rowid DESC LIMIT 1) AS question_state,
        (SELECT json_extract(entry,'$.kind') FROM task_events
          WHERE job=a.job AND sequence=a.through) AS last_kind
      FROM task_activity a JOIN jobs j ON j.id=a.job LEFT JOIN tickets t ON t.job=a.job
      WHERE a.job=? ORDER BY a.seq DESC LIMIT 1`,
      )
      .get(job);
    if (!current) return { status: 'unavailable' } as const;
    const transitions = db
      .prepare(
        `
      SELECT status FROM (
        SELECT seq,status,lag(status,1,?) OVER (ORDER BY seq) AS prior
        FROM task_activity WHERE job=? AND seq>?
      ) WHERE status IS NOT prior ORDER BY seq DESC LIMIT 33`,
      )
      .all(anchor?.status ?? null, job, anchor?.seq ?? 0);
    const now = Date.now();
    const terminal = ['completed', 'failed', 'cancelled', 'unknown'].includes(receipt.status);
    const end = terminal ? current.ended : now;
    const elapsed =
      typeof current.submitted === 'number' && typeof end === 'number' && end >= current.submitted
        ? end - current.submitted
        : null;
    const expired = receipt.question && now >= receipt.question.expires_at;
    const held = current.held === 1;
    return {
      ...receipt,
      terminal,
      ...(expired && { question: undefined }),
      ...(current.question_state && {
        question_state: expired ? 'expired' : String(current.question_state),
      }),
      position: 'wait.' + current.token,
      changes: transitions
        .slice(0, 32)
        .reverse()
        .map((row) => String(row.status)),
      changes_truncated: transitions.length > 32,
      history: tasks.threadMetadata(scope, receipt.thread_id)?.history ?? 'missing',
      elapsed_ms: elapsed,
      last_activity: { at: current.at, through: current.through, last_event: current.last_kind },
      cleanup_pending: ['cleaning', 'draining'].includes(receipt.status) || (terminal && held),
      late_effects_possible: !!receipt.effects?.some(
        (e) => e.status === 'in_flight' || e.status === 'unknown',
      ),
      ...(receipt.status === 'unknown' && { action: 'reconcile_locally' }),
    };
  } finally {
    db.exec('ROLLBACK');
  }
}
