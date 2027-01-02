import { releaseChecks } from '../scripts/operator/release.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { connect } from '../scripts/client.ts';
import { hash } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';

test(
  'kill only the disposable server during clarification, recover the lease and never replay',
  { timeout: 45000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'dispatch-crash-'));
    let calls = 0;
    const mock = createServer(async (req, res) => {
      if (req.url === '/admin/api/activity') {
        res.writeHead(404).end();
        return;
      }
      if (req.url === '/api/status') {
        res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
        return;
      }
      for await (const _ of req) {
      }
      calls++;
      const delta = {
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: 'call_001',
            type: 'function',
            function: { name: 'ask_register', arguments: '{}' },
          },
        ],
      };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const part of [
        { delta, finish_reason: null },
        { delta: {}, finish_reason: 'tool_calls' },
      ]) {
        res.write(
          'data: ' +
            JSON.stringify({
              id: 'chatcmpl-test',
              object: 'chat.completion.chunk',
              created: 1,
              model: 'demo',
              choices: [{ index: 0, ...part }],
            }) +
            '\n\n',
        );
      }
      res.end('data: [DONE]\n\n');
    });
    const portOf = async (server: ReturnType<typeof createServer>) => {
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      return address.port;
    };
    const inference = await portOf(mock);
    const placeholder = createServer();
    const port = await portOf(placeholder);
    await new Promise<void>((r) => placeholder.close(() => r()));
    const token = randomUUID();
    mkdirSync(join(root, '.omlx'));
    writeFileSync(
      join(root, '.omlx/settings.json'),
      JSON.stringify({ server: { port: inference }, auth: { api_key: 'test' } }),
    );
    writeFileSync(
      join(root, 'config.json'),
      JSON.stringify({
        port,
        model: 'demo',
        clients: [{ client: 'fixture', project: 'test', sha256: hash(token) }],
      }),
    );
    let server: ChildProcess | undefined;
    let client: Awaited<ReturnType<typeof connect>> | undefined;
    const stop = async (signal: NodeJS.Signals) => {
      await client?.close();
      if (server && server.exitCode === null && server.signalCode === null) {
        const ended = once(server, 'exit');
        server.kill(signal);
        await ended;
      }
    };
    const boot = async () => {
      const p = spawn(
        process.execPath,
        [fileURLToPath(new URL('../src/main.ts', import.meta.url)), root],
        {
          env: { PATH: dirname(process.execPath) + ':/usr/bin:/bin', HOME: root, TMPDIR: root },
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      );
      server = p;
      const [ready] = await once(p.stdout, 'data', { signal: AbortSignal.timeout(7000) });
      assert.match(String(ready), /Dispatch ready/);
      client = await connect('http://127.0.0.1:' + port + '/mcp', token);
      return client;
    };
    t.after(async () => {
      await stop('SIGTERM');
      mock.closeAllConnections();
      mock.close();
      rmSync(root, { recursive: true, force: true });
    });
    const a = await boot();
    const order = { client_request_id: randomUUID(), packet: 'demo-01', mode: 'review' };
    const parent = await a.call('submit_job', order);
    const job = { job_id: parent.job_id! };
    const queued = await a.call('follow_up', {
      ...job,
      client_request_id: randomUUID(),
      action: 'simulate_apply',
    });
    for (let i = 0; i < 250; i++) {
      const v = await a.call('get_job', job);
      if (v.status === 'waiting') break;
      assert.ok(['accepted', 'running'].includes(v.status));
      await delay(50);
    }
    assert.equal((await a.call('get_job', job)).status, 'waiting');
    // Suspend only our disposable service; leave the host and other sessions running.
    await a.close();
    assert.ok(server);
    server.kill('SIGSTOP');
    try {
      await delay(200);
    } finally {
      server.kill('SIGCONT');
    }
    client = await connect('http://127.0.0.1:' + port + '/mcp', token);
    const resumed = await client.call('submit_job', order);
    assert.equal(resumed.job_id, job.job_id);
    assert.equal(resumed.status, 'waiting');
    assert.equal(resumed.next_job_id, queued.job_id);
    const path = join(root, 'dispatch.sqlite');
    const db = new DatabaseSync(path, { readOnly: true });
    const group = JSON.parse(
      String(
        db.prepare("SELECT detail FROM events WHERE job=? AND kind='launch'").get(job.job_id)!.detail,
      ),
    ).pid;
    db.close();
    await stop('SIGKILL');
    const b = await boot();
    assert.equal((await b.call('submit_job', order)).status, 'unknown');
    assert.equal((await b.call('get_job', { job_id: queued.job_id })).status, 'cancelled');
    assert.equal(
      (await b.call('submit_job', { ...order, client_request_id: randomUUID() })).status,
      'busy',
    );
    const gone = () => {
      try {
        process.kill(-group, 0);
        return false;
      } catch (e) {
        return (e as NodeJS.ErrnoException).code === 'ESRCH';
      }
    };
    for (let i = 0; i < 180 && !gone(); i++) await delay(50);
    assert.ok(gone(), 'orphan must exit before local release');
    const ledger = new Ledger(path);
    try {
      assert.ok(
        await ledger.reconcile(
          job.job_id,
          releaseChecks({
            model: 'demo',
            baseUrl: 'http://127.0.0.1:' + inference + '/v1',
            apiKey: 'test',
          }),
        ),
      );
    } finally {
      ledger.close();
    }
    assert.equal((await b.call('get_job', job)).status, 'unknown');
    assert.equal(calls, 1);
  },
);
