import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Ledger, type View } from '../src/ledger.ts';
import { Dispatch } from '../src/dispatch.ts';
import { piExecutor } from '../src/worker.ts';
import { listener, hash } from '../src/http.ts';
import { connect } from '../scripts/client.ts';
import { role } from '../src/register.ts';

test(
  'real Pi clarification, steer, queued follow-up, restart, simulated tool and withdrawal',
  { timeout: 65000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'interactive-test-'));
    const trace: any[] = [];
    const model = createServer(async (req, res) => {
      if (req.url === '/api/status') {
        res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
        return;
      }
      let raw = '';
      for await (const c of req) raw += c;
      const body = JSON.parse(raw);
      trace.push(body);
      const last = body.messages.at(-1);
      const offered = body.tools?.[0]?.function.name;
      const tool =
        last.role === 'user' && offered && !JSON.stringify(last).includes('Change of scope')
          ? offered
          : null;
      const content =
        offered === 'mark_reviewed'
          ? '{"acknowledged":true}'
          : offered
            ? '{"missing_basis":["R2"],"revision_conflicts":[]}'
            : '{"missing_basis":["R2"],"revision_conflicts":["R3"]}';
      const delta = tool
        ? {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'demo' + trace.length,
                type: 'function',
                function: { name: tool, arguments: '{}' },
              },
            ],
          }
        : { role: 'assistant', content };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const choice of [
        { index: 0, delta, finish_reason: null },
        { index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' },
      ]) {
        res.write(
          'data: ' +
            JSON.stringify({
              id: 'chatcmpl-proof',
              object: 'chat.completion.chunk',
              created: 1,
              model: 'demo',
              choices: [choice],
            }) +
            '\n\n',
        );
      }
      res.end('data: [DONE]\n\n');
    });
    model.listen(0, '127.0.0.1');
    await once(model, 'listening');
    const addr = model.address();
    assert.ok(addr && typeof addr === 'object');
    const exec = piExecutor(
      { baseUrl: 'http://127.0.0.1:' + addr.port + '/v1', model: 'demo', apiKey: 'synthetic' },
      dir,
    );
    const token = 'private-client-token-00000000000000000000';
    async function start() {
      const l = new Ledger(join(dir, 'test.sqlite'));
      l.recover();
      const d = new Dispatch(l, exec, 30000, 700);
      const service = listener(d, [{ client: 'local', project: 'synthetic', sha256: hash(token) }]);
      service.listen(0, '127.0.0.1');
      await once(service, 'listening');
      const address = service.address();
      assert.ok(address && typeof address === 'object');
      const c = await connect('http://127.0.0.1:' + address.port + '/mcp', token);
      return {
        call: c.call,
        close: async () => {
          await c.close();
          service.closeAllConnections();
          service.close();
          await d.stop();
          l.close();
        },
      };
    }
    let service = await start();
    t.after(async () => {
      await service.close();
      model.closeAllConnections();
      model.close();
      rmSync(dir, { recursive: true, force: true });
    });
    const wait = async (job_id: string, predicate: (v: View) => boolean) => {
      for (let i = 0; i < 400; i++) {
        const v = await service.call('get_job', { job_id });
        if (predicate(v)) return v;
        if (!['queued', 'accepted', 'running', 'draining', 'waiting'].includes(v.status))
          throw Error(JSON.stringify({ v, requests: trace.length }));
        await delay(30);
      }
      throw Error('Condition missing');
    };
    const parent = await service.call('submit_job', {
      packet: 'demo-01',
      mode: 'review',
      client_request_id: 'review-0001',
    });
    const id = parent.job_id!;
    assert.equal((await wait(id, (v) => v.status === 'waiting')).question, 'select_records');
    const next = await service.call('follow_up', {
      job_id: id,
      action: 'recheck',
      client_request_id: 'recheck-01',
    });
    assert.equal(next.status, 'queued');
    assert.equal(
      (await service.call('steer_job', { job_id: id, focus: 'basis' })).steering,
      'requested',
    );
    await service.call('answer_job', { job_id: id, selection: 'exclude_r4' });
    const v = await wait(id, (v) => v.status === 'completed');
    assert.equal(v.steering, 'delivered');
    assert.deepEqual(v.findings, { missing_basis: 1 });
    assert.deepEqual((await wait(next.job_id!, (v) => v.status === 'completed')).findings, {
      missing_basis: 1,
      revision_conflicts: 1,
    });
    assert.equal(trace.length, 3);
    assert.ok(JSON.stringify(trace[1].messages).includes('Change of scope'));
    assert.ok(JSON.stringify(trace[2].messages).includes('R3'));
    assert.ok(!JSON.stringify(trace[2].messages).includes('R4'));
    assert.equal(trace[2].tools?.length ?? 0, 0);
    assert.ok(trace.every((body) => body.messages[0].content === role));
    await service.close();
    service = await start();
    const sim = await service.call('follow_up', {
      job_id: next.job_id,
      action: 'simulate_apply',
      client_request_id: 'after-restart',
    });
    assert.equal(sim.session_id, parent.session_id);
    await wait(sim.job_id!, (v) => v.effect === 'in_flight');
    await service.call('cancel_job', { job_id: sim.job_id });
    assert.equal((await wait(sim.job_id!, (v) => v.status === 'cancelled')).effect, 'applied');
    const fresh = await service.call('submit_job', {
      packet: 'demo-01',
      mode: 'review',
      client_request_id: 'review-0002',
    });
    assert.notEqual(fresh.session_id, parent.session_id);
    await wait(fresh.job_id!, (v) => v.status === 'waiting');
    assert.equal(trace.at(-1).messages.length, 2);
    await service.call('cancel_job', { job_id: fresh.job_id });
    await wait(fresh.job_id!, (v) => v.status === 'cancelled');
  },
);
