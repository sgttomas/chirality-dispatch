import { createServer } from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/server';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import { z } from 'zod';
import type { Dispatch } from './dispatch.ts';
import type { View } from './ledger.ts';
import { action, selection, focus } from './review.ts';
import { submission } from './register.ts';

import { scopeOf, type Client } from './service/identity.ts';
import { taskPath } from './service/protocol.ts';
import { taskTools } from './service/catalogue.ts';
import type { SessionSource } from './threads/read.ts';

export function hash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
const job = z.strictObject({ job_id: z.uuid() });
function response(call: () => View) {
  let result: View;
  try {
    result = call();
  } catch {
    result = { status: 'unavailable' };
  }
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(result) }],
    structuredContent: { ...result },
  };
}
function tools(d: Dispatch, scope: string) {
  const s = new McpServer({ name: 'chirality-dispatch', version: '0.3.0' });
  s.registerTool(
    'submit_job',
    {
      description:
        'Check the synthetic demo-01 register locally. Reuse client_request_id on retry. Supply optional priority (urgent, normal, background) to queue when busy. Otherwise retry a busy refusal later. Use inline for no tools or lookup for one local lookup. Interactive review pauses for a scope answer.',
      inputSchema: submission,
    },
    (args) => response(() => d.submit(scope, args)),
  );
  s.registerTool(
    'get_job',
    {
      description: 'Retrieve state and verified counts for this job, including after reconnecting.',
      inputSchema: job,
      annotations: { readOnlyHint: true },
    },
    (args) => response(() => d.get(scope, args.job_id)),
  );
  s.registerTool(
    'cancel_job',
    {
      description:
        'Withdraw this job. Read its status until cleanup is confirmed or local reconciliation is required.',
      inputSchema: job,
    },
    (args) => response(() => d.cancel(scope, args.job_id)),
  );
  s.registerTool(
    'steer_job',
    {
      description:
        'Narrow a waiting review to basis or revisions before answering. One steering choice per review.',
      inputSchema: job.extend({ focus }),
    },
    (args) => response(() => d.steer(scope, args.job_id, args.focus)),
  );
  s.registerTool(
    'answer_job',
    {
      description: 'Answer the worker’s select_records question. Choose all_records or exclude_r4.',
      inputSchema: job.extend({ selection }),
    },
    (args) => response(() => d.answer(scope, args.job_id, args.selection)),
  );
  s.registerTool(
    'follow_up',
    {
      description:
        'Queue or resume one verified review session. Recheck both categories, or simulate one synthetic marker. Always use a new client_request_id for new work.',
      inputSchema: job.extend({
        client_request_id: submission.shape.client_request_id,
        priority: submission.shape.priority,
        action,
      }),
    },
    (args) =>
      response(() => d.follow(scope, args.job_id, args.client_request_id, args.action, args.priority)),
  );
  return s;
}
export function listener(d: Dispatch, clients: Client[], publicHost?: string, source?: SessionSource) {
  const hosts = new Set(['localhost', '127.0.0.1', publicHost].filter(Boolean));
  return createServer(
    { requestTimeout: 15000, headersTimeout: 10000, maxHeaderSize: 16384 },
    async (req, res) => {
      const fail = (code: number) => {
        if (!res.headersSent) res.writeHead(code);
        res.end();
      };
      const task = req.url === taskPath;
      if (!task && req.url !== '/mcp') return fail(404);
      if (!hosts.has(req.headers.host?.split(':')[0]) || req.headers.origin) return fail(403);
      const token = /^Bearer ([a-zA-Z0-9_-]{32,128})$/.exec(req.headers.authorization ?? '')?.[1];
      const match =
        token &&
        clients.find((c) =>
          timingSafeEqual(Buffer.from(hash(token), 'hex'), Buffer.from(c.sha256, 'hex')),
        );
      if (!match) return fail(401);
      if (task && !match.task) return fail(403);
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return fail(405);
      }
      try {
        const parts: Buffer[] = [];
        let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > (task ? 1048576 : 32768)) return fail(413);
          parts.push(part);
        }
        const input = JSON.parse(Buffer.concat(parts).toString());
        const disconnected = new AbortController();
        const s = task
          ? taskTools(d, scopeOf(match), source, disconnected.signal)
          : tools(d, scopeOf(match));
        const transport = new NodeStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });
        res.once('close', () => {
          disconnected.abort();
          void s.close().catch(() => {});
        });
        await s.connect(transport);
        await transport.handleRequest(req, res, input);
      } catch {
        fail(400);
      }
    },
  );
}
