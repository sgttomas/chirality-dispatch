import type { ExtensionAPI, JsonAgentSessionEvent, RpcClient } from '@earendil-works/pi-coding-agent';
import { randomUUID } from 'node:crypto';
import { renameSync, writeFileSync } from 'node:fs';
import { readFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { Type } from 'typebox';
import { z } from 'zod';
import type { Identity, Observation, TaskDirection, TaskLaunch } from './protocol.ts';

const identity = z.strictObject({
  job: z.uuid(),
  thread: z.uuid(),
  launch: z.uuid(),
  turn: z.int().positive(),
});
const command = identity.extend({ instruction_id: z.uuid() });
const text = z.string().regex(/\S/);
const question = z.strictObject({ question_id: z.uuid(), text });
const answer = command.extend({ action: z.literal('answer'), question_id: z.uuid(), text });
const direction = z.discriminatedUnion('action', [
  answer,
  command.extend({ action: z.literal('steer'), text }),
  command.extend({ action: z.literal('stop') }),
]);

function matches(a: Identity, b: Identity) {
  return a.launch === b.launch && a.job === b.job && a.thread === b.thread && a.turn === b.turn;
}

// The extension chooses the private rendezvous. No model-supplied path or tool
// call ID selects a file, and a later question cannot consume an earlier reply.
export function registerAsk(pi: ExtensionAPI, binding: string) {
  const target = identity.parse(JSON.parse(binding));
  let pending = false;
  pi.registerTool({
    name: 'ask',
    label: 'Ask the caller',
    description: 'Ask the caller one question and wait for its answer.',
    parameters: Type.Object({ question: Type.String() }, { additionalProperties: false }),
    async execute(_operation, args, signal) {
      if (pending || signal?.aborted || !args.question.trim()) throw Error('Question unavailable');
      pending = true;
      try {
        const question_id = randomUUID();
        const path = join(process.env.HOME!, question_id + '.answer');
        pi.appendEntry('dispatch-question', { question_id, text: args.question });
        while (!signal?.aborted) {
          let body: string;
          try {
            body = await readFile(path, 'utf8');
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            await delay(25, undefined, { signal });
            continue;
          }
          await unlink(path);
          const reply = answer.parse(JSON.parse(body));
          if (signal?.aborted || reply.question_id !== question_id || !matches(reply, target)) break;
          pi.appendEntry('dispatch-answer', reply);
          return {
            content: [{ type: 'text', text: reply.text }],
            details: { question_id, instruction_id: reply.instruction_id },
          };
        }
        throw Error('Question withdrawn');
      } finally {
        pending = false;
      }
    },
  });
}

export function directionChannel(
  config: TaskLaunch,
  home: string,
  signal: AbortSignal,
  client: RpcClient,
  emit: (event: Observation) => void,
  fail: () => void,
) {
  const seen = new Set<string>();
  const ready = Promise.withResolvers<void>();
  let order = ready.promise;
  let pending: string | undefined;
  let sent: z.infer<typeof answer> | undefined;
  let steering: { command: TaskDirection; wire: string } | undefined;
  let verified = false,
    closed = false;
  let stop: TaskDirection | undefined;
  function report(value: TaskDirection, stage: 'queued' | 'observed') {
    emit({
      kind: 'direction',
      origin: value.action === 'stop' ? 'worker' : 'pi',
      data: { ...value, stage },
    });
  }
  async function deliver(value: z.infer<typeof direction>) {
    if (closed || signal.aborted || stop) return;
    if (value.action === 'steer') {
      // Bind the actual Pi user message, including its identity, instead of
      // recognizing an instruction by its words or RPC disposition alone.
      if (steering) return;
      const wire = JSON.stringify(value);
      steering = { command: value, wire };
      if ((await client.steer(wire)) !== 'queued') throw Error('Steering unavailable');
      // A message observed before the RPC response already proves delivery.
      if (!closed && steering?.wire === wire) report(value, 'queued');
    } else if (value.action === 'answer' && pending === value.question_id && !sent) {
      const file = join(home, value.question_id + '.answer');
      writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600, flag: 'wx' });
      renameSync(file + '.tmp', file);
      sent = value;
      report(value, 'queued');
    }
  }
  return {
    accept(raw: TaskDirection) {
      const value = direction.safeParse(raw).data;
      if (
        closed ||
        signal.aborted ||
        stop ||
        !value ||
        !matches(value, config) ||
        seen.has(value.instruction_id)
      )
        return;
      seen.add(value.instruction_id);
      if (value.action === 'stop') {
        // Withdrawal bypasses queued RPC work. The supervisor also aborts the turn.
        stop = value;
        if (verified) report(value, 'observed');
      } else order = order.then(() => deliver(value)).catch(fail);
    },
    verified() {
      verified = true;
      if (stop) report(stop, 'observed');
      return !stop;
    },
    started: ready.resolve,
    async abort() {
      // Aborting an open tool can otherwise flush queued steering into Pi's
      // user messages even though the tool is being withdrawn.
      try {
        if (steering) await client.clearQueue();
      } finally {
        await client.abort();
      }
    },
    close() {
      closed = true;
    },
    event(e: JsonAgentSessionEvent) {
      if (e.type === 'entry_appended' && e.entry.type === 'custom') {
        if (e.entry.customType === 'dispatch-question') {
          if (pending || !config.brief.tools.includes('ask')) throw Error('Unexpected question');
          const data = question.parse(e.entry.data);
          pending = data.question_id;
          emit({ kind: 'question', origin: 'pi', data });
        }
        if (e.entry.customType === 'dispatch-answer') {
          if (!sent || !isDeepStrictEqual(e.entry.data, sent)) throw Error('Unexpected answer');
          report(sent, 'observed');
          sent = undefined;
          pending = undefined;
        }
      }
      if (steering && e.type === 'message_end' && e.message.role === 'user') {
        const content = e.message.content;
        const wire =
          typeof content === 'string'
            ? content
            : content.length === 1 && content[0]?.type === 'text'
              ? content[0].text
              : undefined;
        if (wire === steering.wire) {
          report(steering.command, 'observed');
          steering = undefined;
        }
      }
    },
  };
}
