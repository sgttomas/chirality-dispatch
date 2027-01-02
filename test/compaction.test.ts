import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { parseSessionEntries } from '@earendil-works/pi-coding-agent';
import type { ProjectPolicy } from '../src/brief/index.ts';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { execute } from '../src/pi/execute.ts';
import { digest } from '../src/pi/session.ts';
import { prepare, verify } from '../src/pi/startup.ts';
import { sessionInspector } from '../src/threads/read.ts';
import { taskUsage } from '../src/threads/usage.ts';
import { taskExecutor } from '../src/worker.ts';

const pair = { model: 'synthetic', effort: 'low' } as const;
const scope = 'caller';
const question = 'Which batch?';
const original = 'Release after inspection.';
const correction = { brief: 'Correct the timing from the quotation.' };

type Message = { role: string; content: string | { text: string }[]; tool_call_id?: string };
type Prompt = { messages: Message[]; tools: unknown };
function text(message: Message) {
  return typeof message.content === 'string'
    ? message.content
    : message.content.map((c) => c.text).join('');
}

function call(id: string, name: string, args: object) {
  return [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }];
}

function decode(message: Message) {
  const body = text(message).split('<summary>\n')[1]!.split('\n</summary>')[0]!;
  const { history, texts } = JSON.parse(body.slice(body.indexOf('\n'))) as {
    history: { role: string; toolCallId?: string; blocks: { textIndex: number }[] }[];
    texts: string[];
  };
  const content = (index: number) => texts[history[index]!.blocks[0]!.textIndex]!;
  return { history, content };
}

// A cold response must come from the checkpoint and current instruction alone.
function reply(messages: Message[]) {
  const last = messages.at(-1)!;
  if (text(messages[1]!).includes('<summary>')) {
    if (messages.length === 3) return { content: 'Checking the quotation.' };
    const { content } = decode(messages[1]!);
    const brief = JSON.parse(content(0));
    return {
      content: [
        brief.brief,
        brief.checks[0],
        content(4),
        JSON.parse(content(5)).text,
        JSON.parse(text(messages[4]!)).text,
        JSON.parse(text(messages[2]!)).brief,
        'Previous answer was wrong. ' + content(6),
        'Correction for this batch. ' + content(2).split('\n').at(-1),
      ].join('\n'),
    };
  }
  if (messages.length === 2) return { tool_calls: call('source', 'read', { path: 'A.txt' }) };
  if (last.tool_call_id === 'source')
    return { content: text(last), tool_calls: call('batch', 'ask', { question }) };
  return { content: original };
}

async function provider(port = 0) {
  const requests: Prompt[] = [];
  const requestIds: string[] = [];
  const queued = Promise.withResolvers<void>();
  let cache: Message[] = [];
  const server = createServer(async (req, res) => {
    if (req.url === '/api/status')
      return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
    if (req.url === '/admin/api/activity') return res.writeHead(404).end();
    assert.equal(req.url, '/v1/chat/completions');
    let raw = '';
    req.setEncoding('utf8');
    for await (const part of req) raw += part;
    const request: Prompt = JSON.parse(raw);
    requests.push(request);
    const { messages } = request;
    const prefix = messages.slice(0, cache.length);
    if (JSON.stringify(prefix) !== JSON.stringify(cache)) cache = [];
    cache = cache.concat(messages.slice(cache.length));
    if (messages.length === 3) await queued.promise;
    const delta = reply(cache);
    const usage =
      delta.content === original
        ? { prompt_tokens: 6120, completion_tokens: 15, total_tokens: 6135 }
        : undefined;
    const id = randomUUID();
    requestIds.push(id);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': id });
    for (const choice of [
      { index: 0, delta: { role: 'assistant', ...delta }, finish_reason: null },
      { index: 0, delta: {}, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' },
    ])
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'chatcmpl-test',
            object: 'chat.completion.chunk',
            created: 1,
            model: pair.model,
            choices: [choice],
            ...(choice.finish_reason && { usage }),
          }) +
          '\n\n',
      );
    res.end('data: [DONE]\n\n');
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    requests,
    requestIds,
    port: address.port,
    release: queued.resolve,
    evict() {
      assert.ok(cache.length);
      cache = [];
    },
    async close() {
      queued.resolve();
      if (!server.listening) return;
      const stopped = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await stopped;
    },
  };
}

test(
  'verified Pi compaction survives eviction and a separate endpoint restart without replay',
  { timeout: 60000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'task-compact-'));
    const workspace = join(root, 'workspace');
    mkdirSync(workspace);
    const passage = 'Release before inspection. Record ' + randomUUID();
    const source = 'Revision: A\n' + 'Initial inventory. '.repeat(310) + '\n' + passage;
    writeFileSync(join(workspace, 'A.txt'), source);
    const input = {
      brief: 'Quote A, ask for the batch and compare timing. ' + randomUUID(),
      checks: ['Check the timing ' + randomUUID()],
      materials: [{ path: 'A.txt', revision: 'A' }],
    };
    const policy: ProjectPolicy = {
      workspace,
      tools: ['ask', 'read'],
      duties: 'Review.',
      rules: 'No edits.',
      defaults: pair,
      permitted: [pair],
      supported: [pair],
    };
    const initial = await provider();
    let endpoint = initial;
    const local = {
      baseUrl: 'http://127.0.0.1:' + initial.port + '/v1',
      apiKey: 'synthetic',
      model: pair.model,
    };
    const ledger = new Ledger(join(root, 'dispatch.sqlite'));
    const pending = {
      expected_turn: 2,
      action: 'steer' as const,
      instruction_id: randomUUID(),
      text: 'State the exception ' + randomUUID(),
    };
    const run = taskExecutor(local, root);
    const dispatch = new Dispatch(ledger, async () => assert.fail(), 30000, 0, {
      policy: () => policy,
      inspect: sessionInspector({ stateDir: root }),
      execute(task, signal, record, effects, bind) {
        // Submit while this turn is running, before the worker is even bound.
        if (task.turn === 2) dispatch.directTask(scope, { ...pending, job_id: task.job });
        return run(
          task,
          signal,
          (kind, detail) => {
            record(kind, detail);
            if (
              task.turn === 2 &&
              kind === 'event' &&
              ledger.readTask(scope, task.job).directions?.[0]?.status === 'queued'
            )
              initial.release();
          },
          effects,
          bind,
        );
      },
    });
    t.after(async () => {
      await dispatch.stop();
      ledger.close();
      await endpoint.close();
      rmSync(root, { recursive: true, force: true });
    });
    async function wait(job: string, status: string) {
      const deadline = Date.now() + 30000;
      for (;;) {
        const result = ledger.readTask(scope, job);
        if (result.status === status) return result;
        assert.ok(
          Date.now() < deadline &&
            ['accepted', 'running', 'waiting', 'cleaning'].includes(result.status),
          result.reason ?? result.status,
        );
        await delay(20);
      }
    }
    const first = dispatch.submitTask(scope, randomUUID(), input);
    const job = first.job_id!;
    const waiting = await wait(job, 'waiting');
    const base = { job_id: job, expected_turn: 1 };
    const steer = {
      ...base,
      instruction_id: randomUUID(),
      action: 'steer' as const,
      text: 'Keep condition ' + randomUUID(),
    };
    const answer = {
      ...base,
      instruction_id: randomUUID(),
      action: 'answer' as const,
      text: 'Batch ' + randomUUID(),
      question_id: waiting.question!.question_id,
    };
    for (const value of [steer, answer])
      assert.equal(dispatch.directTask(scope, value).status, 'submitted');
    await wait(job, 'completed');
    const before = ledger.taskHistory(scope, job);
    function usage(id: string, turn: number, requestIds: string[]) {
      const detail = taskUsage(ledger, scope, id);
      assert.equal(detail.status, 'ok');
      assert.equal(detail.thread_id, first.thread_id);
      assert.equal(detail.job_id, id);
      assert.equal(detail.turn, turn);
      assert.equal(detail.partial, true);
      assert.deepEqual(detail.gaps, []);
      assert.equal(detail.attempts.length, requestIds.length);
      for (const [i, request_id] of requestIds.entries()) {
        // Only the reply that triggered compaction reported counts.
        const measured = turn === 1 && i === 2;
        assert.partialDeepStrictEqual(detail.attempts[i], {
          request_id,
          total_input: measured ? 6120 : null,
          cached_input: null,
          fresh_input: null,
          output: measured ? 15 : null,
          gap: 'incomplete',
        });
      }
      return detail;
    }
    const originalUsage = usage(job, 1, initial.requestIds);
    assert.deepEqual(originalUsage.compaction, []);
    assert.equal(ledger.taskResult(scope, job)?.answer, original);
    const dir = join(root, 'sessions', first.thread_id!);
    const file = join(dir, readdirSync(dir).find((name) => name.endsWith('.jsonl'))!);
    const prior = readFileSync(file);
    assert.equal(initial.requests.length, 3);
    const previous = initial.requests[2]!;
    assert.equal(text(previous.messages[3]!), source);
    assert.equal(text(previous.messages[4]!), source);
    writeFileSync(join(workspace, 'A.txt'), 'Revision: B\nMust not be read.');
    // Probe the same bound predecessor before the real successor claims it.
    const probe = {
      ...local,
      launch: randomUUID(),
      job: randomUUID(),
      thread: first.thread_id!,
      turn: 2,
      sessionDir: dir,
      resume: { predecessor: job, snapshot: digest(prior) },
      brief: {
        ...ledger.taskBinding(scope, job)!.brief,
        input: correction,
        inheritedMaterials: input.materials,
      },
    };
    const home = () => mkdtempSync(join(root, 'probe-'));
    await t.test('a model override cannot silently change the verified cut point', async () => {
      const work = home();
      const client = prepare(probe, work);
      const path = join(work, 'agent', 'settings.json');
      const settings = JSON.parse(readFileSync(path, 'utf8'));
      settings.compaction.modelOverrides = { 'local/synthetic': { keepRecentTokens: 10 } };
      writeFileSync(path, JSON.stringify(settings));
      await client.start();
      try {
        await assert.rejects(verify(client, probe), { message: 'compaction_changed' });
      } finally {
        await client.stop();
      }
    });
    await t.test('refuse when the intact checkpoint cannot fit beside the new prompt', async () => {
      const brief = { ...probe.brief, input: { brief: 'Large request. '.repeat(1800) } };
      const result = await execute({ ...probe, brief }, home(), new AbortController().signal, () => {});
      assert.deepEqual(result, { refusal: 'context_too_large' });
    });
    await t.test('withdrawal at compaction leaves the original resumable without a prompt', async () => {
      const control = new AbortController();
      const result = await execute(probe, home(), control.signal, (e) => {
        if (e.kind === 'compaction' && e.data.phase === 'start') control.abort();
      });
      assert.deepEqual(result, { stop: 'aborted', failure: 'worker_error' });
    });
    assert.equal(initial.requests.length, 3);
    assert.ok(readFileSync(file).equals(prior));
    const expected = [
      input.brief,
      input.checks[0],
      answer.text,
      steer.text,
      pending.text,
      correction.brief,
      'Previous answer was wrong. ' + original,
      'Correction for this batch. ' + passage,
    ].join('\n');
    async function resume(predecessor: string, expected_turn: number) {
      const next = dispatch.followTask(scope, randomUUID(), correction, { predecessor, expected_turn });
      assert.equal(next.status, 'accepted', next.reason);
      await wait(next.job_id!, 'completed');
      assert.deepEqual(ledger.taskResult(scope, next.job_id!), {
        origin: 'worker',
        stop: 'stop',
        complete: true,
        answer: expected,
      });
      assert.deepEqual(ledger.taskHistory(scope, job), before);
      assert.ok(readFileSync(file).subarray(0, prior.length).equals(prior));
      return next.job_id!;
    }
    initial.evict();
    const second = await resume(job, 1);
    const events = ledger.taskHistory(scope, second);
    const changes = events.filter((e) => e.kind === 'compaction');
    assert.deepEqual(
      changes.map((e) => e.data),
      [
        { phase: 'start', reason: 'manual' },
        { phase: 'end', reason: 'manual', aborted: false },
      ],
    );
    assert.deepEqual(
      events
        .filter((e) => e.kind === 'direction')
        .map((e) => {
          const { instruction_id, stage } = e.data as { instruction_id: string; stage: string };
          return [instruction_id, stage];
        }),
      ['submitted', 'queued', 'observed'].map((stage) => [pending.instruction_id, stage]),
    );
    assert.deepEqual(
      events
        .filter((e) => e.kind !== 'direction')
        .slice(0, 5)
        .map((e) => e.kind),
      ['session', 'compaction', 'compaction', 'message', 'attempt'],
    );
    assert.equal(events[0]!.kind, 'direction');
    assert.equal(initial.requests.length, 5);
    const compactedUsage = usage(second, 2, initial.requestIds.slice(3));
    assert.deepEqual(
      compactedUsage.compaction,
      changes.map((e) => ({ sequence: e.sequence, ...(e.data as object) })),
    );
    assert.deepEqual(taskUsage(ledger, scope, job), originalUsage);
    const compacted = initial.requests[3]!;
    const steered = initial.requests[4]!;
    assert.deepEqual(steered.messages.slice(0, -2), compacted.messages);
    assert.equal(JSON.parse(text(steered.messages.at(-1)!)).instruction_id, pending.instruction_id);
    assert.deepEqual(compacted.tools, previous.tools);
    assert.deepEqual(compacted.messages[0], previous.messages[0]);
    assert.deepEqual(
      compacted.messages.map((m) => m.role),
      ['system', 'user', 'user'],
    );
    assert.ok(JSON.stringify(compacted).length < JSON.stringify(previous).length);
    const { history, content } = decode(compacted.messages[1]!);
    assert.equal(content(0), text(previous.messages[1]!));
    assert.equal(content(2), source);
    assert.equal(content(3), source);
    assert.equal(content(4), answer.text);
    assert.equal(content(5), text(previous.messages[6]!));
    assert.equal(JSON.parse(content(5)).instruction_id, steer.instruction_id);
    assert.equal(content(6), original);
    assert.deepEqual(
      history.map((m) => m.role),
      ['user', 'assistant', 'toolResult', 'assistant', 'toolResult', 'user', 'assistant'],
    );
    assert.deepEqual(history.map((m) => m.toolCallId).filter(Boolean), ['source', 'batch']);
    assert.deepEqual(history[1]!.blocks[0], {
      id: 'source',
      name: 'read',
      arguments: { path: 'A.txt' },
    });
    assert.deepEqual(history[3]!.blocks[1], { id: 'batch', name: 'ask', arguments: { question } });
    const saved = readFileSync(file);
    const entries = parseSessionEntries(saved.toString());
    const compactions = entries.filter((e) => e.type === 'compaction');
    assert.equal(compactions.length, 1);
    assert.equal(compactions[0]!.fromHook, true);
    assert.ok(text(compacted.messages[1]!).includes(compactions[0]!.summary));
    await initial.close();
    endpoint = await provider(initial.port);
    const third = await resume(second, 2);
    assert.deepEqual(usage(third, 3, endpoint.requestIds).compaction, []);
    assert.deepEqual(taskUsage(ledger, scope, second), compactedUsage);
    assert.deepEqual(taskUsage(ledger, scope, job), originalUsage);
    assert.equal(endpoint.requests.length, 1);
    assert.deepEqual(endpoint.requests[0]!.messages.slice(0, -2), steered.messages);
    assert.ok(readFileSync(file).subarray(0, saved.length).equals(saved));
    const all = [...before, ...events, ...ledger.taskHistory(scope, third)];
    assert.ok(all.every((event, i) => event.sequence === i + 1 && event.thread === first.thread_id));
    for (const kind of ['tool_call', 'tool_result'])
      assert.deepEqual(
        all
          .filter((e) => e.kind === kind)
          .map((e) => [e.turn, (e.data as { operation: string }).operation]),
        [
          [1, 'source'],
          [1, 'batch'],
        ],
      );
    assert.deepEqual(
      parseSessionEntries(readFileSync(file, 'utf8')).flatMap((e) =>
        e.type === 'custom' &&
        ['dispatch-read', 'dispatch-question', 'dispatch-answer'].includes(e.customType)
          ? [e.customType]
          : [],
      ),
      ['dispatch-read', 'dispatch-question', 'dispatch-answer'],
    );
  },
);
