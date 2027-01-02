import { channel } from 'node:diagnostics_channel';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SettingsManager, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { z } from 'zod';
import { taskInput } from '../brief/index.ts';
import { readSource, readMaterial } from './materials.ts';
import { registerAsk } from './directions.ts';
import { checkpoint } from './compaction.ts';
import { measurements } from '../inference/measurements.ts';
import { requestStarted, requestReceived } from '../inference/receipts.ts';

export { readSource };

export default function taskTools(pi: ExtensionAPI) {
  const workspace = process.env.DISPATCH_WORKSPACE!;
  const launch = JSON.parse(process.env.DISPATCH_TURN!);
  const usage = measurements(launch.model, (data) => pi.appendEntry('dispatch-measurement', data));
  const requests = channel('undici:request:create');
  let endpoint: string | undefined;
  function created(message: unknown) {
    // A diagnostics subscriber must never throw into the transport.
    try {
      const { request } = message as { request: { method: string; origin: string; path: string } };
      if (request.method === 'POST' && request.origin + request.path === endpoint)
        usage.request(performance.now());
    } catch {
      // A missing request boundary cannot supply a timestamp.
    }
  }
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
    // Pi's payload hook precedes retry. Observe the HTTP client creating
    // each request in this isolated process, including headerless ones.
    if (ctx.model) endpoint = new URL(ctx.model.baseUrl + '/chat/completions').href;
    requests.subscribe(created);
    const tools = pi.getActiveTools();
    const definitions = pi.getAllTools();
    pi.appendEntry('dispatch-session', {
      ...launch,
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
  pi.on('session_shutdown', () => {
    requests.unsubscribe(created);
  });
  let attempt = 0;
  pi.on('before_provider_request', () => {
    requestStarted();
    // Close any abandoned invocation before advancing the supervisor's ordinal.
    usage.begin(++attempt);
    pi.appendEntry('dispatch-attempt', { attempt, phase: 'start' });
  });
  pi.on('after_provider_response', (e) => {
    const requestId =
      e.status === 200 ? z.uuid().safeParse(e.headers['x-omlx-request-id']).data : undefined;
    requestReceived(requestId ?? '');
    pi.appendEntry('dispatch-attempt', { attempt, phase: 'response', requestId });
    usage.response(e.status, e.headers['x-omlx-request-id']);
  });
  pi.on('provider_stream_event', (e) => {
    usage.frame(
      e.data,
      performance.now(),
      e.provider === 'local' && e.api === 'openai-completions' && e.model === launch.model,
    );
  });
  pi.on('message_end', ({ message }) => {
    if (message.role === 'assistant')
      usage.end(['stop', 'toolUse', 'length'].includes(message.stopReason));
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
