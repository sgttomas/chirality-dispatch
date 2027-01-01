// Process-group leader. No inherited T3 configuration, service secrets or user home.
import { RpcClient, SettingsManager } from '@earendil-works/pi-coding-agent';
import { fileURLToPath } from 'node:url';
import { writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { assignment, role, type Order } from './register.ts';

import { task, toolFor, steeringText, type Control, type Turn } from './review.ts';
export type { Order } from './register.ts';
export type { Interaction } from './review.ts';
export type Launch = {
  session?: { id: string; work: string; resume: boolean; action: Turn['action'] };
  mode: Order['mode'];
  baseUrl: string;
  model: string;
  apiKey: string;
};
const send = (kind: string, detail?: unknown) => {
  if (process.connected) process.send?.({ kind, detail });
};
let cancelling = false;
let pi: RpcClient | undefined;
let accepted = false;
let settled = false;
let cancelled = false;
let finalText: string | undefined;
let lastStop: string | undefined;
let lookups = 0;
let forbidden = false;
let stopping = false;
async function finish(failure?: string) {
  if (stopping) return;
  stopping = true;
  try {
    await pi?.stop();
  } catch {
    failure = 'unconfirmed';
  }
  send('result', { answer: finalText, failure });
  if (process.connected) process.disconnect();
}
async function stop() {
  if (cancelling) return;
  cancelling = true;
  try {
    if (pi && accepted && !settled) await pi.abort();
  } catch {
    await finish('unconfirmed');
    return;
  }
  await finish();
}
process.on('disconnect', () => {
  if (!stopping) void stop();
});
let instruction: string | undefined;
let controls = Promise.resolve();
async function deliver(msg: Control) {
  if (cancelling || stopping || !pi) return;
  if (msg.type === 'steer') {
    instruction = steeringText(msg.focus);
    if ((await pi.steer(instruction)) !== 'queued') throw Error('Not queued');
    send('steer_queued');
  } else {
    const value = msg.type === 'answer' ? msg.selection : msg.effect;
    writeFileSync('reply.tmp', JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    renameSync('reply.tmp', 'reply.json');
  }
}
process.on('message', (msg: Launch | Control | 'cancel') => {
  if (msg === 'cancel') {
    void stop();
    return;
  }
  if ('type' in msg) {
    controls = controls.then(() => deliver(msg)).catch(() => finish('unconfirmed'));
    return;
  }
  void run(msg).catch(() => finish(accepted || settled ? 'unconfirmed' : 'worker_error'));
});
async function run(config: Launch) {
  const { mode, baseUrl, model, apiKey, session } = config;
  const tool = session ? toolFor(session.action) : mode === 'lookup' ? 'lookup_register' : undefined;
  const home = process.cwd(),
    dir = join(home, 'agent');
  mkdirSync(dir, { mode: 0o700 });
  // Only the selected loopback model is configured. Never copy a user profile.
  const provider = {
    baseUrl,
    api: 'openai-completions',
    apiKey: '$DISPATCH_INFERENCE_KEY',
    authHeader: true,
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsReasoningEffort: true,
      maxTokensField: 'max_tokens',
    },
    models: [
      {
        id: model,
        name: model,
        input: ['text'],
        reasoning: true,
        thinkingLevelMap: { off: 'off' },
        contextWindow: 8192,
        maxTokens: 1024,
      },
    ],
  };
  writeFileSync(join(dir, 'models.json'), JSON.stringify({ providers: { local: provider } }), {
    mode: 0o600,
  });
  writeFileSync(
    join(dir, 'settings.json'),
    JSON.stringify({
      retry: { enabled: false, provider: { maxRetries: 0 } },
      compaction: { enabled: false },
      cacheWarming: 'off',
    }),
    { mode: 0o600 },
  );
  const cliPath = fileURLToPath(
    new URL('./cli.js', import.meta.resolve('@earendil-works/pi-coding-agent/rpc-entry')),
  );
  const extension = fileURLToPath(new URL('./lookup.ts', import.meta.url));
  const args = [
    '--offline',
    '--no-approve',
    ...(session ? ['--session-dir', session.work, '--session-id', session.id] : ['--no-session']),
    '--no-extensions',
    '--no-mcp',
    '--no-skills',
    '--no-prompt-templates',
    '--no-context-files',
    '--no-builtin-tools',
    '--extension',
    extension,
    '--system-prompt',
    role,
    '--thinking',
    'off',
    ...(tool ? ['--tools', tool] : ['--no-tools']),
  ];
  const client = (pi = new RpcClient({
    cliPath,
    cwd: session?.work ?? home,
    provider: 'local',
    model,
    args,
    env: { PI_CODING_AGENT_DIR: dir, DISPATCH_TOOL: tool ?? '', DISPATCH_INFERENCE_KEY: apiKey },
  }));
  let resolve!: () => void;
  const done = new Promise<void>((r) => {
    resolve = r;
  });
  client.onEvent((e) => {
    if (e.type === 'tool_execution_start') {
      if (e.toolName !== tool || ++lookups > 1 || Object.keys(e.args ?? {}).length) forbidden = true;
      send('tool', { allowed: !forbidden });
      if (!forbidden && tool === 'ask_register') send('question');
      if (!forbidden && tool === 'mark_reviewed') send('simulate');
    }
    if (e.type === 'tool_execution_end' && e.isError) forbidden = true;
    if (e.type === 'message_end' && e.message.role === 'user' && instruction) {
      const content = e.message.content;
      if (
        (typeof content === 'string'
          ? content
          : content.map((c) => (c.type === 'text' ? c.text : '')).join('')) === instruction
      )
        send('steer_delivered');
    }
    if (e.type === 'message_end' && e.message.role === 'assistant') {
      lastStop = e.message.stopReason;
      finalText = e.message.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('');
      send('model_turn', {
        stop: lastStop,
        input: e.message.usage.input,
        output: e.message.usage.output,
      });
    }
    if (e.type === 'agent_settled') {
      settled = true;
      cancelled = e.aborted;
      resolve();
    }
  });
  await client.start();
  if (cancelling) return;
  const status = await client.getState();
  const settings = SettingsManager.create(session?.work ?? home, dir, { projectTrusted: true });
  if (
    status.model?.provider !== 'local' ||
    status.model?.id !== model ||
    status.model.baseUrl !== baseUrl ||
    status.thinkingLevel !== 'off' ||
    status.autoCompactionEnabled ||
    settings.getRetryEnabled() ||
    settings.getProviderRetrySettings().maxRetries !== 0 ||
    settings.getCacheWarmingMode() !== 'off'
  )
    return finish('worker_error');
  send('startup', { providerRetries: 0 });
  if (cancelling) return;
  if (session) {
    if (
      status.sessionId !== session.id ||
      !status.sessionFile ||
      session.resume !== status.messageCount > 0
    )
      return finish('worker_error');
    send('session', { resumed: session.resume, priorMessages: status.messageCount });
  }
  let disposition;
  try {
    disposition = await client.prompt(session ? task(session.action) : assignment(mode));
  } catch {
    return finish('unconfirmed');
  }
  if (disposition !== 'started') return finish('unconfirmed');
  accepted = true;
  send('started');
  await done;
  if (cancelling) return;
  send('settled');
  if (cancelled || lastStop === 'error' || lastStop === 'aborted') return finish('worker_error');
  if (forbidden || lookups !== (tool ? 1 : 0)) return finish('invalid_tool');
  if (lastStop !== 'stop') return finish('invalid_answer');
  await finish();
}
