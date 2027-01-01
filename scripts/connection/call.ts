import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const request = z.strictObject({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()),
});

async function call() {
  const args = process.argv.slice(2);
  if (args.length !== 3) return { status: 'invalid_connection' };
  const parts: Buffer[] = [];
  for await (const part of process.stdin) parts.push(part);
  const input = request.parse(JSON.parse(Buffer.concat(parts).toString()));
  const client = new Client({ name: 'dispatch-project-caller', version: '1.0.0' });
  try {
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [fileURLToPath(new URL('./task.ts', import.meta.url)), ...args],
        stderr: 'ignore',
      }),
    );
    const result = await client.callTool(input);
    if (result.isError || !result.structuredContent) return { status: 'invalid_request' };
    return result.structuredContent;
  } finally {
    await client.close();
  }
}

const result = await call().catch(() => ({ status: 'unavailable' }));
process.stdout.write(JSON.stringify(result) + '\n');
