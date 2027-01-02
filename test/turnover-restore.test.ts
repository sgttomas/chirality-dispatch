import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import {
  cpSync,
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
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { connect } from '../scripts/client.ts';
import { hash } from '../src/http.ts';
import { EvidenceReader } from '../src/journal/evidence.ts';
import { Ledger } from '../src/ledger.ts';
import { inspectEvidenceSession } from '../src/pi/session.ts';
import { full, legacyDatabase, narrowed, proofTools, saved } from './legacy.ts';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return address.port;
}

function files(directory: string) {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .sort()
    .flatMap((name) => {
      const path = join(directory, name);
      return statSync(path).isFile()
        ? [[name, createHash('sha256').update(readFileSync(path)).digest('hex')]]
        : [];
    });
}

test(
  'stop unsafe rollback and compare a paired proof restore without replay',
  { timeout: 60000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'dispatch-restore-'));
    const state = join(root, 'state'),
      source = join(root, 'protected');
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const old = legacyDatabase(state);
    const config = join(state, 'config.json');
    const token = randomUUID(),
      foreign = randomUUID();
    const requests: string[] = [];
    const model = createServer(async (req, res) => {
      if (req.url === '/api/status')
        return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
      if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const { tools, messages } = JSON.parse(raw);
      const name = tools[0].function.name;
      requests.push(name);
      const call = messages.length === 2;
      const delta = call
        ? {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'demo' + requests.length,
                type: 'function',
                function: { name, arguments: '{}' },
              },
            ],
          }
        : { role: 'assistant', content: JSON.stringify(name === 'ask_register' ? narrowed : full) };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const choice of [
        { index: 0, delta, finish_reason: null },
        { index: 0, delta: {}, finish_reason: call ? 'tool_calls' : 'stop' },
      ])
        res.write(
          'data: ' +
            JSON.stringify({
              id: 'chatcmpl-test',
              object: 'chat.completion.chunk',
              created: 1,
              model: 'demo',
              choices: [choice],
            }) +
            '\n\n',
        );
      res.end('data: [DONE]\n\n');
    });
    t.after(() => {
      model.closeAllConnections();
      model.close();
    });
    mkdirSync(join(root, '.omlx'), { mode: 0o700 });
    writeFileSync(
      join(root, '.omlx/settings.json'),
      JSON.stringify({ server: { port: await listen(model) }, auth: { api_key: 'test' } }),
      { mode: 0o600 },
    );
    const placeholder = createServer();
    const port = await listen(placeholder);
    await new Promise<void>((resolve) => placeholder.close(() => resolve()));
    const settings = {
      port,
      model: 'demo',
      capacity: { workers: 1, queue: 0 },
      clients: [
        { client: 'alice', project: 'legacy', sha256: hash(token) },
        { client: 'alice', project: 'other', sha256: hash(foreign) },
      ],
    };
    writeFileSync(config, JSON.stringify(settings), { mode: 0o600 });
    const url = 'http://127.0.0.1:' + port + '/mcp';
    const env = { HOME: root, TMPDIR: root, PATH: dirname(process.execPath) + ':/usr/bin:/bin' };
    type Caller = Awaited<ReturnType<typeof connect>>;
    async function run<T>(exercise: (client: Caller) => Promise<T>) {
      const service = spawn(process.execPath, ['src/main.ts', state], {
        env,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      let client: Caller | undefined;
      try {
        const [ready] = await once(service.stdout, 'data', { signal: AbortSignal.timeout(10000) });
        assert.match(String(ready), /Dispatch ready/);
        client = await connect(url, token);
        assert.deepEqual((await client.list()).sort(), proofTools);
        return await exercise(client);
      } finally {
        await client?.close();
        if (service.exitCode === null && service.signalCode === null) {
          const stopped = once(service, 'exit');
          service.kill('SIGTERM');
          assert.deepEqual(await stopped, [0, null]);
        }
      }
    }
    async function wait(client: Caller, job_id: string, status: 'waiting' | 'completed') {
      for (let i = 0; i < 500; i++) {
        const view = await client.call('get_job', { job_id });
        if (view.status === status) return view;
        assert.ok(['accepted', 'running'].includes(view.status), view.status);
        await delay(40);
      }
      assert.fail('Expected ' + status);
    }

    const order = { ...saved.order, mode: 'review', client_request_id: randomUUID() };
    const review = await run(async (client) => {
      const { job_id } = await client.call('submit_job', order);
      await wait(client, job_id!, 'waiting');
      await client.call('steer_job', { job_id, focus: 'basis' });
      await client.call('answer_job', { job_id, selection: 'exclude_r4' });
      return wait(client, job_id!, 'completed');
    });
    assert.deepEqual(review.findings, { missing_basis: 1 });
    const id = review.job_id!;
    function inspect() {
      const reader = new EvidenceReader(old.path);
      try {
        // This fixture has two original jobs and at most one additional job.
        const jobs = reader.recent().map(({ id, evidence_id }) => {
          const { report, binding } = reader.read(String(id));
          assert.deepEqual(reader.read(String(evidence_id)).report, report);
          const session =
            binding &&
            inspectEvidenceSession(binding.scope, {
              ...binding,
              sessionDir: join(state, 'sessions', binding.thread),
            });
          return { report, session };
        });
        return { live: reader.live(), jobs };
      } finally {
        reader.close();
      }
    }
    const sessions = join(state, 'sessions');
    const expectedSessions = files(sessions);
    const before = inspect();
    assert.equal(before.live, false);
    assert.deepEqual(
      before.jobs.map(({ report, session }) => [
        report.id,
        report.evidence,
        report.recordMatches,
        report.verified,
        session,
      ]),
      [
        [id, review.evidence_id, true, { missing_basis: 1 }, 'present'],
        [old.job_id, old.evidence_id, true, saved.counts, undefined],
      ],
    );
    // The service and all SQLite connections are closed. Keep the source cold.
    // Every disposable candidate gets the original absolute Pi working directory.
    renameSync(state, source);
    const protectedFiles = files(source);
    function copy() {
      cpSync(source, state, { recursive: true, force: false, errorOnExist: true });
      assert.equal(statSync(state).mode & 0o077, 0);
      assert.deepEqual(files(state), protectedFiles);
    }
    // These are the operator's comparisons for this fixed inventory. Only a
    // matching copy proceeds to service startup. Set each refusal aside intact.
    function compare(candidate: typeof before) {
      assert.ok(readFileSync(config, 'utf8') === JSON.stringify(settings), 'configuration mismatch');
      assert.ok(!candidate.live, 'held or queued work');
      assert.equal(candidate.jobs.length, before.jobs.length, 'job inventory changed');
      assert.equal(candidate.jobs[0]!.session, 'present', 'review session unavailable');
      assert.deepEqual(files(sessions), expectedSessions, 'session inventory changed');
      assert.deepEqual(candidate, before, 'earlier evidence changed');
    }
    copy();
    writeFileSync(config, JSON.stringify({ ...settings, clients: settings.clients.slice(1) }));
    assert.throws(() => compare(inspect()), /configuration mismatch/);
    renameSync(state, join(root, 'changed-scope'));

    copy();
    renameSync(sessions, join(root, 'detached'));
    const missing = inspect();
    assert.deepEqual(missing.jobs[0], { ...before.jobs[0], session: 'missing' });
    assert.throws(() => compare(missing), /review session unavailable/);
    renameSync(state, join(root, 'missing-session'));

    // A valid session with the right ID and path can contain a different answer.
    copy();
    const directory = join(sessions, review.session_id!);
    const transcript = join(directory, readdirSync(directory).find((name) => name.endsWith('.jsonl'))!);
    const lines = readFileSync(transcript, 'utf8').trimEnd().split('\n');
    const last = lines.findLastIndex((line) => JSON.parse(line).message?.role === 'assistant');
    assert.ok(last >= 0);
    const entry = JSON.parse(lines[last]!);
    assert.equal(entry.message.content[0].text, JSON.stringify(narrowed));
    entry.message.content[0].text = JSON.stringify({ ...narrowed, missing_basis: ['R1'] });
    lines[last] = JSON.stringify(entry);
    writeFileSync(transcript, lines.join('\n') + '\n');
    const changed = inspect();
    assert.deepEqual(changed, before);
    assert.throws(() => compare(changed), /session inventory changed/);
    renameSync(state, join(root, 'changed-session'));

    copy();
    cpSync(directory, join(sessions, 'extra'), { recursive: true });
    assert.throws(() => compare(inspect()), /session inventory changed/);
    renameSync(state, join(root, 'extra-session'));

    for (const change of ['later job', 'later event', 'unresolved effect']) {
      copy();
      const ledger = new Ledger(old.path);
      try {
        if (change === 'later event') ledger.event(id, 'later_observation');
        else if (change === 'later job') {
          const later = ledger.submit(saved.scope, { ...saved.order, client_request_id: randomUUID() })
            .view.job_id!;
          assert.ok(ledger.start(later));
          ledger.finish(later, { clean: true, answer: JSON.stringify(full) });
        } else {
          const child = ledger.follow(saved.scope, id, randomUUID(), 'simulate_lost_receipt').view
            .job_id!;
          assert.ok(ledger.start(child));
          assert.ok(ledger.beginEffect(child));
          assert.equal(ledger.resolveEffect(child), 'unknown');
          ledger.finish(child, { clean: true });
        }
      } finally {
        ledger.close();
      }
      const later = inspect();
      if (change === 'later event') {
        assert.deepEqual(
          later.jobs.map((j) => j.report.id),
          before.jobs.map((j) => j.report.id),
        );
        assert.equal(later.jobs[0]!.report.events.at(-1)!.kind, 'later_observation');
        assert.throws(() => compare(later), /earlier evidence changed/);
      } else if (change === 'later job') {
        assert.equal(later.jobs[0]!.report.status, 'completed');
        assert.throws(() => compare(later), /job inventory changed/);
      } else {
        const { report } = later.jobs[0]!;
        assert.equal(report.status, 'unknown');
        assert.equal(report.held, 1);
        assert.ok('turn' in report && report.turn?.effect === 'unknown' && report.marker);
        assert.throws(() => compare(later), /held or queued work/);
      }
      renameSync(state, join(root, change));
    }

    copy();
    compare(inspect());
    const lookup = await run(async (client) => {
      const other = await connect(url, foreign);
      try {
        for (const job_id of [old.job_id, id]) {
          for (const name of ['get_job', 'cancel_job'])
            assert.deepEqual(await other.call(name, { job_id }), { status: 'not_found' });
        }
      } finally {
        await other.close();
      }
      assert.deepEqual(await client.call('submit_job', saved.order), {
        status: 'completed',
        job_id: old.job_id,
        evidence_id: old.evidence_id,
        findings: saved.counts,
      });
      assert.deepEqual(await client.call('submit_job', order), review);
      assert.deepEqual(await client.call('submit_job', { ...order, priority: 'normal' }), {
        status: 'conflict',
      });
      assert.deepEqual(await client.call('steer_job', { job_id: id, focus: 'basis' }), review);
      assert.deepEqual(await client.call('answer_job', { job_id: id, selection: 'exclude_r4' }), review);
      assert.deepEqual(inspect(), before);
      assert.deepEqual(requests, ['ask_register', 'ask_register']);
      const fresh = await client.call('submit_job', {
        ...saved.order,
        mode: 'lookup',
        client_request_id: randomUUID(),
      });
      return wait(client, fresh.job_id!, 'completed');
    });
    assert.deepEqual(requests, ['ask_register', 'ask_register', 'lookup_register', 'lookup_register']);
    assert.deepEqual(lookup.findings, { missing_basis: 1, revision_conflicts: 2 });
    const result = spawnSync(process.execPath, ['scripts/evidence.ts', state, lookup.evidence_id!], {
      env,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0);
    const report = JSON.parse(result.stdout);
    assert.equal(report.id, lookup.job_id);
    assert.equal(report.recordMatches, true);
    assert.deepEqual(report.verified, lookup.findings);
    const after = inspect();
    assert.deepEqual(after.jobs.slice(1), before.jobs);
    assert.equal(after.live, false);
    assert.deepEqual(files(source), protectedFiles);
  },
);
