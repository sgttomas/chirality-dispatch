import { z } from 'zod';
import { taskInput } from '../brief/index.ts';

export { taskInput };
export const taskPath = '/task/v1/mcp';
export const taskJob = z.strictObject({ job_id: z.uuid() });
export const submission = taskInput.extend({ client_request_id: z.uuid() });
export const statusRequest = taskJob
  .partial()
  .extend({ request: submission.optional() })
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
