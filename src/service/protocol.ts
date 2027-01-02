import { z } from 'zod';
import { taskInput } from '../brief/index.ts';

export { taskInput };
export const taskPath = '/task/v1/mcp';
export const examineDescription =
  'Examine one TASK job. Read its worker claims, recorded file comparisons, quotation checks, thread references and gaps. Missing thread history makes the examination partial even when the saved answer is complete. Use task_result for the full answer and read_thread for each call and result sequence. A matched quotation alone cannot validate a finding.';
export const taskJob = z.strictObject({ job_id: z.uuid() });
export const usageDescription =
  'Read one TASK turn by job_id. Inspect compaction, ordered inference requests, token counts, first_token_ms and separate queue_ms. Null means unavailable. Check history, gaps, pending requests and partial before comparing turns. Use find_tasks to locate another turn.';
export const waitRequest = taskJob.extend({
  until: z.enum(['input_or_completion', 'completion', 'change']).optional(),
  timeout_ms: z.int().min(0).max(25000).optional(),
  position: z.string().min(1).max(256).optional(),
});
export const waitDescription =
  'Wait for this job to ask a question or finish. Set until to completion to skip questions, or change for any journal update. Use timeout_ms 0 for immediate progress, otherwise wait up to 25000 ms (default 20000). Keep position for reconnects and repeat on timeout without resubmitting. Check changes for missed states. On terminal return use task_result for the full answer and examine_task for checks and gaps.';
export const submission = taskInput.extend({ client_request_id: z.uuid() });
export const followInput = taskInput.extend({
  predecessor: z.uuid(),
  expected_turn: z.int().positive(),
});
export const attemptInput = z.union([taskInput, followInput]);
export const followSubmission = followInput.extend({ client_request_id: z.uuid() });
export const statusRequest = taskJob
  .partial()
  .extend({ request: z.union([submission, followSubmission]).optional() })
  .refine(
    ({ job_id, request }) => (job_id === undefined) !== (request === undefined),
    'Supply only a job ID or the original submission',
  );
export const resultRequest = taskJob.extend({ offset: z.number().int().nonnegative().optional() });

const page = z.strictObject({
  cursor: z.string().min(1).max(256).optional(),
  limit: z.int().min(1).max(100).optional(),
});
export const findRequest = page.extend({
  brief: z.string().optional(),
  status: z.string().min(1).optional(),
  since: z.iso.datetime().optional(),
});
export const threadRequest = page.extend({
  thread_id: z.uuid(),
  kind: z.string().min(1).optional(),
  sequence: z.int().positive().optional(),
});

export const directRequest = taskJob
  .extend({
    expected_turn: z.int().positive(),
    instruction_id: z.uuid(),
    action: z.enum(['answer', 'steer', 'stop']),
    text: z.string().regex(/\S/).optional(),
    question_id: z.uuid().optional(),
    after: z.uuid().optional(),
  })
  .refine(
    (d) =>
      (d.action === 'answer') === (d.question_id !== undefined) &&
      (d.action !== 'stop') === (d.text !== undefined) &&
      (d.action === 'steer' || d.after === undefined),
    'Answer with question_id and text, steer with text and optional after, or stop without arguments.',
  );

export const directDescription =
  'Direct an active job with expected_turn from task_status and a new instruction_id UUID. Retry unchanged with that ID. Answer with question_id and text. Steer with text, giving the last observed steer ID as after for subsequent steering. Stop requests withdrawal. Only observed confirms worker receipt.';
