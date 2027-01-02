import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';
import { bindEffect, runEffect } from '../src/pi/effects.ts';

// Injected by the local executor test only. The writer observes every mutation
// and can stop a call on either side of the write, independently of receipts.
export default function fixture(pi: ExtensionAPI) {
  const name = 'mutate';
  async function invoke(operation: string, parent?: string) {
    const call = bindEffect(operation, name, parent);
    async function step(phase: string) {
      const response = await fetch(process.env.DISPATCH_FIXTURE_WRITER!, {
        method: 'POST',
        redirect: 'error',
        body: JSON.stringify({ call, phase }),
      });
      if (phase === 'write' && response.status === 409) return 'failed';
      if (response.status !== 200) throw Error('Writer unavailable');
      return 'applied';
    }
    await step('before_grant');
    const result = await runEffect(pi, call, async () => {
      await step('after_grant');
      const outcome = await step('write');
      await step('before_receipt');
      return outcome;
    });
    if (result !== 'applied') throw Error('Writer refused');
  }
  pi.registerTool({
    name,
    label: 'Synthetic writer',
    description: 'Exercise the synthetic writer.',
    parameters: Type.Object({ nested: Type.Optional(Type.Boolean()) }, { additionalProperties: false }),
    async execute(id, args) {
      await invoke(id);
      if (args.nested) await invoke(id + ':child', id);
      return { content: [{ type: 'text', text: 'Applied' }], details: {} };
    },
  });
}
