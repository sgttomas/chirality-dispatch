import { isDeepStrictEqual } from 'node:util';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import { resultRequest, taskInput, taskJob } from '../../src/service/protocol.ts';
import { connection, type Attempt } from './pending.ts';

process.umask(0o077);
const [url, file, directory] = process.argv.slice(2);
if (!url || !file || !directory) throw Error('Expected TASK URL, token file and pending directory');
const store = connection(url, file, directory);
const info = { name: 'chirality-dispatch-task', version: '1.0.0' };
const server = new McpServer(info);
type Reply = Record<string, unknown>;

async function respond(operation: () => Promise<Reply>) {
  let value: Reply;
  try {
    value = await operation();
  } catch {
    value = { status: 'unavailable' };
  }
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structuredContent: value };
}

async function remote(action: (client: Client) => Promise<Reply>) {
  const client = new Client(info);
  try {
    await client.connect(
      new StreamableHTTPClientTransport(store.url, {
        requestInit: { headers: { authorization: 'Bearer ' + store.token }, redirect: 'error' },
      }),
    );
    return await action(client);
  } finally {
    await client.close();
  }
}

async function call(client: Client, name: string, args: Reply) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw Error('No receipt');
  return z.looseObject({ status: z.string() }).parse(result.structuredContent);
}

async function submit(entry: Attempt) {
  const { attempt_id, client_request_id, input } = entry;
  try {
    let reply = await remote((client) =>
      entry.job_id
        ? call(client, 'task_status', { job_id: entry.job_id })
        : call(client, 'start_task', { ...input, client_request_id }),
    );
    if (
      !entry.job_id &&
      (reply.job_id || ['busy', 'refused', 'conflict'].includes(String(reply.status)))
    ) {
      store.record({
        ...entry,
        job_id: z.uuid().optional().parse(reply.job_id),
        status: String(reply.status),
        reason: z.string().optional().parse(reply.reason),
      });
      if (!reply.job_id) {
        const receipt = store.attempts(attempt_id)[0];
        if (receipt?.job_id)
          reply = await remote((client) => call(client, 'task_status', { job_id: receipt.job_id }));
      }
    }
    return { ...reply, attempt_id };
  } catch {
    return { status: 'unavailable', attempt_id, reason: 'recover_task' };
  }
}

const recovery = z.strictObject({ attempt_id: z.uuid().optional(), expected: taskInput.optional() });
async function recover({ attempt_id, expected }: z.infer<typeof recovery>) {
  const entries = store.attempts(attempt_id);
  if (!entries.length) return { status: 'not_found' };
  if (entries.length > 1)
    return {
      status: 'ambiguous',
      attempts: entries.map(({ attempt_id, time, status, input, job_id }) => ({
        attempt_id,
        time,
        status,
        brief: input.brief,
        job_id,
      })),
    };
  const entry = entries[0]!;
  if (expected && !isDeepStrictEqual(entry.input, expected)) return { status: 'conflict' };
  if (!entry.job_id && entry.status !== 'pending')
    return { status: entry.status, attempt_id: entry.attempt_id, reason: entry.reason };
  return submit(entry);
}

const page = z.looseObject({
  job_id: z.uuid(),
  thread_id: z.uuid(),
  status: z.string(),
  complete: z.boolean(),
  stop: z.string(),
  answer: z.string(),
  offset: z.int().nonnegative(),
  total: z.int().nonnegative(),
  next: z.int().positive().nullable(),
});
const savedPage = z.strictObject({ version: z.literal(1), page });
async function assemble(client: Client, job_id: string): Promise<Reply> {
  let offset = 0;
  let identity: Reply | undefined;
  const chunks: string[] = [];
  for (;;) {
    const name = job_id + '-' + offset + '.page';
    const stored = store.read(name);
    const reply =
      stored === undefined
        ? await call(client, 'task_result', { job_id, offset })
        : savedPage.parse(stored).page;
    if (!Object.hasOwn(reply, 'answer')) return reply;
    const { answer, next, offset: position, ...meta } = page.parse(reply);
    const end = offset + answer.length;
    if (
      meta.job_id !== job_id ||
      position !== offset ||
      end > meta.total ||
      (next === null
        ? end !== meta.total || stored !== undefined
        : end !== next || next <= offset || next === meta.total) ||
      (identity && !isDeepStrictEqual(meta, identity))
    )
      throw Error('Inconsistent response');
    identity = meta;
    chunks.push(answer);
    // Fetch the final page on every read so a cached prefix alone never grants access.
    if (next === null) return { ...meta, answer: chunks.join('') };
    if (stored === undefined) store.save(name, { version: 1, page: reply });
    offset = next;
  }
}

server.registerTool(
  'start_task',
  {
    description:
      'Start a NEW independent TASK. Omit model or effort for the corresponding owner default. Set queue true to allow waiting. For any uncertain reply use recover_task instead.',
    inputSchema: taskInput,
  },
  (input) => respond(() => submit(store.begin(input))),
);

server.registerTool(
  'recover_task',
  {
    description:
      'Recover an earlier submission. Call with no arguments after reconnecting. If ambiguous select its attempt_id from the returned list. Optional expected must match the full original request including omissions.',
    inputSchema: recovery,
  },
  (input) => respond(() => recover(input)),
);

for (const [name, description] of [
  ['task_status', 'Read a small status and the selected worker settings.'],
  [
    'cancel_task',
    'Request withdrawal. Check status until cleanup finishes or local review is required.',
  ],
] as const) {
  server.registerTool(
    name,
    {
      description,
      inputSchema: taskJob,
      annotations: { readOnlyHint: name !== 'cancel_task' },
    },
    (input) => respond(() => remote((client) => call(client, name, input))),
  );
}
server.registerTool(
  'task_result',
  {
    description:
      'Read the full worker answer. Check complete and stop for early generation. Retry a lost read on the same job. Optional offset starts one page at a UTF-16 position. Use next to continue.',
    inputSchema: resultRequest,
    annotations: { readOnlyHint: true },
  },
  (input) =>
    respond(() =>
      remote((client) =>
        input.offset === undefined ? assemble(client, input.job_id) : call(client, 'task_result', input),
      ),
    ),
);
await server.connect(new StdioServerTransport());
