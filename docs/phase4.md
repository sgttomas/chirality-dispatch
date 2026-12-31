# Phase 4 — concurrent execution and operational qualification

**Operating decision, 31 December 2026 UTC.** Use three slots on the Pro for this
synthetic workload. The ordinary queue holds 16 waiting jobs with up to eight
from one project. Four slots are available for throughput experiments. Phase 3
is omitted. No agent profiles or assessment of engineering judgment are included.

## Measurements

The 128 GiB Pro used stock Pi 1.12.0, oMLX 0.8.9, Node 24.18 and
Qwen4-35B-A3B-oQ8e-mtp. [Raw aggregate observations](phase4-measurements.json)
retain the two passes and one cold run. Opaque session IDs, request IDs,
worker output and credentials stay on the host.

Each warm run submitted a burst of 24 assignments across four synthetic projects,
alternating inline and lookup. The isolated benchmark used a 64-entry queue
to hold the whole burst. It measured the scheduler, real Pi processes, inference,
cleanup and verification on the Pro. It excludes cloud, T3 and remote network latency.
The first sweep ran one through four slots, the second four through one.
All 192 jobs verified, including 288 model requests. Each job independently
returned the expected one missing basis and two conflicts.

| Slots | Verified jobs/min | Queue p50 / p95, s | Admitted to finished p50 / p95, s | Submitted to finished p50 / p95, s |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 57.2 | 12.01 / 23.06 | 1.07 / 1.17 | 13.07 / 24.03 |
| 2 | 104.8 | 5.84 / 11.62 | 1.08 / 1.26 | 6.96 / 12.68 |
| 3 | 140.6 | 4.38 / 8.74 | 1.23 / 1.55 | 5.53 / 10.00 |
| 4 | 158.5 | 3.84 / 7.58 | 1.38 / 2.18 | 5.16 / 8.89 |

Rates divide the 48 verified jobs at each limit by combined wall time.
The latency columns use the median and nearest-rank 95th percentile of the
48 individual ledger observations. Queue and execution percentiles do not add.
Cold means the idle Qwen model was unloaded once before an inline job.
That job took 7.85 s including reload. OS file caches were left intact.

At three slots the service delivered 2.46 times the single-slot rate. Four
finished a burst sooner but increased p95 after admission by 41% for 13% more
throughput. Three is the proposed balance for interactive use. The dedicated
batch case may favour four. No higher limit was tested. Results are for short,
repeated, cache-friendly requests. They do not establish capacity for long contexts.

macOS memory pressure remained normal at every sample. The largest sampled
oMLX pressure reading was 62% of its soft limit. Model memory was 60.68 GiB.
The second sweep sampled process footprint separately and peaked at 58.90 GiB.
These are different measurements and must not be added together. Subsecond
sampling can miss spikes.

## Why releasing a single slot works

The [Pi extension](../src/lookup.ts) records request starts and the UUID from
each successful X-oMLX-Request-ID header in the worker's temporary home. It
never records other headers. [Activity inspection](../src/activity.ts) compares
the IDs with the model's waiting, prefilling and generating lists. It rejects
incomplete or inconsistent counts. After process group exit, two successive
observations must exclude the worker's requests. Cancellation also requires
a prior sighting of the last ID. Missing evidence falls back to server-wide
idle. Unconfirmed cleanup or an ambiguous worker result holds the affected
reservation for local reconciliation. This depends on the installed oMLX API.

In three timed pairs, both independent Pi reviews were generating when the first
was cancelled. Cleanup confirmed that worker's exit in 99, 98 and 97 ms. In all
three cases its peer was still active at release and returned the correct answer.
The timing starts at the supervisor's cancellation request and ends at cleanup.

## Admission and recovery

* [SQLite admission](../src/admission.ts) checks and claims within an immediate
  transaction. Database triggers enforce the configured cap across connections.
  Running, waiting for clarification, draining and unreconciled jobs consume
  capacity. Queue entries have no claim. Identical request retries reuse the
  existing job. A changed priority with the same key conflicts.
* Choose the project that received capacity least recently. Within it, choose
  urgent before normal before background, oldest first for ties. Each three
  admissions promote a waiting job by one level, up to urgent. Priority cannot
  bypass the project rotation. It does not interrupt an active assignment.
* Only one successor per active chain may wait on a verified predecessor.
  It becomes eligible following verification and cleanup and competes fairly.
  A different session may proceed meanwhile. The ordinary queue excludes
  these dependencies. The total waiting count is bounded by queue plus workers.
* A question expires after 90 seconds, an active job after five minutes, and
  queued work after ten minutes. The dispatcher checks wall-clock deadlines
  on wake. Restart cancels queued jobs without a remaining authorized scope
  and preserves eligible unsent work. It never automatically retries a job
  that may already have run. A missing simulated receipt holds only its own slot.

## Tests and boundaries

Both Linux and macOS passed type checking and all 31 tests. The suite killed a
disposable worker, paused and resumed a test service across a client reconnect,
advanced the wall clock past question and queue deadlines and killed a test
service during clarification. The tests exercised duplicate delivery, revoked
access, restart recovery, independent controls and simulated effects. The Pro
itself was not put to sleep. Full hardware sleep, power loss and long-duration
reliability remain unmeasured.

The live two-project exercise paused one client at a question and disconnected
it. A second project completed five jobs, served an urgent job before two older
normal jobs and cancelled another before launch. Four out-of-scope requests
were denied. The first client reconnected, steered its own review and recovered
the verified follow-up in its original session.

On the deployed service three native T3 jobs were observed running together.
All three completed with the original counts. A separate six-job burst through
the project's stdio transport admitted three, queued three, withdrew one before
execution and verified the remaining five. Its urgent entry was admitted before
the normal entry. See [operations](operations.md) for limits and rollback.
