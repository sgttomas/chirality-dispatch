import { appendFileSync } from 'node:fs';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { records, role } from './register.ts';
import { selected, selection } from './review.ts';

// A one-use rendezvous in the worker's private, ephemeral home. Neither path
// nor file contents are supplied by the model. The parent publishes by rename.
async function reply(signal?: AbortSignal) {
  const path = join(process.env.HOME!, 'reply.json');
  while (!signal?.aborted) {
    try {
      return JSON.parse(await readFile(path, 'utf8')) as unknown;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    await delay(40, undefined, { signal });
  }
  throw new Error('Withdrawn');
}
const descriptions = {
  lookup_register: 'Return the synthetic register once. No arguments.',
  ask_register:
    'Ask the coordinator which records to check and return the selected register once. No arguments.',
  mark_reviewed: 'Submit one marker to the synthetic review ledger. No arguments.',
};
export default function dispatchProfile(pi: ExtensionAPI) {
  const file = join(process.env.HOME!, 'requests');
  pi.on('before_provider_request', () => {
    appendFileSync(file, 'start\n', { mode: 0o600 });
  });
  pi.on('after_provider_response', (e) => {
    const rid = e.headers['x-omlx-request-id'];
    appendFileSync(
      file,
      (e.status === 200 && rid && /^[a-fA-F0-9-]{36}$/.test(rid) ? rid : 'missing') + '\n',
      { mode: 0o600 },
    );
  });
  pi.on('before_agent_start', (event) => {
    event.systemPromptOptions.forceSystemPrompt = role;
  });
  const name = process.env.DISPATCH_TOOL;
  if (name !== 'lookup_register' && name !== 'ask_register' && name !== 'mark_reviewed') return;
  let used = false;
  pi.registerTool({
    name,
    label: 'Synthetic register',
    description: descriptions[name],
    parameters: Type.Object({}, { additionalProperties: false }),
    async execute(_call, args, signal) {
      if (used || Object.keys(args).length !== 0) throw new Error('Tool unavailable');
      used = true;
      const value =
        name === 'lookup_register'
          ? records
          : name === 'ask_register'
            ? selected(selection.parse(await reply(signal)))
            : { receipt: await reply(signal) };
      return { content: [{ type: 'text', text: JSON.stringify(value) }], details: {} };
    },
  });
}
