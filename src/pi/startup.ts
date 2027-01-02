import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { RpcClient } from '@earendil-works/pi-coding-agent';
import { validateEndpoint } from '../activity.ts';
import { resolvedBrief } from '../brief/index.ts';
import type { Observation, TaskLaunch } from './protocol.ts';

const compat = {
  supportsStore: false,
  supportsDeveloperRole: false,
  supportsReasoningEffort: true,
  maxTokensField: 'max_tokens',
};
const fallback = { contextWindow: 8192, maxTokens: 2048 };

export function prepare(launch: TaskLaunch, home: string) {
  const { model, baseUrl, apiKey, sessionDir, thread, limits = fallback, fixture } = launch;
  const brief = resolvedBrief.parse(launch.brief);
  const tools = fixture ? [fixture.name] : brief.tools;
  validateEndpoint(launch);
  if (
    model !== brief.model ||
    (brief.input.model !== undefined && brief.input.model !== model) ||
    (brief.input.effort !== undefined && brief.input.effort !== brief.effort) ||
    !Number.isSafeInteger(limits.contextWindow) ||
    !Number.isSafeInteger(limits.maxTokens) ||
    limits.maxTokens < 1 ||
    limits.maxTokens > limits.contextWindow
  )
    throw Error('Invalid launch');
  mkdirSync(sessionDir, { mode: 0o700 });
  const agentDir = join(home, 'agent');
  mkdirSync(agentDir, { mode: 0o700 });
  const provider = {
    baseUrl,
    api: 'openai-completions',
    apiKey: '$DISPATCH_INFERENCE_KEY',
    authHeader: true,
    compat,
    models: [
      {
        id: model,
        name: model,
        input: ['text'],
        reasoning: true,
        thinkingLevelMap: { [brief.effort]: brief.effort },
        contextWindow: limits.contextWindow,
        maxTokens: limits.maxTokens,
      },
    ],
  };
  const settings = {
    retry: { enabled: false, provider: { maxRetries: 0 } },
    compaction: { enabled: false },
    cacheWarming: 'off',
  };
  writeFileSync(join(agentDir, 'models.json'), JSON.stringify({ providers: { local: provider } }), {
    mode: 0o600,
    flag: 'wx',
  });
  writeFileSync(join(agentDir, 'settings.json'), JSON.stringify(settings), { mode: 0o600, flag: 'wx' });
  const cliPath = fileURLToPath(
    new URL('./cli.js', import.meta.resolve('@earendil-works/pi-coding-agent/rpc-entry')),
  );
  const extension = fileURLToPath(new URL('./extension.ts', import.meta.url));
  return new RpcClient({
    cliPath,
    cwd: sessionDir,
    provider: 'local',
    model,
    args: [
      '--offline',
      '--no-approve',
      '--session-dir',
      sessionDir,
      '--session-id',
      thread,
      '--no-extensions',
      '--no-mcp',
      '--no-skills',
      '--no-prompt-templates',
      '--no-context-files',
      '--no-builtin-tools',
      '--extension',
      extension,
      ...(fixture ? ['--extension', fixture.extension] : []),
      '--system-prompt',
      'TASK',
      '--thinking',
      brief.effort,
      ...(tools.length ? ['--tools', tools.join(',')] : ['--no-tools']),
    ],
    env: {
      HOME: home,
      PI_CODING_AGENT_DIR: agentDir,
      DISPATCH_WORKSPACE: brief.workspace,
      DISPATCH_ROLE: brief.duties + '\n\n' + brief.rules,
      DISPATCH_READ: brief.tools.includes('read') ? '1' : '0',
      DISPATCH_ASK: brief.tools.includes('ask')
        ? JSON.stringify({ thread, job: launch.job, turn: launch.turn, launch: launch.launch })
        : '',
      DISPATCH_INFERENCE_KEY: apiKey,
      ...(fixture
        ? {
            DISPATCH_EFFECT_BINDING: JSON.stringify({
              thread,
              job: launch.job,
              turn: launch.turn,
              launch: launch.launch,
            }),
            DISPATCH_FIXTURE_WRITER: fixture.url,
          }
        : {}),
    },
  });
}

export async function verify(
  client: RpcClient,
  launch: TaskLaunch,
): Promise<Extract<Observation, { kind: 'session' }>> {
  const { brief, model, baseUrl, thread, sessionDir, limits = fallback } = launch;
  const state = await client.getState();
  const profile = state.model;
  const { entries } = await client.getEntries();
  const settings = entries.find(
    (entry) => entry.type === 'custom' && entry.customType === 'dispatch-session',
  );
  if (
    !profile ||
    profile.id !== model ||
    model !== brief.model ||
    profile.provider !== 'local' ||
    profile.baseUrl !== baseUrl ||
    profile.api !== 'openai-completions' ||
    profile.contextWindow !== limits.contextWindow ||
    profile.maxTokens !== limits.maxTokens ||
    !isDeepStrictEqual(profile.compat, compat) ||
    !profile.reasoning ||
    profile.thinkingLevelMap?.[brief.effort] !== brief.effort ||
    state.thinkingLevel !== brief.effort ||
    state.autoCompactionEnabled ||
    state.sessionId !== thread ||
    !state.sessionFile ||
    realpathSync(dirname(state.sessionFile)) !== realpathSync(sessionDir) ||
    state.messageCount !== 0 ||
    state.pendingMessageCount !== 0 ||
    settings?.type !== 'custom' ||
    !isDeepStrictEqual(settings.data, {
      workspace: brief.workspace,
      tools: launch.fixture ? [launch.fixture.name] : brief.tools,
      agentRetry: false,
      providerRetries: 0,
      compaction: false,
      warming: 'off',
    })
  )
    throw Error('Unexpected Pi startup');
  return {
    origin: 'pi',
    kind: 'session',
    data: {
      session: state.sessionId,
      model: profile.id,
      effort: state.thinkingLevel,
      provider: 'local',
      agentRetry: false,
      providerRetries: 0,
      compaction: false,
      contextWindow: profile.contextWindow,
      maxTokens: profile.maxTokens,
    },
  };
}
