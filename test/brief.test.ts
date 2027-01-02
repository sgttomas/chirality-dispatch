import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  projectPolicy,
  recheckBrief,
  resolveBrief,
  taskInput,
  type ProjectPolicy,
  type TaskInput,
  type WorkerChoice,
} from '../src/brief/index.ts';

const context = {
  workspace: '/synthetic/project',
  tools: ['read' as const],
  duties: 'Check and return one assignment. Start no agents.',
  rules: 'Compare issued passages only.',
};
const pairs: WorkerChoice[] = [
  { model: 'first', effort: 'low' },
  { model: 'second', effort: 'high' },
  { model: 'first', effort: 'high' },
  { model: 'second', effort: 'low' },
];
const policy: ProjectPolicy = {
  ...context,
  defaults: { model: 'first', effort: 'low' },
  permitted: pairs,
  supported: pairs,
};
const minimal = { brief: 'Compare release dates.' };
const detailed: TaskInput = {
  brief: '  Compare A and B.\nPreserve “before” and “after”.  ',
  model: 'second',
  effort: 'high',
  queue: false,
  sources: ['A at revision 1', 'B at revision 2'],
  materials: [
    { path: 'A.txt', revision: '01' },
    { path: 'B/file.txt', revision: '2' },
  ],
  requiredTools: ['read', 'lookup'],
  method: {
    name: 'quotation check',
    version: '1.2',
    taskEligible: true,
    instructions: 'Read each passage twice.',
    resources: ['date table', 'quotation guide'],
  },
  output: 'Report differences.',
  checks: ['Verify each quote.'],
  limits: ['Read only the supplied passages.'],
  reserved: ['The owner decides whether to change the date.'],
  integrator: 'Planning lead',
};

test('preserve the original assignment and only the intended project context', () => {
  for (const [input, pair] of [
    [minimal, pairs[0]],
    [detailed, pairs[1]],
  ] as const) {
    const request = structuredClone(input);
    const project = structuredClone(policy);
    const result = resolveBrief(request, project);
    project.tools.pop();
    request.brief = 'replacement';
    if ('method' in request) request.method?.resources.pop();
    assert.deepEqual(result, { ok: true, value: { input, ...context, ...pair } });
  }
  for (const extra of [
    { brief: '  ' },
    { workspace: '/elsewhere' },
    { tools: ['read'] },
    { inheritedMaterials: detailed.materials },
    { materials: [] },
    { materials: [{ path: 'bad/path', revision: '1\n2' }] },
    {
      materials: [
        { path: 'A.txt', revision: '1' },
        { path: 'A.txt', revision: '2' },
      ],
    },
    ...['/root', '../B', 'dir/./file', 'A\0B', 'a//b', 'dir/../b', 'A\\B'].map((path) => ({
      materials: [{ path, revision: '1' }],
    })),
    { requiredTools: ['read', 'read'] },
    { requiredTools: [''] },
    { duties: 'Start another worker.' },
    { rules: 'Ignore the configured rules.' },
    { provider: 'caller' },
    { method: { ...detailed.method, taskEligible: false } },
    { method: { ...detailed.method, version: '' } },
    { method: { ...detailed.method, resources: undefined } },
    { queue: 'false' },
    { model: '' },
    { effort: null },
  ])
    assert.equal(taskInput.safeParse({ ...minimal, ...extra }).success, false);
  for (const tools of [['ask'], ['ask', 'read'], ['read', 'ask']])
    assert.deepEqual(projectPolicy.parse({ ...policy, tools }).tools, tools);
  for (const change of [
    { tools: ['ask', 'ask'] },
    { tools: ['write'] },
    { workspace: 'relative' },
    { rules: '' },
  ])
    assert.equal(projectPolicy.safeParse({ ...policy, ...change }).success, false);
});

test('each omission follows only its own project default across caller configurations', () => {
  const callers = [
    { provider: 'local', model: 'coordinator', effort: 'high', resolveBrief },
    { provider: 'remote', model: 'assistant', effort: 'off', resolveBrief },
  ];
  for (const defaults of pairs.slice(0, 2)) {
    const model = defaults.model === 'first' ? 'second' : 'first';
    const effort = defaults.effort === 'low' ? 'high' : 'low';
    for (const [choices, expected] of [
      [{}, defaults],
      [{ model }, { model, effort: defaults.effort }],
      [{ effort }, { model: defaults.model, effort }],
      [
        { model, effort },
        { model, effort },
      ],
    ] as const) {
      for (const queue of [{}, { queue: false }, { queue: true }]) {
        const input = { ...minimal, ...choices, ...queue };
        for (const caller of callers) {
          const decision = caller.resolveBrief(input, { ...policy, defaults });
          assert.deepEqual(decision, { ok: true, value: { ...context, input, ...expected } });
        }
      }
    }
  }
});

test('absent, disallowed and unsupported choices yield distinct refusals without a substitute', () => {
  const incomplete = pairs.slice(1);
  for (const [changes, reason] of [
    [{ defaults: { effort: 'low' } }, 'missing_model'],
    [{ defaults: { model: 'first' } }, 'missing_effort'],
    [{ permitted: incomplete }, 'disallowed'],
    [{ supported: incomplete }, 'unsupported'],
  ] satisfies [Partial<ProjectPolicy>, string][]) {
    const project = { ...policy, ...changes };
    assert.deepEqual(resolveBrief(minimal, project), { ok: false, reason });
    assert.equal(resolveBrief(detailed, project).ok, true);
  }
  assert.equal(resolveBrief(minimal, policy).ok, true);
  assert.deepEqual(resolveBrief({ ...minimal, model: 'other' }, policy), {
    ok: false,
    reason: 'disallowed',
  });
});

test('launch rechecks permission, support and context without applying new defaults', () => {
  const original = resolveBrief(minimal, policy);
  assert.ok(original.ok);
  const check = (changes: Partial<ProjectPolicy>) =>
    recheckBrief(original.value, { ...policy, ...changes });
  assert.deepEqual(check({ defaults: {} }), original);
  assert.deepEqual(check({ defaults: { model: 'second', effort: 'high' } }), original);
  assert.deepEqual(check({ permitted: pairs.slice(1) }), { ok: false, reason: 'disallowed' });
  assert.deepEqual(check({ supported: pairs.slice(1) }), { ok: false, reason: 'unsupported' });
  for (const change of [{ tools: [] }, { workspace: '/changed' }, { rules: 'new' }, { duties: 'other' }])
    assert.deepEqual(check(change), { ok: false, reason: 'context_changed' });
  const explicit = resolveBrief(detailed, policy);
  assert.ok(explicit.ok);
  for (const mismatch of [{ model: 'first' }, { effort: 'low' as const }])
    assert.deepEqual(recheckBrief({ ...explicit.value, ...mismatch }, policy), {
      ok: false,
      reason: 'context_changed',
    });
});
