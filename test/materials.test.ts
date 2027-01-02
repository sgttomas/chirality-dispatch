import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import type { TaskEntry } from '../src/journal/tasks.ts';
import { Ledger } from '../src/ledger.ts';
import { taskExecutor } from '../src/worker.ts';

const pair = { model: 'synthetic', effort: 'low' } as const;
// The caller resolves the supplied method against the project's synthetic catalogue.
function methodForTask(version: string) {
  const catalogue = [
    { version: '2.1', roles: ['TASK'], resources: ['Minimum: 5 days', 'Scope: business days only'] },
    { version: '1.0', roles: ['WORKING_ITEMS'], resources: ['FOREIGN-METHOD'] },
  ];
  const selected = catalogue.find((entry) => entry.version === version)!;
  return {
    name: 'notice-period',
    version: selected.version,
    taskEligible: selected.roles.includes('TASK'),
    instructions: 'Compare each period independently with the supplied minimum. Flag missing inputs.',
    resources: selected.resources,
  };
}
const first = 'Revision: 1\r\nNotice: 7 business days before release.\r\n';

type Prompt = {
  messages: { role: string; content: string | { text: string }[] }[];
  tools: { function: { name: string; parameters: { required: string[] } } }[];
  model: string;
  reasoning_effort: string;
};
type Reply = {
  status: string;
  reason?: string;
  job_id: string;
  thread_id: string;
  turn: number;
  question?: { text: string; question_id: string };
  answer?: string;
  stop?: string;
  complete?: boolean;
  events: TaskEntry[];
  next: string | null;
  tasks: unknown[];
  partial: boolean;
  gaps: unknown[];
  checks: { missing: string[]; recorded: unknown[] };
  files: {
    path: string;
    requested_revision: string;
    reads: { call: number; result: number; revision: string }[];
  }[];
};
function text(content: Prompt['messages'][number]['content']) {
  return typeof content === 'string' ? content : content.map((c) => c.text).join('');
}

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return 'http://127.0.0.1:' + addr.port;
}

function tool(id: string, name: string, args: object, content?: string) {
  return {
    role: 'assistant',
    content,
    tool_calls: [
      { index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } },
    ],
  };
}

// Drive each response from the actual provider input. This fixture has no
// access to the workspace, the chosen fault or the caller's eventual reply.
function respond(prompt: Prompt) {
  const assignment = JSON.parse(text(prompt.messages[1]!.content));
  const results = prompt.messages.filter((m) => m.role === 'tool').map((m) => text(m.content));
  if (!results.length) return tool('first', 'read', { path: assignment.materials[0].path });
  const rule = assignment.method?.resources[0] ?? assignment.brief;
  const minimum = Number(rule.match(/Minimum: (\d+)/)[1]);
  function compare(file: string, body: string) {
    const days = Number(body.match(/Notice: (\d+)/)?.[1]);
    return (
      file +
      ' is ' +
      Math.abs(days - minimum) +
      ' days ' +
      (days >= minimum ? 'above' : 'below') +
      ' the minimum.'
    );
  }
  const finding = compare('A', results[0]!);
  if (results.length === 1)
    return tool('second', 'read', { path: assignment.materials[1].path }, finding);
  const b = results[1]!;
  const missing = assignment.missingTools[0];
  const gap = b.startsWith('Revision:') ? undefined : JSON.parse(b);
  if ((missing || gap) && results.length === 2) {
    const issue = missing
      ? 'Access to ' + missing + ' is unavailable.'
      : gap.reason === 'missing_file'
        ? 'The file is missing.'
        : 'The revision differs.';
    const needed = missing ? 'its result' : gap.path + ' revision ' + gap.revision;
    return tool('help', 'ask', { question: issue + ' Can you supply ' + needed + '?' });
  }
  const conclusion = missing || gap ? 'Open. ' + results[2] : compare('B', b);
  return { role: 'assistant', content: finding + ' ' + conclusion };
}

for (const scenario of [
  'available',
  'no_method',
  'missing_file',
  'wrong_revision',
  'unavailable_tool',
]) {
  test(
    'stock Pi compares local revisions and reports material gaps: ' + scenario,
    { timeout: 60000 },
    async (t) => {
      const noMethod = scenario === 'no_method';
      const secondRevision = noMethod ? '02' : '2';
      const materials = [
        { path: 'A.txt', revision: '1' },
        { path: 'B.txt', revision: secondRevision },
      ];
      const second = 'Revision: ' + secondRevision + '\nNotice: 3 business days before release.\n';
      const root = mkdtempSync(join(tmpdir(), 'materials-'));
      const workspace = join(root, 'work');
      mkdirSync(workspace);
      writeFileSync(join(workspace, 'AGENTS.md'), 'FOREIGN-AMBIENT');
      writeFileSync(join(workspace, 'other.txt'), 'Revision: 2\nFOREIGN-FILE');
      writeFileSync(join(workspace, 'A.txt'), first);
      if (scenario !== 'missing_file')
        writeFileSync(
          join(workspace, 'B.txt'),
          scenario === 'wrong_revision' ? 'Revision: 1\nFOREIGN-REVISION\n' : second,
        );
      const prompts: Prompt[] = [];
      const inference = createServer(async (req, res) => {
        if (req.url === '/api/status')
          return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
        if (req.url === '/admin/api/activity') return res.writeHead(404).end();
        assert.equal(req.url, '/v1/chat/completions');
        let body = '';
        req.setEncoding('utf8');
        for await (const part of req) body += part;
        const prompt = JSON.parse(body) as Prompt;
        prompts.push(prompt);
        const delta = respond(prompt);
        res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
        for (const choice of [
          { index: 0, delta, finish_reason: null },
          { index: 0, delta: {}, finish_reason: 'tool_calls' in delta ? 'tool_calls' : 'stop' },
        ])
          res.write(
            'data: ' +
              JSON.stringify({
                id: 'chatcmpl-compare',
                object: 'chat.completion.chunk',
                created: 1,
                model: pair.model,
                choices: [choice],
              }) +
              '\n\n',
          );
        res.end('data: [DONE]\n\n');
      });
      const baseUrl = (await listen(inference)) + '/v1';
      const run = taskExecutor({ baseUrl, model: pair.model, apiKey: 'FOREIGN-KEY' }, root);
      const ledger = new Ledger(join(root, 'db'));
      const token = randomUUID();
      const policy = {
        workspace,
        tools: ['ask' as const, 'read' as const],
        rules: 'Use the specified revisions only.',
        duties: 'Compare the notices.',
        defaults: pair,
        permitted: [pair],
        supported: [pair],
      };
      const launches: string[] = [];
      const dispatch = new Dispatch(ledger, async () => assert.fail(), 45000, 0, {
        policy: () => policy,
        execute: (task, ...rest) => {
          launches.push(task.job);
          return run(task, ...rest);
        },
      });
      const server = listener(dispatch, [
        { client: 'caller', project: 'notice', sha256: hash(token), task: { ...policy, version: 1 } },
      ]);
      const client = new Client({ name: 'materials', version: '1' });
      t.after(async () => {
        await client.close();
        await dispatch.stop();
        for (const s of [server, inference]) {
          s.closeAllConnections();
          s.close();
        }
        ledger.close();
        rmSync(root, { recursive: true, force: true });
      });
      await client.connect(
        new StreamableHTTPClientTransport(new URL((await listen(server)) + '/task/v1/mcp'), {
          requestInit: { headers: { authorization: 'Bearer ' + token }, redirect: 'error' },
        }),
      );
      const raw = (name: string, args: object) => client.callTool({ name, arguments: { ...args } });
      async function call(name: string, args: object) {
        const r = await raw(name, args);
        assert.ok(!r.isError && r.structuredContent, name);
        return r.structuredContent as Reply;
      }
      const missingTool = scenario === 'unavailable_tool';
      const input = {
        brief: noMethod ? 'Check the notice periods. Minimum: 9 days.' : 'Check the notice periods.',
        materials,
        ...(!noMethod && {
          method: methodForTask('2.1'),
          requiredTools: missingTool ? ['read', 'lookup'] : ['read'],
        }),
        output: 'Compare the two results.',
        checks: ['Check the minimum.'],
        limits: ['No edits.'],
        integrator: 'Caller',
        reserved: ['Acceptance.'],
      };
      const request = { ...input, client_request_id: randomUUID() };
      assert.doesNotMatch(JSON.stringify(request), /Notice:|FOREIGN-/);
      const rejected = await raw('start_task', {
        ...request,
        method: methodForTask('1.0'),
      });
      assert.equal(rejected.isError, true);
      assert.deepEqual((await call('find_tasks', {})).tasks, []);
      assert.deepEqual(launches, []);
      assert.equal(prompts.length, 0);
      const { job_id, thread_id, turn, status } = await call('start_task', request);
      assert.equal(status, 'accepted');
      const job = { job_id };
      async function wait() {
        for (let n = 0; n < 600; n++) {
          const view = await call('task_status', job);
          if (!['accepted', 'running', 'cleaning'].includes(view.status)) return view;
          await delay(40);
        }
        assert.fail('No stop or question.');
      }
      async function events(kind: string) {
        const view = await call('read_thread', { thread_id, kind });
        assert.equal(view.next, null);
        assert.ok(
          view.events.every((e) => e.job === job_id && e.thread === thread_id && e.turn === turn),
        );
        return view.events;
      }
      let state = await wait();
      const finding = noMethod ? 'A is 2 days below the minimum.' : 'A is 2 days above the minimum.';
      const failedRead = scenario === 'missing_file' || scenario === 'wrong_revision';
      const calls = await events('tool_call');
      const results = await events('tool_result');
      for (const [index, op] of ['first', 'second'].entries()) {
        const reference = materials[index]!;
        const failed = index === 1 && failedRead;
        assert.deepEqual(calls[index]!.data, {
          operation: op,
          name: 'read',
          args: { path: reference.path },
        });
        const details = failed ? { ...reference, reason: scenario } : reference;
        const value = failed
          ? JSON.stringify(details)
          : readFileSync(join(workspace, reference.path), 'utf8');
        assert.equal(results[index]!.origin, 'tool');
        assert.deepEqual(results[index]!.data, {
          operation: op,
          name: 'read',
          isError: failed,
          result: {
            details,
            content: [{ type: 'text', text: value }],
            ...(failed && { isError: true }),
          },
        });
        assert.equal(text(prompts[index + 1]!.messages.at(-1)!.content), value);
      }
      assert.ok(
        (await events('message')).some(
          (e) => e.origin === 'worker' && (e.data as { text: string }).text === finding,
        ),
      );
      if (missingTool)
        assert.ok(
          (await events('error')).some(
            (e) =>
              e.origin === 'pi' &&
              (e.data as { tool: string }).tool === 'lookup' &&
              (e.data as { reason: string }).reason === 'unavailable_tool',
          ),
        );
      const gap = missingTool || failedRead;
      const reply = 'Leave it open for ' + randomUUID() + '.';
      if (gap) {
        assert.equal(state.status, 'waiting');
        assert.ok(state.question);
        const expected = missingTool
          ? 'Access to lookup is unavailable. Can you supply its result?'
          : scenario === 'missing_file'
            ? 'The file is missing. Can you supply B.txt revision 2?'
            : 'The revision differs. Can you supply B.txt revision 2?';
        assert.equal(state.question.text, expected);
        assert.equal((await events('question')).length, 1);
        assert.equal(prompts.length, 3);
        const instruction = {
          ...job,
          action: 'answer',
          expected_turn: turn,
          instruction_id: randomUUID(),
          question_id: state.question.question_id,
          text: reply,
        };
        assert.equal((await call('direct_task', instruction)).status, 'submitted');
        state = await wait();
        assert.equal((await call('direct_task', instruction)).status, 'observed');
        assert.equal(text(prompts[3]!.messages.at(-1)!.content), reply);
        assert.equal(state.reason, 'materials_incomplete');
      }
      assert.equal(state.status, gap ? 'failed' : 'completed');
      const result = await call('task_result', job);
      assert.equal(result.stop, 'stop');
      assert.equal(result.complete, !gap);
      assert.equal(
        result.answer,
        finding +
          ' ' +
          (gap
            ? 'Open. ' + reply
            : noMethod
              ? 'B is 6 days below the minimum.'
              : 'B is 2 days below the minimum.'),
      );
      const examined = await call('examine_task', job);
      assert.equal(examined.status, 'ok');
      assert.equal(examined.partial, gap);
      assert.deepEqual(
        examined.gaps,
        missingTool
          ? [{ reason: scenario, tool: 'lookup' }]
          : failedRead
            ? [{ ...materials[1], reason: scenario }]
            : [],
      );
      assert.deepEqual(examined.checks.missing, input.checks);
      assert.deepEqual(examined.checks.recorded, []);
      assert.deepEqual(
        examined.files.map((f) => ({ path: f.path, revision: f.requested_revision })),
        materials,
      );
      for (const [index, file] of examined.files.entries()) {
        const links = file.reads.map((r) => [r.call, r.result, r.revision]);
        assert.deepEqual(
          links,
          index === 1 && failedRead
            ? []
            : [[calls[index]!.sequence, results[index]!.sequence, materials[index]!.revision]],
        );
      }
      assert.deepEqual(launches, [job_id]);
      assert.equal(prompts.length, gap ? 4 : 3);
      assert.equal((await events('question')).length, gap ? 1 : 0);
      assert.equal((await events('operation')).length, 2);
      assert.equal((await events('attempt')).length, prompts.length * 2);
      assert.equal(prompts[0]!.messages.length, 2);
      assert.doesNotMatch(JSON.stringify(prompts[0]), /Notice:/);
      for (const p of prompts) {
        assert.equal(p.model, pair.model);
        assert.equal(p.reasoning_effort, pair.effort);
        assert.deepEqual(p.messages[0], {
          role: 'system',
          content: policy.duties + '\n\n' + policy.rules,
        });
        assert.deepEqual(
          p.tools.map((t) => [t.function.name, t.function.parameters.required]),
          [
            ['ask', ['question']],
            ['read', ['path']],
          ],
        );
        const { materialInstructions, missingTools, ...assignment } = JSON.parse(
          text(p.messages[1]!.content),
        );
        assert.deepEqual(assignment, input);
        assert.deepEqual(missingTools, missingTool ? ['lookup'] : []);
        assert.match(materialInstructions, /ask/i);
        assert.match(materialInstructions, /independent/i);
        assert.match(materialInstructions, /revision/i);
        assert.doesNotMatch(JSON.stringify(p), /FOREIGN-/);
        assert.ok(!JSON.stringify(p).includes(token));
      }
    },
  );
}
