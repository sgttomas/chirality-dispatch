export type Usage = {
  total_input: number | null;
  cached_input: number | null;
  fresh_input: number | null;
  output: number | null;
  first_token_ms: number | null;
};

export const unavailable: Usage = Object.freeze({
  total_input: null,
  cached_input: null,
  fresh_input: null,
  output: null,
  first_token_ms: null,
});

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown) {
  return typeof value === 'string' && value.length > 0;
}

function generated(delta: unknown) {
  if (!record(delta)) return false;
  if ([delta.content, delta.reasoning_content, delta.reasoning, delta.reasoning_text].some(text))
    return true;
  return (
    Array.isArray(delta.tool_calls) &&
    delta.tool_calls.some((call) => {
      if (!record(call)) return false;
      const fn = call.function,
        custom = call.custom;
      return (
        (record(fn) && (text(fn.name) || text(fn.arguments))) ||
        (record(custom) && (text(custom.name) || text(custom.input)))
      );
    })
  );
}

// Terminal reports are snapshots. Undefined is unseen, null is permanently inconsistent.
type Reading = number | null | undefined;
function read(previous: Reading, value: unknown): Reading {
  if (value == null) return previous;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return null;
  return previous === undefined || previous === value ? value : null;
}

export function streamUsage(model: string, started: number | null) {
  let id: string | undefined;
  let reason: string | null | undefined;
  let mismatch = false;
  let first: number | null | undefined;
  let prompt: Reading, cached: Reading, writes: Reading, output: Reading, total: Reading;

  function observe(usage: unknown) {
    if (!record(usage)) return;
    prompt = read(prompt, usage.prompt_tokens);
    output = read(output, usage.completion_tokens);
    total = read(total, usage.total_tokens);
    const details = usage.prompt_tokens_details;
    if (record(details)) {
      cached = read(cached, details.cached_tokens);
      writes = read(writes, details.cache_write_tokens);
    }
    cached = read(read(cached, usage.prompt_cache_hit_tokens), usage.cached_tokens);
  }

  function frame(raw: unknown, at: number | null) {
    if (mismatch || !record(raw)) return;
    if (
      typeof raw.id !== 'string' ||
      !raw.id.trim() ||
      raw.model !== model ||
      (raw.object !== undefined && raw.object !== 'chat.completion.chunk') ||
      (id !== undefined && id !== raw.id) ||
      !Array.isArray(raw.choices) ||
      raw.choices.length > 1
    ) {
      mismatch = true;
      return;
    }
    id = raw.id;
    const choice = raw.choices[0];
    if (raw.choices.length) {
      if (!record(choice) || choice.index !== 0 || (reason !== undefined && generated(choice.delta))) {
        mismatch = true;
        return;
      }
      if (first === undefined && generated(choice.delta)) {
        first =
          started !== null && started >= 0 && at !== null && Number.isFinite(at) && at >= started
            ? at - started
            : null;
      }
      if (choice.finish_reason != null) {
        const stop = choice.finish_reason;
        reason =
          typeof stop === 'string' &&
          (reason === undefined || reason === stop) &&
          ['stop', 'end', 'tool_calls', 'function_call', 'length'].includes(stop)
            ? stop
            : null;
      }
    }
    // Usage can accompany finish_reason or follow it in an empty-choices chunk.
    if (reason) {
      observe(raw.usage);
      observe(choice?.usage);
    }
  }

  function finish(complete: boolean): Usage {
    if (mismatch) return unavailable;
    const first_token_ms = first ?? null;
    if (!complete || !reason) return { ...unavailable, first_token_ms };
    let input = prompt ?? null,
      hit = cached ?? null,
      produced = output ?? null;
    if (first !== undefined && produced === 0) produced = null;
    // Combined usage bounds partial reports but cannot supply an omitted count.
    const limit = total == null ? Infinity : total - (produced ?? 0);
    if (
      total === null ||
      limit < 0 ||
      (input !== null && input > limit) ||
      (total !== undefined && input !== null && produced !== null && input !== limit)
    ) {
      input = produced = null;
    }
    // A cache write is a subset of fresh input, already included in prompt_tokens.
    if (hit !== null && (writes === null || hit + (writes ?? 0) > Math.min(prompt ?? Infinity, limit)))
      hit = null;
    return {
      total_input: input,
      cached_input: hit,
      fresh_input: input !== null && hit !== null ? input - hit : null,
      output: produced,
      first_token_ms,
    };
  }
  return { frame, finish };
}
