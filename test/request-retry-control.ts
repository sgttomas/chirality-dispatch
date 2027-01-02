import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { observe, sequenceEvents } from '../src/pi/execute.ts';
import type { TaskLaunch } from '../src/pi/protocol.ts';
import { prepare, verify } from '../src/pi/startup.ts';

process.once('message', async (launch: TaskLaunch) => {
  const home = process.cwd();
  const client = prepare(launch, home);
  const file = join(home, 'agent', 'settings.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(settings.retry, { enabled: false, provider: { maxRetries: 0 } });
  settings.retry.provider.maxRetries = 1;
  writeFileSync(file, JSON.stringify(settings));
  await client.start();
  try {
    await assert.rejects(verify(client, launch), { message: 'provider_retry_changed' });
    process.send?.('refused');
    const [command] = await once(process, 'message');
    assert.equal(command, 'exercise');
    const emit = sequenceEvents(launch, (event) => process.send?.(event));
    client.onEvent((e) => {
      const observation = observe(e);
      if (observation) emit(observation);
    });
    await client.promptAndWait(launch.brief.input.brief, undefined, 15000);
  } finally {
    await client.stop();
    process.disconnect();
  }
});
