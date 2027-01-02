import { releaseChecks } from '../scripts/operator/release.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { piExecutor } from '../src/worker.ts';

test(
  'a real worker crash isolates the uncertain lease, other work can still be admitted',
  { timeout: 30000 },
  async (t) => {
    const server = createServer(async (req, res) => {
      if (req.url === '/api/status') {
        res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
        return;
      }
      if (req.url !== '/v1/chat/completions') {
        res.writeHead(404).end();
        return;
      }
      for await (const _ of req) {
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': open\n\n');
      started.resolve();
    });
    const started = Promise.withResolvers<void>();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const ledger = new Ledger(':memory:');
    ledger.configure({ workers: 2, queue: 4 }, 'demo');
    const execute = piExecutor({
      baseUrl: 'http://127.0.0.1:' + addr.port + '/v1',
      apiKey: 'test',
      model: 'demo',
    });
    let ownPid = 0;
    const d = new Dispatch(ledger, async (order, signal, event) => {
      if (order.client_request_id !== 'victim-job')
        return { clean: true, answer: '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}' };
      return execute(order, signal, (kind, detail) => {
        if (kind === 'launch') ownPid = (detail as { pid: number }).pid;
        event(kind, detail);
      });
    });
    t.after(async () => {
      await d.stop();
      server.closeAllConnections();
      server.close();
      ledger.close();
    });
    const order = { mode: 'inline', packet: 'demo-01', client_request_id: 'victim-job' } as const;
    const victim = d.submit('a', order).job_id!;
    await started.promise;
    assert.ok(ownPid > 1);
    process.kill(ownPid, 'SIGKILL');
    for (let i = 0; i < 300 && d.get('a', victim).status === 'running'; i++) await delay(50);
    assert.equal(d.get('a', victim).status, 'unknown');
    const other = d.submit('b', { ...order, client_request_id: 'sibling-job' }).job_id!;
    assert.equal(d.submit('c', order).status, 'busy');
    await delay(20);
    assert.equal(d.get('b', other).status, 'completed');
    assert.equal(d.submit('a', order).status, 'unknown');
    assert.throws(() => process.kill(-ownPid, 0), { code: 'ESRCH' });
    assert.ok(
      await ledger.reconcile(
        victim,
        releaseChecks({
          model: 'demo',
          baseUrl: 'http://127.0.0.1:' + addr.port + '/v1',
          apiKey: 'test',
        }),
      ),
    );
  },
);
