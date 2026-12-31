import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { records, role } from './register.ts';

export default function dispatchProfile(pi: ExtensionAPI) {
  pi.on('before_agent_start', (event) => {
    event.systemPromptOptions.forceSystemPrompt = role;
  });
  if (process.env.DISPATCH_MODE !== 'lookup') return;
  let used = false;
  pi.registerTool({
    name: 'lookup_register',
    label: 'Lookup',
    description: 'Return the synthetic register once. No arguments.',
    parameters: Type.Object({}, { additionalProperties: false }),
    async execute(_call, args) {
      if (used || Object.keys(args).length !== 0) throw new Error('lookup unavailable');
      used = true;
      return { content: [{ type: 'text', text: JSON.stringify(records) }], details: {} };
    },
  });
}
