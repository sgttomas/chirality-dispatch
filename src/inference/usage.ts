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
function count(value: unknown): Reading {
  if (value == null) return undefined;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function read(previous: Reading, value: Reading): Reading {
  if (value === undefined) return previous;
  return previous === undefined || previous === value ? value : null;
}

// Check one component of prompt + completion = total. A difference constrains
// an observed count, but never supplies one. Keep complete pairs together.
function component() {
  let observed: Reading, expected: Reading, totals: Reading, others: Reading;
  let split = false;
  let minTotal = Infinity,
    maxOther = 0;
  let unpairedTotal = Infinity,
    unpairedOther = 0;
  let limit = Infinity;

  function observe(value: Reading, other: Reading, total: Reading, minimumOther = 0) {
    if (other != null && other < minimumOther) other = null;
    observed = read(observed, value);
    totals = read(totals, total);
    others = read(others, other ?? undefined);
    minTotal = Math.min(minTotal, total ?? Infinity);
    maxOther = Math.max(maxOther, other ?? 0);
    limit = Math.min(limit, value ?? Infinity, (total ?? Infinity) - minimumOther);
    if (total === null) observed = null;
    if (total != null && other != null) {
      expected = read(expected, total - other);
      limit = Math.min(limit, total - other);
    } else if (total != null || other != null) {
      split = true;
      unpairedTotal = Math.min(unpairedTotal, total ?? Infinity);
      unpairedOther = Math.max(unpairedOther, other ?? 0);
    }
  }

  function result() {
    if (observed == null || observed > limit) return null;
    if (expected !== undefined && observed !== expected) return null;
    // A partial report must agree with every possible counterpart.
    if (split && totals !== undefined && others !== undefined) {
      if (totals === null || others === null || observed !== totals - others) return null;
    }
    return observed;
  }

  function upperBound() {
    return Math.min(limit, unpairedTotal - maxOther, minTotal - unpairedOther);
  }
  return { observe, result, upperBound };
}

export function streamUsage(model: string, started: number | null) {
  let id: string | undefined;
  let reason: string | null | undefined;
  let mismatch = false;
  let first: number | null | undefined;
  const prompt = component(),
    output = component();
  let cached: Reading, writes: Reading;

  function observe(usage: unknown) {
    if (!record(usage)) return;
    const input = count(usage.prompt_tokens);
    const produced = count(usage.completion_tokens);
    const combined = count(usage.total_tokens);
    // Generation proves a lower bound even when its timestamp or exact count is absent.
    prompt.observe(input, produced, combined, first === undefined ? 0 : 1);
    output.observe(produced, input, combined);

    const details = usage.prompt_tokens_details;
    if (record(details)) {
      cached = read(cached, count(details.cached_tokens));
      writes = read(writes, count(details.cache_write_tokens));
    }
    cached = read(read(cached, count(usage.prompt_cache_hit_tokens)), count(usage.cached_tokens));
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
    const input = prompt.result();
    let produced = output.result();
    if (first !== undefined && produced === 0) produced = null;
    // A cache write is a subset of fresh input, already included in prompt_tokens.
    let hit = cached ?? null;
    if (hit !== null && (writes === null || hit + (writes ?? 0) > prompt.upperBound())) hit = null;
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
