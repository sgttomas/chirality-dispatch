import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { attemptInput, taskPath } from '../../src/service/protocol.ts';

export function pending<Input>(input: Input) {
  return {
    version: 1 as const,
    attempt_id: randomUUID(),
    time: new Date().toISOString(),
    client_request_id: randomUUID(),
    input,
    status: 'pending',
  };
}

const attempt = z.strictObject({
  version: z.literal(1),
  attempt_id: z.uuid(),
  time: z.iso.datetime(),
  client_request_id: z.uuid(),
  input: attemptInput,
  status: z.string(),
  reason: z.string().optional(),
  job_id: z.uuid().optional(),
});
export type Attempt = z.infer<typeof attempt>;
const refusal = z.strictObject({
  version: z.literal(1),
  status: z.enum(['busy', 'refused', 'conflict', 'not_found']),
  reason: z.string().optional(),
});
const refusalFile = (entry: Attempt) => entry.attempt_id + '-' + entry.client_request_id + '.refusal';
// Older bridges read every .attempt with a strict independent-assignment schema.
const attemptFile = (entry: Attempt) =>
  entry.attempt_id +
  (entry.input.materials || entry.input.requiredTools
    ? '.materials'
    : 'predecessor' in entry.input
      ? '.followup'
      : '.attempt');

function privatePath(path: string, directory: boolean) {
  const stat = lstatSync(path);
  if (
    stat.uid !== process.getuid?.() ||
    stat.mode & 0o077 ||
    !(directory ? stat.isDirectory() : stat.isFile())
  )
    throw Error('Expected private connection files');
}

export function connection(endpoint: string, file: string, directory: string) {
  const url = new URL(endpoint);
  if (
    (url.protocol !== 'https:' && !/^http:\/\/127\.0\.0\.1:\d+\//.test(endpoint)) ||
    url.pathname !== taskPath ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error('Expected the trusted TASK endpoint');
  privatePath(file, false);
  privatePath(directory, true);
  const token = readFileSync(file, 'utf8').trim();
  if (!/^[a-zA-Z0-9_-]{32,128}$/.test(token)) throw Error('Invalid connection credential');
  const scope = createHash('sha256')
    .update(JSON.stringify([url.href, token]))
    .digest('hex');
  const prefix = scope + '-';
  function save(name: string, data: unknown) {
    const temp = join(directory, randomUUID() + '.tmp');
    writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: 'wx', flush: true });
    renameSync(temp, join(directory, prefix + name));
    const fd = openSync(directory, 'r');
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  }
  function read(name: string) {
    try {
      return JSON.parse(readFileSync(join(directory, prefix + name), 'utf8')) as unknown;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw e;
    }
  }
  function attempts(id?: string) {
    const extensions = ['.attempt', '.followup', '.materials'];
    const names = id
      ? extensions.map((suffix) => prefix + id + suffix)
      : readdirSync(directory).filter(
          (name) => name.startsWith(prefix) && extensions.some((suffix) => name.endsWith(suffix)),
        );
    return names
      .flatMap((name) => {
        const stored = read(name.slice(prefix.length));
        if (stored === undefined && id) return [];
        const entry = attempt.parse(stored);
        if (name !== prefix + attemptFile(entry)) throw Error('Unmatched attempt');
        if (entry.job_id || entry.status !== 'pending') return [entry];
        const declined = read(refusalFile(entry));
        return [declined === undefined ? entry : { ...entry, ...refusal.parse(declined) }];
      })
      .sort((a, b) => b.time.localeCompare(a.time));
  }
  function record(entry: Attempt) {
    // Separate destinations keep a delayed refusal from replacing a concurrent receipt.
    if (entry.job_id) save(attemptFile(entry), entry);
    else
      save(
        refusalFile(entry),
        refusal.parse({ version: 1, status: entry.status, reason: entry.reason }),
      );
  }
  function begin(input: Attempt['input']) {
    const entry = attempt.parse(pending(input));
    save(attemptFile(entry), entry);
    return entry;
  }
  return { url, token, begin, attempts, record, read, save };
}
