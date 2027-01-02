import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { sessionInspector } from '../src/threads/read.ts';
import { taskUsage } from '../src/threads/usage.ts';
import { taskExecutor, type TaskEvent } from '../src/worker.ts';

type Message = { role: string; content: string | { text: string }[] };
type Prompt = { model: string; tools: { function: { name: string } }[]; messages: Message[] };
type Measurement = Extract<TaskEvent, { kind: 'measurement' }>['data'];
const pair = { model: 'synthetic', effort: 'low' } as const;
const scope = 'fixture';
const hit = {
  prompt_tokens: 200,
  prompt_tokens_details: { cached_tokens: 150, cache_write_tokens: 30 },
  completion_tokens: 17,
};
const zero = { prompt_tokens: 260, prompt_tokens_details: { cached_tokens: 0 }, completion_tokens: 3 };
const partial = { prompt_tokens: 310, completion_tokens: 9 };
const small = { prompt_tokens: 100, cached_tokens: 150, completion_tokens: 17 };
const larger = { ...small, prompt_tokens: 120 };

const mismatch = { prompt_tokens: 150, total_tokens: 160, cached_tokens: 50, completion_tokens: 15 };

for (const [conflict, cached, preceding] of [
  [[hit, { ...hit, prompt_tokens: 201 }], 150, [partial]],
  [[small, larger], null, [mismatch, { completion_tokens: 16 }]],
  [[larger, small], null, [{ prompt_tokens: 151 }, mismatch]],
] as const) {
  const prompts = conflict.map((usage) => usage.prompt_tokens).join(' then ');
  const name = `stock Pi journals each request across a tool turn and resume with prompts ${prompts}`;
  test(name, { timeout: 65000 }, async (t) => {
    const reports = [[hit], [zero], preceding, conflict, [hit]];
    const root = mkdtempSync(join(tmpdir(), 'dispatch-observations-'));
    const workspace = join(root, 'work');
    mkdirSync(workspace);
    for (const path of ['A', 'B', 'C']) writeFileSync(join(workspace, path), 'Source ' + path);
    const requests: { prompt: Prompt; requestId?: string }[] = [];
    const probes: number[] = [];
    const server = createServer(async (req, res) => {
      if (req.url === '/admin/api/activity') {
        const selected = {
          id: pair.model,
          is_loading: false,
          active_requests: 0,
          waiting_requests: 0,
          waiting: [],
          prefilling: [],
          generating: [],
        };
        return res.end(JSON.stringify({ active_models: { models: [selected] } }));
      }
      if (req.url === '/api/status') {
        probes.push(requests.length);
        return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
      }
      assert.equal(req.url, '/v1/chat/completions');
      assert.equal(req.headers.authorization === 'Bearer fixture-secret', true);
      let body = '';
      for await (const chunk of req) body += chunk;
      const i = requests.length;
      const requestId = i === 4 ? undefined : randomUUID();
      requests.push({ prompt: JSON.parse(body), requestId });
      if (requestId) res.setHeader('x-omlx-request-id', requestId);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      function frame(choices: object[], usage?: object) {
        const chunk = {
          id: 'chatcmpl-fixture-' + i,
          model: pair.model,
          object: 'chat.completion.chunk',
          created: 1,
          choices,
          usage,
          private: 'raw-frame-marker',
        };
        res.write('data: ' + JSON.stringify(chunk) + '\n\n');
      }
      if (i === 1) {
        frame([{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }]);
        await delay(120);
      }
      const path = ['A', null, 'B', 'C', null][i];
      const delta = path
        ? {
            tool_calls: [
              {
                index: 0,
                id: 'read_' + path,
                type: 'function',
                function: { name: 'read', arguments: JSON.stringify({ path }) },
              },
            ],
          }
        : { content: i === 1 ? 'A confirmed.' : 'A, B and C confirmed.' };
      frame([{ index: 0, delta: { role: 'assistant', ...delta }, finish_reason: null }]);
      frame([{ index: 0, delta: {}, finish_reason: path ? 'tool_calls' : 'stop' }]);
      for (const usage of reports[i]!) frame([], usage);
      res.end('data: [DONE]\n\n');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const file = join(root, 'journal');
    let ledger = new Ledger(file);
    const dispatch = new Dispatch(ledger, async () => assert.fail(), 30000, 0, {
      policy: () => ({
        workspace,
        tools: ['read'],
        rules: 'No edits.',
        duties: 'Check sources.',
        defaults: pair,
        permitted: [pair],
        supported: [pair],
      }),
      inspect: sessionInspector({ stateDir: root }),
      execute: taskExecutor(
        {
          baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
          model: pair.model,
          apiKey: 'fixture-secret',
        },
        root,
      ),
    });
    t.after(async () => {
      await dispatch.stop();
      ledger.close();
      server.closeAllConnections();
      server.close();
      rmSync(root, { recursive: true, force: true });
    });
    const initial = { brief: 'Check A.' };
    const correction = { brief: 'Also check B and C.' };
    const first = dispatch.submitTask(scope, randomUUID(), initial);
    assert.equal(first.status, 'accepted');
    assert.equal((await dispatch.waitTask(scope, { job_id: first.job_id! })).status, 'completed');
    assert.equal(requests.length, 2);
    const next = dispatch.followTask(scope, randomUUID(), correction, {
      predecessor: first.job_id!,
      expected_turn: 1,
    });
    assert.equal(next.status, 'accepted');
    assert.equal(next.thread_id, first.thread_id);
    assert.equal((await dispatch.waitTask(scope, { job_id: next.job_id! })).status, 'completed');
    assert.equal(requests.length, 5);
    // Only the launch missing a receipt must establish independent server idle.
    assert.deepEqual(probes, [5]);
    await dispatch.stop();
    ledger.close();
    ledger = new Ledger(file);

    const jobs = [first.job_id!, next.job_id!];
    const history = jobs.flatMap((job, i) => {
      assert.deepEqual(ledger.taskHistory('other', job), []);
      assert.deepEqual(ledger.taskResult(scope, job), {
        answer: i ? 'A, B and C confirmed.' : 'A confirmed.',
        stop: 'stop',
        complete: true,
        origin: 'worker',
      });
      const rows = ledger.taskHistory(scope, job);
      const launch = ledger.taskBinding(scope, job)!.launch;
      assert.ok(
        rows.every(
          (e) =>
            e.job === job && e.turn === i + 1 && e.launch === launch && e.thread === first.thread_id,
        ),
      );
      return rows;
    });
    assert.ok(history.every((e, i) => e.sequence === i + 1));
    assert.doesNotMatch(JSON.stringify(history), /fixture-secret|raw-frame-marker|prompt_tokens/);
    const measurements = history.filter((e) => e.kind === 'measurement');
    assert.equal(measurements.length, requests.length * 2);
    const displayed = jobs.flatMap((job, i) => {
      assert.deepEqual(taskUsage(ledger, 'other', job), { status: 'not_found' });
      const detail = taskUsage(ledger, scope, job);
      assert.equal(detail.status, 'ok');
      assert.partialDeepStrictEqual(detail, {
        job_id: job,
        thread_id: first.thread_id,
        turn: i + 1,
        launch: ledger.taskBinding(scope, job)!.launch,
        model: pair.model,
        job_status: 'completed',
        history: 'present',
        units: { counts: 'tokens', time: 'milliseconds' },
        partial: i === 1,
      });
      assert.ok(detail.queue_ms !== null && detail.queue_ms >= 0);
      assert.deepEqual(detail.gaps, []);
      assert.deepEqual(detail.compaction, []);
      assert.equal(detail.attempts.length, i === 0 ? 2 : 3);
      return detail.attempts;
    });
    const expected = [
      [200, 150, 50, 17, undefined],
      [260, 0, 260, 3, undefined],
      preceding.length === 1 ? [310, null, null, 9, 'incomplete'] : [null, 50, null, null, 'incomplete'],
      [null, cached, null, 17, 'incomplete'],
      [null, null, null, null, 'unmatched'],
    ];
    for (const [i, { prompt, requestId }] of requests.entries()) {
      const attempt = i < 2 ? i + 1 : i - 1;
      const [start, finish] = measurements.slice(i * 2, i * 2 + 2).map((e) => {
        const data = e.data as Measurement;
        assert.equal(e.origin, 'provider');
        assert.equal(e.turn, i < 2 ? 1 : 2);
        assert.ok(data.phase !== 'gap');
        assert.deepEqual([data.model, data.attempt, data.invocation], [prompt.model, attempt, attempt]);
        return data;
      });
      assert.ok(start?.phase === 'request' && typeof start.started_ms === 'number');
      assert.ok(finish?.phase === 'result');
      assert.equal(finish.status, 200);
      assert.equal(finish.requestId, requestId);
      assert.deepEqual(
        [finish.total_input, finish.cached_input, finish.fresh_input, finish.output, finish.gap],
        expected[i],
      );
      if (requestId) {
        assert.ok(finish.first_token_ms !== null && finish.first_token_ms >= (i === 1 ? 100 : 0));
      } else {
        assert.equal(finish.first_token_ms, null);
      }
      const [total_input, cached_input, fresh_input, output, gap] = expected[i]!;
      assert.deepEqual(displayed[i], {
        sequence: measurements[i * 2]!.sequence,
        result_sequence: measurements[i * 2 + 1]!.sequence,
        invocation: attempt,
        attempt,
        request_id: requestId ?? null,
        http_status: 200,
        started_ms: start.started_ms,
        total_input,
        cached_input,
        fresh_input,
        output,
        first_token_ms: finish.first_token_ms,
        gap: gap ?? null,
      });
    }
    assert.deepEqual(
      jobs.flatMap((job) => ledger.taskHistory(scope, job)),
      history,
    );
    assert.equal(requests.length, 5);
    assert.deepEqual(probes, [5]);
    const last = requests.at(-1)!.prompt;
    assert.deepEqual(
      last.tools.map((tool) => tool.function.name),
      ['read'],
    );
    assert.deepEqual(last.messages[0], { role: 'system', content: 'Check sources.\n\nNo edits.' });
    for (const [i, { prompt }] of requests.entries()) {
      assert.equal(prompt.model, pair.model);
      assert.deepEqual(prompt.tools, last.tools);
      assert.deepEqual(prompt.messages, last.messages.slice(0, 2 * (i + 1)));
    }
    const texts = (role: string) =>
      last.messages
        .filter((m) => m.role === role)
        .map((m) => (typeof m.content === 'string' ? m.content : m.content[0]!.text));
    assert.deepEqual(
      texts('user').map((text) => JSON.parse(text)),
      [initial, correction],
    );
    assert.ok(last.messages[4]!.role === 'assistant' && last.messages[4]!.content === 'A confirmed.');
    assert.deepEqual(texts('tool'), ['Source A', 'Source B', 'Source C']);
    assert.doesNotMatch(
      JSON.stringify(requests.map((r) => r.prompt)),
      /fixture-secret|raw-frame-marker|measurement|prompt_tokens|requestId|started_ms/,
    );
    // Each read follows its own response and precedes the next request.
    const calls = history.filter((e) => e.kind === 'tool_call');
    assert.deepEqual(
      calls.map((e) => [e.turn, measurements.filter((m) => m.sequence < e.sequence).length, e.data]),
      [
        [1, 2, { name: 'read', operation: 'read_A', args: { path: 'A' } }],
        [2, 6, { name: 'read', operation: 'read_B', args: { path: 'B' } }],
        [2, 8, { name: 'read', operation: 'read_C', args: { path: 'C' } }],
      ],
    );
  });
}
