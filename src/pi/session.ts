import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseSessionEntries, SessionManager, type SessionEntry } from '@earendil-works/pi-coding-agent';

export type SessionBinding = {
  scope: string;
  thread: string;
  sessionDir: string;
  workspace: string;
  expired?: boolean;
};

export function inspectSession(scope: string, binding: SessionBinding) {
  if (binding.scope !== scope) return 'uncertain';
  if (binding.expired) return 'expired';
  try {
    const { thread, workspace } = binding;
    const sessionDir = realpathSync(binding.sessionDir);
    const file = SessionManager.findById(sessionDir, thread, sessionDir);
    if (!file || !lstatSync(file).isFile() || realpathSync(dirname(file)) !== sessionDir)
      return 'uncertain';
    const text = readFileSync(file, 'utf8');
    const entries = parseSessionEntries(text);
    const header = entries[0];
    if (
      entries.length === text.trim().split('\n').length &&
      header?.type === 'session' &&
      header.id === thread &&
      realpathSync(header.cwd) === sessionDir &&
      entries.some(
        (entry) =>
          entry.type === 'custom' &&
          entry.customType === 'dispatch-session' &&
          entry.data &&
          typeof entry.data === 'object' &&
          'workspace' in entry.data &&
          entry.data.workspace === workspace,
      ) &&
      entries.some((entry) => entry.type === 'message' && entry.message.role === 'user')
    )
      return 'present';
  } catch {
    return 'uncertain';
  }
  return 'uncertain';
}

export class Incompatible extends Error {}

export function workspaceId(path: string) {
  try {
    const info = statSync(path, { bigint: true });
    if (info.isDirectory()) return [info.dev, info.ino, info.birthtimeNs].join(':');
  } catch {
    // Do not send filesystem errors to the caller.
  }
  throw new Incompatible('workspace_changed');
}

export function digest(bytes: Buffer | string) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function latestLaunch(entries: SessionEntry[]) {
  const marker = entries.findLast(
    (entry) => entry.type === 'custom' && entry.customType === 'dispatch-session',
  );
  if (marker?.type !== 'custom' || !marker.data || typeof marker.data !== 'object')
    throw new Incompatible('session_mismatch');
  return marker.data as Record<string, unknown>;
}

type Previous = Omit<SessionBinding, 'scope' | 'expired'> & {
  job: string;
  turn: number;
  launch?: string;
  snapshot: string;
};

// A matching filename or header does not establish that this is the transcript
// committed at the end of the expected job. Check it before every use.
export function savedSession(binding: Previous) {
  const { sessionDir, thread, job, turn, workspace, launch, snapshot } = binding;
  try {
    const dir = realpathSync(sessionDir);
    const names = readdirSync(dir).filter((name) => name.endsWith('.jsonl'));
    if (!names.length) throw new Incompatible('session_missing');
    const file = join(dir, names[0]!);
    if (names.length !== 1 || !lstatSync(file).isFile()) throw new Incompatible('session_mismatch');
    // Pi discovery suppresses read errors. Read the sole candidate directly
    // so an inaccessible file remains distinct from a different session.
    const bytes = readFileSync(file);
    if (digest(bytes) !== snapshot) throw new Incompatible('session_mismatch');
    const parsed = parseSessionEntries(bytes.toString('utf8'));
    const header = parsed[0];
    if (header?.type !== 'session' || header.id !== thread || realpathSync(header.cwd) !== dir)
      throw new Incompatible('session_mismatch');
    const entries = parsed.filter((entry) => entry.type !== 'session');
    const prior = latestLaunch(entries);
    if (
      prior.thread !== thread ||
      prior.job !== job ||
      prior.turn !== turn ||
      (launch !== undefined && prior.launch !== launch)
    )
      throw new Incompatible('session_mismatch');
    if (prior.workspace !== workspace || prior.workspaceId !== workspaceId(workspace))
      throw new Incompatible('workspace_changed');
    return { file, bytes, entries, prior };
  } catch (e) {
    if (e instanceof Incompatible) throw e;
    throw new Incompatible(
      (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'session_missing' : 'session_unavailable',
    );
  }
}

export function resumeIssue(binding: Previous & { launch: string }): string | undefined {
  try {
    savedSession(binding);
  } catch (e) {
    return e instanceof Incompatible ? e.message : 'session_unavailable';
  }
}
