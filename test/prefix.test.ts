import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { parseSessionEntries } from '@earendil-works/pi-coding-agent';
import type { ProjectPolicy, TaskInput } from '../src/brief/index.ts';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { sessionInspector } from '../src/threads/read.ts';
import { taskExecutor } from '../src/worker.ts';

type Message = {
  role: string;
  content: string | { text: string }[];
  tool_calls?: { id: string; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
};
type Prompt = {
  model: string;
  reasoning_effort: string;
  tools: { function: { name: string; parameters: { required: string[] } } }[];
  messages: Message[];
};
const pair = { model: 'synthetic', effort: 'low' } as const;
const question = 'Which batch?';
const original = 'The minimum is met.';
const correction = { brief: 'Recheck the minimum.' };

function text(m: Message) {
  return typeof m.content === 'string' ? m.content : m.content.map((v) => v.text).join('');
}
function call(id: string, name: string, args: object) {
  return {
    role: 'assistant',
    tool_calls: [
      { index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
    ],
  };
}

// Only the supplied conversation is available to the simulated model. In
// particular it cannot obtain a missing quotation from the workspace or journal.
function reply(messages: Message[]) {
  const last = messages.at(-1)!;
  const input = JSON.parse(text(messages[1]!));
  if (last.role === 'user') {
    const next = JSON.parse(text(last));
    if (next.materials) {
      const { path, revision } = next.materials[0];
      return call('read_' + revision, 'read', { path });
    }
    if (next.action === 'steer') return { role: 'assistant', content: original };
    assert.equal(next.brief, correction.brief);
  } else if (last.tool_call_id === 'read_A') return call('batch', 'ask', { question });

  const steer = messages.find((m) => m.role === 'user' && JSON.parse(text(m)).action === 'steer')!;
  const batch = text(messages.find((m) => m.tool_call_id === 'batch')!);
  const source = text(messages.findLast((m) => m.tool_call_id?.startsWith('read_'))!);
  const minimum = Number(input.method.resources[0]);
  const days = Number(source.match(/Notice: (\d+)/)![1]);
  return {
    role: 'assistant',
    content: [
      input.checks[0],
      batch,
      source,
      'Margin ' + (days - minimum),
      JSON.parse(text(steer)).text,
    ].join('\n'),
  };
}

async function provider(port = 0) {
  const requests: Prompt[] = [];
  let prefix: Message[] = [];
  const server = createServer(async (req, res) => {
    if (req.url === '/api/status')
      return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
    if (req.url === '/admin/api/activity') return res.writeHead(404).end();
    assert.equal(req.url, '/v1/chat/completions');
    req.setEncoding('utf8');
    let raw = '';
    for await (const part of req) raw += part;
    const prompt: Prompt = JSON.parse(raw);
    requests.push(prompt);
    // Simulate retention of whole messages only. Compare every captured
    // request independently of this state, before any chat template is applied.
    const prior = prompt.messages.slice(0, prefix.length);
    if (JSON.stringify(prior) !== JSON.stringify(prefix)) prefix = [];
    prefix = [...prefix, ...prompt.messages.slice(prefix.length)];
    const delta = reply(prefix);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
    for (const choice of [
      { index: 0, delta, finish_reason: null },
      { index: 0, delta: {}, finish_reason: 'tool_calls' in delta ? 'tool_calls' : 'stop' },
    ])
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'chatcmpl-prefix',
            object: 'chat.completion.chunk',
            created: 1,
            model: pair.model,
            choices: [choice],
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
    port: address.port,
    requests,
    evict() {
      assert.ok(prefix.length);
      prefix = [];
    },
    async stop() {
      if (!server.listening) return;
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}

test(
  'stock Pi preserves ordered inputs through eviction and a separate endpoint restart',
  { timeout: 90000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'task-prefix-'));
    const workspace = join(root, 'work');
    mkdirSync(workspace);
    const path = 'notice.txt';
    const a = 'Revision: A\nNotice: 3 days\nRecord ' + randomUUID();
    const b = 'Revision: B\nNotice: 8 days\nRecord ' + randomUUID();
    writeFileSync(join(workspace, path), a);
    const input = {
      brief:
        'Check the notice period. Ask which batch.\n' +
        Array.from({ length: 320 }, (_, i) => 'Lot ' + i + ' is included.').join('\n'),
      method: {
        name: 'notice',
        version: '2',
        taskEligible: true as const,
        instructions: 'Subtract the minimum from the notice period.',
        resources: ['5', 'Use calendar days.'],
      },
      materials: [{ path, revision: 'A' }],
      checks: ['Check the notice margin.'],
    };
    const pairs = [pair, { ...pair, model: 'alternate' }];
    const policy: ProjectPolicy = {
      workspace,
      tools: ['ask', 'read'],
      duties: 'Review notices.',
      rules: 'No edits.',
      defaults: pair,
      permitted: pairs,
      supported: pairs,
    };
    let current = policy;
    const initial = await provider();
    let endpoint = initial;
    const ledger = new Ledger(join(root, 'journal'));
    const run = taskExecutor(
      {
        model: pair.model,
        baseUrl: 'http://127.0.0.1:' + initial.port + '/v1',
        apiKey: 'fixture',
      },
      root,
    );
    const launches: string[] = [];
    const dispatch = new Dispatch(ledger, async () => assert.fail(), 45000, 0, {
      policy: () => current,
      inspect: sessionInspector({ stateDir: root }),
      execute(task, ...rest) {
        launches.push(task.launch);
        return run({ ...task, limits: { contextWindow: 32768, maxTokens: 2048 } }, ...rest);
      },
    });
    t.after(async () => {
      await dispatch.stop();
      await endpoint.stop();
      ledger.close();
      rmSync(root, { recursive: true, force: true });
    });
    const scope = 'synthetic';
    async function wait(job: string, expected: string) {
      const end = Date.now() + 40000;
      for (;;) {
        const view = ledger.readTask(scope, job);
        if (view.status === expected) return view;
        assert.ok(
          Date.now() < end && ['accepted', 'running', 'waiting', 'cleaning'].includes(view.status),
          view.reason ?? view.status,
        );
        await delay(25);
      }
    }
    const first = dispatch.submitTask(scope, randomUUID(), input);
    assert.equal(first.status, 'accepted');
    const job_id = first.job_id!,
      thread = first.thread_id!;
    const waiting = await wait(job_id, 'waiting');
    assert.equal(waiting.question?.text, question);
    const steer = {
      job_id,
      expected_turn: 1,
      action: 'steer' as const,
      instruction_id: randomUUID(),
      text: 'Keep qualification ' + randomUUID() + ' in every correction.',
    };
    const answer = {
      job_id,
      expected_turn: 1,
      action: 'answer' as const,
      instruction_id: randomUUID(),
      question_id: waiting.question!.question_id,
      text: 'Batch ' + randomUUID(),
    };
    for (const command of [steer, answer])
      assert.equal(dispatch.directTask(scope, command).status, 'submitted');
    const done = await wait(job_id, 'completed');
    assert.deepEqual(
      done.directions?.map((d) => [d.instruction_id, d.status]),
      [
        [steer.instruction_id, 'observed'],
        [answer.instruction_id, 'observed'],
      ],
    );
    assert.equal(ledger.taskResult(scope, job_id)?.answer, original);
    const before = ledger.taskHistory(scope, job_id);
    const dir = join(root, 'sessions', thread);
    function session() {
      const files = readdirSync(dir).filter((f) => f.endsWith('.jsonl'));
      assert.equal(files.length, 1);
      return parseSessionEntries(readFileSync(join(dir, files[0]!), 'utf8'));
    }
    const prior = session();
    const jobs = [job_id];
    const follow = (request: TaskInput) =>
      dispatch.followTask(scope, randomUUID(), request, {
        predecessor: jobs.at(-1)!,
        expected_turn: jobs.length,
      });
    current = { ...policy, tools: ['read'] };
    assert.deepEqual(follow(correction), { status: 'refused', reason: 'tools_changed' });
    current = { ...policy, rules: 'Use the new checking instructions.' };
    assert.deepEqual(follow(correction), { status: 'refused', reason: 'instructions_changed' });
    current = policy;
    assert.deepEqual(follow({ ...correction, model: 'alternate' }), {
      status: 'refused',
      reason: 'model_changed',
    });
    assert.deepEqual(session(), prior);
    assert.equal(initial.requests.length, 3);
    assert.equal(launches.length, 1);

    async function resume(request: TaskInput, expected: string) {
      const receipt = follow(request);
      assert.equal(receipt.status, 'accepted', receipt.reason);
      assert.equal(receipt.thread_id, thread);
      assert.equal(receipt.turn, jobs.length + 1);
      assert.equal(receipt.predecessor, jobs.at(-1));
      jobs.push(receipt.job_id!);
      await wait(receipt.job_id!, 'completed');
      assert.equal(ledger.taskResult(scope, receipt.job_id!)?.answer, expected);
      assert.deepEqual(ledger.taskHistory(scope, job_id), before);
      assert.deepEqual(session().slice(0, prior.length), prior);
    }
    // The old passage can now come only from saved context. Use the same
    // correction and acceptance check on both cold paths.
    writeFileSync(join(workspace, path), b);
    const corrected = [input.checks[0], answer.text, a, 'Margin -2', steer.text].join('\n');
    initial.evict();
    await resume(correction, corrected);
    assert.equal(initial.requests.length, 4);
    await initial.stop();
    endpoint = await provider(initial.port);
    await resume(correction, corrected);
    assert.equal(endpoint.requests.length, 1);

    // Only an explicit request for the new material warrants another read.
    const revised = { ...correction, materials: [{ path, revision: 'B' }] };
    await resume(revised, [input.checks[0], answer.text, b, 'Margin 3', steer.text].join('\n'));
    assert.deepEqual(
      [jobs.length, new Set(jobs).size, launches.length, new Set(launches).size],
      [4, 4, 4, 4],
    );
    const events = jobs.flatMap((job) => ledger.taskHistory(scope, job));
    assert.ok(events.every((e, i) => e.sequence === i + 1 && e.thread === thread));
    assert.ok(!events.some((e) => e.kind === 'compaction'));
    const operations = events.filter((e) => e.kind === 'tool_call');
    assert.deepEqual(
      operations.map((e) => [e.turn, e.data]),
      [
        [1, { name: 'read', operation: 'read_A', args: { path } }],
        [1, { name: 'ask', operation: 'batch', args: { question } }],
        [4, { name: 'read', operation: 'read_B', args: { path } }],
      ],
    );
    const saved = session();
    const times = saved.flatMap((e) =>
      e.type === 'custom' && e.customType === 'dispatch-session' ? [e.timestamp] : [],
    );
    assert.equal(new Set(times).size, 4);
    assert.deepEqual(
      saved.flatMap((e) =>
        e.type === 'custom' &&
        ['dispatch-read', 'dispatch-question', 'dispatch-answer'].includes(e.customType)
          ? [e.customType]
          : [],
      ),
      ['dispatch-read', 'dispatch-question', 'dispatch-answer', 'dispatch-read'],
    );

    const requests = [...initial.requests, ...endpoint.requests];
    assert.deepEqual(
      requests.map((p) => p.messages.length),
      [2, 4, 7, 9, 11, 13, 15],
    );
    const opening = requests[0]!;
    assert.deepEqual(opening.messages[0], {
      role: 'system',
      content: policy.duties + '\n\n' + policy.rules,
    });
    assert.deepEqual(
      opening.tools.map((t) => [t.function.name, t.function.parameters.required]),
      [
        ['ask', ['question']],
        ['read', ['path']],
      ],
    );
    const { materialInstructions, missingTools, ...assignment } = JSON.parse(text(opening.messages[1]!));
    assert.deepEqual(assignment, input);
    assert.deepEqual(missingTools, []);
    assert.match(materialInstructions, /requested revision/);
    for (const id of [thread, ...jobs, ...launches, ...times])
      assert.ok(!JSON.stringify(opening).includes(id));
    for (const [i, request] of requests.entries()) {
      assert.equal(request.model, pair.model);
      assert.equal(request.reasoning_effort, pair.effort);
      assert.equal(JSON.stringify(request.tools), JSON.stringify(opening.tools));
      if (i) {
        const previous = requests[i - 1]!.messages;
        assert.equal(
          JSON.stringify(request.messages.slice(0, previous.length)),
          JSON.stringify(previous),
        );
      }
    }
    const messages = requests.at(-1)!.messages;
    assert.deepEqual(
      messages.map((m) => m.role),
      [
        'system',
        'user',
        'assistant',
        'tool',
        'assistant',
        'tool',
        'user',
        'assistant',
        'user',
        'assistant',
        'user',
        'assistant',
        'user',
        'assistant',
        'tool',
      ],
    );
    assert.deepEqual(
      messages.flatMap((m) =>
        (m.tool_calls ?? []).map((call) => [
          call.id,
          call.function.name,
          JSON.parse(call.function.arguments),
        ]),
      ),
      [
        ['read_A', 'read', { path }],
        ['batch', 'ask', { question }],
        ['read_B', 'read', { path }],
      ],
    );
    assert.deepEqual(
      messages.filter((m) => m.role === 'tool').map((m) => [m.tool_call_id, text(m)]),
      [
        ['read_A', a],
        ['batch', answer.text],
        ['read_B', b],
      ],
    );
    assert.equal(JSON.parse(text(messages[6]!)).text, steer.text);
    assert.deepEqual(
      [7, 9, 11].map((i) => text(messages[i]!)),
      [original, corrected, corrected],
    );
    // Distinct jobs, clocks and thread positions must yield the same appended
    // correction when the caller supplied identical instructions.
    assert.equal(JSON.stringify(messages[8]), JSON.stringify(messages[10]));
    const next = JSON.parse(text(messages[8]!));
    assert.equal(next.brief, correction.brief);
    assert.deepEqual(next.inheritedMaterials, input.materials);
    assert.match(next.materialInstructions, /without repeating tools/);
    const changed = JSON.parse(text(messages[12]!));
    assert.deepEqual(changed.materials, revised.materials);
    assert.equal(changed.inheritedMaterials, undefined);
  },
);
