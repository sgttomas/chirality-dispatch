import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as https } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { Dispatch } from '../src/dispatch.ts';
import { hash, listener } from '../src/http.ts';
import { Ledger, type View } from '../src/ledger.ts';
import { piExecutor } from '../src/worker.ts';
import { full, legacyDatabase, narrowed, proofTools, rechecked, saved } from './legacy.ts';

function temporary(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'dispatch-legacy-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function evidence(root: string, id: string, valid = true) {
  const result = spawnSync(process.execPath, ['scripts/evidence.ts', root, id], { encoding: 'utf8' });
  assert.equal(result.status, valid ? 0 : 1, result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.recordMatches, valid);
  return report;
}

test('pre-review database retains exact evidence, scoped retries and the stored packet', (t) => {
  const root = temporary(t);
  const { path, job_id, evidence_id } = legacyDatabase(root);
  const original = new DatabaseSync(path, { readOnly: true });
  try {
    assert.equal(original.prepare("SELECT 1 FROM sqlite_master WHERE name='turns'").get(), undefined);
    const row = original.prepare('SELECT input,answer FROM jobs').get()!;
    const packet: typeof saved.records = JSON.parse(String(row.input)).records;
    assert.deepEqual(packet, saved.records);
    assert.equal(packet.length, 4);
    assert.deepEqual(JSON.parse(String(row.answer)), {
      missing_basis: packet.flatMap((r) => (r.basis === null ? [r.id] : [])),
      revision_conflicts: packet.flatMap((r) => (r.required !== r.received ? [r.id] : [])),
    });
  } finally {
    original.close();
  }
  const before = evidence(root, evidence_id);
  assert.deepEqual(before.verified, saved.counts);
  assert.deepEqual(
    before.events.map((e: { kind: string }) => e.kind),
    ['accepted', 'running', 'completed'],
  );
  const ledger = new Ledger(path);
  try {
    ledger.recover();
    assert.deepEqual(ledger.submit(saved.scope, saved.order), {
      view: { status: 'completed', job_id, evidence_id, findings: saved.counts },
      created: false,
    });
    assert.equal(
      ledger.submit(saved.scope, { ...saved.order, priority: 'normal' }).view.status,
      'conflict',
    );
    assert.deepEqual(ledger.read('foreign', job_id), { status: 'not_found' });
  } finally {
    ledger.close();
  }
  assert.deepEqual(evidence(root, job_id), before);
  const db = new DatabaseSync(path);
  try {
    for (const changed of [
      { ...saved.answer, missing_basis: ['R4'] },
      { ...saved.answer, revision_conflicts: ['R3'] },
    ]) {
      db.prepare('UPDATE jobs SET answer=? WHERE id=?').run(JSON.stringify(changed), job_id);
      assert.equal(evidence(root, evidence_id, false).verified, null);
    }
  } finally {
    db.close();
  }
});

function certificate(root: string) {
  const cert = join(root, 'cert.pem'),
    key = join(root, 'key.pem');
  const config =
    '[req]\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\n';
  const file = join(root, 'openssl.cnf');
  writeFileSync(file, config);
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-config',
      file,
      '-subj',
      '/CN=localhost',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'pipe' },
  );
  return { cert: readFileSync(cert, 'utf8'), key: readFileSync(key) };
}

async function proofClient(root: string, url: string, token: string, stdio: boolean) {
  const file = join(root, randomUUID());
  writeFileSync(file, token, { mode: 0o600 });
  const client = new Client({ name: 'proof-compatibility', version: '0.3.0' });
  const bridge = fileURLToPath(new URL('../scripts/t3.ts', import.meta.url));
  await client.connect(
    stdio
      ? new StdioClientTransport({
          command: process.execPath,
          args: [bridge, url, file],
          env: { NODE_EXTRA_CA_CERTS: join(root, 'cert.pem') },
        })
      : new StreamableHTTPClientTransport(new URL(url), {
          requestInit: { headers: { authorization: 'Bearer ' + token }, redirect: 'error' },
        }),
  );
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    assert.doesNotMatch(
      JSON.stringify([result.content, result.structuredContent]),
      /PRIVATE_(ANSWER|ERROR)|R[1-4]/,
    );
    assert.ok(!result.isError && result.structuredContent);
    assert.deepEqual(result.content, [{ type: 'text', text: JSON.stringify(result.structuredContent) }]);
    return result.structuredContent as View;
  };
  return { client, call };
}

test(
  'HTTPS and registered stdio keep the six proof tools and resume a copied Pi review',
  { timeout: 90000 },
  async (t) => {
    const root = temporary(t);
    const tls = certificate(root);
    const tokens = [randomUUID(), randomUUID(), randomUUID()];
    const attempts: string[] = [];
    const model = createServer(async (req, res) => {
      if (req.url === '/api/status')
        return res.end(JSON.stringify({ active_requests: 0, waiting_requests: 0, models_loading: 0 }));
      if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
      let body = '';
      for await (const chunk of req) body += chunk;
      const { tools, messages } = JSON.parse(body);
      const offered = tools?.[0]?.function.name;
      const tool = messages.length === 2 && offered;
      attempts.push(offered ?? (messages.length === 2 ? 'inline' : 'recheck'));
      if (!offered && messages.length > 2) {
        const history = JSON.stringify(messages);
        assert.match(history, /Change of scope/);
        assert.match(history, /R3/);
        assert.doesNotMatch(history, /R4/);
      }
      const delta = tool
        ? {
            role: 'assistant',
            tool_calls: [
              {
                index: 0,
                id: 'demo' + attempts.length,
                type: 'function',
                function: { name: tool, arguments: '{}' },
              },
            ],
          }
        : {
            role: 'assistant',
            content: JSON.stringify(
              offered === 'ask_register' ? narrowed : !offered && messages.length > 2 ? rechecked : full,
            ),
          };
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      for (const choice of [
        { index: 0, delta, finish_reason: null },
        { index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' },
      ])
        res.write(
          'data: ' +
            JSON.stringify({
              id: 'chatcmpl-legacy',
              object: 'chat.completion.chunk',
              created: 1,
              model: 'demo',
              choices: [choice],
            }) +
            '\n\n',
        );
      res.end('data: [DONE]\n\n');
    });
    model.listen(0, '127.0.0.1');
    await once(model, 'listening');
    const addr = model.address();
    assert.ok(addr && typeof addr === 'object');
    const settings = {
      baseUrl: 'http://127.0.0.1:' + addr.port + '/v1',
      model: 'demo',
      apiKey: 'synthetic',
    };
    let launches = 0;
    const clients: Client[] = [];
    async function start(directory: string) {
      const ledger = new Ledger(join(directory, 'dispatch.sqlite'));
      ledger.configure({ workers: 1, queue: 0 }, settings.model);
      ledger.recover();
      const execute = piExecutor(settings, directory);
      const dispatch = new Dispatch(ledger, async (order, ...args) => {
        launches++;
        if (order.client_request_id === 'bad-answer') return { clean: true, answer: 'PRIVATE_ANSWER' };
        if (order.client_request_id === 'bad-worker') throw Error('PRIVATE_ERROR');
        return execute(order, ...args);
      });
      const http = listener(
        dispatch,
        tokens.map((token, index) => ({
          client: index === 1 ? 'bob' : 'alice',
          project: index === 2 ? 'other' : 'demo',
          sha256: hash(token),
        })),
      );
      const server = https(tls, (req, res) => {
        http.emit('request', req, res);
      });
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      const url = 'https://127.0.0.1:' + address.port + '/mcp';
      async function open(index: number, stdio: boolean) {
        const { call, client } = await proofClient(root, url, tokens[index]!, stdio);
        clients.push(client);
        assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), proofTools);
        const invalid = await client.callTool({
          name: 'submit_job',
          arguments: {
            packet: 'demo-01',
            mode: 'inline',
            client_request_id: 'invalid-order',
            brief: 'free form',
          },
        });
        assert.equal(invalid.isError, true);
        return call;
      }
      async function close() {
        await Promise.all(clients.splice(0).map((c) => c.close()));
        await dispatch.stop();
        server.closeAllConnections();
        server.close();
        ledger.close();
      }
      return { open, close };
    }
    const originalTrust = getCACertificates();
    setDefaultCACertificates([tls.cert]);
    let service: Awaited<ReturnType<typeof start>> | undefined;
    try {
      const paired = join(root, 'paired');
      mkdirSync(paired);
      service = await start(paired);
      let direct = await service.open(0, false),
        bridge = await service.open(0, true);
      const foreign = [await service.open(1, false), await service.open(2, true)];
      const wait = async (job_id: string, target: View['status']) => {
        for (let i = 0; i < 500; i++) {
          const view = await direct('get_job', { job_id });
          if (view.status === target) {
            assert.deepEqual(await bridge('get_job', { job_id }), view);
            return view;
          }
          assert.ok(
            ['accepted', 'running', 'draining', 'queued'].includes(view.status),
            JSON.stringify(view),
          );
          await delay(40);
        }
        assert.fail('Expected ' + target);
      };
      for (const mode of ['inline', 'lookup']) {
        const order = { packet: 'demo-01', mode, client_request_id: randomUUID(), priority: 'normal' };
        const [first, retry] = mode === 'inline' ? [direct, bridge] : [bridge, direct];
        const receipt = await first('submit_job', order);
        assert.equal(receipt.status, 'accepted');
        const again = await retry('submit_job', order);
        assert.equal(again.job_id, receipt.job_id);
        assert.equal(again.evidence_id, receipt.evidence_id);
        for (const change of [{ priority: 'urgent' }, { mode: 'review' }])
          assert.deepEqual(await retry('submit_job', { ...order, ...change }), { status: 'conflict' });
        const completed = await wait(receipt.job_id!, 'completed');
        assert.deepEqual(completed.findings, { missing_basis: 1, revision_conflicts: 2 });
        assert.deepEqual(await first('submit_job', order), completed);
      }
      const order = { packet: 'demo-01', mode: 'review', client_request_id: randomUUID() };
      const review = await bridge('submit_job', order);
      const id = { job_id: review.job_id! };
      const waiting = await wait(id.job_id, 'waiting');
      assert.equal(waiting.question, 'select_records');
      const follow = { ...id, action: 'recheck', client_request_id: randomUUID() };
      for (const other of foreign) {
        for (const [name, args] of Object.entries({
          get_job: id,
          cancel_job: id,
          answer_job: { ...id, selection: 'all_records' },
          steer_job: { ...id, focus: 'revisions' },
          follow_up: follow,
        }))
          assert.deepEqual(await other(name, args), { status: 'not_found' });
        assert.deepEqual(await direct('get_job', id), waiting);
      }
      const queued = await direct('follow_up', { ...follow, action: 'simulate_apply' });
      assert.equal(queued.status, 'queued');
      const withdrawn = await bridge('cancel_job', { job_id: queued.job_id });
      assert.equal(withdrawn.status, 'cancelled');
      assert.equal(withdrawn.effect, 'not_started');
      assert.deepEqual(await direct('get_job', { job_id: queued.job_id }), withdrawn);
      assert.equal((await bridge('steer_job', { ...id, focus: 'basis' })).steering, 'requested');
      assert.equal(
        (await direct('answer_job', { ...id, selection: 'exclude_r4' })).selection,
        'exclude_r4',
      );
      const done = await wait(id.job_id, 'completed');
      assert.deepEqual(done.findings, { missing_basis: 1 });
      assert.equal(done.steering, 'delivered');
      assert.equal(launches, 3);
      await service.close();
      service = undefined;
      // Pi binds a stored review to its original working directory.
      const archive = join(root, 'archive');
      renameSync(paired, archive);
      legacyDatabase(paired, archive);
      const before = evidence(paired, done.evidence_id!);
      assert.deepEqual(before.verified, { missing_basis: 1 });
      assert.equal(before.turn.root, review.session_id);
      const archived = new DatabaseSync(join(archive, 'dispatch.sqlite'));
      try {
        const row = archived.prepare('SELECT input,answer FROM jobs WHERE id=?').get(id.job_id)!;
        const packet: typeof saved.records = JSON.parse(String(row.input)).records;
        assert.deepEqual(JSON.parse(String(row.answer)), narrowed);
        assert.deepEqual(
          packet.filter((r) => r.basis === null).map((r) => r.id),
          full.missing_basis,
        );
        assert.deepEqual(
          packet.filter((r) => r.required !== r.received).map((r) => r.id),
          full.revision_conflicts,
        );
        archived.prepare('UPDATE jobs SET answer=? WHERE id=?').run(JSON.stringify(full), id.job_id);
        assert.equal(evidence(archive, id.job_id, false).verified, null);
      } finally {
        archived.close();
      }
      service = await start(paired);
      direct = await service.open(0, false);
      bridge = await service.open(0, true);
      assert.deepEqual(await direct('submit_job', order), done);
      assert.deepEqual(await bridge('get_job', id), done);
      assert.deepEqual(await bridge('get_job', { job_id: queued.job_id }), withdrawn);
      assert.deepEqual(evidence(paired, id.job_id), before);
      assert.equal(launches, 3);
      const next = { ...follow, client_request_id: randomUUID() };
      const child = await direct('follow_up', next);
      assert.equal(child.session_id, review.session_id);
      assert.equal((await bridge('follow_up', next)).job_id, child.job_id);
      assert.deepEqual(await bridge('follow_up', { ...next, priority: 'normal' }), {
        status: 'conflict',
      });
      assert.deepEqual((await wait(child.job_id!, 'completed')).findings, {
        missing_basis: 1,
        revision_conflicts: 1,
      });
      assert.deepEqual(attempts, [
        'inline',
        'lookup_register',
        'lookup_register',
        'ask_register',
        'ask_register',
        'recheck',
      ]);
      assert.equal(launches, 4);
      const active = await direct('submit_job', { ...order, client_request_id: randomUUID() });
      await wait(active.job_id!, 'waiting');
      const cancel = { job_id: active.job_id! };
      assert.equal((await bridge('cancel_job', cancel)).status, 'draining');
      const cancelled = await wait(cancel.job_id, 'cancelled');
      assert.deepEqual(await direct('cancel_job', cancel), cancelled);
      assert.equal(
        (await bridge('answer_job', { ...cancel, selection: 'all_records' })).status,
        'too_late',
      );
      assert.equal(launches, 5);
      for (const [client_request_id, target] of [
        ['bad-answer', 'verification_failed'],
        ['bad-worker', 'unknown'],
      ] as const) {
        const receipt = await bridge('submit_job', { ...order, mode: 'inline', client_request_id });
        await wait(receipt.job_id!, target);
      }
    } finally {
      await service?.close();
      model.closeAllConnections();
      model.close();
      setDefaultCACertificates(originalTrust);
    }
  },
);
