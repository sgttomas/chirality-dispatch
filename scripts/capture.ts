// Temporary synthetic-only inspection endpoint. Forward the unmodified request body.
// No headers, credentials or responses are written to the capture.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import assert from 'node:assert/strict';
import { role, assignment, verify } from '../src/register.ts';
import { piExecutor, idle } from '../src/worker.ts';
import { localModel, stateDir, config } from '../src/config.ts';

process.umask(0o077);
const actual = localModel(config().model);
assert.ok(await idle(actual), 'oMLX must be idle before a live proof');
const dir = mkdtempSync(join(stateDir, 'capture-'));
let mode: 'inline' | 'lookup' = 'inline';
let n = 0;
const gate = randomUUID();
const capture = createServer(async (req, res) => {
  if (req.headers.authorization !== 'Bearer ' + gate) {
    res.writeHead(401).end();
    return;
  }
  if (req.url === '/api/status') {
    const quiet = await idle(actual);
    res.end(JSON.stringify({ active_requests: quiet ? 0 : 1, waiting_requests: 0, models_loading: 0 }));
    return;
  }
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  try {
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.method, 'POST');
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    assert.equal(body.model, actual.model);
    writeFileSync(join(dir, mode + '-' + ++n + '.json'), raw);
    assert.deepEqual(body.messages[0], { role: 'system', content: role });
    const task = body.messages[1];
    assert.equal(task.role, 'user');
    assert.equal(
      typeof task.content === 'string' ? task.content : task.content[0].text,
      assignment(mode),
    );
    assert.deepEqual(
      (body.tools ?? []).map((t: any) => t.function.name),
      mode === 'lookup' ? ['lookup_register'] : [],
    );
    assert.doesNotMatch(raw, /T3 Code|t3_code|AGENTS\.md/);
    if (n === 1) assert.equal(body.messages.length, 2);
    console.log(
      mode,
      n,
      'system characters',
      role.length,
      'tools',
      body.tools?.length ?? 0,
      'request bytes',
      Buffer.byteLength(raw),
    );
    const upstream = await fetch(actual.baseUrl + '/chat/completions', {
      method: 'POST',
      body: raw,
      signal: abort.signal,
      redirect: 'error',
      headers: { authorization: 'Bearer ' + actual.apiKey, 'content-type': 'application/json' },
    });
    res.writeHead(upstream.status, {
      'content-type': upstream.headers.get('content-type') ?? 'text/event-stream',
    });
    if (upstream.body) await pipeline(Readable.fromWeb(upstream.body as any), res);
    else res.end();
  } catch {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  }
});
capture.listen(0, '127.0.0.1');
await once(capture, 'listening');
const addr = capture.address();
assert.ok(addr && typeof addr === 'object');
const run = piExecutor({
  model: actual.model,
  baseUrl: 'http://127.0.0.1:' + addr.port + '/v1',
  apiKey: gate,
});
try {
  for (mode of ['inline', 'lookup'] as const) {
    n = 0;
    const trace: unknown[] = [];
    const result = await run(
      { mode, packet: 'demo-01', client_request_id: randomUUID() },
      AbortSignal.timeout(300_000),
      (kind, detail) => trace.push({ kind, detail }),
    );
    writeFileSync(join(dir, mode + '-local.json'), JSON.stringify({ trace, result }));
    console.log(
      mode,
      'state',
      result.failure ?? 'returned',
      'idle',
      result.clean,
      'verification',
      !!verify(result.answer ?? ''),
    );
    assert.ok(result.clean && !result.failure && verify(result.answer ?? ''));
    assert.equal(n, mode === 'inline' ? 1 : 2);
  }
} finally {
  capture.close();
  capture.closeAllConnections();
}
