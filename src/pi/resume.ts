import { closeSync, constants, fsyncSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  buildSessionContext,
  parseSessionEntries,
  type RpcClient,
  type SessionEntry,
} from '@earendil-works/pi-coding-agent';
import type { TaskLaunch } from './protocol.ts';
import { digest, Incompatible, latestLaunch, savedSession, workspaceId } from './session.ts';

export const compat = {
  supportsStore: false,
  supportsDeveloperRole: false,
  supportsReasoningEffort: true,
  maxTokensField: 'max_tokens',
};
export const fallback = { contextWindow: 8192, maxTokens: 2048 };

export function identity(config: TaskLaunch) {
  const { job, launch, thread, turn, brief, resume } = config;
  return {
    job,
    launch,
    thread,
    turn,
    ...(resume && { predecessor: resume.predecessor }),
    provider: digest(
      JSON.stringify([
        'local',
        'openai-completions',
        compat,
        (config.limits ?? fallback).contextWindow,
        (config.limits ?? fallback).maxTokens,
      ]),
    ),
    model: brief.model,
    effort: brief.effort,
    role: digest(JSON.stringify([brief.duties, brief.rules])),
    workspaceId: workspaceId(brief.workspace),
  };
}

export function predecessor(config: TaskLaunch) {
  const { thread, sessionDir, turn, brief, resume } = config;
  if (!resume || turn < 2) throw new Incompatible('session_mismatch');
  return savedSession({
    job: resume.predecessor,
    turn: turn - 1,
    thread,
    sessionDir,
    workspace: brief.workspace,
    snapshot: resume.snapshot,
  });
}

// Pi can create a new session even for an explicit path. Its startup extensions
// also append entries before the RPC client can check the effective settings.
// Isolate those writes until the loaded context and current launch both match.
export function stage(config: TaskLaunch, home: string) {
  const { bytes, prior } = predecessor(config);
  const current = identity(config);
  if (prior.model !== current.model) throw new Incompatible('model_changed');
  if (prior.effort !== current.effort) throw new Incompatible('effort_changed');
  if (prior.provider !== current.provider) throw new Incompatible('provider_changed');
  if (prior.role !== current.role) throw new Incompatible('instructions_changed');
  if (!isDeepStrictEqual(prior.tools, config.fixture ? [config.fixture.name] : config.brief.tools))
    throw new Incompatible('tools_changed');
  const copy = join(home, 'resume.jsonl');
  writeFileSync(copy, bytes, { flag: 'wx', mode: 0o600 });
  return copy;
}

export async function verifyLoaded(client: RpcClient, config: TaskLaunch, entries: SessionEntry[]) {
  const messages = await client.getMessages();
  const saved = predecessor(config);
  const expected = buildSessionContext(saved.entries).messages;
  if (
    !expected.length ||
    !isDeepStrictEqual(entries.slice(0, saved.entries.length), saved.entries) ||
    !isDeepStrictEqual(messages, expected)
  )
    throw new Incompatible('context_changed');
  const current = latestLaunch(entries.slice(saved.entries.length));
  if (!isDeepStrictEqual(current.schemas, saved.prior.schemas)) throw new Incompatible('tools_changed');
}

// Only the current worker owns the active turn. Open the existing file without
// O_CREAT and validate its precise prefix again through that descriptor.
export async function snapshot(client: RpcClient, config: TaskLaunch, signal: AbortSignal) {
  const { sessionFile, sessionId } = await client.getState();
  if (signal.aborted) return;
  const { entries } = await client.getEntries();
  if (signal.aborted) return;
  if (!sessionFile || sessionId !== config.thread) throw new Incompatible('session_mismatch');
  const bytes = readFileSync(sessionFile);
  const text = bytes.toString('utf8');
  const [header, ...persisted] = parseSessionEntries(text);
  if (
    !text.endsWith('\n') ||
    text.split('\n').length !== persisted.length + 2 ||
    header?.type !== 'session' ||
    header.id !== config.thread ||
    !isDeepStrictEqual(entries, persisted) ||
    latestLaunch(entries).launch !== config.launch
  )
    throw new Incompatible('session_mismatch');
  if (config.resume) {
    const prior = predecessor(config);
    const offset = prior.bytes.length;
    if (!bytes.subarray(0, offset).equals(prior.bytes) || bytes.length <= offset)
      throw new Incompatible('context_changed');
    const fd = openSync(prior.file, constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW);
    try {
      if (!readFileSync(fd).equals(prior.bytes)) throw new Incompatible('session_mismatch');
      if (signal.aborted) return;
      writeFileSync(fd, bytes.subarray(offset));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }
  return digest(bytes);
}
