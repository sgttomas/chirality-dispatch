import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { DEFAULT_COMPACTION_SETTINGS, RpcClient } from '@earendil-works/pi-coding-agent';
import { compat, fallback, identity, stage, verifyLoaded } from './resume.ts';
import { Incompatible, latestLaunch } from './session.ts';
import { validateEndpoint } from '../activity.ts';
import { resolvedBrief } from '../brief/index.ts';
import type { Observation, TaskLaunch } from './protocol.ts';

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
  if (launch.resume ? launch.turn < 2 : launch.turn !== 1) throw new Incompatible('session_mismatch');
  const resumeFile = launch.resume ? stage(launch, home) : undefined;
  if (!resumeFile) mkdirSync(sessionDir, { mode: 0o700 });
  const agentDir = join(home, 'agent');
  mkdirSync(agentDir, { mode: 0o700 });
  const materials = brief.input.materials ?? brief.inheritedMaterials;
  if (materials)
    writeFileSync(join(agentDir, 'materials.json'), JSON.stringify(materials), {
      mode: 0o600,
      flag: 'wx',
    });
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
    // Only a verified resume can request manual compaction. Give its
    // extension the complete prior turn even on small-context models.
    compaction: launch.resume ? { enabled: false, keepRecentTokens: 0 } : { enabled: false },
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
  const client = new RpcClient({
    cliPath,
    cwd: sessionDir,
    provider: 'local',
    model,
    args: [
      '--offline',
      '--no-approve',
      '--session-dir',
      sessionDir,
      ...(resumeFile ? ['--session', resumeFile] : ['--session-id', thread]),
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
      DISPATCH_MATERIALS: materials ? '1' : '0',
      DISPATCH_TURN: JSON.stringify(identity(launch)),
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
  return Object.assign(client, { resumeFile });
}

export async function verify(
  client: RpcClient & { resumeFile?: string },
  launch: TaskLaunch,
): Promise<Extract<Observation, { kind: 'session' }>> {
  const { brief, model, baseUrl, thread, sessionDir, limits = fallback } = launch;
  const state = await client.getState();
  const profile = state.model;
  const { entries } = await client.getEntries();
  if (!profile || profile.id !== model || model !== brief.model) throw new Incompatible('model_changed');
  if (
    profile.provider !== 'local' ||
    profile.baseUrl !== baseUrl ||
    profile.api !== 'openai-completions' ||
    profile.contextWindow !== limits.contextWindow ||
    profile.maxTokens !== limits.maxTokens ||
    !isDeepStrictEqual(profile.compat, compat) ||
    !profile.reasoning
  )
    throw new Incompatible('provider_changed');
  if (profile.thinkingLevelMap?.[brief.effort] !== brief.effort || state.thinkingLevel !== brief.effort)
    throw new Incompatible('effort_changed');
  if (state.sessionId !== thread || !state.sessionFile || state.pendingMessageCount !== 0)
    throw new Incompatible('session_mismatch');
  if (launch.resume) {
    if (!client.resumeFile || realpathSync(state.sessionFile) !== realpathSync(client.resumeFile))
      throw new Incompatible('session_mismatch');
    await verifyLoaded(client, launch, entries);
  } else if (
    realpathSync(dirname(state.sessionFile)) !== realpathSync(sessionDir) ||
    state.messageCount !== 0
  )
    throw new Incompatible('session_mismatch');
  const settings = latestLaunch(entries);
  const expected = identity(launch);
  if (settings.workspace !== brief.workspace || settings.workspaceId !== expected.workspaceId)
    throw new Incompatible('workspace_changed');
  if (Object.entries(expected).some(([key, value]) => settings[key] !== value))
    throw new Incompatible('session_mismatch');
  if (!isDeepStrictEqual(settings.tools, launch.fixture ? [launch.fixture.name] : brief.tools))
    throw new Incompatible('tools_changed');
  if (!isDeepStrictEqual(settings.materials, brief.input.materials ?? brief.inheritedMaterials))
    throw new Incompatible('materials_changed');
  if (settings.agentRetry !== false) throw new Incompatible('agent_retry_changed');
  if (settings.providerRetries !== 0) throw new Incompatible('provider_retry_changed');
  if (
    state.autoCompactionEnabled ||
    settings.compaction !== false ||
    settings.reserveTokens !== DEFAULT_COMPACTION_SETTINGS.reserveTokens ||
    settings.keepRecentTokens !== (launch.resume ? 0 : DEFAULT_COMPACTION_SETTINGS.keepRecentTokens)
  )
    throw new Incompatible('compaction_changed');
  if (settings.warming !== 'off') throw new Incompatible('warming_changed');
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
