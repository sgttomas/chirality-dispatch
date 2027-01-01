import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { observe, sequenceEvents } from '../src/pi/execute.ts';
import type { TaskLaunch } from '../src/pi/protocol.ts';
import { prepare, verify } from '../src/pi/startup.ts';

process.once('message', async (launch: TaskLaunch) => {
  const home = process.cwd();
  const client = prepare(launch, home);
  const file = join(home, 'agent', 'settings.json');
  writeFileSync(
    file,
    JSON.stringify({
      ...JSON.parse(readFileSync(file, 'utf8')),
      compaction: { enabled: true, reserveTokens: 8191, keepRecentTokens: 10 },
    }),
  );
  await client.start();
  try {
    await assert.rejects(verify(client, launch));
    const emit = sequenceEvents(launch, (detail) => process.send?.({ kind: 'event', detail }));
    client.onEvent((e) => {
      const event = observe(e);
      if (event) emit(event);
    });
    await client.promptAndWait('One '.repeat(200));
    await client.promptAndWait('Two '.repeat(200));
  } finally {
    await client.stop();
    process.disconnect();
  }
});
