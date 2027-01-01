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
