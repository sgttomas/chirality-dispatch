import { McpServer } from '@modelcontextprotocol/server';
import { taskViews } from '../threads/result.ts';
import type { Dispatch } from '../dispatch.ts';
import { submission, taskJob, statusRequest, resultRequest } from './protocol.ts';

function respond(call: () => object) {
  let result: object;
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

export function taskTools(dispatch: Dispatch, scope: string) {
  const server = new McpServer({ name: 'chirality-dispatch-task', version: '1.0.0' });
  const views = taskViews(dispatch.ledger, scope);
  server.registerTool(
    'start_task',
    {
      description:
        'Submit one new TASK. Retry the exact request and key to recover its receipt. Set queue true to allow waiting.',
      inputSchema: submission,
    },
    ({ client_request_id, ...input }) =>
      respond(() => dispatch.submitTask(scope, client_request_id, input)),
  );
  server.registerTool(
    'task_status',
    {
      description: 'Read status by job_id or look up the exact original request without submitting it.',
      inputSchema: statusRequest,
      annotations: { readOnlyHint: true },
    },
    ({ job_id, request }) =>
      respond(() => {
        if (!request) return views.status(job_id!);
        const { client_request_id, ...input } = request;
        return views.lookup(client_request_id, input);
      }),
  );
  server.registerTool(
    'task_result',
    {
      description:
        'Read the complete worker return by default. For a page, supply offset 0 then each returned next value. Check complete and stop.',
      inputSchema: resultRequest,
      annotations: { readOnlyHint: true },
    },
    ({ job_id, offset }) => respond(() => views.result(job_id, offset)),
  );
  server.registerTool(
    'cancel_task',
    {
      description: 'Withdraw a TASK. Check status until cleanup finishes or local review is required.',
      inputSchema: taskJob,
    },
    ({ job_id }) => respond(() => dispatch.cancelTask(scope, job_id)),
  );
  return server;
}
