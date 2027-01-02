import type { Measurement } from '../inference/measurements.ts';
import type { ResolvedBrief } from '../brief/index.ts';
import type { EffectRequest } from './effects.ts';

export { measurement } from '../inference/measurements.ts';

export type Identity = { launch: string; job: string; thread: string; turn: number };
export type TaskDirection = Identity & {
  instruction_id: string;
  action: 'answer' | 'steer' | 'stop';
  question_id?: string;
  text?: string;
};
export type BindDirections = (send: (direction: TaskDirection) => void) => void;

export type Resume = { predecessor: string; snapshot: string };
export type TaskLaunch = Identity & {
  model: string;
  baseUrl: string;
  apiKey: string;
  brief: ResolvedBrief;
  sessionDir: string;
  resume?: Resume;
  limits?: { contextWindow: number; maxTokens: number };
  fixture?: { extension: string; url: string; name: 'mutate' };
};

type Tool = { operation: string; name: string; parent?: string };
export type Observation =
  | { origin: 'provider'; kind: 'measurement'; data: Measurement }
  | {
      origin: 'pi';
      kind: 'session';
      data: {
        session: string;
        model: string;
        effort: string;
        provider: 'local';
        agentRetry: false;
        providerRetries: 0;
        compaction: false;
        contextWindow: number;
        maxTokens: number;
      };
    }
  | {
      origin: 'provider';
      kind: 'attempt';
      data: { attempt: number; phase: 'start' | 'response'; requestId?: string };
    }
  | {
      origin: 'worker';
      kind: 'message';
      data: { role: 'assistant'; text: string; stop: string; hasToolCall: boolean };
    }
  | {
      origin: 'caller';
      kind: 'message';
      data: { role: 'user'; text: string };
    }
  | { origin: 'pi'; kind: 'question'; data: { question_id: string; text: string } }
  | {
      origin: 'pi' | 'worker';
      kind: 'direction';
      data: TaskDirection & { stage: 'queued' | 'observed' };
    }
  | { origin: 'pi'; kind: 'tool_call'; data: Tool & { args: unknown } }
  | {
      origin: 'tool';
      kind: 'operation';
      data: Tool & { effect: 'read' | 'grant_requested' | 'reported_applied' | 'reported_failed' };
    }
  | { origin: 'tool'; kind: 'tool_result'; data: Tool & { result: unknown; isError: boolean } }
  | {
      origin: 'pi';
      kind: 'compaction';
      data: { phase: 'start' | 'end'; reason: string; aborted?: boolean };
    }
  | { origin: 'pi'; kind: 'error'; data: { reason: string; tool?: string } };
export type TaskEvent = Identity & { sequence: number } & Observation;
export type TaskOutcome = {
  snapshot?: string;
  refusal?: string;
  answer?: string;
  stop?: string;
  failure?: 'worker_error' | 'unconfirmed' | 'invalid_tool' | 'invalid_answer';
};
export type TaskMessage =
  | { kind: 'event'; detail: TaskEvent }
  | { kind: 'effect'; detail: EffectRequest }
  | { kind: 'result'; detail: TaskOutcome };
