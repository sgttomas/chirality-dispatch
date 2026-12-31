import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { piExecutor } from '../src/worker.ts';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';

test(
  'withdraw during a real Pi stream, hold until upstream is quiet, then reclaim',
  { timeout: 25000 },
  async (t) => {
    const received = Promise.withResolvers<void>();
    const disconnected = Promise.withResolvers<void>();
    let upstreamBusy = true;
    const server = createServer(async (req, res) => {
      if (req.url === '/api/status') {
        res.end(
          JSON.stringify({
            active_requests: upstreamBusy ? 1 : 0,
            waiting_requests: 0,
            models_loading: 0,
          }),
        );
        return;
      }
      for await (const _ of req) {
      }
      res.on('close', () => disconnected.resolve());
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': started\n\n');
      received.resolve();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const ledger = new Ledger(':memory:');
    const d = new Dispatch(
      ledger,
      piExecutor({ model: 'demo', apiKey: 'test', baseUrl: 'http://127.0.0.1:' + addr.port + '/v1' }),
      15000,
    );
    t.after(async () => {
      upstreamBusy = false;
      await d.stop();
      server.closeAllConnections();
      server.close();
      ledger.close();
    });
    const input = { packet: 'demo-01', mode: 'inline', client_request_id: 'withdrawal-001' } as const;
    const id = d.submit('test', input).job_id!;
    await received.promise;
    assert.equal(d.cancel('test', id).status, 'draining');
    await disconnected.promise;
    await delay(350);
    assert.equal(d.get('test', id).status, 'draining');
    assert.equal(d.submit('someone_else', input).status, 'busy');
    upstreamBusy = false;
    await d.stop();
    assert.equal(d.get('test', id).status, 'cancelled');
    assert.ok(ledger.submit('someone_else', input).created);
  },
);
