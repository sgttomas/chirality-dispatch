# Phase 4 — concurrent execution and operational qualification

Phase 4 follows [Phase 2](phase2.md) directly. Phase 3 is omitted. Agent profiles,
engineering methods and assessments of model judgment are outside Dispatch's scope.

The question for Dispatch is how many independent Pi assignments the Pro can
serve reliably on Qwen4-35B-A3B-oQ8e-mtp. Keep the synthetic register and its
expected results fixed so changes in workload do not obscure the effect of
concurrency. Dispatch controls admission. oMLX schedules and batches inference.

## First experiment

Run two independent assignments. Let one finish or cancel while the other
continues generating. Show that the surviving assignment keeps its session,
controls and evidence, and establish when the first reservation can be reused.

The current [worker](../src/worker.ts) checks whether all of oMLX is idle.
That check cannot distinguish an orphaned request from a healthy second worker.
Test request-specific completion and cancellation evidence before raising the
live limit. Keep any uncertain reservation held for reconciliation.

## Qualification plan

1. Replace the [single reservation](../src/ledger.ts) and [single active worker](../src/dispatch.ts)
   with bounded, atomic admission across clients and projects. Serialize turns
   within each Pi session. Preserve scoped retries and ordered follow-ups.
2. Test a bounded queue with priorities, fairness across projects and withdrawal
   before launch. Verify that a waiting question, a lost connection or a stalled
   project cannot indefinitely block unrelated work.
3. Repeat the same workload at one and two slots. Try higher limits only while
   memory and responsiveness permit. Measure verified jobs per minute, queue
   delay, median and p95 completion time, peak memory pressure, failures and
   cancellation recovery. Separate cold starts from warm runs.
4. Exercise unattended operation through worker crashes, service restarts,
   sleep and reconnect. Check for duplicate execution, lost evidence, stale
   controls, cross-project disclosure and unresolved simulated effects.

Record the measured operating limit, the conditions that require a lower limit,
and the rollback procedure. Retain one slot if concurrency provides no reliable
throughput gain. The current single-slot proof remains the baseline.
