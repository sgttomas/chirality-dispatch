// A private credential file keeps the generated token out of T3 settings,
// provider command lines, and source control. No worker state lives here.
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { lstatSync, readFileSync } from 'node:fs';

const [endpoint, path] = process.argv.slice(2);
if (!endpoint || !path) throw Error('Expected Dispatch HTTPS URL and path of token file');
const url = new URL(endpoint);
const stat = lstatSync(path);
if (
  url.protocol !== 'https:' ||
  url.pathname !== '/mcp' ||
  url.username ||
  url.password ||
  !stat.isFile() ||
  stat.mode & 0o077 ||
  stat.uid !== process.getuid?.()
)
  throw Error('Expected private Dispatch credentials');
const token = readFileSync(path, 'utf8').trim();
const local = new StdioServerTransport();
const upstream = new StreamableHTTPClientTransport(url, {
  requestInit: { headers: { Authorization: 'Bearer ' + token }, redirect: 'error' },
});
upstream.onmessage = (msg) => {
  void local.send(msg);
};
local.onmessage = (msg) => {
  void upstream.send(msg).catch(() => {
    if ('id' in msg && msg.id != null)
      void local.send({
        jsonrpc: '2.0',
        id: msg.id,
        error: {
          code: -32603,
          message: 'Dispatch unavailable. Check any accepted request before resubmitting.',
        },
      });
  });
};
process.stdin.once('end', () => {
  void upstream.close();
});
await upstream.start();
await local.start();
