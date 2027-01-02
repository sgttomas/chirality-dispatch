import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { RpcClient } from '@earendil-works/pi-coding-agent';
import { connect } from '../scripts/client.ts';
import { Dispatch } from '../src/dispatch.ts';
import { Ledger } from '../src/ledger.ts';
import { hash, listener } from '../src/http.ts';
import { sessionInspector } from '../src/threads/read.ts';
import { taskExecutor } from '../src/worker.ts';
import { execute } from '../src/pi/execute.ts';
import type { ProjectPolicy } from '../src/brief/index.ts';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return 'http://127.0.0.1:' + address.port;
}

test(
  'scoped refusal at inspection and after delayed admission preserves the original and never prompts a replacement',
  { timeout: 60000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'continuation-guards-'));
    const workspace = join(root, 'workspace');
    mkdirSync(workspace);
    const pair = { model: 'synthetic', effort: 'low' } as const;
    const pairs = [pair, { ...pair, model: 'other' }, { ...pair, effort: 'high' as const }];
    const original: ProjectPolicy = {
      tools: ['read', 'ask'],
      workspace,
      duties: 'Check.',
      rules: 'Report.',
      defaults: pair,
      permitted: pairs,
      supported: pairs,
    };
    const scope = JSON.stringify(['first', 'shared']);
    const tokens = [randomUUID(), randomUUID()];
    const answer = 'Original conclusion with a qualification.';
    let prompts = 0;
    const fixture = createServer(async (req, res) => {
      if (req.url === '/api/status')
        return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
      if (req.url === '/admin/api/activity') return res.writeHead(404).end();
      assert.equal(req.url, '/v1/chat/completions');
      for await (const _ of req) {
        /* Consume the complete synthetic prompt. */
      }
      prompts++;
      res.writeHead(200, { 'content-type': 'text/event-stream', 'x-omlx-request-id': randomUUID() });
      for (const choice of [
        { index: 0, delta: { role: 'assistant', content: answer }, finish_reason: null },
        { index: 0, delta: {}, finish_reason: 'stop' },
      ])
        res.write(
          'data: ' +
            JSON.stringify({
              id: 'chatcmpl-test',
              object: 'chat.completion.chunk',
              created: 1,
              model: pair.model,
              choices: [choice],
            }) +
            '\n\n',
        );
      res.end('data: [DONE]\n\n');
    });
    t.after(() => {
      fixture.closeAllConnections();
      fixture.close();
      rmSync(root, { recursive: true, force: true });
    });
    const local = { model: pair.model, baseUrl: (await listen(fixture)) + '/v1', apiKey: 'synthetic' };
    const run = taskExecutor(local, root);
    const database = join(root, 'original');
    const first = new Ledger(database, { workers: 1, queue: 2 });
    const dispatch = new Dispatch(first, async () => assert.fail(), 30000, 0, {
      policy: () => original,
      execute: run,
    });
    const parent = dispatch.submitTask(scope, randomUUID(), { brief: 'First.' });
    const thread = parent.thread_id!;
    const predecessor = parent.job_id!;
    async function wait(ledger: Ledger, job: string) {
      for (let i = 0; i < 1000; i++) {
        const state = ledger.readTask(scope, job);
        if (!['accepted', 'running', 'cleaning'].includes(state.status)) return state;
        await delay(20);
      }
      assert.fail('worker did not finish');
    }
    try {
      assert.equal((await wait(first, predecessor)).status, 'completed');
    } finally {
      await dispatch.stop();
      first.close();
    }
    assert.equal(prompts, 1);
    const dir = join(root, 'sessions', thread);
    const [file] = readdirSync(dir).filter((name) => name.endsWith('.jsonl'));
    const path = join(dir, file!);
    const bytes = readFileSync(path);
    const sourceDb = new DatabaseSync(database);
    t.after(() => sourceDb.close());
    // Only the disposable Pi home changes. The normal adapter still verifies
    // the effective settings and supplies the refusal to the project caller.
    let override: object | undefined;
    let home: string;
    const start = RpcClient.prototype.start;
    t.mock.method(RpcClient.prototype, 'start', function (this: RpcClient) {
      const settings = join(home, 'agent', 'settings.json');
      writeFileSync(
        settings,
        JSON.stringify({ ...JSON.parse(readFileSync(settings, 'utf8')), ...override }),
      );
      return start.call(this);
    });
    const mode = statSync(path).mode & 0o777;
    const cases = [
      // Root bypasses ordinary file permission checks.
      ...(process.getuid?.() === 0 ? [] : ['session_unavailable']),
      'session_missing',
      'session_mismatch',
      'session_expired',
      'workspace_changed',
      'tools_changed',
      'instructions_changed',
      'history_changed',
      'stale_predecessor',
      'provider_retry_changed',
      'agent_retry_changed',
      'compaction_changed',
    ];
    for (const reason of cases) {
      const copy = join(root, reason);
      sourceDb.prepare('VACUUM INTO ?').run(copy);
      const ledger = new Ledger(copy);
      let expired = false,
        launches = 0;
      let policy = original;
      const source = { stateDir: root, expired: () => expired };
      override = undefined;
      const service = new Dispatch(ledger, async () => assert.fail(), 30000, 0, {
        policy: () => policy,
        inspect: sessionInspector(source),
        execute: async (task, signal, event, ...ports) => {
          launches++;
          if (!override) return run(task, signal, event, ...ports);
          home = mkdtempSync(join(root, 'worker-'));
          const outcome = await execute({ ...local, ...task, sessionDir: dir }, home, signal, (e) =>
            event('event', e),
          );
          return { ...outcome, clean: true };
        },
      });
      service.recover(new Set([scope]), new Set([scope]));
      ledger.throttle(0);
      const server = listener(
        service,
        tokens.map((token, i) => ({
          client: i ? 'foreign' : 'first',
          project: 'shared',
          sha256: hash(token),
          task: { version: 1, ...original },
        })),
        undefined,
        source,
      );
      const endpoint = (await listen(server)) + '/task/v1/mcp';
      const caller = await connect(endpoint, tokens[0]!);
      const denied = await connect(endpoint, tokens[1]!);
      try {
        const request = {
          predecessor,
          expected_turn: 1,
          brief: 'Check again.',
          queue: true,
          client_request_id: randomUUID(),
        };
        const attempt = (changes: object = {}) =>
          caller.call('follow_up_task', { ...request, ...changes });
        if (reason === 'session_missing') {
          for (const [key, value] of [
            ['model', 'other'],
            ['effort', 'high'],
          ] as const)
            assert.deepEqual(await attempt({ [key]: value }), {
              status: 'refused',
              reason: key + '_changed',
            });
          renameSync(path, path + '.absent');
          assert.deepEqual(await attempt(), { status: 'refused', reason });
          assert.deepEqual(
            readdirSync(dir).filter((f) => f.endsWith('.jsonl')),
            [],
          );
          renameSync(path + '.absent', path);
        }
        if (reason === 'session_unavailable') {
          for (const entry of [dir, path]) {
            const permissions = statSync(entry).mode & 0o777;
            chmodSync(entry, 0);
            try {
              assert.throws(() => readFileSync(path), { code: 'EACCES' });
              const view = await caller.call('read_thread', { thread_id: thread });
              assert.ok('continuation' in view);
              assert.deepEqual(view.continuation, {
                predecessor,
                expected_turn: 1,
                available: false,
                reason,
              });
              assert.deepEqual(await attempt(), { status: 'refused', reason });
              assert.deepEqual(await denied.call('follow_up_task', request), { status: 'not_found' });
            } finally {
              chmodSync(entry, permissions);
            }
          }
        }
        const queued = await attempt();
        assert.equal(queued.status, 'queued');
        assert.equal(launches, 0);
        switch (reason) {
          case 'session_missing':
            renameSync(path, path + '.missing');
            break;
          case 'session_mismatch':
            writeFileSync(path, bytes.toString().replace(thread, randomUUID()));
            break;
          case 'session_expired':
            expired = true;
            break;
          case 'workspace_changed':
            policy = { ...policy, workspace: root };
            break;
          case 'tools_changed':
            policy = { ...policy, tools: ['ask', 'read'] };
            break;
          case 'instructions_changed':
            policy = { ...policy, rules: 'Changed.' };
            break;
          case 'stale_predecessor': {
            const db = new DatabaseSync(copy);
            db.prepare('UPDATE task_jobs SET turn=3 WHERE job=?').run(queued.job_id!);
            db.close();
            break;
          }
          case 'history_changed': {
            const db = new DatabaseSync(copy);
            db.prepare('DELETE FROM task_events WHERE job=? AND sequence=1').run(predecessor);
            db.close();
            break;
          }
          case 'provider_retry_changed':
            override = { retry: { enabled: false, provider: { maxRetries: 2 } } };
            break;
          case 'agent_retry_changed':
            override = { retry: { enabled: true, provider: { maxRetries: 0 } } };
            break;
          case 'compaction_changed':
            override = { compaction: { enabled: true } };
            break;
        }
        const before = readdirSync(dir);
        const contents = reason === 'session_missing' ? undefined : readFileSync(path);
        assert.deepEqual(await denied.call('follow_up_task', request), { status: 'not_found' });
        assert.deepEqual(await denied.call('read_thread', { thread_id: thread }), {
          status: 'not_found',
        });
        if (reason === 'session_unavailable') chmodSync(path, 0);
        ledger.throttle(1);
        service.tick();
        const done = await wait(ledger, queued.job_id!);
        if (reason === 'session_unavailable') chmodSync(path, mode);
        assert.equal(done.status, 'failed', reason);
        assert.equal((await caller.call('task_status', { job_id: queued.job_id })).reason, reason);
        assert.deepEqual(await attempt(), done);
        assert.equal(launches, override ? 1 : 0);
        assert.equal(prompts, 1);
        assert.deepEqual(readdirSync(dir), before);
        if (contents) assert.deepEqual(readFileSync(path), contents);
        const result = await caller.call('task_result', { job_id: predecessor });
        assert.equal(result.status, 'completed');
        assert.equal((result as { answer?: string }).answer, answer);
        assert.deepEqual(await denied.call('task_status', { job_id: queued.job_id }), {
          status: 'not_found',
        });
        if (reason === 'compaction_changed') {
          override = undefined;
          const fresh = await caller.call('start_task', {
            brief: 'Check again.',
            client_request_id: randomUUID(),
          });
          assert.equal((await wait(ledger, fresh.job_id!)).status, 'completed');
          assert.notEqual(ledger.readTask(scope, fresh.job_id!).thread_id, thread);
          assert.equal(prompts, 2);
        }
      } finally {
        await Promise.all([caller.close(), denied.close()]);
        await service.stop();
        server.closeAllConnections();
        server.close();
        ledger.close();
        if (reason === 'session_unavailable') chmodSync(path, mode);
        if (reason === 'session_missing') renameSync(path + '.missing', path);
        if (reason === 'session_mismatch') writeFileSync(path, bytes);
      }
    }
  },
);
