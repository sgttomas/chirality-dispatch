import type { JsonAgentSessionEvent } from '@earendil-works/pi-coding-agent';
import { z } from 'zod';
import { measurement } from '../inference/measurements.ts';
import { directionChannel } from './directions.ts';
import { compactIfNeeded } from './compaction.ts';
import { checkMaterials } from '../brief/materials.ts';
import { workerPrompt } from './materials.ts';
import { predecessor, snapshot } from './resume.ts';
import { Incompatible } from './session.ts';
import { prepare, verify } from './startup.ts';
import { effectRequest, type EffectRequest } from './effects.ts';
import type { BindDirections, Observation, TaskLaunch, TaskEvent, TaskOutcome } from './protocol.ts';

const attempt = z.object({
  attempt: z.int().positive(),
  phase: z.enum(['start', 'response']),
  requestId: z.uuid().optional(),
});
const operation = z.object({
  operation: z.string(),
  name: z.literal('read'),
  effect: z.literal('read'),
});

export function observe(e: JsonAgentSessionEvent): Observation | undefined {
  if (e.type === 'entry_appended' && e.entry.type === 'custom') {
    if (e.entry.customType === 'dispatch-attempt')
      return { origin: 'provider', kind: 'attempt', data: attempt.parse(e.entry.data) };
    if (e.entry.customType === 'dispatch-measurement')
      return { origin: 'provider', kind: 'measurement', data: measurement.parse(e.entry.data) };
    if (e.entry.customType === 'dispatch-read')
      return { origin: 'tool', kind: 'operation', data: operation.parse(e.entry.data) };
  }
  if (e.type === 'message_end' && (e.message.role === 'assistant' || e.message.role === 'user')) {
    const { content } = e.message;
    const text =
      typeof content === 'string'
        ? content
        : content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('');
    return e.message.role === 'user'
      ? { origin: 'caller', kind: 'message', data: { role: 'user', text } }
      : {
          origin: 'worker',
          kind: 'message',
          data: {
            role: 'assistant',
            text,
            stop: e.message.stopReason,
            hasToolCall: e.message.content.some((block) => block.type === 'toolCall'),
          },
        };
  }
  if (e.type === 'tool_execution_start')
    return {
      origin: 'pi',
      kind: 'tool_call',
      data: { operation: e.toolCallId, name: e.toolName, args: e.args },
    };
  if (e.type === 'tool_execution_end')
    return {
      origin: 'tool',
      kind: 'tool_result',
      data: { operation: e.toolCallId, name: e.toolName, result: e.result, isError: e.isError },
    };
  if (e.type === 'compaction_start')
    return { origin: 'pi', kind: 'compaction', data: { phase: 'start', reason: e.reason } };
  if (e.type === 'compaction_end')
    return {
      origin: 'pi',
      kind: 'compaction',
      data: { phase: 'end', reason: e.reason, aborted: e.aborted },
    };
}

export function assistantAnswer(message: Extract<Observation, { origin: 'worker' }>['data']) {
  if (message.hasToolCall === false && ['stop', 'length', 'aborted', 'error'].includes(message.stop))
    return message.text;
}

export function sequenceEvents(
  { launch, thread, job, turn }: TaskLaunch,
  receive: (event: TaskEvent) => void,
) {
  let sequence = 0;
  return (event: Observation) => receive({ launch, thread, job, turn, sequence: ++sequence, ...event });
}

export async function execute(
  config: TaskLaunch,
  home: string,
  signal: AbortSignal,
  receive: (event: TaskEvent) => void,
  exchange?: (request: EffectRequest) => void,
  bind?: BindDirections,
): Promise<TaskOutcome> {
  const { brief } = config;
  const reads: TaskEvent[] = [];
  const track = brief.input.materials || brief.input.requiredTools || brief.inheritedMaterials;
  const emit = sequenceEvents(config, (event) => {
    if (
      track &&
      (event.kind === 'tool_call' || event.kind === 'tool_result' || event.kind === 'operation')
    )
      reads.push(event);
    receive(event);
  });
  const result: TaskOutcome = {};
  let client: ReturnType<typeof prepare>;
  try {
    client = prepare(config, home);
  } catch (error) {
    if (error instanceof Incompatible) return { refusal: error.message };
    throw error;
  }
  const settled = Promise.withResolvers<void>();
  const controls = directionChannel(config, home, signal, client, emit, () =>
    settled.reject(Error('Direction unavailable')),
  );
  bind?.(controls.accept);
  let prompting = false;
  const abort = () => {
    void controls.abort().catch(() => settled.reject(Error('Abort unavailable')));
  };
  client.onEvent((e) => {
    if (!prompting) return;
    try {
      controls.event(e);
      if (
        e.type === 'entry_appended' &&
        e.entry.type === 'custom' &&
        e.entry.customType === 'dispatch-effect'
      ) {
        if (!config.fixture || !exchange) throw Error('Unexpected effect');
        const request = effectRequest.parse(e.entry.data);
        const { call, phase } = request;
        const tool = {
          operation: call.operation,
          name: call.name,
          ...(call.parent ? { parent: call.parent } : {}),
        };
        // A nested invocation has no separate Pi execution start/end frame.
        if (call.parent && phase === 'grant')
          emit({ origin: 'pi', kind: 'tool_call', data: { ...tool, args: {} } });
        const effect = phase === 'grant' ? 'grant_requested' : (`reported_${phase}` as const);
        emit({ origin: 'tool', kind: 'operation', data: { ...tool, effect } });
        exchange(request);
        if (call.parent && phase !== 'grant')
          emit({
            origin: 'tool',
            kind: 'tool_result',
            data: { ...tool, result: phase, isError: phase === 'failed' },
          });
        return;
      }
      const event = observe(e);
      if (event) {
        emit(event);
        if (event.kind === 'message' && event.data.role === 'assistant') {
          result.stop = event.data.stop;
          result.answer = assistantAnswer(event.data);
        }
        if (
          event.kind === 'tool_call' &&
          event.data.name !== config.fixture?.name &&
          !brief.tools.some((name) => event.data.name === name)
        )
          result.failure = 'invalid_tool';
      }
      if (e.type === 'agent_settled') {
        if (e.aborted) result.stop = 'aborted';
        settled.resolve();
      }
    } catch {
      settled.reject(Error('Invalid worker event'));
    }
  });
  try {
    await client.start();
    const session = await verify(client, config);
    emit(session);
    if (!controls.verified() || signal.aborted) return { stop: 'aborted', failure: 'worker_error' };
    const { text, missingTools } = workerPrompt(brief);
    for (const tool of missingTools)
      emit({ origin: 'pi', kind: 'error', data: { reason: 'unavailable_tool', tool } });
    if (config.resume) {
      const { contextWindow, maxTokens } = session.data;
      await compactIfNeeded(
        client,
        predecessor(config).entries,
        text,
        contextWindow - maxTokens,
        signal,
        (event) => emit(observe(event)!),
      );
      if (signal.aborted) return { stop: 'aborted', failure: 'worker_error' };
      // Reporting launch or compaction can race removal of the bound session.
      predecessor(config);
    }
    prompting = true;
    if ((await client.prompt(text)) !== 'started') throw Error('Prompt not started');
    controls.started();
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    await settled.promise;
    if (!signal.aborted && !result.failure && result.stop === 'stop') {
      if (track && checkMaterials(brief, reads).gaps.length) result.refusal = 'materials_incomplete';
      else {
        const saved = await snapshot(client, config, signal);
        if (saved && !signal.aborted) result.snapshot = saved;
      }
    }
    if (result.stop !== 'stop' && result.stop !== 'length') result.failure ??= 'worker_error';
  } catch (error) {
    if (!prompting && error instanceof Incompatible) result.refusal = error.message;
    else if (!prompting && config.resume) {
      // Pi can also fail to start if the prior session directory vanished.
      try {
        predecessor(config);
        result.failure = 'worker_error';
      } catch (source) {
        result.refusal = source instanceof Incompatible ? source.message : 'session_unavailable';
      }
    } else result.failure = prompting ? 'unconfirmed' : 'worker_error';
  } finally {
    controls.close();
    signal.removeEventListener('abort', abort);
    try {
      await client.stop();
    } catch {
      result.failure = 'unconfirmed';
    }
  }
  // Withdrawal can arrive while reading the settled session. Keep the text
  // and any uncertainty from a failed write or cleanup, but no resume binding.
  if (prompting && signal.aborted) {
    result.stop = 'aborted';
    result.failure ??= 'worker_error';
    delete result.snapshot;
  }
  if (result.failure) emit({ origin: 'pi', kind: 'error', data: { reason: result.failure } });
  return result;
}
