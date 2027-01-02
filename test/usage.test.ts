import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { measurement, measurements, type Measurement } from '../src/inference/measurements.ts';
import { test } from 'node:test';
import { streamUsage, unavailable } from '../src/inference/usage.ts';

const chunk = { id: 'chatcmpl-fixture', model: 'demo', object: 'chat.completion.chunk' };
const stop = { index: 0, delta: {}, finish_reason: 'stop' };
const counts = {
  prompt_tokens: 200,
  prompt_tokens_details: { cached_tokens: 150, cache_write_tokens: 23 },
  completion_tokens: 17,
  total_tokens: 217,
};
const expected = {
  total_input: 200,
  cached_input: 150,
  fresh_input: 50,
  output: 17,
  first_token_ms: null,
};

function delta(value: unknown) {
  return { ...chunk, choices: [{ index: 0, delta: value, finish_reason: null }] };
}

function measure(usage: unknown) {
  const stream = streamUsage('demo', 100);
  stream.frame({ ...chunk, choices: [stop], usage }, 120);
  return stream.finish(true);
}

test('raw prompt includes cache writes once and preserves measured zeros and omissions', () => {
  assert.deepEqual(measure(counts), expected);
  assert.deepEqual(measure({ ...counts, prompt_tokens_details: { cached_tokens: 0 } }), {
    ...expected,
    cached_input: 0,
    fresh_input: 200,
  });
  assert.deepEqual(measure({ prompt_tokens: 0, cached_tokens: 0, completion_tokens: 0 }), {
    ...expected,
    total_input: 0,
    cached_input: 0,
    fresh_input: 0,
    output: 0,
  });
  const { prompt_tokens, completion_tokens, total_tokens, prompt_tokens_details } = counts;
  assert.deepEqual(measure({ completion_tokens, total_tokens, prompt_tokens_details }), {
    ...expected,
    total_input: null,
    fresh_input: null,
  });
  assert.deepEqual(measure({ prompt_tokens, completion_tokens, total_tokens }), {
    ...expected,
    cached_input: null,
    fresh_input: null,
  });
  assert.deepEqual(measure({ prompt_tokens, total_tokens, prompt_tokens_details }), {
    ...expected,
    output: null,
  });
  assert.deepEqual(measure({ input: 27, cacheRead: 150, cacheWrite: 23, output: 17 }), unavailable);
});

test('inconsistent raw counts cannot produce a cache hit or fabricated fresh count', () => {
  const noCache = { ...expected, cached_input: null, fresh_input: null };
  for (const cached_tokens of [201, -1, 1.5, '150', null, NaN, Infinity, 2 ** 53]) {
    assert.deepEqual(measure({ ...counts, prompt_tokens_details: { cached_tokens } }), noCache);
  }
  assert.deepEqual(measure({ ...counts, prompt_cache_hit_tokens: 99 }), noCache);
  assert.deepEqual(
    measure({ ...counts, prompt_tokens_details: { cached_tokens: 150, cache_write_tokens: 51 } }),
    noCache,
  );
  assert.deepEqual(measure({ ...counts, total_tokens: 220 }), { ...unavailable, cached_input: 150 });
  assert.deepEqual(measure({ prompt_tokens: 200, total_tokens: 199 }), unavailable);
  assert.deepEqual(measure({ completion_tokens: 17, total_tokens: 12 }), unavailable);
  assert.deepEqual(measure({ cached_tokens: 150, completion_tokens: 17, total_tokens: 166 }), {
    ...unavailable,
    output: 17,
  });
  assert.deepEqual(measure({ ...counts, completion_tokens: -1 }), { ...expected, output: null });
  const stream = streamUsage('demo', 10);
  stream.frame(delta({ content: 'x' }), 15);
  stream.frame({ ...chunk, choices: [stop], usage: { completion_tokens: 0 } }, 20);
  assert.deepEqual(stream.finish(true), { ...unavailable, first_token_ms: 5 });
});

test('terminal usage snapshots agree per field, including Pi choice and cache aliases', () => {
  const stream = streamUsage('demo', 100);
  const usage = { prompt_tokens: 200, prompt_cache_hit_tokens: 150, completion_tokens: 17 };
  stream.frame({ ...chunk, choices: [{ ...stop, usage }] }, 120);
  assert.deepEqual(stream.finish(true), expected);
  stream.frame({ ...chunk, choices: [], usage: counts }, 121);
  assert.deepEqual(stream.finish(true), expected);
  stream.frame({ ...chunk, choices: [], usage: { cached_tokens: 0 } }, 122);
  stream.frame({ ...chunk, choices: [], usage: counts }, 123);
  assert.deepEqual(stream.finish(true), { ...expected, cached_input: null, fresh_input: null });
});

function terminalReports(reports: readonly object[], together = false) {
  const stream = streamUsage('demo', 10);
  stream.frame(delta({ content: 'x' }), 15);
  const [first, second, ...rest] = reports;
  stream.frame(
    { ...chunk, choices: [{ ...stop, usage: first }], usage: together ? second : undefined },
    20,
  );
  for (const usage of together ? rest : [second, ...rest]) {
    stream.frame({ ...chunk, choices: [], usage }, 21);
  }
  return stream.finish(true);
}

const hit = { cached_tokens: 150 };
const writing = { prompt_tokens_details: { cached_tokens: 95, cache_write_tokens: 30 } };
for (const [name, a, b, retained] of [
  ['prompt', { ...hit, prompt_tokens: 100 }, { ...hit, prompt_tokens: 120 }, {}],
  ['writes', { ...writing, prompt_tokens: 100 }, { ...writing, prompt_tokens: 120 }, {}],
  ['combined total', { ...hit, total_tokens: 100 }, { ...hit, total_tokens: 120 }, {}],
  [
    'output',
    { ...hit, total_tokens: 160, completion_tokens: 15 },
    { ...hit, total_tokens: 160, completion_tokens: 16 },
    {},
  ],
  ['one impossible report', { ...hit, prompt_tokens: 100 }, { ...hit, prompt_tokens: 200 }, {}],
  ['zero bound', { prompt_tokens: 0 }, { prompt_tokens: 1, cached_tokens: 1 }, {}],
  [
    'split fields',
    { total_tokens: 160, cached_tokens: 150 },
    { total_tokens: 180, completion_tokens: 11 },
    { output: 11 },
  ],
  [
    'paired totals',
    { ...hit, total_tokens: 160, completion_tokens: 10 },
    { ...hit, total_tokens: 170, completion_tokens: 20 },
    { cached_input: 150 },
  ],
  ['split output', { ...hit, total_tokens: 160, completion_tokens: 10 }, { completion_tokens: 11 }, {}],
  ['invalid prompt', { ...hit, prompt_tokens: 120 }, { ...hit, prompt_tokens: -1 }, {}],
  ['measured zero', { prompt_tokens: 0 }, { prompt_tokens: 1, cached_tokens: 0 }, { cached_input: 0 }],
  [
    'supported cache',
    { ...hit, prompt_tokens: 150 },
    { ...hit, prompt_tokens: 160 },
    { cached_input: 150 },
  ],
] as const) {
  test(`conflicting snapshots retain cache bounds in either order for ${name}`, () => {
    for (const pair of [
      [a, b],
      [b, a],
    ]) {
      assert.deepEqual(terminalReports(pair), { ...unavailable, first_token_ms: 5, ...retained });
    }
  });
}

const cacheOnly = { ...unavailable, cached_input: 50, first_token_ms: 5 };
for (const total_tokens of [160, 170]) {
  const report = {
    prompt_tokens: 150,
    total_tokens,
    completion_tokens: 15,
    prompt_cache_hit_tokens: 50,
  };
  for (const change of [{ completion_tokens: 16 }, { prompt_tokens: 151 }]) {
    test(`conflicting ${Object.keys(change)[0]} cannot undo a sum mismatch against ${total_tokens}`, () => {
      for (const other of [change, { ...report, ...change }]) {
        for (const pair of [
          [report, other],
          [other, report],
        ]) {
          assert.deepEqual(terminalReports(pair), cacheOnly);
          assert.deepEqual(terminalReports(pair, true), cacheOnly);
        }
      }
      const split = [
        { total_tokens },
        { prompt_tokens: 150, cached_tokens: 50 },
        { completion_tokens: 15 },
        change,
      ];
      assert.deepEqual(terminalReports(split), cacheOnly);
      assert.deepEqual(terminalReports(split.reverse()), cacheOnly);
    });
  }
}

test('compatible pairs preserve only independently measured counts across changing totals', () => {
  const first = {
    prompt_tokens: 150,
    total_tokens: 160,
    completion_tokens: 10,
    prompt_tokens_details: { cached_tokens: 50 },
  };
  for (const [last, kept] of [
    [
      { ...first, total_tokens: 170, completion_tokens: 20 },
      { total_input: 150, fresh_input: 100 },
    ],
    [{ ...first, total_tokens: 170, prompt_tokens: 160 }, { output: 10 }],
  ] as const) {
    for (const pair of [
      [first, last],
      [last, first],
    ]) {
      assert.deepEqual(terminalReports(pair), { ...cacheOnly, ...kept });
    }
  }
  assert.deepEqual(terminalReports([{ total_tokens: 160 }, { prompt_tokens: 150, cached_tokens: 50 }]), {
    ...cacheOnly,
    total_input: 150,
    fresh_input: 100,
  });
  assert.deepEqual(
    terminalReports([{ total_tokens: 160 }, { completion_tokens: 10, cached_tokens: 50 }]),
    {
      ...cacheOnly,
      output: 10,
    },
  );
  assert.deepEqual(
    terminalReports([
      { total_tokens: 10, completion_tokens: 10 },
      { prompt_tokens: 0, cached_tokens: 0 },
    ]),
    {
      total_input: 0,
      cached_input: 0,
      fresh_input: 0,
      output: 10,
      first_token_ms: 5,
    },
  );
});

test('generation bounds usage even without a timestamp or an exact output count', () => {
  const full = { prompt_tokens: 200, total_tokens: 200, cached_tokens: 200 };
  for (const at of [null, 15]) {
    for (const completion_tokens of [undefined, 0, -1]) {
      const usage = { ...full, completion_tokens };
      const stream = streamUsage('demo', 10);
      stream.frame(delta({ content: 'X' }), at);
      stream.frame({ ...chunk, choices: [stop], usage }, 20);
      assert.deepEqual(stream.finish(true), { ...unavailable, first_token_ms: at === null ? null : 5 });
    }
  }
  for (const completion_tokens of [undefined, 0, 1]) {
    const usage = { ...full, total_tokens: 201, completion_tokens };
    assert.deepEqual(terminalReports([usage]), {
      total_input: 200,
      cached_input: 200,
      fresh_input: 0,
      output: completion_tokens === 1 ? 1 : null,
      first_token_ms: 5,
    });
  }
  assert.deepEqual(terminalReports([full, { completion_tokens: 0 }, { completion_tokens: 1 }]), {
    ...unavailable,
    first_token_ms: 5,
  });
  assert.deepEqual(measure({ ...full, completion_tokens: 0 }), {
    total_input: 200,
    cached_input: 200,
    fresh_input: 0,
    output: 0,
    first_token_ms: null,
  });
  assert.deepEqual(measure({ ...counts, prompt_tokens_details: { cache_write_tokens: 201 } }), {
    ...expected,
    cached_input: null,
    fresh_input: null,
  });
});

test('missing finish, usage and interrupted streams preserve only observed generation time', () => {
  const stream = streamUsage('demo', 10);
  stream.frame({ ...delta({ content: 'x' }), usage: counts }, 14);
  const timed = { ...unavailable, first_token_ms: 4 };
  assert.deepEqual(stream.finish(true), timed);
  stream.frame({ ...chunk, choices: [stop] }, 20);
  assert.deepEqual(stream.finish(true), timed);
  stream.frame({ ...chunk, choices: [], usage: counts }, 21);
  assert.deepEqual(stream.finish(false), timed);
  assert.deepEqual(stream.finish(true), { ...expected, first_token_ms: 4 });
  const failed = streamUsage('demo', 10);
  failed.frame(delta({ reasoning: 'x' }), 14);
  failed.frame({ ...chunk, choices: [{ ...stop, finish_reason: 'network_error' }], usage: counts }, 19);
  assert.deepEqual(failed.finish(false), timed);
});

test('ambiguous model, completion or choice invalidates attribution for the whole stream', () => {
  const final = { ...chunk, choices: [stop], usage: counts };
  for (const bad of [
    { id: '' },
    { id: undefined },
    { id: 'different' },
    { model: 'different' },
    { object: 'chat.completion' },
    { choices: [stop, stop] },
    { choices: [{ ...stop, index: 1 }] },
  ]) {
    const stream = streamUsage('demo', 100);
    stream.frame(delta({ content: 'x' }), 110);
    stream.frame({ ...final, ...bad }, 120);
    stream.frame(final, 130);
    assert.deepEqual(stream.finish(true), unavailable);
  }
});

test('first generated text, reasoning or tool data starts at send, excluding queue and headers', () => {
  for (const value of [
    { content: ' ' },
    { reasoning_content: 'x' },
    { reasoning: 'x' },
    { reasoning_text: 'x' },
    { tool_calls: [{ function: { name: 'lookup' } }] },
    { tool_calls: [{ function: { arguments: '{' } }] },
    { tool_calls: [{ custom: { input: 'x' } }] },
  ]) {
    for (const [queuedAt, sent, headers, empty, token, latency] of [
      [2, 100, 101, 102, 113, 13],
      [99, 100, 101, 102, 113, 13],
      [99, 100, 101, 109, 113, 13],
      [99, 100, 106, 109, 113, 13],
      [2, 110, 111, 112, 113, 3],
      [2, 110, 111, 112, 114.5, 4.5],
    ] as const) {
      let now: number = queuedAt;
      const advance = (ms: number) => (now += ms);
      const queue = sent - queuedAt;
      const stream = streamUsage('demo', advance(queue));
      stream.frame(delta({ role: 'assistant', content: '' }), advance(headers - sent));
      stream.frame(
        delta({ reasoning_opaque: 'metadata', tool_calls: [{ id: 'call' }] }),
        advance(empty - headers),
      );
      stream.frame(delta(value), advance(token - empty));
      stream.frame(delta({ content: 'later' }), advance(1));
      stream.frame({ ...chunk, choices: [stop], usage: counts }, advance(1));
      const result = stream.finish(true);
      assert.deepEqual(result, { ...expected, first_token_ms: latency });
      assert.equal(queue + result.first_token_ms!, token - queuedAt);
    }
  }
});

test('missing or invalid first endpoint stays unavailable even with a later token', () => {
  for (const [sent, token] of [
    [null, 12],
    [10, null],
    [10, 9],
    [10, Infinity],
    [NaN, 12],
    [-1, 12],
    [10, 10],
  ] as const) {
    const stream = streamUsage('demo', sent);
    stream.frame(delta({ content: 'x' }), token);
    stream.frame(delta({ content: 'y' }), 15);
    stream.frame({ ...chunk, choices: [stop], usage: counts }, 20);
    assert.deepEqual(stream.finish(true), { ...expected, first_token_ms: sent === token ? 0 : null });
  }
});

test('logical payloads, physical requests and identity gaps remain distinct', () => {
  const rows: Measurement[] = [];
  const adapter = measurements('demo', (e) => rows.push(measurement.parse(e)));
  const id = randomUUID();
  adapter.begin(1);
  adapter.end(false);
  assert.deepEqual(rows.shift(), { phase: 'gap', model: 'demo', invocation: 1, gap: 'missing_request' });
  for (const [invocation, requestId, matched] of [
    [2, id, true],
    [3, id.toUpperCase(), true],
    [4, randomUUID(), false],
  ] as const) {
    adapter.begin(invocation);
    adapter.request(100);
    adapter.response(200, requestId);
    adapter.frame(delta({ content: 'x' }), 113, matched);
    adapter.frame({ ...chunk, choices: [stop], usage: counts }, 114, true);
    adapter.end(true);
    const request = rows.shift()!,
      result = rows.shift()!;
    assert.deepEqual(request, {
      phase: 'request',
      model: 'demo',
      invocation,
      attempt: invocation - 1,
      started_ms: 100,
    });
    assert.ok(result.phase === 'result');
    assert.equal(result.requestId, requestId.toLowerCase());
    assert.equal(result.attempt, invocation - 1);
    if (invocation === 2) {
      assert.partialDeepStrictEqual(result, { ...expected, first_token_ms: 13 });
      for (const bad of [
        { fresh_input: 27 },
        { cached_input: null },
        { requestId: undefined },
        { status: 500 },
        { first_token_ms: -1 },
      ]) {
        assert.ok(!measurement.safeParse({ ...result, ...bad }).success);
      }
    } else assert.partialDeepStrictEqual(result, { ...unavailable, gap: 'unmatched' });
  }
  assert.deepEqual(rows, []);
});
