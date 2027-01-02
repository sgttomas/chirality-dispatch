import { z } from 'zod';

const text = z.string().regex(/\S/);
const material = z.strictObject({
  path: text.refine(
    (path) =>
      path.isWellFormed() &&
      !/[\\\0\r\n]/.test(path) &&
      path.split('/').every((part) => part && part !== '.' && part !== '..'),
  ),
  revision: text.refine(
    (value) => value.isWellFormed() && !/[\0\r\n]/.test(value) && value === value.trim(),
  ),
});
const materials = z
  .array(material)
  .nonempty()
  .refine((refs) => new Set(refs.map((r) => r.path)).size === refs.length, 'Name one revision per path');
export type Material = z.infer<typeof material>;
const method = z.strictObject({
  name: text,
  version: text,
  taskEligible: z.literal(true),
  instructions: text,
  resources: z.array(text),
});

export const workerChoice = z.strictObject({
  model: z.string().regex(/^[a-zA-Z0-9_.-]+$/),
  effort: z.enum(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']),
});
export type WorkerChoice = z.infer<typeof workerChoice>;

export const taskInput = workerChoice.partial().extend({
  brief: text,
  sources: z.array(text).optional(),
  materials: materials.optional(),
  requiredTools: z
    .array(z.string().regex(/^[A-Za-z0-9_.-]+$/))
    .nonempty()
    .refine((tools) => new Set(tools).size === tools.length)
    .optional(),
  method: method.optional(),
  output: text.optional(),
  checks: z.array(text).optional(),
  limits: z.array(text).optional(),
  reserved: z.array(text).optional(),
  integrator: text.optional(),
  queue: z.boolean().optional(),
});
export type TaskInput = z.infer<typeof taskInput>;

const context = z.strictObject({
  workspace: z.string().regex(/^\/[^\0]*$/),
  tools: z
    .array(z.enum(['read', 'ask']))
    .max(2)
    .refine((tools) => new Set(tools).size === tools.length),
  duties: text,
  rules: text,
});
export const projectPolicy = context.extend({
  defaults: workerChoice.partial(),
  permitted: z.array(workerChoice),
  supported: z.array(workerChoice),
});
export type ProjectPolicy = z.infer<typeof projectPolicy>;

export const resolvedBrief = context.extend({
  input: taskInput,
  inheritedMaterials: materials.optional(),
  ...workerChoice.shape,
});
export type ResolvedBrief = z.infer<typeof resolvedBrief>;
export type BriefDecision =
  | { ok: true; value: ResolvedBrief }
  | {
      ok: false;
      reason: 'missing_model' | 'missing_effort' | 'disallowed' | 'unsupported' | 'context_changed';
    };

function authorize(value: ResolvedBrief, project: ProjectPolicy): BriefDecision {
  const matches = (pair: WorkerChoice) => pair.model === value.model && pair.effort === value.effort;
  if (!project.permitted.some(matches)) return { ok: false, reason: 'disallowed' };
  if (!project.supported.some(matches)) return { ok: false, reason: 'unsupported' };
  return { ok: true, value };
}

export function resolveBrief(request: TaskInput, policy: ProjectPolicy): BriefDecision {
  const input = taskInput.parse(request);
  const project = projectPolicy.parse(policy);
  const model = input.model ?? project.defaults.model;
  const effort = input.effort ?? project.defaults.effort;
  if (model === undefined) return { ok: false, reason: 'missing_model' };
  if (effort === undefined) return { ok: false, reason: 'missing_effort' };
  const { workspace, tools, duties, rules } = project;
  return authorize({ input, model, effort, workspace, tools, duties, rules }, project);
}

export function recheckBrief(frozen: ResolvedBrief, policy: ProjectPolicy): BriefDecision {
  const value = resolvedBrief.parse(frozen);
  const project = projectPolicy.parse(policy);
  if (
    value.workspace !== project.workspace ||
    value.tools.length !== project.tools.length ||
    value.tools.some((tool, i) => tool !== project.tools[i]) ||
    value.duties !== project.duties ||
    value.rules !== project.rules ||
    (value.input.model !== undefined && value.input.model !== value.model) ||
    (value.input.effort !== undefined && value.input.effort !== value.effort)
  )
    return { ok: false, reason: 'context_changed' };
  return authorize(value, project);
}
