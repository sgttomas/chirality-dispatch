import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { piExecutor } from '../src/worker.ts';
import { records, assignment, role, verify } from '../src/register.ts';

const slow = process.env.DISPATCH_SLOW_PROOF === '1';
const answer = '{"missing_basis":["R2"],"revision_conflicts":["R3","R4"]}';
for (const mode of ['inline', 'lookup'] as const)
  test(
    'real Pi to captured loopback model with ' + mode,
    { timeout: slow ? 105000 : 45000 },
    async (t) => {
      const captures: any[] = [];
      const server = createServer(async (req, res) => {
        if (req.url === '/api/status') {
          res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
          return;
        }
        assert.equal(req.headers.authorization === 'Bearer demo-key', true);
        let raw = '';
        for await (const c of req) raw += c;
        const body = JSON.parse(raw);
        captures.push(body);
        const tool = mode === 'lookup' && captures.length === 1;
        const delta = tool
          ? {
              role: 'assistant',
              tool_calls: [
                {
                  index: 0,
                  id: 'call_demo',
                  type: 'function',
                  function: { name: 'lookup_register', arguments: '{}' },
                },
              ],
            }
          : { role: 'assistant', content: answer };
        if (slow && mode === 'inline') await new Promise((r) => setTimeout(r, 61000));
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
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      t.after(() => {
        server.closeAllConnections();
        server.close();
      });
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const trace: unknown[] = [];
      const result = await piExecutor({
        baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
        model: 'demo',
        apiKey: 'demo-key',
      })(
        { client_request_id: 'proof001', packet: 'demo-01', mode },
        AbortSignal.timeout(slow ? 90000 : 30000),
        (k, d) => trace.push([k, d]),
      );
      assert.equal(result.answer, answer, JSON.stringify({ trace, result, calls: captures.length }));
      assert.ok(result.clean);
      assert.equal(result.failure, undefined);
      assert.ok(verify(result.answer));
      assert.equal(captures.length, mode === 'lookup' ? 2 : 1);
      for (const request of captures) {
        assert.equal(request.model, 'demo');
        assert.deepEqual(
          (request.tools ?? []).map((t: any) => t.function.name),
          mode === 'lookup' ? ['lookup_register'] : [],
        );
        const messages = request.messages;
        assert.deepEqual(messages[0], { role: 'system', content: role });
        assert.equal(messages[1].role, 'user');
        assert.equal(
          typeof messages[1].content === 'string' ? messages[1].content : messages[1].content[0].text,
          assignment(mode),
        );
        assert.doesNotMatch(JSON.stringify(request), /T3 Code|t3_code|demo-key|AGENTS\.md/);
      }
      assert.equal(captures[0].messages.length, 2);
      if (mode === 'lookup')
        assert.ok(
          JSON.stringify(captures[1].messages).includes('R2') &&
            captures[1].messages.some(
              (m: any) => m.role === 'tool' && JSON.stringify(m.content).includes(records[3]!.id),
            ),
        );
    },
  );
