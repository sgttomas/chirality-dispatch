import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TaskLaunch } from '../src/pi/protocol.ts';
import { prepare, verify } from '../src/pi/startup.ts';

process.once('message', async ({ task, retries }: { task: TaskLaunch; retries: number }) => {
  const home = process.cwd();
  const client = prepare(task, home);
  const file = join(home, 'agent', 'settings.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(settings.retry.enabled, false);
  settings.retry.provider.maxRetries = retries;
  writeFileSync(file, JSON.stringify(settings));
  await client.start();
  try {
    if (retries) await assert.rejects(verify(client, task));
    else assert.equal((await verify(client, task)).data.providerRetries, 0);
    process.send?.({ verified: retries === 0 });
    const [proceed] = await once(process, 'message');
    assert.equal(proceed, 'exercise');
    await client.promptAndWait(task.brief.input.brief, undefined, 15000);
  } finally {
    await client.stop();
    process.disconnect();
  }
});
