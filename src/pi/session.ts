import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseSessionEntries, SessionManager } from '@earendil-works/pi-coding-agent';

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
