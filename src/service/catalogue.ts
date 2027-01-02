import { McpServer } from '@modelcontextprotocol/server';
import { examine } from '../threads/examine.ts';
import { taskUsage } from '../threads/usage.ts';
import { progressView, taskViews } from '../threads/result.ts';
import { threadViews, type SessionSource } from '../threads/read.ts';
import type { Dispatch } from '../dispatch.ts';
import {
  submission,
  followSubmission,
  taskJob,
  waitRequest,
  waitDescription,
  statusRequest,
  resultRequest,
  findRequest,
  threadRequest,
  directRequest,
  directDescription,
  examineDescription,
  usageDescription,
} from './protocol.ts';

async function respond(call: () => object) {
  let result: object;
  try {
    result = await call();
  } catch {
    result = { status: 'unavailable' };
  }
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(result) }],
    structuredContent: { ...result },
  };
}

export function taskTools(
  dispatch: Dispatch,
  scope: string,
  source?: SessionSource,
  disconnected?: AbortSignal,
) {
  const server = new McpServer({ name: 'chirality-dispatch-task', version: '1.0.0' });
  const views = taskViews(dispatch.ledger, scope);
  const threads = threadViews(dispatch.ledger, scope, source, (job) =>
    dispatch.continuationIssue(scope, job),
  );
  server.registerTool(
    'direct_task',
    { description: directDescription, inputSchema: directRequest },
    (input) => respond(() => dispatch.directTask(scope, input)),
  );
  server.registerTool(
    'examine_task',
    { description: examineDescription, inputSchema: taskJob, annotations: { readOnlyHint: true } },
    ({ job_id }) => respond(() => examine(dispatch.ledger, scope, job_id)),
  );
  server.registerTool(
    'find_tasks',
    {
      description:
        'Find accessible TASKs, most recent activity first. Filter by brief substring, status and UTC since. Repeat filters with next as cursor to continue this search.',
      inputSchema: findRequest,
      annotations: { readOnlyHint: true },
    },
    (input) => respond(() => threads.find(input)),
  );
  server.registerTool(
    'read_thread',
    {
      description:
        'Read ordered TASK events by thread_id, optionally selecting kind or sequence. Repeat filters with next as cursor to continue, or position to read later changes. Concatenate fragment.text in offset order and parse the JSON for large events. Check history, session and continuation separately.',
      inputSchema: threadRequest,
      annotations: { readOnlyHint: true },
    },
    (input) => respond(() => threads.read(input)),
  );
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
    'follow_up_task',
    {
      description:
        'Request a new job in the same TASK thread. Take predecessor and expected_turn from read_thread.continuation. Retry the exact request and key to recover its receipt.',
      inputSchema: followSubmission,
    },
    ({ client_request_id, predecessor, expected_turn, ...input }) =>
      respond(() =>
        dispatch.followTask(scope, client_request_id, input, { predecessor, expected_turn }),
      ),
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
        if ('predecessor' in request) {
          const { client_request_id, predecessor, expected_turn, ...input } = request;
          return views.lookup(client_request_id, input, { predecessor, expected_turn });
        }
        const { client_request_id, ...input } = request;
        return views.lookup(client_request_id, input);
      }),
  );
  server.registerTool(
    'task_usage',
    { description: usageDescription, inputSchema: taskJob, annotations: { readOnlyHint: true } },
    ({ job_id }) => respond(() => taskUsage(dispatch.ledger, scope, job_id)),
  );
  server.registerTool(
    'wait_task',
    { description: waitDescription, inputSchema: waitRequest, annotations: { readOnlyHint: true } },
    (input, { mcpReq }) =>
      respond(async () => {
        const signal = disconnected ? AbortSignal.any([mcpReq.signal, disconnected]) : mcpReq.signal;
        return progressView(await dispatch.waitTask(scope, input, signal));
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
    ({ job_id, offset }) =>
      respond(() => {
        const result = views.result(job_id, offset);
        // Earlier project clients compare each page to cached metadata verbatim.
        // Preserve their wire format on answers that could have such a prefix.
        if (offset !== undefined && 'answer' in result && result.turn === 1 && !result.directions) {
          const { turn, ...page } = result;
          return page;
        }
        return result;
      }),
  );
  server.registerTool(
    'cancel_task',
    {
      description: 'Withdraw a TASK. Use wait_task to observe cleanup or a request for local review.',
      inputSchema: taskJob,
    },
    ({ job_id }) => respond(() => dispatch.cancelTask(scope, job_id)),
  );
  return server;
}
