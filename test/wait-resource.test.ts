import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TaskLaunch } from '../src/pi/protocol.ts';
import { taskEvents } from '../src/supervision/events.ts';
import { taskExecutor, type TaskEvent } from '../src/worker.ts';

test(
  'TASK progress isolates live receipts from peers and post-exit proof',
  { timeout: 30000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'wait-resource-'));
    const model = 'assigned';
    const id = randomUUID(),
      peer = randomUUID();
    const identity = { thread: randomUUID(), job: randomUUID(), launch: randomUUID(), turn: 1 };
    const selected = {
      id: model,
      is_loading: false,
      active_requests: 1,
      waiting_requests: 0,
      waiting: [],
      generating: [{ request_id: peer }],
      prefilling: [],
    };
    const request = { request_id: id.toUpperCase() };
    const elsewhere = { ...selected, generating: [request], id: 'other' };
    const waiting = { ...selected, waiting_requests: 1, waiting: [request] };
    const snapshots = [
      [waiting],
      [selected],
      [selected, elsewhere],
      [{ ...selected, active_requests: 2, prefilling: [request] }],
      [{ ...selected, active_requests: 2 }],
    ];
    const received = Promise.withResolvers<void>();
    let stream: ServerResponse, refresh: ServerResponse | undefined;
    let prompts = 0,
      exited = false,
      postExit = 0;
    let polls = 0;
    const server = createServer(async (req, res) => {
      if (req.url === '/v1/chat/completions') {
        let body = '';
        for await (const chunk of req) body += chunk;
        assert.equal(JSON.parse(body).model, model);
        prompts++;
        stream = res;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': id });
        res.write(': started\n\n');
        return;
      }
      assert.equal(req.url, '/admin/api/activity');
      // Synchronize the first poll with the separate IPC header notification.
      await received.promise;
      const models = exited ? [++postExit === 1 ? waiting : selected] : snapshots[polls++];
      if (!models) {
        // Leave a refresh outstanding as Pi finishes. It cannot witness cleanup.
        if (refresh) return;
        refresh = res;
        for (const choice of [
          { delta: { role: 'assistant', content: 'Done.' }, finish_reason: null },
          { delta: {}, finish_reason: 'stop' },
        ]) {
          const chunk = {
            id: 'chatcmpl-test',
            object: 'chat.completion.chunk',
            created: 1,
            model,
            choices: [{ index: 0, ...choice }],
          };
          stream.write('data: ' + JSON.stringify(chunk) + '\n\n');
        }
        return stream.end('data: [DONE]\n\n');
      }
      res.end(
        JSON.stringify({
          active_models: {
            models,
            memory_pressure: {
              current_bytes: 12,
              soft_bytes: 16,
              pressure_level: 'ok',
            },
          },
        }),
      );
    });
    t.after(() => {
      server.closeAllConnections();
      server.close();
      rmSync(root, { recursive: true, force: true });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const task: TaskLaunch = {
      ...identity,
      model,
      apiKey: 'test',
      baseUrl: 'http://127.0.0.1:' + address.port + '/v1',
      sessionDir: join(root, 'session'),
      brief: {
        model,
        effort: 'low',
        tools: [],
        duties: 'Report.',
        rules: 'No edits.',
        workspace: root,
        input: { brief: 'Give your answer.' },
      },
    };
    const records: TaskEvent[] = [];
    const samples: { at: number; observed_requests: number | null }[] = [];
    const run = taskExecutor({ model: 'other', baseUrl: task.baseUrl, apiKey: task.apiKey }, root);
    const start = Date.now();
    const outcome = await run(task, AbortSignal.timeout(18000), (kind, detail) => {
      if (kind === 'event') {
        const event = detail as TaskEvent;
        records.push(event);
        if (event.kind === 'attempt' && event.data.phase === 'response') received.resolve();
      }
      if (kind === 'progress') samples.push(detail as (typeof samples)[number]);
      if (kind === 'worker_exit') {
        exited = true;
        refresh?.end(JSON.stringify({ active_models: { models: [waiting] } }));
      }
    });
    assert.equal(prompts, 1);
    assert.equal(outcome.answer, 'Done.');
    assert.equal(outcome.clean, true);
    assert.equal(outcome.proof, 'requests');
    assert.equal(postExit, 3);
    assert.ok(polls > snapshots.length);
    assert.deepEqual(
      samples.map((s) => s.observed_requests),
      [null, 1, 0, null, 1, null],
    );
    for (const sample of samples) {
      const { at, observed_requests } = sample;
      assert.ok(at >= start && at <= Date.now());
      assert.deepEqual(sample, { ...identity, model, at, observed_requests });
    }

    // Check the actual launch events at each boundary, before and after reply.
    const relay = taskEvents(task, () => {});
    for (const event of records) {
      relay.accept(event);
      if (event.kind === 'attempt') {
        assert.equal(relay.matching([id]), event.data.phase === 'response');
        assert.equal(relay.matching([peer]), false);
        assert.equal(relay.attributed([id]), false);
      }
    }
    assert.equal(relay.attributed([id]), true);
    assert.equal(relay.attributed([peer]), false);
    relay.accept({
      ...identity,
      sequence: records.length + 1,
      origin: 'provider',
      kind: 'attempt',
      data: { attempt: 2, phase: 'start' },
    });
    assert.equal(relay.matching([id]), false);
    assert.equal(relay.attributed([id]), false);
  },
);
