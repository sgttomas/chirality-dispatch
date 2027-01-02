import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { SettingsManager, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { z } from 'zod';
import { registerAsk } from './directions.ts';
import { requestStarted, requestReceived } from '../inference/receipts.ts';

export async function readSource(workspace: string, path: string) {
  if (!path || isAbsolute(path) || path.split('/').includes('..')) throw Error('Invalid path');
  const file = join(await realpath(workspace), path);
  if ((await realpath(file)) !== file) throw Error('Invalid path');
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await handle.stat()).isFile()) throw Error('Invalid type');
    return await handle.readFile('utf8');
  } finally {
    await handle.close();
  }
}

export default function taskTools(pi: ExtensionAPI) {
  const workspace = process.env.DISPATCH_WORKSPACE!;
  pi.on('session_start', (_, ctx) => {
    const settings = SettingsManager.create(ctx.cwd, process.env.PI_CODING_AGENT_DIR, {
      projectTrusted: ctx.isProjectTrusted(),
    });
    if (settings.drainErrors().length) throw Error('Invalid settings');
    const tools = pi.getActiveTools();
    const definitions = pi.getAllTools();
    pi.appendEntry('dispatch-session', {
      ...JSON.parse(process.env.DISPATCH_TURN!),
      workspace,
      tools,
      schemas: tools.map((name) => {
        const tool = definitions.find((definition) => definition.name === name)!;
        return { name, description: tool.description, parameters: tool.parameters };
      }),
      agentRetry: settings.getRetryEnabled(),
      providerRetries: settings.getProviderRetrySettings().maxRetries,
      compaction: settings.getCompactionEnabled(),
      warming: settings.getCacheWarmingMode(),
    });
  });
  pi.on('before_agent_start', (e) => {
    e.systemPromptOptions.forceSystemPrompt = process.env.DISPATCH_ROLE!;
  });
  let attempt = 0;
  pi.on('before_provider_request', () => {
    requestStarted();
    pi.appendEntry('dispatch-attempt', { attempt: ++attempt, phase: 'start' });
  });
  pi.on('after_provider_response', (e) => {
    const requestId =
      e.status === 200 ? z.uuid().safeParse(e.headers['x-omlx-request-id']).data : undefined;
    requestReceived(requestId ?? '');
    pi.appendEntry('dispatch-attempt', { attempt, phase: 'response', requestId });
  });
  if (process.env.DISPATCH_ASK) registerAsk(pi, process.env.DISPATCH_ASK);
  if (process.env.DISPATCH_READ !== '1') return;
  pi.registerTool({
    name: 'read',
    label: 'Read project file',
    description: 'Read one text file by its relative path in the assigned workspace.',
    parameters: Type.Object({ path: Type.String() }, { additionalProperties: false }),
    async execute(operation, args) {
      pi.appendEntry('dispatch-read', { operation, name: 'read', effect: 'read' });
      try {
        const text = await readSource(workspace, args.path);
        return { content: [{ type: 'text', text }], details: { path: args.path } };
      } catch {
        throw Error('Project file unavailable');
      }
    },
  });
}
