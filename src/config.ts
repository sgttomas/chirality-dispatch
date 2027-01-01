import { capacity } from './capacity/index.ts';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { lstatSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { identity, scopeOf } from './service/identity.ts';
import type { LocalModel } from './worker.ts';

export const stateDir = resolve(
  process.argv[2] ?? join(homedir(), '.local/share/chirality-dispatch/state'),
);
export const database = join(stateDir, 'dispatch.sqlite');
export function config() {
  const stat = lstatSync(stateDir);
  if (!stat.isDirectory() || stat.mode & 0o077 || stat.uid !== process.getuid?.())
    throw Error('Use a private state directory owned by this user');
  const config = z
    .strictObject({
      port: z.number().int().min(1024).max(65535),
      publicHost: z
        .string()
        .regex(/^[a-z0-9.-]+$/)
        .optional(),
      model: z.string().regex(/^[a-zA-Z0-9_.-]+$/),
      clients: z.array(identity).min(1),
      capacity: capacity.default({ workers: 1, queue: 0 }),
    })
    .parse(JSON.parse(readFileSync(join(stateDir, 'config.json'), 'utf8')));
  if (new Set(config.clients.map((c) => c.sha256)).size !== config.clients.length)
    throw Error('Repeated credential');
  const projects = new Map<string, string>();
  for (const client of config.clients) {
    const key = scopeOf(client),
      policy = JSON.stringify(client.task ?? null);
    if (projects.has(key) && projects.get(key) !== policy) throw Error('Inconsistent project settings');
    projects.set(key, policy);
  }
  return config;
}
export function localModel(model: string): LocalModel {
  // Read the same local oMLX setting as the Pro's Pi profile. Never load CLI profiles.
  const s = JSON.parse(readFileSync(join(homedir(), '.omlx/settings.json'), 'utf8'));
  const port = z.number().int().positive().max(65535).parse(s.server.port);
  const apiKey = z.string().min(1).parse(s.auth.api_key);
  return { model, baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey };
}
