import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { Ledger } from '../src/ledger.ts';
import { sessionInspector } from '../src/threads/read.ts';
import { examine } from '../src/threads/examine.ts';
import { taskExecutor } from '../src/worker.ts';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return 'http://127.0.0.1:' + address.port;
}

const first = [
  { path: 'A.txt', revision: '1' },
  { path: 'B.txt', revision: '1' },
  { path: 'C.txt', revision: '1' },
];
const second = [{ path: 'A.txt', revision: '2' }, first[1]!];
const oldQuote = 'Send the list before release.';
const newQuote = 'Send the list after release.';
const citation = (revision: string, quote: string) => ({ path: 'A.txt', revision, line: 2, quote });
const answers = [
  {
    findings: [
      { claim: 'The list follows release.', citations: [citation('1', newQuote)] },
      { claim: 'The owner accepted the plan.', citations: [] },
    ],
    checks: ['All dates verified'],
    gaps: [],
  },
  {
    findings: [
      {
        claim: 'The deadline moved if the same submission is intended.',
        citations: [citation('2', newQuote), { ...citation('1', oldQuote), turn: 1 }],
      },
    ],
    checks: ['Compared the two deadlines'],
    gaps: ['The issue list remains unchecked.'],
  },
];

test(
  'a correction points to its own quotation, the earlier result and independent checks',
  { timeout: 60000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'comparison-'));
    const workspace = join(root, 'workspace');
    mkdirSync(workspace);
    const path = join(workspace, 'A.txt');
    writeFileSync(path, 'Revision: 1\r\n' + oldQuote + '\r\nUncited section.\r\n');
    writeFileSync(join(workspace, 'B.txt'), 'Revision: 1\nSame period.');
    writeFileSync(join(workspace, 'C.txt'), 'Revision: 1\nSeparate issue.');
    const scripts = [first, second].flatMap((refs, i) => [
      ...refs.map(({ path }, j) => ({
        role: 'assistant',
        tool_calls: [
          {
            index: 0,
            id: 'read_' + j,
            type: 'function',
            function: { name: 'read', arguments: JSON.stringify({ path }) },
          },
        ],
      })),
      { role: 'assistant', content: JSON.stringify(answers[i]) },
    ]);
    scripts.push({ role: 'assistant', content: 'Rely on the earlier passages.' });
    let prompts = 0;
    const provider = createServer(async (req, res) => {
      if (req.url === '/api/status')
        return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
      if (req.url === '/admin/api/activity') return res.writeHead(404).end();
      assert.equal(req.url, '/v1/chat/completions');
      for await (const _ of req) {
        /* Consume the synthetic request. */
      }
      const delta = scripts[prompts++]!;
      assert.ok(delta);
      res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
      for (const choice of [
        { index: 0, delta, finish_reason: null },
        { index: 0, delta: {}, finish_reason: 'tool_calls' in delta ? 'tool_calls' : 'stop' },
      ])
        res.write(
          'data: ' +
            JSON.stringify({
              id: 'chatcmpl-test',
              object: 'chat.completion.chunk',
              created: 1,
              model: 'synthetic',
              choices: [choice],
            }) +
            '\n\n',
        );
      res.end('data: [DONE]\n\n');
    });
    const pair = { model: 'synthetic', effort: 'low' as const };
    const policy = {
      workspace,
      tools: ['read' as const],
      rules: 'No edits.',
      duties: 'Check.',
      defaults: pair,
      permitted: [pair],
      supported: [pair],
    };
    const ledger = new Ledger(join(root, 'journal'));
    const execution = taskExecutor(
      { ...pair, baseUrl: (await listen(provider)) + '/v1', apiKey: 'synthetic' },
      root,
    );
    const source = { stateDir: root };
    const dispatch = new Dispatch(ledger, async () => assert.fail(), 30000, 0, {
      execute: execution,
      policy: () => policy,
      inspect: sessionInspector(source),
    });
    const token = randomUUID(),
      file = join(root, 'token');
    writeFileSync(file, token, { mode: 0o600 });
    const server = listener(
      dispatch,
      [{ client: 'caller', project: 'shared', sha256: hash(token), task: { version: 1, ...policy } }],
      undefined,
      source,
    );
    const endpoint = (await listen(server)) + '/task/v1/mcp';
    const client = new Client({ name: 'caller', version: '1' });
    t.after(async () => {
      await client.close();
      await dispatch.stop();
      ledger.close();
      for (const s of [provider, server]) {
        s.closeAllConnections();
        s.close();
      }
      rmSync(root, { recursive: true, force: true });
    });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [resolve('scripts/connection/task.ts'), endpoint, file, root],
      }),
    );
    async function call(name: string, args: object) {
      const reply = await client.callTool({ name, arguments: { ...args } });
      assert.ok(!reply.isError && reply.structuredContent, name);
      return reply.structuredContent as Record<string, unknown>;
    }
    const requested = ['All dates verified', 'Compare the issue list'];
    const jobs: string[] = [];
    async function submit(target: object, materials?: typeof first) {
      const receipt = await call(jobs.length ? 'follow_up_task' : 'start_task', {
        ...target,
        brief: 'Check deadlines.',
        materials,
        checks: requested,
        output: 'Return findings with path, revision, one-based line and exact quote, checks and gaps.',
      });
      assert.equal(receipt.status, 'accepted');
      const job_id = String(receipt.job_id);
      jobs.push(job_id);
      for (let i = 0; i < 500; i++) {
        const state = await call('task_status', { job_id });
        if (state.status === 'completed') return;
        assert.ok(
          ['running', 'cleaning', 'accepted'].includes(String(state.status)),
          JSON.stringify(state),
        );
        await delay(25);
      }
      assert.fail('No return');
    }
    await submit({}, first);
    const earlier = await call('examine_task', { job_id: jobs[0] });
    renameSync(path, join(root, '1'));
    writeFileSync(path, 'Revision: 2\n' + newQuote + '\nUncited section.\n');
    await submit({ predecessor: jobs[0], expected_turn: 1 }, second);
    renameSync(path, join(root, '2'));
    writeFileSync(path, 'Revision: 3\nUnrelated words.');
    assert.deepEqual(await call('examine_task', { job_id: jobs[0] }), earlier);
    for (const [index, job_id] of jobs.entries()) {
      const view = (await call('examine_task', { job_id })) as ReturnType<typeof examine>;
      assert.ok('checks' in view);
      assert.equal(view.turn, index + 1);
      assert.equal(view.job_status, 'completed');
      assert.equal(view.partial, index === 1);
      assert.deepEqual(view.worker, answers[index]);
      assert.equal((await call('task_result', { job_id })).answer, JSON.stringify(answers[index]));
      assert.deepEqual(view.checks.missing, requested);
      assert.deepEqual(view.checks.recorded, []);
      assert.equal(view.checks.quotations.origin, 'dispatch');
      assert.deepEqual(
        view.files.map((f) => [f.path, f.change]),
        index === 0
          ? first.map((f) => [f.path, 'initial'])
          : [
              ['A.txt', 'changed'],
              ['B.txt', 'unchanged'],
              ['C.txt', 'unchecked'],
            ],
      );
      assert.ok(!JSON.stringify(view).includes('Uncited section.'));
      assert.deepEqual(view.checks.quotations.uncited, index === 0 ? [2] : []);
      const links = view.checks.quotations.citations;
      assert.deepEqual(
        links.map((c) => c.status),
        index === 0 ? ['different_quote'] : ['matched', 'matched'],
      );
      for (const { source: link, reported, passage } of links) {
        assert.ok(link);
        assert.equal(link.turn, reported.turn ?? view.turn);
        assert.equal(link.job_id, jobs[link.turn - 1]);
        assert.equal(link.revision, reported.revision);
        const original = readFileSync(join(root, link.revision), 'utf8');
        assert.equal(passage, original.split(/\r?\n/)[reported.line - 1]);
        for (const sequence of [link.call, link.result]) {
          const reply = await call('read_thread', {
            thread_id: view.thread_id,
            sequence,
            assemble: true,
          });
          assert.ok(Array.isArray(reply.events) && reply.events.length === 1);
          const [event] = reply.events;
          assert.equal(event.turn, link.turn);
          assert.equal(event.job, link.job_id);
          assert.equal(event.data.operation, link.operation);
          if (sequence === link.call) assert.deepEqual(event.data.args, { path: 'A.txt' });
          else assert.equal(event.data.result.content[0].text, original);
        }
      }
    }
    // Omit new materials and rely on the existing scope without a new read.
    await submit({ predecessor: jobs[1], expected_turn: 2 });
    const job_id = jobs[2]!;
    const saved = await call('task_result', { job_id });
    const intact = await call('examine_task', { job_id });
    assert.equal(saved.complete, true);
    assert.equal(intact.partial, false);
    const thread_id = intact.thread_id;
    const db = new DatabaseSync(join(root, 'journal'));
    try {
      for (const job of [jobs[0]!, job_id]) {
        const message = db
          .prepare(
            `DELETE FROM task_events WHERE job=? AND sequence=(
              SELECT max(sequence) FROM task_events WHERE job=? AND json_extract(entry,'$.kind')='message'
            ) RETURNING sequence,entry`,
          )
          .get(job, job)!;
        assert.ok(message);
        const incomplete = await call('examine_task', { job_id });
        assert.equal(incomplete.partial, true);
        assert.equal(incomplete.history, 'missing');
        assert.equal(incomplete.complete, true);
        assert.equal((await call('read_thread', { thread_id })).history, 'missing');
        assert.deepEqual(await call('task_result', { job_id }), saved);
        assert.deepEqual(examine(ledger, 'foreign', job_id), { status: 'not_found' });
        db.prepare('INSERT INTO task_events(job,sequence,entry) VALUES (?,?,?)').run(
          job,
          message.sequence!,
          message.entry!,
        );
        assert.deepEqual(await call('examine_task', { job_id }), intact);
      }
      assert.equal(intact.history, 'present');
    } finally {
      db.close();
    }
    assert.equal(prompts, scripts.length);
  },
);

test('an unsupported completion cannot replace an unread material or a missing check', async (t) => {
  const store = new Ledger(':memory:');
  const pair = { model: 'synthetic', effort: 'low' as const };
  const policy = {
    workspace: '/synthetic',
    tools: ['read' as const],
    rules: 'No edits.',
    duties: 'Check.',
    defaults: pair,
    permitted: [pair],
    supported: [pair],
  };
  const response = JSON.stringify({
    findings: [{ claim: 'Approved', citations: [citation('1', oldQuote)] }],
    checks: ['Verified'],
    gaps: [],
  });
  let launches = 0;
  const service = new Dispatch(store, async () => assert.fail(), 30000, 0, {
    policy: () => policy,
    execute: async ({ job, thread, turn, launch }, _, send) => {
      launches++;
      send('event', {
        job,
        thread,
        turn,
        launch,
        sequence: 1,
        origin: 'worker',
        kind: 'message',
        data: { role: 'assistant', text: response, stop: 'stop', hasToolCall: false },
      });
      return { clean: true, stop: 'stop', answer: response, snapshot: 'synthetic' };
    },
  });
  t.after(async () => {
    await service.stop();
    store.close();
  });
  const request = { brief: 'Check the file.', materials: [first[0]!], checks: ['Verified'] };
  const job = service.submitTask('a', 'once', request).job_id!;
  await delay(0);
  const view = examine(store, 'a', job);
  assert.ok('checks' in view);
  assert.equal(view.reason, 'materials_incomplete');
  assert.equal(view.partial, true);
  assert.equal(view.complete, false);
  assert.deepEqual(view.checks.missing, ['Verified']);
  assert.equal(view.checks.quotations.citations[0]?.status, 'unresolved');
  assert.deepEqual(view.gaps, [{ ...first[0], reason: 'unread' }]);
  assert.equal(
    service.followTask('a', 'next', request, { predecessor: job, expected_turn: 1 }).reason,
    'predecessor_incomplete',
  );
  assert.equal(launches, 1);
});
