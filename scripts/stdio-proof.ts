import type { View } from '../src/ledger.ts';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
const registered = process.argv[2] === '--command';
const transport = new StdioClientTransport({
  command: registered ? process.argv[3]! : process.execPath,
  args: registered
    ? process.argv.slice(4)
    : [fileURLToPath(new URL('./t3.ts', import.meta.url)), ...process.argv.slice(2)],
});
const client = new Client({ name: 'dispatch-stdio-test', version: '0.3.0' });
try {
  await client.connect(transport);
  assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), [
    'answer_job',
    'cancel_job',
    'follow_up',
    'get_job',
    'steer_job',
    'submit_job',
  ]);
  const r = await client.callTool({
    name: 'submit_job',
    arguments: { packet: 'demo-01', mode: 'lookup', client_request_id: randomUUID() },
  });
  const id = (r.structuredContent as View).job_id;
  assert.ok(id);
  console.log('accepted', id);
  for (let i = 0; i < 100; i++) {
    const v = (await client.callTool({ name: 'get_job', arguments: { job_id: id } }))
      .structuredContent as View;
    if (!['accepted', 'running', 'draining'].includes(String(v.status))) {
      console.log(v);
      assert.equal(v.status, 'completed');
      assert.deepEqual(v.findings, { missing_basis: 1, revision_conflicts: 2 });
      break;
    }
    if (i === 99) throw Error('Still running');
    await wait(500);
  }
} finally {
  await client.close();
}
