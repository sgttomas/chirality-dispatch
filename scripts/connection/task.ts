import { isDeepStrictEqual } from 'node:util';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import {
  resultRequest,
  taskInput,
  attemptInput,
  followInput,
  taskJob,
  waitRequest,
  waitDescription,
  findRequest,
  threadRequest,
  directRequest,
  directDescription,
  examineDescription,
  usageDescription,
} from '../../src/service/protocol.ts';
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

async function call(client: Client, name: string, args: Reply, signal?: AbortSignal) {
  const result = await client.callTool({ name, arguments: args }, { signal });
  if (result.isError) throw Error('No receipt');
  return z.looseObject({ status: z.string() }).parse(result.structuredContent);
}

async function submit(entry: Attempt) {
  const { attempt_id, client_request_id, input } = entry;
  try {
    const request = { ...input, client_request_id };
    const reply = await remote(async (client) => {
      if (entry.job_id) return call(client, 'task_status', { job_id: entry.job_id });
      const initial =
        entry.status === 'pending'
          ? await call(client, 'predecessor' in input ? 'follow_up_task' : 'start_task', request)
          : { status: entry.status, reason: entry.reason };
      let result: Reply = initial;
      if (
        !result.job_id &&
        ['busy', 'refused', 'conflict', 'not_found'].includes(String(result.status))
      ) {
        store.record({
          ...entry,
          status: String(result.status),
          reason: z.string().optional().parse(result.reason),
        });
        // A concurrent retry may have committed while its successful reply was lost.
        const found = await call(client, 'task_status', { request });
        if (found.status !== 'not_found') result = found;
      }
      if (result.job_id)
        store.record({
          ...entry,
          job_id: z.uuid().parse(result.job_id),
          status: String(result.status),
          reason: z.string().optional().parse(result.reason),
        });
      return result;
    });
    return { ...reply, attempt_id };
  } catch {
    return { status: 'unavailable', attempt_id, reason: 'recover_task' };
  }
}

const recovery = z.strictObject({ attempt_id: z.uuid().optional(), expected: attemptInput.optional() });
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
        ...('predecessor' in input
          ? { predecessor: input.predecessor, expected_turn: input.expected_turn }
          : {}),
        job_id,
      })),
    };
  const entry = entries[0]!;
  if (expected && !isDeepStrictEqual(entry.input, expected)) return { status: 'conflict' };
  return submit(entry);
}

const page = z.looseObject({
  job_id: z.uuid(),
  thread_id: z.uuid(),
  status: z.string(),
  turn: z.int().positive().optional(),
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
    const { answer, next, offset: position, effects, ...meta } = page.parse(reply);
    const end = offset + answer.length;
    // The first TASK bridge cached pages before turn was exposed. All were turn one.
    const current = { ...meta, turn: meta.turn ?? 1 };
    if (
      meta.job_id !== job_id ||
      position !== offset ||
      end > meta.total ||
      (next === null
        ? end !== meta.total || stored !== undefined
        : end !== next || next <= offset || next === meta.total) ||
      (identity && !isDeepStrictEqual(current, identity))
    )
      throw Error('Inconsistent response');
    identity = current;
    chunks.push(answer);
    // Fetch the final page on every read so a cached prefix alone never grants access.
    // A local reconciliation may have resolved an effect since the prefix was read.
    if (next === null)
      return { ...current, ...(effects === undefined ? {} : { effects }), answer: chunks.join('') };
    if (stored === undefined) store.save(name, { version: 1, page: reply });
    offset = next;
  }
}

const fragmentPage = z.looseObject({
  thread_id: z.uuid(),
  job_id: z.uuid(),
  events: z.array(z.unknown()).length(0),
  fragment: z.strictObject({
    sequence: z.int().positive(),
    offset: z.int().nonnegative(),
    text: z.string().min(1),
    total: z.int().positive(),
  }),
  position: z.string().min(1),
  next: z.string().nullable(),
});

async function readPage(client: Client, input: z.infer<typeof threadRequest>, assemble: boolean) {
  let cursor = input.cursor;
  let job: string | undefined, sequence: number | undefined, total: number | undefined;
  let offset = 0;
  const chunks: string[] = [];
  for (;;) {
    const reply = await call(client, 'read_thread', { ...input, cursor });
    if (!assemble || reply.status !== 'ok' || (!offset && !reply.fragment)) return reply;
    const { fragment, ...page } = fragmentPage.parse(reply);
    job ??= page.job_id;
    sequence ??= input.sequence ?? fragment.sequence;
    total ??= fragment.total;
    if (
      page.thread_id !== input.thread_id ||
      page.job_id !== job ||
      sequence !== fragment.sequence ||
      fragment.offset !== offset ||
      fragment.total !== total ||
      page.position === cursor ||
      (page.next !== null && page.next !== page.position)
    )
      throw Error('Inconsistent thread page');
    chunks.push(fragment.text);
    offset += fragment.text.length;
    if (offset === total) {
      const entry = JSON.parse(chunks.join(''));
      if (
        entry.job !== job ||
        entry.thread !== input.thread_id ||
        entry.sequence !== sequence ||
        (input.kind && entry.kind !== input.kind)
      )
        throw Error('Inconsistent thread entry');
      return { ...page, events: [entry] };
    }
    if (offset > total || !page.next) throw Error('Incomplete thread page');
    cursor = page.next;
  }
}

server.registerTool(
  'direct_task',
  { description: directDescription, inputSchema: directRequest },
  (input) => respond(() => remote((client) => call(client, 'direct_task', input))),
);
server.registerTool(
  'find_tasks',
  {
    description:
      'Find TASKs by brief substring, status and recent activity since a UTC time. Repeat filters with next as cursor to continue this search.',
    inputSchema: findRequest,
    annotations: { readOnlyHint: true },
  },
  (input) => respond(() => remote((client) => call(client, 'find_tasks', input))),
);
server.registerTool(
  'read_thread',
  {
    description:
      'Read ordered events for a thread_id, optionally by kind or sequence. Repeat filters with next as cursor, or use position for later changes. Assemble large events with assemble true from an event boundary, or join fragment.text by offset and parse the JSON. Check history, session and continuation separately.',
    inputSchema: threadRequest.extend({ assemble: z.boolean().optional() }),
    annotations: { readOnlyHint: true },
  },
  ({ assemble, ...input }) =>
    respond(() => remote((client) => readPage(client, input, assemble === true))),
);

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
  'follow_up_task',
  {
    description:
      'Request a new job in the same TASK thread. Take predecessor and expected_turn from read_thread.continuation. Recover uncertain replies with recover_task. If incompatible, explain the reason and let the caller decide whether to start fresh.',
    inputSchema: followInput,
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
  ['examine_task', examineDescription],
  ['task_status', 'Read a small status and the selected worker settings.'],
  ['task_usage', usageDescription],
  ['cancel_task', 'Request withdrawal. Use wait_task to observe cleanup or a request for local review.'],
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
  'wait_task',
  { description: waitDescription, inputSchema: waitRequest, annotations: { readOnlyHint: true } },
  (input, { mcpReq }) =>
    respond(() => remote((client) => call(client, 'wait_task', input, mcpReq.signal))),
);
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
