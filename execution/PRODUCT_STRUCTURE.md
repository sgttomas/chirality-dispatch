---
name: dispatch-product-structure
description: Dispatch module responsibilities, interface invariants and shared changes.
metadata:
  kind: reference
  surface: architecture
---
# Dispatch product structure

[PR #3](https://github.com/sgttomas/chirality-dispatch/pull/3) accepts the
[decomposition](_Decomposition/Decomposition.md) including IF-34 and IF-35.
E1 refers to the [proof basis](_Decomposition/Decomposition.md#basis-and-decision-log).
The target describes what each part must preserve. A target location
does not establish that the part has been built. Compare the actual
paths with the [proof](../README.md#design) and the
[local check](../tools/check_activation.py) before assigning work.

## Reading the existing proof

The [read-only TASK path](../docs/first-return.md) and the proof use
one listener, one journal, one scheduler and one process supervisor.
The TASK path covers assignment, answer, recovery, scoped thread reads,
direction of an active turn, revisioned reads, examination of
same-thread corrections and [per-turn usage](../docs/first-return.md#inspect-usage-for-one-turn).
The operation exchange uses a synthetic writer only in disposable tests.
Later responsibilities in the table remain targets. See each contribution's
`code_paths` and `checks` for the implementation and examination points.

The original flat entry paths remain in use alongside the roots below.
Register and review belong to MOD-05, admission SQL and ledger to MOD-06,
activity to MOD-07, lookup and Pi runner to MOD-08, worker to MOD-09,
dispatch and pressure application to MOD-11, and startup, configuration and
HTTP to MOD-12. The original T3 bridge belongs to MOD-13 and the evidence
and reconciliation commands to MOD-14. The [local comparison](../tools/check_activation.py)
checks these mixed locations together with the table roots.

Caller exercises, qualification and installation scripts, tests, tools,
documentation, execution records, project instructions, licensing, build
metadata and CI are outside the product modules. A move still has to keep
their references usable. In particular, preserve the startup path in the
installer, child and extension entry points, TypeScript inclusion and
test discovery. The build runs TypeScript directly with no emitted tree.

## Product Structure

The full form covers process, storage and project boundaries. Rows give
the target in dependency order. `accepted` identifies an agreed design
that still needs building. `exists` identifies a present part or contract.
`external` identifies an upstream part. The same distinction applies to
interface standing. For an incremental implementation, `exists` applies to the
first usable part. The allocation still governs later additions.
External stewardship concerns the selected contract and revision only.

| ModuleID | Name | Responsibility | Hides | StewardPackageID | DependsOn | Runtime | Standing | Locations | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOD-02 | oMLX | Serve inference and cache prefixes. | Token rendering, residency and scheduling | PKG-05 | — | Inference server | external | oMLX | E1 comparison version 0.8.9, subject to Q5. |
| MOD-01 | Stock Pi | Run the local agent and retain its session. | Session representation and turn engine | PKG-01 | MOD-02 | Pi process | external | @earendil-works/pi-coding-agent | Configured provider uses IF-03. Compare at locked Pi 1.12.0. |
| MOD-03 | Brief policy | Resolve allowed assignments against supplied project and support facts. | Selection, omission and material rules | PKG-01 | — | Node | exists | src/brief | Pure decision. Transport authenticates first. |
| MOD-04 | Capacity policy | Decide whether and which job may run from a snapshot. | Fairness and compatibility policy | PKG-02 | — | Node | exists | src/capacity | No SQL or wall clock access. |
| MOD-05 | Synthetic exercise | Supply the existing packet, fixed review rules and exact verification. | Fixture-specific tasks and checks | PKG-06 | MOD-04 | Node and Pi extension | exists | src/proof | Only proof calls use these rules. |
| MOD-06 | Job journal | Commit and read scoped jobs, events, turns, claims and effects. | Transactions, indexes, encodings and evolution | PKG-02 | MOD-03, MOD-04, MOD-05 | Node and SQLite | exists | src/journal | One writer contract even across connections. |
| MOD-07 | Inference observations | Interpret activity, attributable receipts and request measurements. | Provider units and availability | PKG-05 | MOD-02 | Node, worker and Pi extension | exists | src/inference | Separate observations from admission policy. |
| MOD-08 | Pi adapter | Run, resume and converse with the intended session. | RPC vocabulary, tool declarations and prompt rendering | PKG-01 | MOD-01, MOD-03, MOD-05, MOD-07 | Node reader, worker child and Pi extension | exists | src/pi | Includes the extension across the Pi boundary. |
| MOD-09 | Worker supervision | Start and drain the worker group and establish cleanup evidence. | Child lifetime, signals and attribution | PKG-02 | MOD-07, MOD-08 | Node supervisor | exists | src/supervision | Child exit alone is insufficient. |
| MOD-10 | Thread views | Assemble scoped discovery, reads and evidence comparisons. | Paging, provenance and visibility of gaps | PKG-03 | MOD-06, MOD-08 | Node | exists | src/threads | Read current session availability without prompting. |
| MOD-11 | Job coordination | Drive transitions and deliver commands in order. | Timers, turn and effect sequencing | PKG-02 | MOD-03, MOD-04, MOD-05, MOD-06, MOD-07, MOD-09 | Node | exists | src/jobs | Takes clocks and worker ports as inputs. |
| MOD-12 | Project service | Authenticate, bind project configuration and serve scoped MCP operations. | Wire schema, registration and service startup | PKG-01 | MOD-02, MOD-03, MOD-04, MOD-05, MOD-06, MOD-07, MOD-09, MOD-10, MOD-11 | Node listener | exists | src/service | One catalogue per route for discovery and routing. |
| MOD-13 | T3 connection | Bridge project stdio to the remote service and recover requests. | Transport reconnect, keys and assembly | PKG-01 | MOD-12 | Client process | exists | scripts/connection | No access to local session state. |
| MOD-14 | Local operations | Inspect evidence and reconcile holds on the Pro. | Operator command format and local checks | PKG-06 | MOD-05, MOD-06, MOD-07, MOD-08, MOD-09, MOD-12 | Local CLI | exists | scripts/operator | No remote release command. |
| MOD-15 | T3 Code | Host the project connection and caller conversations. | Provider and conversation management | PKG-01 | MOD-13 | T3 host | external | T3 Code | Bind to project MCP stdio. Actual host build requires Q6. |

The Pi adapter configures the local worker to
use the inference endpoint. Neither external engine imports Dispatch.
The table treats the configured T3 project as the consumer of the connection.
The SDK, Node and SQLite remain implementation dependencies at the E1
[manifest](../package.json) and [lock](../package-lock.json) for comparison.

**Dependency comparison (Q7).** The [capacity policy](../src/capacity/index.ts)
takes a snapshot. [Admission](../src/admission.ts) owns the SQL and triggers
with the journal. The proof imports priority directly from the policy.
[Activity](../src/activity.ts) owns local inference inputs. The
[probe](../src/inference/pressure.ts) is separate from
[applying observations](../src/pressure.ts). [Supervision](../src/worker.ts)
owns execution and clean-exit evidence. [Coordination](../src/dispatch.ts)
consumes these facts and records the outcome. Configuration and HTTP use
the same [client schema](../src/service/identity.ts).

The [evidence command](../scripts/evidence.ts), [benchmark](../scripts/bench.ts)
and [project exercise](../scripts/projects.ts) use the
[read-only journal reader](../src/journal/evidence.ts). It preserves
legacy proof projections and supplies admission order, claim times,
holds and cleanup evidence. The activation check rejects a direct SQLite
import from any of those scripts. The [turnover checklist](../docs/operator-turnover.md)
uses the reader and scoped caller records for the disposable comparison.

## Interface Register

Each row has one definer. An existing boundary cites its current contract.
A new one cites the contribution defining its first usable form. Later
changes must preserve the stated invariant. A versioned form keeps earlier
versions readable. In-step changes follow the named counterpart. Internal
free changes update affected code together. IF-34 and IF-35 describe the Dispatch side of two existing
boundaries. Pi reads the launch files. macOS supplies the system command.
The register identifies who defines the files and the command invocation
that Dispatch uses.

| InterfaceID | ProviderModuleID | Kind | Offers | MustHold | DefinedBy | ChangeRule | Standing | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| IF-01 | MOD-01 | process | Pi RPC, events and extension hooks | Check session, effective model and thinking level before prompting. Queueing is distinct from delivery. | Pi 1.12.0 RPC and extension API | in step | exists | Validate on upgrade. |
| IF-02 | MOD-01 | stored format | Pi session through its session API | Select the right identity and verify continuation. Never infer a cache hit. | Pi 1.12.0 session API | in step | exists | Private layout. |
| IF-03 | MOD-02 | network | Inference stream and usage | Identify the selected model and request. Preserve absent fields. | oMLX 0.8.9 completions API | in step | exists | Test actual availability under Q5. |
| IF-04 | MOD-02 | network | Activity and idle facts | Reject incomplete or inconsistent observations as cleanup proof. | oMLX 0.8.9 activity and status APIs | in step | exists | Compare with E1 activity reader. |
| IF-32 | MOD-02 | stored format | Local inference endpoint and credential settings | Validate the local endpoint and keep the provider credential out of Dispatch messages to callers. | oMLX 0.8.9 settings as read by E1 src/config.ts | in step | exists | Verify at the service host before relying on the format. |
| IF-05 | MOD-03 | in-process | Validated brief, explicit inputs and effective worker settings | Resolve each omission only from owner defaults. No substitution. Carry rules, materials, limits, checks and integration responsibility. | DEL-01-01 | free | exists | Keep request identity separate from resolved settings. |
| IF-06 | MOD-04 | in-process | Eligible choice or busy from claims, queue and model facts | Respect bounds, fair progress, opt-out and active jobs. | DEL-02-01 | free | exists | Recheck in the claiming transaction. |
| IF-07 | MOD-05 | in-process | Proof assignment and verifier | Only correct explicit record sets produce counts. Omit unchecked categories. | E1 src/review.ts | free | exists | Includes register verification. |
| IF-08 | MOD-06 | stored format | Versioned job and evidence records with legacy reader | Retain scoped original request, chosen pair, predecessor, receipts and history through reopen. | DEL-02-02 | versioned | exists | SQL layout private. Preserve E1 evidence. |
| IF-09 | MOD-06 | in-process | Atomic scoped receipt, reservation, transitions and recovery | Look up scoped key before resolving defaults. Compare original input including queue consent and omissions. No worker for queued jobs. No replay of uncertain work. | DEL-02-02 | free | exists | One transaction for claim and status. |
| IF-10 | MOD-06 | in-process | Ordered event append and scoped read | Enforce client, project and record kind even for exact IDs. Carry thread, job, turn, sequence, origin and typed events for tools, effects, compaction and inference attempts. Retain original answer, completeness and tool and source references. | DEL-03-01 | free | exists | Compaction never rewrites this record. |
| IF-11 | MOD-06 | in-process | Operation receipt and reconciliation | Key by job, turn and operation. Commit admission before grant and preserve independent receipts even after cancellation. | DEL-02-05 | free | exists | Unresolved effects keep the hold. Local resolution and release are separate. |
| IF-12 | MOD-07 | in-process | Model activity and cleanup observations | Bind observations to the effective model and launch. Missing identity needs independent evidence. | DEL-02-03 | free | exists | Includes pressure availability. |
| IF-13 | MOD-07 | in-process | Per-attempt measurement | Preserve presence and units. Fresh equals total less cached. Time request to first generated token, excluding queue. | DEL-05-02 | free | exists | [Synthetic request comparison](../test/request-journal.test.ts). Keep unavailable readings distinct from zero. Q5 remains open. |
| IF-29 | MOD-07 | stored format | Per-launch inference receipt stream between extension and supervisor | Pair start records with distinct request IDs. Missing, partial or duplicate evidence cannot authorize release. | [DEL-02-03 shared receipt format](../src/inference/receipts.ts) | free | exists | [Proof](../src/lookup.ts) and [TASK](../src/pi/extension.ts) write the E1 requests stream. [Supervision](../src/worker.ts) reads it and checks attribution before [release](../src/supervision/drain.ts). |
| IF-35 | MOD-07 | command line | macOS pressure probe via `sysctl -n kern.memorystatus_vm_pressure_level` | Bound the command wait. Distinguish a supported pressure reading from failure, malformed output and stale data. Unavailable evidence cannot justify increased admission or release. | DEL-02-03 | in step | exists | Follow the host command contract. Supply availability through IF-12. |
| IF-34 | MOD-08 | stored format | Private Pi startup files `models.json` and `settings.json` | Bind the local provider, endpoint, model, effort mapping and limits to the authorized launch. Keep the credential by reference. Check effective agent retry, provider retry and compaction settings independently, including overrides. | DEL-01-02 | in step | exists | Follow the selected stock Pi settings and model schemas. Check again on resume. |
| IF-14 | MOD-08 | process | Launch request, control and worker events over IPC | Carry frozen brief, thread, job, turn, session intent, operation identity and sequenced events including compaction and per-attempt observations. Preserve exact answer and stop reason. | DEL-01-02 | free | exists | Isolate worker from unrelated context. |
| IF-15 | MOD-08 | process | Question and direction exchange | Bind delivery evidence to the exact turn and instruction. Reject stale input. | DEL-04-01 | in step | exists | Uses Pi RPC and hooks. An observed instruction and a queued instruction have different evidence. |
| IF-16 | MOD-08 | in-process | Resume compatibility and ordered prompt | Verify predecessor and session facts. Expose incompatibility and compaction. Required changes supersede reuse. | DEL-04-02 | free | exists | Resume only a verified journal and Pi session pair. No tool replay for prefill. |
| IF-30 | MOD-08 | process | Operation request, grant or refusal and result between Pi extension and worker | Identify job, turn and tool call including nested calls. Await the durable grant before mutation. An absent outcome remains unknown. | DEL-02-05 | in step | exists | Relay over IF-14. The synthetic writer exercises this exchange separately from E1. Q9 remains open for project mutations. |
| IF-31 | MOD-08 | process | Proof question and marker reply | Publish one complete reply to the intended temporary worker home. | E1 src/lookup.ts | in step | exists | Producer in E1 src/pi-runner.ts. |
| IF-33 | MOD-08 | in-process | Non-prompting inspection by scoped session binding | Check current session identity, workspace and accessibility using IF-02. Distinguish a known expiry from an inconclusive lookup. Recheck compatibility on launch. | DEL-01-02 | in step | exists | Pi 1.12.0 SessionManager.findById is best effort. No session path from the caller. |
| IF-17 | MOD-09 | in-process | Supervised execution and abort | Forward typed IF-14 events intact. Preserve attribution through exit, signal, cleanup and hold. | DEL-02-03 | free | exists | No dependency on client connection. |
| IF-18 | MOD-10 | in-process | Status and answer, then search, page, delta and evidence views | Show only TASK records authorized by IF-10. Bind positions to thread and sequence. Identify gaps. No prompt mutation or launch. | DEL-01-03 | free | exists | Earlier answers remain distinct. |
| IF-19 | MOD-11 | in-process | Start, wait, direct, stop and continue | Use the authenticated scope, order against expected turn, preserve typed events through IF-10, separate deadlines and suppress late success. | DEL-02-04 | free | exists | Add commands with their first working cases. |
| IF-20 | MOD-12 | network | Project MCP operations over HTTPS | Derive scope from connection. Carry submission identity, queue consent, explicit choices, expected turn, instruction identity and read position as applicable. Return prompt receipt, full answer by default and explicit errors. | DEL-01-03 | versioned | exists | Keep proof discovery separate. |
| IF-21 | MOD-12 | network | Existing six proof tools | Preserve scoped fixed inputs and counts on the proof route. | E1 src/http.ts | frozen | exists | Q4 before replacement. |
| IF-22 | MOD-12 | stored format | Service and trusted project configuration | Keep credentials local. Distinguish owner defaults, permissions, supported settings, workspace and tools. | DEL-01-03 | versioned | exists | Read E1 configuration. Q1 controls open. |
| IF-23 | MOD-12 | command line | Local service start and stop | Recover durable work and holds before claiming. Drain on stop. | DEL-01-03 | in step | exists | Check against installer. |
| IF-24 | MOD-13 | process | Project stdio MCP bridge | Distinguish new submission and recovery for either caller. Keep credentials out of messages. Reassemble long returns without repeating work. | DEL-01-04 | in step | exists | Follow MCP and IF-20. |
| IF-25 | MOD-13 | stored format | Pending request and read positions | Persist a distinct attempt before sending. Recover by explicit intent under the same connection, never by brief or transport ID alone. Recover the same key after disconnect. | DEL-01-04 | versioned | exists | Distinct new requests can have identical briefs. |
| IF-26 | MOD-13 | command line | Project registration | Use existing client identity and private credential reference. | E1 scripts/t3.ts | in step | exists | Check old invocation. |
| IF-27 | MOD-14 | command line | Inspect and reconcile | Local evidence only. Require positive release evidence and preserve unknown job status. | DEL-06-02 | versioned | exists | Check the recorded launch, process exit, drainage and individual receipts. Keep simulated markers separate. |
| IF-28 | MOD-15 | process | Project MCP client and conversation access | Use the configured project connection across conversations. | MCP stdio transport specification 2025-11-25 | in step | exists | Project behaviour needs native confirmation under Q6. |

## Allocation

Marks describe writes, including contract definitions. Existing code
incorporated into a target part counts as a change. The proof route
keeps its fixed exercise while sharing admission, supervision and storage.
A later capability changes the single catalogue with its first actual
implementation. No extension mechanism or parallel replacement service
is presumed.

The startup and pressure contracts fit existing landings. DEL-01-02 defines IF-34
in MOD-08, stewarded by PKG-01. DEL-02-03 belongs to PKG-02. It defines
IF-35 in MOD-07, stewarded by PKG-05, and uses its existing MOD-08 and
MOD-09 changes to check launch facts against cleanup evidence.
DEL-02-04 applies pressure observations in MOD-11 under PKG-02.
Follow the [first-use checks](_Decomposition/Decomposition.md#launch-and-release-checks)
before relying on scoped release. Balanced receipts can omit an attempt
when a provider retries after losing a reply before headers. Require complete
attribution or independent cleanup evidence. Otherwise hold the reservation.
The [two-caller correction](_Decomposition/Decomposition.md#correction-with-both-callers)
uses the earlier case only after T3 can report individual requests.

| DeliverableID | Contribution | Landings |
| --- | --- | --- |
| DEL-01-01 | Owner choices | MOD-03 adds, MOD-03 defines |
| DEL-02-01 | Capacity decision | MOD-04 adds, MOD-04 defines |
| DEL-06-01 | Proof compatibility baseline | none |
| DEL-01-02 | Independent worker | MOD-08 changes, MOD-08 defines |
| DEL-02-02 | Durable claim | MOD-06 changes, MOD-06 defines, MOD-05 changes |
| DEL-02-03 | Worker lifetime | MOD-07 changes, MOD-07 defines, MOD-08 changes, MOD-09 changes, MOD-09 defines |
| DEL-03-01 | Lossless return | MOD-06 changes, MOD-06 defines |
| DEL-02-04 | Job execution | MOD-06 changes, MOD-11 changes, MOD-11 defines |
| DEL-01-03 | Project entry | MOD-10 adds, MOD-10 defines, MOD-12 changes, MOD-12 defines |
| DEL-01-04 | Caller recovery | MOD-13 changes, MOD-13 defines |
| DEL-02-05 | Effect accounting | MOD-06 changes, MOD-06 defines, MOD-08 changes, MOD-08 defines, MOD-09 changes, MOD-11 changes |
| DEL-03-02 | Thread reading | MOD-10 changes, MOD-12 changes, MOD-13 changes |
| DEL-04-01 | Direction delivery | MOD-06 changes, MOD-08 changes, MOD-08 defines, MOD-09 changes, MOD-11 changes, MOD-12 changes |
| DEL-04-02 | Same-thread continuation | MOD-06 changes, MOD-08 changes, MOD-08 defines, MOD-10 changes, MOD-11 changes, MOD-12 changes |
| DEL-01-05 | Working materials | MOD-08 changes, MOD-11 changes |
| DEL-03-03 | Examine a correction | MOD-10 changes, MOD-12 changes |
| DEL-06-02 | Evidence and reconciliation | MOD-06 changes, MOD-14 changes, MOD-14 defines |
| DEL-04-03 | Waiting and progress | MOD-10 changes, MOD-11 changes, MOD-12 changes, MOD-13 changes |
| DEL-05-01 | Prefix and recovery | MOD-08 changes |
| DEL-03-04 | Practitioner comparison | none |
| DEL-05-02 | Request observations | MOD-07 changes, MOD-07 defines, MOD-08 changes, MOD-09 changes |
| DEL-05-03 | Usage in T3 | MOD-10 changes, MOD-12 changes |
| DEL-05-04 | Reuse and capacity trial | none |
| DEL-06-03 | Caller transition | none |
| DEL-06-04 | Operator turnover | none |

### Supporting changes beside the planned allocation

The allocation and contention counts retain the audited plan. The actual
[direction paths](PKG-04/DEL-04-01/deliverable.yaml) also include MOD-03
for the project's opt-in question tool and MOD-13 for forwarding directions.
The [continuation paths](PKG-04/DEL-04-02/deliverable.yaml) include MOD-09
for carrying the resume binding through supervised launch and MOD-13 for
persisting and recovering follow-up attempts. These supporting changes
use the existing module responsibilities and interfaces.

The [materials adapter](PKG-01/DEL-01-05/deliverable.yaml) also uses
MOD-03 for material references and read checks, MOD-06 for preserving
read limits through a correction, and MOD-13 for compatible recovery.
The [correction view](PKG-03/DEL-03-03/deliverable.yaml) uses the same
MOD-03 checks through MOD-06, which binds reads to the correct launch
and turn. MOD-13 exposes the scoped view. The
[local commands](PKG-06/DEL-06-02/deliverable.yaml) use MOD-08 for
non-prompting inspection of historical Pi sessions. The benchmark and
project scripts are exercise consumers outside the product modules.

The [waiting paths](PKG-04/DEL-04-03/deliverable.yaml) use MOD-06
for scoped observation positions and state transitions and MOD-09
for per-launch activity samples. The journal stores no observer state.
Progress samples cannot authorize release. The
[Pi adapter](PKG-05/DEL-05-01/deliverable.yaml) verifies the effective
compaction settings and the loaded context before continuing.

The [request observations](PKG-05/DEL-05-02/deliverable.yaml) also
extend MOD-06's existing event vocabulary with `measurement`. The
[adapter](../src/inference/measurements.ts) distinguishes the HTTP
attempt within a launch from the Pi invocation that can span retries.
MOD-09 can reject conflicting attribution. Usage supplies no proof of
release. The existing receipt format and caller operations are unchanged.

The [usage view](PKG-05/DEL-05-03/deliverable.yaml) uses MOD-06 for a
scoped snapshot of the admission ticket and the turn's retained observations.
MOD-08 exposes the same measurement decoder used at the Pi boundary.
MOD-13 forwards the read-only `task_usage` operation. The reader keeps the
service queue interval separate from the worker's first-token interval.
Routine status, the proof route and the stored event format stay unchanged.

### Contended Modules

Each order serializes writers to that part. Counts include definers once.
This favors explicit order over speculative registration hooks. Adding
another operation would still change the shared catalogue and tests. The
long sequences reflect recurring changes to one journal, one Pi session
boundary and one command surface. Keep their independent decisions in
the policy, observation and read modules.

| Module | Deliverables | Packages | Treatment |
| --- | --- | --- | --- |
| MOD-05 | 1 | 1 | DEL-02-02 alone from outside the steward. Check IF-07 in required review. |
| MOD-06 | 7 | 4 | order: DEL-02-02 > DEL-03-01 > DEL-02-04 > DEL-02-05 > DEL-04-01 > DEL-04-02 > DEL-06-02 |
| MOD-07 | 2 | 2 | order: DEL-02-03 > DEL-05-02 |
| MOD-08 | 8 | 4 | order: DEL-01-02 > DEL-02-03 > DEL-02-05 > DEL-04-01 > DEL-04-02 > DEL-01-05 > DEL-05-01 > DEL-05-02 |
| MOD-09 | 4 | 3 | order: DEL-02-03 > DEL-02-05 > DEL-04-01 > DEL-05-02 |
| MOD-10 | 6 | 4 | order: DEL-01-03 > DEL-03-02 > DEL-04-02 > DEL-03-03 > DEL-04-03 > DEL-05-03 |
| MOD-11 | 6 | 3 | order: DEL-02-04 > DEL-02-05 > DEL-04-01 > DEL-04-02 > DEL-01-05 > DEL-04-03 |
| MOD-12 | 7 | 4 | order: DEL-01-03 > DEL-03-02 > DEL-04-01 > DEL-04-02 > DEL-03-03 > DEL-04-03 > DEL-05-03 |
| MOD-13 | 3 | 3 | order: DEL-01-04 > DEL-03-02 > DEL-04-03 |

**Other shared changes.** DEL-06-01 authors the reusable proof baseline.
Other cases use their own fixtures. If the common caller harness must
change, extend one revision at a time in the MOD-12 order, then DEL-06-03.
Keep captured synthetic reference expectations fixed until an explicit
comparison against the prior cases. No private captures enter the repository.

- Registration examples and guidance order: DEL-01-03 > DEL-01-04 > DEL-06-04.
  Carry the service example into the caller example and reconcile both in
  the operator guidance.

No dependency upgrade is assumed. If a pin must change, WORKING_ITEMS
serializes edits to the authored manifest before dependent checks and
regenerates the lock with npm. Never merge generated contents by hand.
Retain E1 entry paths or update actual callers and the installer together
before removing a path. Move rules once and remove their superseded
implementation in the same change.
