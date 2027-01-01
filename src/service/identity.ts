import { z } from 'zod';
import { projectPolicy } from '../brief/index.ts';

export const identity = z.strictObject({
  client: z.string().min(1),
  project: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  task: projectPolicy.extend({ version: z.literal(1) }).optional(),
});
export type Client = z.infer<typeof identity>;
export const scopeOf = ({ client, project }: Client) => JSON.stringify([client, project]);
