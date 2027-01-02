import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import type { AgentToolResult } from '@earendil-works/pi-coding-agent';
import { missingTools as unavailable } from '../brief/materials.ts';
import type { Material, ResolvedBrief } from '../brief/index.ts';

export function workerPrompt(brief: ResolvedBrief) {
  const { model, effort, queue, ...assignment } = brief.input;
  const { materials, requiredTools } = assignment;
  const inheritedMaterials = materials ? undefined : brief.inheritedMaterials;
  if (!materials && !requiredTools && !inheritedMaterials)
    return { text: JSON.stringify(assignment), missingTools: [] };
  const missingTools = unavailable(brief);
  const materialInstructions = [
    ...(materials
      ? [
          'Read each listed material at the requested revision. Cite the path, revision and exact passage used.',
        ]
      : []),
    ...(inheritedMaterials
      ? ['Use prior evidence without repeating tools. The inherited materials limit any new reads.']
      : []),
    'Complete independent checks even if other inputs are missing. Report each unavailable tool or file and each wrong revision. Never substitute a different revision.',
    brief.tools.includes('ask')
      ? 'Use ask to request missing inputs from the caller. Retain completed checks and identify any remaining gaps after the reply.'
      : 'Include unanswered questions and the inputs still needed in your partial report.',
  ].join(' ');
  return {
    text: JSON.stringify({ ...assignment, inheritedMaterials, missingTools, materialInstructions }),
    missingTools,
  };
}

async function readBytes(workspace: string, path: string) {
  if (!path || isAbsolute(path) || path.split('/').includes('..')) throw Error('Invalid path');
  const file = join(await realpath(workspace), path);
  if ((await realpath(file)) !== file) throw Error('Invalid path');
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    if (!(await handle.stat()).isFile()) throw Error('Invalid type');
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export async function readSource(workspace: string, path: string) {
  return (await readBytes(workspace, path)).toString('utf8');
}

function gap(details: object): AgentToolResult<unknown> {
  return { isError: true, content: [{ type: 'text', text: JSON.stringify(details) }], details };
}

export async function readMaterial(
  workspace: string,
  path: string,
  materials: Material[],
): Promise<AgentToolResult<unknown>> {
  const requested = materials.find((m) => m.path === path);
  if (!requested) return gap({ reason: 'undeclared_material' });
  let text: string;
  try {
    const bytes = await readBytes(workspace, requested.path);
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    const reason =
      (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing_file' : 'file_unavailable';
    return gap({ ...requested, reason });
  }
  // A mismatch releases neither the other revision nor its contents.
  if (text.split(/\r?\n/, 1)[0] !== 'Revision: ' + requested.revision)
    return gap({ ...requested, reason: 'wrong_revision' });
  return { content: [{ type: 'text', text }], details: requested };
}
