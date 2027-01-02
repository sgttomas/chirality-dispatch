import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SettingsManager, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { z } from 'zod';
import { taskInput } from '../brief/index.ts';
import { readSource, readMaterial } from './materials.ts';
import { registerAsk } from './directions.ts';
import { checkpoint } from './compaction.ts';
import { requestStarted, requestReceived } from '../inference/receipts.ts';

export { readSource };

export default function taskTools(pi: ExtensionAPI) {
  const workspace = process.env.DISPATCH_WORKSPACE!;
  const materials =
    process.env.DISPATCH_MATERIALS === '1'
      ? taskInput.shape.materials.parse(
          JSON.parse(readFileSync(join(process.env.PI_CODING_AGENT_DIR!, 'materials.json'), 'utf8')),
        )
      : undefined;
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
      materials,
      tools,
      schemas: tools.map((name) => {
        const tool = definitions.find((definition) => definition.name === name)!;
        return { name, description: tool.description, parameters: tool.parameters };
      }),
      agentRetry: settings.getRetryEnabled(),
      providerRetries: settings.getProviderRetrySettings().maxRetries,
      compaction: settings.getCompactionEnabled(),
      keepRecentTokens: settings.getCompactionKeepRecentTokens(ctx.model),
      reserveTokens: settings.getCompactionReserveTokens(ctx.model),
      warming: settings.getCacheWarmingMode(),
    });
  });
  pi.on('session_before_compact', (e) => {
    if (e.reason !== 'manual') return;
    // Do not fall through to Pi's separate summarizer inference on failure.
    try {
      const marker = e.branchEntries.at(-1);
      if (marker?.type === 'custom' && marker.customType === 'dispatch-session')
        return {
          compaction: {
            firstKeptEntryId: marker.id,
            tokensBefore: e.preparation.tokensBefore,
            summary: checkpoint(e.branchEntries),
          },
        };
    } catch {
      // An unsupported transcript cannot be safely condensed.
    }
    return { cancel: true };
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
      if (materials) return readMaterial(workspace, args.path, materials);
      try {
        const text = await readSource(workspace, args.path);
        return { content: [{ type: 'text', text }], details: { path: args.path } };
      } catch {
        throw Error('Project file unavailable');
      }
    },
  });
}
