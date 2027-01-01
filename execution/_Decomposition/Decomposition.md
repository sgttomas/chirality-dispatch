---
name: dispatch-decomposition
description: Division of work and planned examinations for directing local Pi workers from T3 Code.
metadata:
  kind: proposal
  surface: decomposition
---
# Dispatch · Group 3 candidate

**Pending focused recheck and owner decision.** Groups 1 and 2 establish
the scope and division of work. The next decision concerns downstream use
of the complete package at the audited commit. The planned demonstrations
remain to be run. This candidate grants no authority to start setup, change
the installation or release the product.

[Packages](#packages) · [Product structure](#product-structure) ·
[Allocation](#allocation) · [First result and checks](#examination-and-integrated-path) ·
[Open issues](#open-issues) · [Coverage](#coverage--telemetry) ·
[Setup handoff](#setup-handoff)

**G1 · Accepted for Group 2.** [PR #3](https://github.com/sgttomas/chirality-dispatch/pull/3)
records the owner’s response “Accepted, proceed accordingly.” to
[Group 1](https://github.com/sgttomas/chirality-dispatch/commit/1dd0b1dad8934bfe1cc0f4514f7e270f1ffee619)
and the Q1 recommendation. The basis, 97 classifications, vocabulary, five
objectives and structural signals below carry forward. The owner directs
model and effort per assignment. Use only explicit owner-set project
defaults for omissions. The exact controls remain open.

**G2 · Accepted for Group 3.** The same PR records the owner’s response
“I accept group 2, proceed accordingly.” to
[Group 2 at `732b1047578c22257519c9e1925dc94f2931a967`](https://github.com/sgttomas/chirality-dispatch/commit/732b1047578c22257519c9e1925dc94f2931a967).
This covers the division, structure, shared changes and examinations at G2.
Keep proof discovery separate from TASK operations. Proceed without a
coupled core. Retain the native, practitioner and load comparisons as
distinct exercises, subject to Q1–Q9.

### Corrections proposed for Group 3

The independent audit of [the first candidate](https://github.com/sgttomas/chirality-dispatch/commit/37af80632fdcc6577a827dcea26a6cdbc9204e0d)
found two gaps. The owner’s G2 decision covers 33 interfaces. The following
additions need the owner’s decision on the rechecked candidate.

1. Add IF-34 and IF-35 and the [first-use comparisons](#launch-and-release-checks)
   for worker settings, macOS pressure and safe release under provider retries.
2. Complete the [two-caller correction comparison](#correction-with-both-callers)
   at hint 14, once T3 can display per-request measurements. Keep the
   earlier demonstrations.

The corresponding examination, objective, Q5, Q6, Q8 and handoff clarifications
are part of these proposals. G2 scope, responsibilities, work order, landings
and the three companion registers remain unchanged.

## Basis and decision log

- **B1 · Accepted product intent.** The sole normative source is
  [docs/PRD.md at merge 12852c6](https://github.com/sgttomas/chirality-dispatch/blob/12852c6fdd83a35298ee307fb2c5eb0dcf76c5f6/docs/PRD.md).
  [PR #1, checkpoint B](https://github.com/sgttomas/chirality-dispatch/pull/1),
  records “This PRD is accepted.  Proceed accordingly.” This covers the
  whole document at `3acbfd9a9e6b700f670d7375ee6c2cbbed74fdfc`, including
  D-01 through D-13, with no annexes. The original draft label is historical.
  PR #1 records independent static examination of that revision after the decision.
  The accepted, merged and base copies share SHA-256
  `3dd34336400b57fb8ea02899f1a2907a4cb2c07ab2d284a6eadd078b9584d855`.
- **Evidence base E1** is Dispatch `987b73320ca176528ebbb38ceaa27a6dad968a60`.
  The proof sources, tests and scripts match the PRD's reference at `11c1d7c`.
  The current guides include the later qualification clarification.
- **Method.** WORKING_ITEMS uses
  [software-decomp, Chirality Library 5.4.0](https://github.com/sgttomas/chirality-library/tree/f07ba047d05c061531b3fb4cf20a43d592a39fdc/skills/software-decomp).
  G2 is the direct successor of G1. The corrections build on the first
  Group 3 candidate and preserve the accepted G2 basis.

### Shared constraints

The owner chooses purpose, environment, providers, worker model and reasoning
effort and reserves consequential choices and acceptance. A trusted project
connection shares thread access. A cloud caller can carry thread content into
provider context. The worker gets its own Pi context and the project supplies
materials, methods and checks. Keep full answers available across conversations,
bound shared demand, preserve uncertainty without automatic replay and make
correctness independent of prefix reuse. See B1 lines 13–76, 138–283 and 285–303.

Agent 0 can delegate directly. Either T3 manager can also call Dispatch. The
design lead uses evidence in design discussion. The implementation lead stays
in the top-level undertaking and carries coordination and repairs. The caller
checks and integrates the return and accounts for cleanup. A Pi TASK handles
one bounded assignment, checks and repairs within authority, raises false
premises, gaps, conflicts or coordination needs, cleans up and returns without
starting agents. The operator sets up the service, manages capacity and resolves
uncertain outcomes locally.

## SSOW and Scope Ledger

[ScopeLedger.csv](ScopeLedger.csv) is the structured scope of work (SSOW).
Read `PRD:L207-L209` as inclusive lines in the immutable B1 merge copy.
The D numbers identify the corresponding requirement or its observation table.
Each row retains its accepted classification against B1. `IN` covers a commitment,
`OUT` an explicit exclusion and `TBD` a choice left unsettled. An open
question can affect the means of fulfilling an IN row. It does not suspend
the commitment. The proof contributes no rows.

| Where to look | Scope items | Source in B1 |
| --- | --- | --- |
| Project access, assignment and independent context | SOW-001–SOW-018 | Project setup and roles, D-01–D-03 |
| Full return, inspection and repair | SOW-019–SOW-034 | D-04–D-05 |
| Receipt, contention and direction | SOW-035–SOW-051 | D-06–D-08 |
| Interruption and what the caller can rely on | SOW-052–SOW-061, SOW-096–SOW-097 | D-09 and its state table |
| Reuse, observations and recovery | SOW-062–SOW-071 | D-10–D-13 |
| System boundary, delivery and validation | SOW-072–SOW-081 | Lines 285–296, 340–350, 358 |
| Exclusions and unsettled choices | SOW-082–SOW-095 | Lines 52–55, 298–303, 356–358 |

**Accepted interpretation.** The caller omits effort and the project
default supplies it. Dispatch acknowledges a queued job. The owner changes
the default before a worker becomes free. Both a retry of the unchanged
request and the eventual start must keep the original effective model and
effort. Changing the request under that key conflicts. If the combination
cannot run, explain why without substitution. A busy refusal accepted nothing.
This connects SOW-010–SOW-012, SOW-036–SOW-038 and SOW-057–SOW-058.
It leaves the storage mechanism open.

## Vocabulary Map

| CanonicalTerm | Synonyms | Notes |
| --- | --- | --- |
| Practitioner | person directing work | Judges what to entrust and what to rely on. The owner reserves acceptance. |
| Caller | T3 agent, coordinating agent | Can use Pi or a cloud provider. The integrator answers for the fit of the return. |
| Project connection | shared connection | Access follows the existing client and project identity across conversations. |
| TASK worker | local worker, Pi worker | Stock Pi with its own instructions, tools and session history on the Pro. |
| Brief | plain-language assignment | Conveys the purpose and limits of one contribution. |
| TASK thread | worker conversation | Ordered record including follow-ups. A T3 conversation can inspect many turns. |
| Pi session | worker session | Context for continuing the work. Reading retained history does not establish resumability. |
| Job | assignment or follow-up | Unit with its own receipt. A retry recovers it. A follow-up creates another. |
| Request key | retry key | Identifies the request within its scope. Distinct from a thread reference or job receipt. |
| Durable receipt | acknowledgement | Work has been recorded. Queued work has no worker reservation. |
| Admission to execution | worker reservation | Capacity is claimed atomically. An admitted tool operation can outlast the job. |
| Direction | answer to a question, steering, stop | Receipt by the worker is distinct from submission by the caller. |
| Complete answer | full final return | Includes qualifications. The thread also holds the work behind the answer. |
| Inference request | model request | One of potentially several in a turn. Queue time precedes the worker's inference timing. |
| Cached input | reused prefix tokens | A matching prefix still in cache can avoid prefill even when Pi resends the conversation. Session recovery alone says nothing about a hit (B1 lines 254–258). |
| Outcome unknown | unresolved outcome | Requires local reconciliation. Resolving a tool effect alone cannot establish job success. |

## Objectives

The ledger's `ObjectiveIDs` column links every IN row to these accepted outcomes.
The observations come from the [first trial](../../docs/PRD.md#first-trial-on-the-pro)
and [future demonstrations](../../docs/PRD.md#how-to-examine-the-proposal).
They describe how to tell whether the practitioner gained the capability.
No trial result or new threshold is implied.

| ObjectiveID | Statement | Notes and observable comparison in B1 |
| --- | --- | --- |
| OBJ-001 | Entrust the same brief to an independently configured local worker from either T3 caller setup. | Lines 78–105, 331–332. Hold brief, model and effort fixed across callers. Inspect instructions, tools, sources and isolation with an eligible skill. Vary effort, try a missing revision, an unset default and an unsupported choice, and check the explanation when continuation is incompatible. |
| OBJ-002 | Inspect, redirect and use a checked contribution without leaving T3 or copying IDs, messages or the brief. | Lines 78–134, 333–334, 345–350. Wait for a question, reconnect from another conversation by brief and answer it. Compare ordered messages and tool results with Pi. Recover the last qualification, check a citation and compare both answers after correction. Observe delivery, new activity without an extra turn and early generation failure separately. Compare time and steps on unseen work with direct Pi. Ask which decision the evidence informed. |
| OBJ-003 | Keep control and recover the right job under contention or interruption without duplicating uncertain work. | Lines 204–250, 332, 335. Race callers, change defaults while queued, lose a reply, saturate and withdraw, then restart during work. Check identity, selections, other projects' progress, effects and release after cleanup. Withhold a simulated receipt and check the hold. |
| OBJ-004 | See what a follow-up reused and continue correctly when reuse is lost. | Lines 252–283, 336–338, 358. Compare rendered prefixes and appended messages across resume, tool change and compaction. For the same short follow-up on a long TASK with the model loaded, reconcile hit and miss counts and timings with inference observations. Expect fewer fresh tokens on a hit. Evict and restart separately, then check prior evidence, correction and absence of tool replay. |
| OBJ-005 | Keep the service operable and existing evidence usable through change. | Lines 197–200, 250, 340–343. Check that the operator can inspect, recover, reduce capacity and roll back using the guidance. Demonstrate access to earlier evidence and the synthetic exercise and settle existing caller compatibility before replacement. |

In the first trial the caller prepares a provisional plan while the worker checks
synthetic amendments, cites revisions and passages, and flags gaps. The caller
redirects it to current sources and retrieves the revised finding to show the
affected dates. The smaller example at B1 lines 107–134 depends on whether
two passages refer to the same submission and release. Returning only a
conflict count would lose that qualification. A practitioner needs to see it,
check the relevant passage and compare a correction without importing the
whole collection or thread into the caller's context.

## Structural signals

B1 lines 43–76 and 285–303 place direction in T3 Code, assignment and shared
capacity in Dispatch, local sessions in stock Pi and inference and prefix
caching in oMLX. Dispatch uses MCP toward T3 and Pi’s private RPC toward the worker.
Projects supply materials and checks. The following observations use E1
paths and revisions. They explain the boundaries and departures addressed below.

| SourceRef at E1 | Observation and consequence |
| --- | --- |
| [Transport](../../scripts/t3.ts), [listener](../../src/http.ts), [stdio caller](../../scripts/stdio-proof.ts), [interactive caller](../../scripts/interactive.ts) | Project stdio crosses HTTPS to scoped MCP. Both callers assert the exact six-tool list and inspect fixed findings. Even adding a tool can break discovery checks. D-04 needs full returns across this boundary. See Q4. |
| [Startup](../../src/main.ts), [configuration](../../src/config.ts), [worker](../../src/worker.ts), [Pi runner](../../src/pi-runner.ts) | The Node service binds one model to the executor. A separate process runs Pi RPC with a fresh home, fixed effort and no built-in tools. D-02 and D-03 require per-job choices and project materials without ambient context. |
| [Ledger](../../src/ledger.ts), [admission](../../src/admission.ts), [dispatch](../../src/dispatch.ts), [admission tests](../../test/admission.test.ts) | Dispatch calls the ledger, which calls admission. Admission in turn reads and constrains the ledger's jobs table through SQL and triggers. A one-way import list misses this shared state. Durable submission, later reservation and cleanup have different consequences for retries. |
| [Worker](../../src/worker.ts), [activity](../../src/activity.ts), [operations](../../docs/operations.md#inspect-and-reconcile-on-the-mac), [evidence reader](../../scripts/evidence.ts) | Activity imports the worker's model type while the worker calls activity at runtime. SQLite jobs, events and JSON turn data support local rechecking. Separate Pi session files support continuation. Preserving one store alone cannot establish both outcomes. See Q2 and Q4. |
| [Runner](../../src/pi-runner.ts), [ledger](../../src/ledger.ts), [review](../../src/review.ts), [interactive test](../../test/interactive.test.ts) | Both runner and ledger slice final text at 8,192 UTF-16 code units. Changing only one still loses the tail. Recheck removes a tool even while retaining messages. The runner records input and output without separate cache reads. See Q5. |
| [Interactive change](https://github.com/sgttomas/chirality-dispatch/commit/5db8a4d79d3a171ceefd96d44c48089b395f6e61) and [concurrency change](https://github.com/sgttomas/chirality-dispatch/commit/11c1d7c4b82a45abb7e1118b582d21dfd5d761cf) | Both edited dispatch, HTTP, ledger, lookup, startup, register and worker code. This is historical overlap. No merge collision was established. The duplicate answer limit and shared SQL state are concrete places to check for divergent changes. |

### Limits of the evidence

[Qualification](../../docs/qualification.md) observed an isolated role at the
inference HTTP boundary, before templating. [Interactive review](../../docs/phase2.md)
used fixed choices and simulated effects. Some controls ran via the SDK.
[Phase 4](../../docs/phase4.md) supersedes earlier capacity and timing rules.
Its 192 verified warm jobs and 288 requests were short synthetic work on the
recorded model and configuration, excluding T3, cloud and remote network delay.
Three slots describe that operating choice only. Clock jumps leave actual host
sleep and power loss untested. Free-form delegation with Pi on both sides,
long-thread reuse, representative limits and external writes remain unqualified.
These historical observations use the public records and sources. The additional
loopback checks below concern the proof only.

## Packages

One home answers for each boundary. An additional contribution supports the
same item without acquiring it. The domains come from the work the practitioner
entrusts, follows and checks. They do not prescribe separate teams.

| PackageID | Name | ScopeDescription | Boundary |
| --- | --- | --- | --- |
| PKG-01 | Assignment | Carry intent from the project connection into a correctly configured independent worker with its materials. | Includes caller recovery and the Pro entry. Capacity decisions belong to PKG-02. |
| PKG-02 | Job lifetime | Decide what can start, account for shared capacity, interruption and effects. | Includes durable retries. Integrators still identify overlapping writes. |
| PKG-03 | Examination | Preserve and inspect the worker's contribution and validate usefulness in practice. | Includes evidence of corrections. Does not direct the next turn. |
| PKG-04 | Interaction | Direct active work, observe progress and continue the same conversation. | Includes session compatibility. The journal retains earlier answers independently. |
| PKG-05 | Inference | Preserve reuse opportunities, measure each request and establish load evidence. | Supplies observations. PKG-02 applies limits the owner eventually sets. |
| PKG-06 | Operational continuity | Preserve evidence and the proof, examine compatibility and rehearse turnover. | Covers replacement conditions. Grants no permission to replace a service. |

## Deliverables

[Deliverables.csv](Deliverables.csv) groups contributions by package. Read
`CoversScopeItems` back to the ledger for authority and `SupportsObjectives`
in reverse for each objective's mapped deliverables. The latter includes
partial contributions. The objective comparisons below judge the whole.
[ContextBudgetQA.csv](ContextBudgetQA.csv) identifies the risk and the
bounded comparison for each assignment. An L keeps one decision under test
across several parts. Its reader needs the listed contracts and case, not the
whole implementation. If the case cannot be isolated, bring a split back
for review. A phase hint orders checks, never product importance.

## Product Structure

The full form covers process, storage and project boundaries. Rows give
the G2 target in dependency order. `accepted` identifies an agreed design
that still needs building. `exists` identifies a present part or contract.
`external` identifies an upstream part. The same distinction applies to
interface standing. Suggested local roots await confirmation at setup.
E1 currently mixes these responsibilities in `src` and `scripts`.
External stewardship concerns the selected contract and revision only.

| ModuleID | Name | Responsibility | Hides | StewardPackageID | DependsOn | Runtime | Standing | Locations | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MOD-02 | oMLX | Serve inference and cache prefixes. | Token rendering, residency and scheduling | PKG-05 | — | Inference server | external | oMLX | E1 comparison version 0.8.9, subject to Q5. |
| MOD-01 | Stock Pi | Run the local agent and retain its session. | Session representation and turn engine | PKG-01 | MOD-02 | Pi process | external | @earendil-works/pi-coding-agent | Configured provider uses IF-03. Compare at locked Pi 1.12.0. |
| MOD-03 | Brief policy | Resolve allowed assignments against supplied project and support facts. | Selection, omission and material rules | PKG-01 | — | Node | accepted | src/brief | Pure decision. Transport authenticates first. |
| MOD-04 | Capacity policy | Decide whether and which job may run from a snapshot. | Fairness and compatibility policy | PKG-02 | — | Node | accepted | src/capacity | No SQL or wall clock access. |
| MOD-05 | Synthetic exercise | Supply the existing packet, fixed review rules and exact verification. | Fixture-specific tasks and checks | PKG-06 | MOD-04 | Node and Pi extension | exists | src/proof | Only proof calls use these rules. |
| MOD-06 | Job journal | Commit and read scoped jobs, events, turns, claims and effects. | Transactions, indexes, encodings and evolution | PKG-02 | MOD-03, MOD-04, MOD-05 | Node and SQLite | accepted | src/journal | One writer contract even across connections. |
| MOD-07 | Inference observations | Interpret activity, attributable receipts and request measurements. | Provider units and availability | PKG-05 | MOD-02 | Node, worker and Pi extension | accepted | src/inference | Separate observations from admission policy. |
| MOD-08 | Pi adapter | Run, resume and converse with the intended session. | RPC vocabulary, tool declarations and prompt rendering | PKG-01 | MOD-01, MOD-03, MOD-05, MOD-07 | Node reader, worker child and Pi extension | accepted | src/pi | Includes the extension across the Pi boundary. |
| MOD-09 | Worker supervision | Start and drain the worker group and establish cleanup evidence. | Child lifetime, signals and attribution | PKG-02 | MOD-07, MOD-08 | Node supervisor | accepted | src/supervision | Child exit alone is insufficient. |
| MOD-10 | Thread views | Assemble scoped discovery, reads and evidence comparisons. | Paging, provenance and visibility of gaps | PKG-03 | MOD-06, MOD-08 | Node | accepted | src/threads | Read current session availability without prompting. |
| MOD-11 | Job coordination | Drive transitions and deliver commands in order. | Timers, turn and effect sequencing | PKG-02 | MOD-03, MOD-04, MOD-05, MOD-06, MOD-07, MOD-09 | Node | accepted | src/jobs | Takes clocks and worker ports as inputs. |
| MOD-12 | Project service | Authenticate, bind project configuration and serve scoped MCP operations. | Wire schema, registration and service startup | PKG-01 | MOD-02, MOD-03, MOD-04, MOD-05, MOD-06, MOD-07, MOD-09, MOD-10, MOD-11 | Node listener | accepted | src/service | One operation catalogue for discovery and routing. |
| MOD-13 | T3 connection | Bridge project stdio to the remote service and recover requests. | Transport reconnect, keys and assembly | PKG-01 | MOD-12 | Client process | accepted | scripts/connection | No access to local session state. |
| MOD-14 | Local operations | Inspect evidence and reconcile holds on the Pro. | Operator command format and local checks | PKG-06 | MOD-05, MOD-06, MOD-07, MOD-08, MOD-09, MOD-12 | Local CLI | accepted | scripts/operator | No remote release command. |
| MOD-15 | T3 Code | Host the project connection and caller conversations. | Provider and conversation management | PKG-01 | MOD-13 | T3 host | external | T3 Code | Bind to project MCP stdio. Actual host build requires Q6. |

The Pi adapter configures the local worker to
use the inference endpoint. Neither external engine imports Dispatch.
The table treats the configured T3 project as the consumer of the connection.
The SDK, Node and SQLite remain implementation dependencies at the E1
[manifest](../../package.json) and [lock](../../package-lock.json) for comparison.

**Present departures (Q7).** [Admission](../../src/admission.ts) reaches into
the ledger's jobs table while the ledger calls admission. DEL-02-01 extracts
the decision and DEL-02-02 places SQL and triggers under MOD-06 and moves the
proof's priority dependency to MOD-04. [Activity](../../src/activity.ts)
imports a worker type and [pressure](../../src/pressure.ts) knows the
dispatcher. DEL-02-03 owns observation inputs independent of worker types.
[Worker](../../src/worker.ts) imports the dispatcher’s execution type and the
ledger’s outcome type. DEL-02-03 places the execution contract and clean-exit
result with supervision. DEL-02-04 consumes those facts, maps them to job outcomes
and moves ticking and pressure application to coordination.
DEL-01-03 separates [configuration](../../src/config.ts) from the HTTP
identity import at composition. DEL-06-02 gives the evidence command and
direct SQL readers in the benchmark and project exercises journal reads.
DEL-06-04 updates operator instructions using raw tables. Until then retain
their readable projections. Track these departures through the named changes.

## Interface Register

Each row has one definer. An existing boundary cites its current contract.
A new one cites the contribution defining its first usable form. Later
changes must preserve the stated invariant. A versioned form keeps earlier
versions readable. In-step changes follow the named counterpart. Internal
free changes update affected code together. Only IF-34 and IF-35 have
`proposed` standing. They describe the Dispatch side of two existing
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
| IF-05 | MOD-03 | in-process | Validated brief, explicit inputs and effective worker settings | Resolve each omission only from owner defaults. No substitution. Carry rules, materials, limits, checks and integration responsibility. | DEL-01-01 | free | accepted | Keep request identity separate from resolved settings. |
| IF-06 | MOD-04 | in-process | Eligible choice or busy from claims, queue and model facts | Respect bounds, fair progress, opt-out and active jobs. | DEL-02-01 | free | accepted | Recheck in the claiming transaction. |
| IF-07 | MOD-05 | in-process | Proof assignment and verifier | Only correct explicit record sets produce counts. Omit unchecked categories. | E1 src/review.ts | free | exists | Includes register verification. |
| IF-08 | MOD-06 | stored format | Versioned job and evidence records with legacy reader | Retain scoped original request, chosen pair, predecessor, receipts and history through reopen. | DEL-02-02 | versioned | accepted | SQL layout private. Preserve E1 evidence. |
| IF-09 | MOD-06 | in-process | Atomic scoped receipt, reservation, transitions and recovery | Look up scoped key before resolving defaults. Compare original input including queue consent and omissions. No worker for queued jobs. No replay of uncertain work. | DEL-02-02 | free | accepted | One transaction for claim and status. |
| IF-10 | MOD-06 | in-process | Ordered event append and scoped read | Enforce client, project and record kind even for exact IDs. Carry thread, job, turn, sequence, origin and typed events for tools, effects, compaction and inference attempts. Retain original answer, completeness and tool and source references. | DEL-03-01 | free | accepted | Compaction never rewrites this record. |
| IF-11 | MOD-06 | in-process | Operation receipt and reconciliation | Key by job, turn and operation. Commit admission before grant and preserve independent receipts even after cancellation. | DEL-02-05 | free | accepted | Unresolved effects keep the hold. |
| IF-12 | MOD-07 | in-process | Model activity and cleanup observations | Bind observations to the effective model and launch. Missing identity needs independent evidence. | DEL-02-03 | free | accepted | Includes pressure availability. |
| IF-13 | MOD-07 | in-process | Per-attempt measurement | Preserve presence and units. Fresh equals total less cached. Time request to first generated token, excluding queue. | DEL-05-02 | free | accepted | Never infer availability from a default zero. |
| IF-29 | MOD-07 | stored format | Per-launch inference receipt stream between extension and supervisor | Pair start records with distinct request IDs. Missing, partial or duplicate evidence cannot authorize release. | DEL-02-03 | free | accepted | Adopt the E1 requests format behind a shared writer and reader. |
| IF-35 | MOD-07 | command line | macOS pressure probe via `sysctl -n kern.memorystatus_vm_pressure_level` | Bound the command wait. Distinguish a supported pressure reading from failure, malformed output and stale data. Unavailable evidence cannot justify increased admission or release. | DEL-02-03 | in step | proposed | Follow the host command contract. Supply availability through IF-12. |
| IF-34 | MOD-08 | stored format | Private Pi startup files `models.json` and `settings.json` | Bind the local provider, endpoint, model, effort mapping and limits to the authorized launch. Keep the credential by reference. Check effective agent retry, provider retry and compaction settings independently, including overrides. | DEL-01-02 | in step | proposed | Follow the selected stock Pi settings and model schemas. Check again on resume. |
| IF-14 | MOD-08 | process | Launch request, control and worker events over IPC | Carry frozen brief, thread, job, turn, session intent, operation identity and sequenced events including compaction and per-attempt observations. Preserve exact answer and stop reason. | DEL-01-02 | free | accepted | Isolate worker from unrelated context. |
| IF-15 | MOD-08 | process | Question and direction exchange | Bind delivery evidence to the exact turn and instruction. Reject stale input. | DEL-04-01 | in step | accepted | Uses Pi RPC and hooks. |
| IF-16 | MOD-08 | in-process | Resume compatibility and ordered prompt | Verify predecessor and session facts. Expose incompatibility and compaction. Required changes supersede reuse. | DEL-04-02 | free | accepted | No tool replay for prefill. |
| IF-30 | MOD-08 | process | Operation request, grant or refusal and result between Pi extension and worker | Identify job, turn and tool call including nested calls. Await the durable grant before mutation. An absent outcome remains unknown. | DEL-02-05 | in step | accepted | Relay over IF-14. Keep E1’s proof exchange isolated. |
| IF-31 | MOD-08 | process | Proof question and marker reply | Publish one complete reply to the intended temporary worker home. | E1 src/lookup.ts | in step | exists | Producer in E1 src/pi-runner.ts. |
| IF-33 | MOD-08 | in-process | Non-prompting inspection by scoped session binding | Check current session identity, workspace and accessibility using IF-02. Distinguish a known expiry from an inconclusive lookup. Recheck compatibility on launch. | DEL-01-02 | in step | accepted | Pi 1.12.0 SessionManager.findById is best effort. No session path from the caller. |
| IF-17 | MOD-09 | in-process | Supervised execution and abort | Forward typed IF-14 events intact. Preserve attribution through exit, signal, cleanup and hold. | DEL-02-03 | free | accepted | No dependency on client connection. |
| IF-18 | MOD-10 | in-process | Status and answer, then search, page, delta and evidence views | Show only TASK records authorized by IF-10. Bind positions to thread and sequence. Identify gaps. No prompt mutation or launch. | DEL-01-03 | free | accepted | Earlier answers remain distinct. |
| IF-19 | MOD-11 | in-process | Start, wait, direct, stop and continue | Use the authenticated scope, order against expected turn, preserve typed events through IF-10, separate deadlines and suppress late success. | DEL-02-04 | free | accepted | Add commands with their first working cases. |
| IF-20 | MOD-12 | network | Project MCP operations over HTTPS | Derive scope from connection. Carry submission identity, queue consent, explicit choices, expected turn, instruction identity and read position as applicable. Return prompt receipt, full answer by default and explicit errors. | DEL-01-03 | versioned | accepted | Keep proof discovery separate. |
| IF-21 | MOD-12 | network | Existing six proof tools | Preserve scoped fixed inputs and counts on the proof route. | E1 src/http.ts | frozen | exists | Q4 before replacement. |
| IF-22 | MOD-12 | stored format | Service and trusted project configuration | Keep credentials local. Distinguish owner defaults, permissions, supported settings, workspace and tools. | DEL-01-03 | versioned | accepted | Read E1 configuration. Q1 controls open. |
| IF-23 | MOD-12 | command line | Local service start and stop | Recover durable work and holds before claiming. Drain on stop. | DEL-01-03 | in step | accepted | Check against installer. |
| IF-24 | MOD-13 | process | Project stdio MCP bridge | Distinguish new submission and recovery for either caller. Keep credentials out of messages. Reassemble long returns without repeating work. | DEL-01-04 | in step | accepted | Follow MCP and IF-20. |
| IF-25 | MOD-13 | stored format | Pending request and read positions | Persist a distinct attempt before sending. Recover by explicit intent under the same connection, never by brief or transport ID alone. Recover the same key after disconnect. | DEL-01-04 | versioned | accepted | Distinct new requests can have identical briefs. |
| IF-26 | MOD-13 | command line | Project registration | Use existing client identity and private credential reference. | E1 scripts/t3.ts | in step | exists | Check old invocation. |
| IF-27 | MOD-14 | command line | Inspect and reconcile | Local evidence only. Require positive release evidence and preserve unknown job status. | DEL-06-02 | versioned | accepted | Check historical evidence and simulated receipts. |
| IF-28 | MOD-15 | process | Project MCP client and conversation access | Use the configured project connection across conversations. | MCP stdio transport specification 2025-11-25 | in step | exists | Project behaviour needs native confirmation under Q6. |

## Allocation

Marks describe writes, including contract definitions. Existing code
incorporated into a target part counts as a change. The proof route
keeps its fixed exercise while sharing admission, supervision and storage.
A later capability changes the single catalogue with its first actual
implementation. No extension mechanism or parallel replacement service
is presumed.

The proposed contracts fit existing landings. DEL-01-02 defines IF-34
in MOD-08, stewarded by PKG-01. DEL-02-03 belongs to PKG-02. It defines
IF-35 in MOD-07, stewarded by PKG-05, and uses its existing MOD-08 and
MOD-09 changes to check launch facts against cleanup evidence.
DEL-02-04 applies pressure observations in MOD-11 under PKG-02. No change to Pi or macOS is planned.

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

## Examination and Integrated Path

Each row names what its contribution needs **before its stated comparison**.
Use the preceding results in the [writer orders](#contended-modules) as
the working revision to extend. Each supplier ID resolves to its artifacts
in Deliverables.csv. Within a phase use the same fixed earlier inputs and isolated
cases. In particular, freeze the practitioner trial before changing observation
code and rerun affected comparisons after integration.
The contributor supplies new synthetic variations with the change. These
describe proposed observations under the existing acceptance boundary.

| Input | Source and condition at use |
| --- | --- |
| P | [Pi fixture](../../test/pi.test.ts) and [interactive fixture](../../test/interactive.test.ts), locked stock Pi, isolated temporary session and synthetic response stream. Extend locally for the case under test. No claim about live inference. |
| A | [Admission](../../test/admission.test.ts), [turns](../../test/turns.test.ts), [restart](../../test/restart.test.ts) and [withdrawal](../../test/withdrawal.test.ts). Use disposable stores, separate clients, controllable clocks, simulated operations and injected cleanup facts. |
| C | [MCP tests](../../test/mcp.test.ts), [client](../../scripts/client.ts), [stdio proof](../../scripts/stdio-proof.ts), [interactive](../../scripts/interactive.ts) and [proof caller](../../scripts/prove.ts). Use SDK clients on isolated endpoints with distinct and shared synthetic scopes. |
| M | B1 lines 78–134. Each component author creates a synthetic revision pair with a known gap, conditional finding and correction. DEL-01-05 also requires a caller-supplied versioned method eligible for TASK. Exercise with a synthetic eligible method and a rejected one. Real trial material belongs to the project under Q6. |
| U | P plus synthetic raw usage frames, timestamps and expected totals made by DEL-05-02. Include missing cache count, measured zero and a hit. Actual rendered tokens and correlated inference observations must come from the operator under Q5 before live claims. |
| H | Owner and operator supply a separate configured T3 project, authorized disposable service and workspace on the Pro, supported and permitted pair, stock Pi and oMLX with identified versions. Check project visibility and a read-only synthetic brief before the first native run. Availability unverified (Q6). |
| V | Practitioner and project supply an unseen synthetic case, direct Pi baseline, eligible skill and permitted Pi and cloud caller setups before the validation session (Q8). Keep brief and local choices fixed across callers. |
| R | Operator supplies representative threads, long responses, co-resident Pi caller, concurrent jobs and isolated eviction, restart and sleep opportunities before the operating trial (Q3, Q5, Q8). The plan grants no live or shared-system access. |

**What the fixtures reveal.** E1's loopback runner and the journal tested
separately each retained 8,192 of 8,196 synthetic characters. Both boundaries
must preserve the tail. In three loopback requests with 200 prompt tokens,
the runner reported input 200 for both missing and zero cached tokens and
50 for 150 cached tokens. It exposed no separate read count. The pinned
Pi completions adapter subtracts reads and writes and defaults missing
fields to zero. Its payload hook precedes the retry loop. Compare raw stream
fields with actual attempts under Q5. A header, the first stream event or
a normalized zero alone cannot establish first-token time or cache reuse.

### Launch and release checks

**Evidence boundary.** The [proof runner](../../src/pi-runner.ts) writes a
fixed provider profile and disables agent retry and compaction. In the
pinned Pi 1.12.0 completions adapter the payload hook precedes the provider
retry loop. The [extension](../../src/lookup.ts) records starts and
response IDs. [Paired records](../../src/activity.ts) can therefore omit
an attempt that lost its reply before headers. In two synthetic audit
runs with `retry.provider.maxRetries` changed to 1, three attempts produced
two recorded IDs. [Supervision](../../src/worker.ts) reported clean while
the first attempt was still active. The unmodified proof settings held the
reservation in the control case. This finding concerns the changed setting.

**Proposed checks at first use.**

- At hint 2, use P to compare IF-34 with the effective Pi configuration
  and actual worker requests. Vary project overrides, agent and provider
  retries separately, and compaction. Reject a mismatched selection before
  prompting. A written agent retry flag cannot establish provider behaviour.
- At hint 3, use P and A with an independent loopback count of attempts.
  Lose the first reply before headers while that attempt remains active.
  With one provider retry enabled, complete the retry and another request.
  Keep a genuine peer active as well. Test the balanced two-ID record
  against all three attempts. Repeat with provider retries disabled and
  check that a missing reply still requires independent evidence.
- Before IF-17 can report scoped cleanup, establish that IF-29 covers
  every attempt, or demonstrate that effective provider retries are disabled
  and account for each original request. In either case verify worker
  exit and completion or termination of the attributed requests. An
  unknown ID does not establish that a request belongs to a peer. If
  attribution is uncertain, require independent evidence that work has
  stopped, such as confirmed server-wide idle after exit. Otherwise hold capacity
  for local reconciliation, even alongside genuine peer activity. Also
  test release with a proven independent peer and complete attribution.
  At hint 4, DEL-02-04 must preserve the hold across restart. These
  checks strengthen the use of IF-12, IF-29 and IF-17 at first release.
  Later measurements under IF-13 cannot substitute for them.
- At hint 3, compare IF-35 against the invocation in
  [pressure.ts](../../src/pressure.ts). Inject normal, warning and critical
  readings, timeout, nonzero exit, malformed output and stale observations.
  Check availability and bounded return. At hint 4, exercise the resulting
  admission decisions with A. Missing evidence must not look normal, delay
  deadlines or displace active work. Confirm command support on the actual
  macOS version before relying on native pressure data under H. The
  [proof ceiling tests](../../test/admission.test.ts) exercise supplied
  values without testing the command itself.

### First observable result

After hint 6, WORKING_ITEMS checks the DEL-01-04
connection against the DEL-01-03 service, the DEL-02-04 lifecycle with DEL-02-02
receipt and DEL-02-03 supervision, the DEL-01-02 isolated worker and the DEL-03-01
complete answer. WORKING_ITEMS and the practitioner
use H and the two invented passages in B1 lines 111–130. From a Pi-backed T3
conversation, submit a plain comparison without edits, see a durable receipt,
disconnect and retrieve the complete qualified answer through the project
connection. Check both quotations, the same-submission assumption and the
effective pair. The caller should be able to explain why the dates might
conflict without copying a key or opening a terminal. This uses the connection,
scoped service, durable claim, supervised Pi launch, local inference and
recorded return. The SDK comparison with P and C can run before H is available.
Only the native run shows whether the contribution reaches the practitioner.
Use explicit choices and one eligible read-only assignment for this observation.
If H is unavailable, show the loopback result as such and defer the native claim.
A second-conversation search by brief needs DEL-03-02. Steering and correction
need the later interaction work. Waiting for those first would delay feedback
on whether the return itself is usable.

**Submission identity.** The connection creates and persists a distinct
attempt before forwarding each new assignment or follow-up. On uncertain
delivery the caller recovers that pending attempt, including after shim
restart. Offer pending attempts within the connection with their brief,
time and status. A caller can choose a specific attempt for recovery or
express new intent. If ambiguous, show the alternatives without submitting.
Keep the key internal. Neither identical words nor a new JSON-RPC ID
decides this choice. Check unchanged retries before resolving new defaults.
For new work, verify that the stored choices are still permitted and
supported at launch. Explain any refusal without substituting a different pair.

**Boundary choices.** Keep mutable configuration outside the decision rules.
One scoped journal lookup supplies the authorized record for every read.
The first service version uses IF-18 for status and final answer. Subsequent
search and comparison extend it. Existing proof calls cannot fetch TASK
answers, and TASK calls cannot expose proof records, even under the same
project identity. The worker supplies events once. The journal owns order
and completeness, and the reader selects a view without reconstructing
history from Pi's current prompt. A session-only history would lose access
after expiry or compaction. An answer-only history would lose the grounds
for a correction.

**Coupling decision.** G2 specifies no coupled core. The launch can be compared
against a recorded brief and a synthetic stream, the journal against the
same ordered events, and the caller against a dropped response. A shared
identity does not require simultaneous construction. The operation admission
and receipt check is intentionally one bounded case in DEL-02-05. Dividing
its two sides before the admission point can be observed would lose the
decisive interruption comparison.

### Correction with both callers

**Proposed completion of B1 lines 94–105.** At hint 12, DEL-03-04 can
compare usability, evidence and correction with direct Pi. It cannot yet
show reuse in T3. At hint 14 the operator with WORKING_ITEMS carries the
following comparison in DEL-05-04, separately from the load run.

1. Use H, U and V with the practitioner, the case and correction from
   DEL-03-04 and request detail from DEL-05-03. Run first with a Pi-backed
   T3 caller and repeat with a cloud-backed caller. Keep the synthetic
   sources, brief, eligible method, amendment, local model and effort fixed.
   Give each run its own TASK and continue that worker for its correction.
   This repeat uses the earlier case for measurement. Only the initial
   practitioner comparison tests unfamiliar work.
2. Reconnect by brief from a second conversation in the same project,
   inspect the citation and tool result, request reconsideration and
   compare both answers. From the original conversation
   retrieve the revised finding and identify affected dates without loading
   the whole collection or thread.
3. For each caller, match the original and correction turns in T3 to the
   worker’s inference observations request by request, including multiple
   attempts. Compare total, cached, fresh and output tokens. Count each
   input once, with fresh equal to total less cached. Compare elapsed time
   from each worker request to its first generated token separately from
   queue time. Record compaction and changes affecting prefix reuse.
   If a reading is missing or cannot be matched to a request, mark it
   and dependent calculations unavailable. Never infer zero or a cache
   hit. Report the comparison as incomplete where evidence is missing.

### Deliverable examinations

| DeliverableID | Hint | Repeat cheaply? | Inputs and decisive observation |
| --- | --- | --- | --- |
| DEL-01-01 | 1 | Yes, fixture | B1 D-01–03 and synthetic permission and support tables made here. Vary each omission, reject disallowed pairs and keep method, limits and integrator intact. |
| DEL-02-01 | 1 | Yes, fixture | B1 D-07 and E1 admission tests. Feed synthetic snapshots and show bounds, opt-out, no displacement, disjoint progress and continued service for another eligible project. |
| DEL-06-01 | 1 | Yes, fixture | E1 scripts and tests in C and A. Build disposable old-format rows and a session, record the exact six tools, scoped controls, expected counts, missing categories and result after restart. |
| DEL-01-02 | 2 | Yes, fixture | DEL-01-01 resolved brief and P. Exercise example IPC events for effects, attempts and compaction. Check fresh session, allowed read tool and role, absence of parent and ambient data, startup mismatch refusal before prompt, length stop versus a completed Unicode tail beyond 8192. Locate an isolated saved session by ID and workspace with no prompt. Repeat with wrong workspace and missing files. Apply the proposed IF-34 launch check above. |
| DEL-02-02 | 2 | Yes, fixture | DEL-01-01 selection, DEL-02-01 decision and DEL-06-01 old rows. Race two connections in A. Change both defaults while queued and after a lost reply. Confirm same job and pair, conflict on changed content, no key on busy and one reservation on promotion. Move priority vocabulary out of SQL ownership. |
| DEL-02-03 | 3 | Yes, fixture | DEL-01-02 launch and A. The proposed first-use checks also require P, effective IF-34 settings and IF-35 command fixtures. Pass a sample selected pair through IPC. Pass sample compaction, operation and attempt events intact. Test valid, missing, duplicate and unbalanced receipts, a live peer and late exit. Verify abort and conservative cleanup evidence, including when no request can be attributed. Apply the proposed headerless retry and pressure checks before relying on scoped release or pressure readings. |
| DEL-03-01 | 3 | Yes, fixture | DEL-02-02 store and DEL-01-02 event examples. Write sample operation, compaction and attempt events, long split Unicode and an interrupted stream, reopen and compare order, final wording and completeness. Keep proof counts distinct from worker claims. |
| DEL-02-04 | 4 | Yes, fixture | DEL-02-02 reopened queue, DEL-02-03 exit facts and DEL-03-01 recorded result. Use A. Round-trip the typed worker events through the journal. Exercise immediate and delayed launch, lost client, incompatible peer, clock jumps, withdrawal and restart. Require original choices, failure reasons, no late success or automatic replay and safe release only. Apply the proposed hold and admission checks with DEL-02-03 pressure and attribution facts. |
| DEL-01-03 | 5 | Yes, fixture | DEL-02-04 lifecycle with DEL-03-01 stored answer and DEL-06-01 baseline. Use C. Reject foreign access and both directions of same-scope proof and TASK crossover. Recover exact text, exercise queue refusal, require durable receipt and keep proof discovery unchanged. Exercise future operation shapes with examples but advertise only implemented operations. |
| DEL-01-04 | 6 | Yes, fixture | DEL-01-03 scoped endpoint and C. Submit identical briefs concurrently as new work. Restart the shim after losing one acknowledgement, change defaults, recover only the intended job and tail and conflict on changed queue consent. No human key entry. |
| DEL-02-05 | 7 | Yes, fixture | DEL-02-04 lifecycle, P tool hooks and A. Run two synthetic mutations in one job through the Pi extension, separate from E1’s single marker. Cancel before and after a grant and lose the second receipt. Require independent applied and unknown outcomes, a hold, no late success and no replay. |
| DEL-03-02 | 7 | Yes, fixture | DEL-01-04 reconnect, DEL-03-01 events and DEL-01-02 session inspection. Use C with two conversations, a denied scope, missing history and long tool output. Exclude proof rows even in the same scope. Expire only the disposable Pi session and reopen the intact answer without a turn. Compare every page and delta with the source after restart. No gaps, duplicates, appended prompts or extra turns. |
| DEL-04-01 | 8 | Yes, fixture | DEL-02-05 supervised IPC and DEL-03-02 transcript. Race answers and stop at a question boundary in C and P. Check observed delivery separately from enqueue, expiry, stale and conflicting input, with no new turn. |
| DEL-04-02 | 9 | Yes, fixture | DEL-04-01 ordered turn and DEL-03-02 history. Restart Pi and the service separately in P. Recheck availability at launch. Try incompatible selections, missing session, competing parents, a stale predecessor and retry after default change. Keep both answers, one successor per winning transition and explicit choice of fresh start. |
| DEL-01-05 | 10 | Yes, fixture | DEL-01-02 isolated launch, DEL-04-01 answered question and DEL-02-05 operation protocol. Supply two local revisions and an eligible method from M. Omit one revision and a tool in turn. Inspect the request, independent progress and explicit request for help. |
| DEL-03-03 | 10 | Yes, fixture | DEL-03-02 ordered reads and DEL-04-02 follow-up. Trace a wrong citation in M to revision, turn and tool result. Retrieve both answers, changed files, independent checks and remaining gaps without treating success as acceptance. |
| DEL-06-02 | 10 | Yes, fixture | DEL-06-01 retained rows, DEL-01-02 inspection, DEL-01-03 configuration and DEL-02-05 effect journal. Reproduce earlier counts, denied release and confirmed local release against synthetic records. Confirm missing Pi files affect continuation separately. Keep uncertain job status. |
| DEL-04-03 | 11 | Yes, fixture | DEL-04-02 events and DEL-02-03 observations. Use C to disconnect while waiting, reconnect at question or completion, and compare queue, execution, expiry, cleanup, missing resource data and inactivity. No human polling or worker turn. |
| DEL-05-01 | 11 | Yes, fixture | DEL-01-05 materials and DEL-04-02 continuation with P. Compare ordered messages, system and tool definitions on process resume. Change a tool deliberately, force compaction, clear simulated cache and verify saved evidence and pending instructions without replay. |
| DEL-03-04 | 12 | No, Q8 | DEL-01-05 materials, DEL-03-03 comparison, DEL-04-03 wait and H. Use V. Check a versioned eligible method and missing revision with each caller. Observe a new assignment, answer and redirect across conversations, compare effort in time and steps, check the affected dates and ask what justified the decision. Preserve the case and correction for the proposed later comparison. No T3 usage result is due here. |
| DEL-05-02 | 12 | Yes, fixture | DEL-05-01 request forms and DEL-02-03 activity evidence. Use U with two requests per turn, retries with and without headers, zero, missing and inconsistent counts. Confirm fresh equals total less cached, independent of writes, and exclude queue time and header arrival from first-token timing. Repeat the earlier release check independently of usage availability. |
| DEL-05-03 | 13 | Yes, fixture | DEL-05-02 correlated events and DEL-04-03 reads. Compare U request by request through C, including missing fields and compaction. Verify selective retrieval and unchanged small status. |
| DEL-05-04 | 14 | No, Q8 | DEL-05-03 T3 usage, DEL-05-01 continuation, DEL-02-05 effects and H plus U. For the proposed two-caller comparison add V and the DEL-03-04 correction case. Use R for the separate operating comparison. Compare representative threads alone and sharing local inference, long replies, simultaneous work and wake deadlines. Reconcile timing and counts, inspect rendered tokens, verify no tool replay and measure load before proposing limits. |
| DEL-06-03 | 14 | Yes, fixture | DEL-06-01 baseline, DEL-06-02 reader, DEL-05-03 complete surface and C. Repeat discovery, submission, controls, readback and denied scope against both surfaces. Compare formats and report unresolved installed consumers under Q4. |
| DEL-06-04 | 15 | Yes, fixture | DEL-06-03 compatibility matrix, DEL-06-02 commands and A in disposable state. Walk smaller limits, restore paired copies, preserve intervening work and show why unresolved claims block unsafe rollback. |

### Objective comparisons

| Objective | Carrier | What establishes the outcome |
| --- | --- | --- |
| OBJ-001 | WORKING_ITEMS with DEL-03-04 | First run plus V. Hold brief, model and effort fixed across callers, compare actual worker requests and missing material behaviour. Repeat refusal and changed-default cases from DEL-01-01 and DEL-02-02. |
| OBJ-002 | DEL-03-04 | In V reconnect without a job ID, wait, answer and steer, compare final text and the cited tool results against the session and obtain a correction. Compare time and steps with direct Pi and identify the decision informed. |
| OBJ-003 | WORKING_ITEMS with DEL-02-04, DEL-02-05 and DEL-04-01 | Race clients in A and C, lose acknowledgements, change defaults, saturate, withdraw and restart. Compare persisted identities, progress, claims, effects and absence of replay. Repeat across sleep with R. |
| OBJ-004 | DEL-05-04 | Compare actual rendered prefixes through resume, required changes and compaction. With the model loaded compare the same follow-up on hit and miss, then separately evict and restart. Reconcile T3 with inference data including fewer fresh tokens on a hit, unavailable readings and no repeated actions. |
| OBJ-005 | Operator with DEL-06-03 and DEL-06-04 | Compare old evidence, counts and caller contracts through the proposed transition. Rehearse reduction and rollback without losing decisions or releasing unknown work. Report installation-specific gaps before replacement. |

**Proposed additions to the objective checks.** For OBJ-003, WORKING_ITEMS
checks DEL-02-03 attribution and pressure evidence through DEL-02-04
before relying on release and admission. For OBJ-001 and OBJ-002 retain
the DEL-03-04 practitioner checks. The operator with WORKING_ITEMS then
compares the same selection and correction across both callers with
DEL-05-04 for OBJ-004. The controlled hit and miss comparison remains
separate. A caller change alone cannot establish a cache effect.

### Repeating affected comparisons

WORKING_ITEMS carries comparisons across package boundaries. Every later
writer in an order repeats the preceding cases for that part and the
following affected uses, including indirect consumers. Before a consumer
exists, use the recorded example and repeat against it when first connected.

- Under the proposed corrections, repeat the first-use checks on changes to
  Pi settings or versions, request hooks, receipts, supervision or pressure
  sampling. Repeat the two-caller correction after a change to continuation,
  caller retrieval or usage reporting before relying on that comparison.
- On selection, scheduling, journal or deadline changes, rerun changed
  defaults through both immediate and delayed starts, two-client contention,
  restart and the held receipt. Replay the E1 caller cases and old evidence
  reader, including any new default with old configuration.
- On Pi, tools, inference or supervisor changes, repeat P and the interrupted
  operation case, compare the long answer at IPC, storage and retrieval,
  and recheck prefix order and U. A necessary tool change should alter the
  declaration while leaving previous messages and checks intact.
- On events, reads, controls or transport changes, repeat C with a dropped
  response, foreign scope, two readers and concurrent directions. Contrast
  incomplete generation with interrupted delivery. Keep proof counts and
  versioned thread responses separate.
- Changes to fixtures or expected output require the old case against both
  versions. Repeat the first demonstration and affected objective comparisons
  after a changed dependency, upstream build or trial input before relying
  on earlier observations. The operator repeats the deployment-specific
  comparisons. Keep unresolved evidence visible if a costly run must wait.

## Open issues

| ID | Decision or missing evidence | G2 treatment and proposed additions |
| --- | --- | --- |
| Q1 | Exact owner controls, SOW-093 | Owner settles the presentation before finalizing project settings. DEL-01-01 and DEL-01-03 can use explicit test values without committing to presentation controls. No change to the accepted selection rule. |
| Q2 | Retention, SOW-094 | Owner and operator agree separate find, read and resume horizons before turnover reliance. DEL-03-02 and DEL-04-02 use present, missing and expired fixtures without picking a duration. |
| Q3 | Representative operating limits, SOW-095 | Owner decides after the operator proposes limits from DEL-05-04. No service target follows from Phase 4. |
| Q4 | Compatibility, SOW-076 and SOW-078 | Keep the old discovery surface separate from the versioned TASK route on one service. Adding tools in place breaks exact discovery checks. Operator inventories installed callers and records with DEL-06-03 before replacement. |
| Q5 | Upstream measurements, SOW-062, SOW-066 and SOW-068 | Operator and implementation lead verify attempt identity even on retries without headers, raw stream coverage and field presence, first generated token and rendered tokens before the live comparison. If absent, report missing evidence and revisit observation support before claiming reuse. The proposed clarification requires DEL-02-03 to establish safe release at hint 3 even if later measurement work remains open. Missing evidence at hint 14 limits the two-caller comparison. |
| Q6 | Native trial inputs | Owner and operator identify the participating T3 build, configured project, permitted pair, versions and isolated service before H. The existing synthetic installation is insufficient. Verify how the caller recovers a particular attempt across reconnects and check context limits and full retrieval. The proposal adds operator confirmation of IF-35 on the selected macOS version before native reliance. |
| Q7 | Present dependency departures | WORKING_ITEMS checks each named repair under Product Structure against imports, SQL readers and original cases. Carry the departures until those changes are verified. |
| Q8 | Cost of native and human comparisons | G2 retains the first native trial, DEL-03-04 and DEL-05-04 separately. WORKING_ITEMS coordinates availability with the practitioner and operator before each run. Timing and resources remain open. Fixtures cannot establish usability, live attribution or representative limits. The proposal calls for V again with H and U at hint 14 after T3 usage exists. Preserve the earlier trial and the separate R exercise. |
| Q9 | Ordinary tool effects | DEL-02-05 must demonstrate an observable admission point and receipts for each supported kind of change before relying on it. Where Pi or a tool cannot establish an outcome, preserve uncertainty and refer it to the operator. The simulated marker cannot qualify real writes. |

## Coverage & Telemetry

Group 3 candidate revision 2, 2027-01-01, based on G2. PR #3 identifies
the candidate commit. Counts describe the division of work.

| Measure | Value |
| --- | --- |
| ScopeItemCount | 97 (83 IN, 11 OUT, 3 TBD) |
| PackageCount, DeliverableCount, ObjectiveCount | 6, 25, 5 |
| UnassignedScopeItems, ScopeItemsWithoutDeliverableMapping, UnmappedObjectives | 0, 0, 0 |
| ContextEnvelopeCounts | S 0, M 11, L 14, XL 0 |
| ModuleCount, InterfaceCount | 15, 35 (33 in G2 plus 2 proposed) |
| ModulesWithoutSteward, InterfacesWithoutOneDefiner | None, none |
| ContendedModules | 9, see [writer counts and treatments](#contended-modules) |
| ContendedModulesWithoutTreatment | None |
| OpenIssuesByType | 3 owner choices Q1–Q3, 4 evidence gaps Q4–Q6 and Q9, 1 structural issue Q7, 1 trial scheduling condition Q8 |

## Companion inventory

| File | Package role | Authority within this candidate |
| --- | --- | --- |
| Decomposition.md | Working surface | Basis, vocabulary, objectives, packages, structure, examinations, exceptions and decisions |
| [ScopeLedger.csv](ScopeLedger.csv) | Authoritative companion register | SSOW, sources, classifications, homes and mappings |
| [Deliverables.csv](Deliverables.csv) | Authoritative companion register | Contribution descriptions, owners, artifacts, scope, objectives, sizes and order hints |
| [ContextBudgetQA.csv](ContextBudgetQA.csv) | Authoritative companion register | Size comparisons, risks and actions |

There are no derived publications. B1 governs product intent. G1 and G2
identify the accepted inputs to the pending Group 3 decision.

## Setup handoff

Record the focused recheck and the owner’s disposition of both corrections
against the exact head in PR #3. Until then, IF-34, IF-35 and the added
comparisons remain proposals. Apply only the owner-approved disposition.
If accepted, carry the two contracts as accepted designs and preserve their
first-use checks, including the release condition at hint 3. Preserve V for
the later correction as a separate use from the practitioner comparison.
Keep the DEL-03-04 case and DEL-05-03 usage dependencies in DEL-05-04.

After independent review and owner acceptance, compare all four files with
the audited commit before integration and with the actual merge afterward.
A concurrent change to the decomposition requires a new candidate and
repetition of affected checks, audit and decisions. Withhold handoff on
any difference. Give [project-setup](https://github.com/sgttomas/chirality-library/blob/f07ba047d05c061531b3fb4cf20a43d592a39fdc/skills/project-setup/resources/current-project.md)
PR #3, the audited and merge commits, the owner's words and covered
portions, the selected activation scope and the conditions below.

- Use the registered names and numeric IDs throughout. For example,
  `DEL-02-02` belongs under `execution/PKG-02/DEL-02-02/`. Its scope
  in `ScopeOfWork.md` uses that `deliverable_id` and the package, scope
  and objective references from its register row. In `deliverable.yaml`,
  use the same `id` and the name **Durable claim**. Preserve anticipated
  artifacts, responsibility and verification inputs. OUT and TBD have homes only.
- Carry Product Structure, Interface Register and Allocation together
  into `execution/PRODUCT_STRUCTURE.md` at setup. Keep the target distinct
  from observed code. Confirm coarse roots and defining artifacts when
  they exist. Carry Q7 departures and review interface changes against
  their stated invariants.
- Use each [examination](#examination-and-integrated-path) with its
  named inputs and the [objective comparisons](#objective-comparisons).
  Preserve the first planned demonstration, its carriers and the
  [comparisons to repeat](#repeating-affected-comparisons). A fixture
  can support a component comparison while the native use still awaits H.
  V needs a practitioner and unseen work. R needs operator-controlled
  conditions. Keep Q1–Q9 visible at the use each affects.
- After local scopes exist, use `dependency-extract` for each consumer's
  `deliverable.yaml`. Retain the source, required condition and point
  of use separately. Keep reciprocal uses, unknown sources and technical
  holds explicit. For example,
  DEL-03-01 needs the reopened store from DEL-02-02 and the event examples
  from DEL-01-02 before its round-trip check. DEL-02-04 subsequently needs
  that recorded result for restart and interruption checks.
- Carry each adjacent [writer pair](#contended-modules) into the later
  consumer's needs, preserving distinct uses when a pair recurs. Include
  the registration examples. Check the conditional harness sequence
  separately if it changes. Compare the expected IDs and pairs with those
  the setup checker actually reads. A phase hint or module dependency alone
  establishes no consumer need. Derive reverse views from the declarations.
