import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { Ledger } from '../ledger.ts';
import type { TaskEntry, TaskSearch, ThreadRead } from '../journal/tasks.ts';
import type { Inspect } from '../journal/continuation.ts';
import { inspectSession, resumeIssue } from '../pi/session.ts';

export type SessionSource = {
  stateDir: string;
  expired?: (scope: string, thread: string) => boolean;
};

export function sessionInspector(source: SessionSource): Inspect {
  return (scope, prior, snapshot) => {
    if (source.expired?.(scope, prior.thread)) return 'session_expired';
    const { thread, job, turn, launch, brief } = prior;
    return resumeIssue({
      thread,
      job,
      turn,
      launch,
      snapshot,
      workspace: brief.workspace,
      sessionDir: join(source.stateDir, 'sessions', thread),
    });
  };
}

// A position identifies a selection, never an authorization. Every page must
// independently resolve its TASK and scope in the journal.
function position(selection: unknown[], anchor: string | number, offset: number) {
  const binding = createHash('sha256')
    .update(JSON.stringify([selection, anchor, offset]))
    .digest('base64url');
  return `${anchor}.${offset}.${binding}`;
}

const invalid = { status: 'invalid_position' };
type Search = Omit<TaskSearch, 'snapshot' | 'offset' | 'limit'> & { cursor?: string; limit?: number };
type Read = Omit<ThreadRead, 'after' | 'limit'> & { cursor?: string; limit?: number };

export function threadViews(
  ledger: Ledger,
  scope: string,
  source?: SessionSource,
  issue?: (job: string) => string | undefined,
) {
  function find({ cursor, limit = 20, brief, status, since }: Search) {
    const selection = ['find', scope, brief, status, since];
    const [snapshot, raw] = cursor?.split('.') ?? [];
    const offset = Number(raw ?? 0);
    if (
      cursor &&
      (!snapshot ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        cursor !== position(selection, snapshot, offset))
    )
      return invalid;
    const page = ledger.searchTasks(scope, { brief, status, since, snapshot, offset, limit });
    if (!page) return cursor ? invalid : { status: 'ok', tasks: [], next: null };
    const tasks = [];
    let size = 0,
      next = null;
    for (const row of page.rows) {
      const text = String(row.brief);
      if (tasks.length && (tasks.length >= limit || size + text.length > 8192)) {
        next = position(selection, page.snapshot, offset + tasks.length);
        break;
      }
      tasks.push({
        job_id: row.job,
        thread_id: row.thread,
        turn: row.turn,
        ...(row.predecessor ? { predecessor: row.predecessor } : {}),
        brief: text,
        status: row.status,
        activity: new Date(Number(row.at)).toISOString(),
        model: row.model,
        effort: row.effort,
      });
      size += text.length;
    }
    return { status: 'ok', tasks, next };
  }

  function read({ thread_id, cursor, kind, sequence, limit = 20 }: Read) {
    const selection = ['read', scope, thread_id, kind, sequence];
    const [rawAfter, rawOffset] = cursor?.split('.') ?? [];
    let after = Number(rawAfter ?? 0),
      offset = Number(rawOffset ?? 0);
    const valid =
      Number.isSafeInteger(after) && after >= 0 && Number.isSafeInteger(offset) && offset >= 0;
    const page = ledger.threadEntries(scope, {
      thread_id,
      kind,
      sequence,
      after: valid ? after : 0,
      limit,
    });
    if (!page) return { status: 'not_found' };
    if (!valid || after > page.through || (cursor && cursor !== position(selection, after, offset)))
      return invalid;

    const events: TaskEntry[] = [];
    let job = page.job;
    let room = 8192,
      more = false,
      fragment;
    for (const row of page.rows) {
      const text = String(row.entry);
      if (fragment || events.length >= limit || (events.length && text.length > room)) {
        more = true;
        break;
      }
      const entry: TaskEntry = JSON.parse(text);
      if (
        entry.thread !== thread_id ||
        entry.job !== row.job ||
        entry.turn !== row.turn ||
        entry.launch !== row.launch ||
        entry.sequence !== row.sequence
      )
        throw Error('Mismatched journal entry');
      if (offset && (entry.sequence !== after + 1 || offset >= text.length)) return invalid;
      if (offset || text.length > room) {
        job = entry.job;
        let end = Math.min(text.length, offset + room);
        if (end < text.length && /[\ud800-\udbff]/.test(text.charAt(end - 1))) end--;
        fragment = {
          sequence: entry.sequence,
          offset,
          total: text.length,
          text: text.slice(offset, end),
        };
        if (end < text.length) {
          after = entry.sequence - 1;
          offset = end;
          more = true;
          break;
        }
        offset = 0;
      } else {
        events.push(entry);
        room -= text.length;
      }
      after = entry.sequence;
    }
    if (offset && !fragment) return invalid;
    const checkpoint = position(selection, more ? after : page.through, offset);
    let session: ReturnType<typeof inspectSession> = 'uncertain';
    if (source) {
      try {
        session = inspectSession(scope, {
          scope,
          thread: thread_id,
          workspace: page.workspace,
          sessionDir: join(source.stateDir, 'sessions', thread_id),
          expired: source.expired?.(scope, thread_id),
        });
      } catch {
        // Unavailable local observations cannot suppress retained journal history.
      }
    }
    let reason: string | undefined;
    try {
      reason = issue?.(page.job);
    } catch {
      // Inspection can fail independently of the requested retained events.
      reason = 'session_unavailable';
    }
    return {
      status: 'ok',
      thread_id,
      job_id: job,
      ...(issue
        ? {
            continuation: {
              predecessor: page.job,
              expected_turn: page.turn,
              available: !reason,
              ...(reason ? { reason } : {}),
            },
          }
        : {}),
      history: page.missing ? 'missing' : page.through ? 'present' : 'empty',
      session,
      events,
      ...(fragment ? { fragment } : {}),
      position: checkpoint,
      next: more ? checkpoint : null,
    };
  }
  return { find, read };
}
