import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';
import type { View } from '../src/ledger.ts';
export async function connect(url: string, token: string) {
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== 'https:' &&
    !(endpoint.protocol === 'http:' && endpoint.hostname === '127.0.0.1')
  )
    throw Error('Remote MCP requires HTTPS');

  const transport = new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers: { authorization: 'Bearer ' + token }, redirect: 'error' },
  });
  return use(transport);
}
export function connectStdio(url: string, file: string) {
  return use(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('./t3.ts', import.meta.url)), url, file],
    }),
  );
}
async function use(transport: StreamableHTTPClientTransport | StdioClientTransport) {
  const client = new Client({ name: 'dispatch-proof', version: '0.2.0' });
  try {
    await client.connect(transport);
  } catch (e) {
    await client.close();
    throw e;
  }
  return {
    list: async () => (await client.listTools()).tools.map((t) => t.name),
    call: async (name: string, args: Record<string, unknown>) => {
      const response = await client.callTool({ name, arguments: args });
      if (response.isError || !response.structuredContent) throw Error('Invalid tool result');
      return response.structuredContent as View;
    },
    close: () => client.close(),
  };
}
