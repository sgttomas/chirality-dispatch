import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

function append(line: string) {
  appendFileSync(join(process.env.HOME!, 'requests'), line + '\n', { mode: 0o600 });
}
export function requestStarted() {
  append('start');
}
export function requestReceived(id: string) {
  append(z.uuid().safeParse(id).success ? id : 'missing');
}

export function receipts(dir: string): string[] | undefined {
  try {
    const text = readFileSync(join(dir, 'requests'), 'utf8');
    if (!text.endsWith('\n')) return;
    const rows = text.slice(0, -1).split('\n');
    if (rows.length % 2 !== 0) return;
    const ids: string[] = [];
    for (let i = 0; i < rows.length; i += 2) {
      if (rows[i] !== 'start') return;
      ids.push(
        z
          .uuid()
          .parse(rows[i + 1])
          .toLowerCase(),
      );
    }
    if (new Set(ids).size === ids.length) return ids;
  } catch {
    return;
  }
}
