---
name: dispatch-decomposition
description: Proposed scope and objectives for directing local Pi workers from T3 Code.
metadata:
  kind: proposal
  surface: decomposition
---
# Dispatch · First decomposition checkpoint

**Group 1 proposal for owner decision.** Can a practitioner delegate a comparison,
inspect a surprising citation, redirect the same worker and see which dates in a
plan would change, all from T3? The practitioner decides whether to change the plan.
The proposed scope follows that use through interruption, repair and turnover.

Confirm or correct the basis, structured scope, vocabulary, objectives and signals
below for use in preparing Group 2. In particular, see **Q1** on how the owner
conveys a choice. The retention and load decisions can remain open. No division
of work, implementation or release is up for acceptance here.

## Basis and decision log

- **B1 · Accepted product intent.** The sole normative source is
  [docs/PRD.md at merge 12852c6](https://github.com/sgttomas/chirality-dispatch/blob/12852c6fdd83a35298ee307fb2c5eb0dcf76c5f6/docs/PRD.md).
  In [PR #1, checkpoint B](https://github.com/sgttomas/chirality-dispatch/pull/1),
  the owner said “This PRD is accepted.  Proceed accordingly.” This covers the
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
  This initial proposal has no predecessor or Group 1 decision. Record the
  owner's decision and exact examined commit in the PR before building on it.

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
Each row proposes one classification against B1. `IN` covers a commitment,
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

**Interpretation for confirmation.** The caller omits effort and the project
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

The ledger's `ObjectiveIDs` column links every IN row to these proposed outcomes.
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
paths and revisions. They identify decisions a later proposal must address.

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
This comparison uses public records and source inspection only.

## Open issues

| ID | Question and affected scope | Who can settle it and when |
| --- | --- | --- |
| Q1 | How should the owner express model and effort choices? SOW-006, SOW-010, SOW-093. | At direction confirmation the owner can confirm or correct the proposed use of per-assignment choices with explicit owner-set defaults for omissions. Recommend this so effort can vary between a scan and a comparison. The exact controls remain open. D-02 already rules out substitution. |
| Q2 | How far back can callers find, read and resume work? SOW-032–SOW-033, SOW-094. | Owner and operator agree before relying on retention or turnover. A readable answer may outlive the ability to continue. |
| Q3 | What concurrent load is useful? SOW-039, SOW-081, SOW-095. | Operator measures representative threads alone and sharing inference with a Pi caller, including long responses and simultaneous jobs. Propose limits to the owner before setting targets. Capacity must still be bounded. |
| Q4 | Which caller and stored evidence formats must a replacement handle, and how? SOW-076, SOW-078. | Implementation lead and operator compare callers and readers with the proposed contracts. Resolve compatibility before replacement and refer any change in commitment to the owner. No migration strategy is assumed. |
| Q5 | Which upstream versions expose rendered prefixes, per-request cached input and first-token timing? SOW-062, SOW-066, SOW-068. | Implementation lead checks Pi and oMLX observations against the chosen versions before relying on them. Missing readings remain unavailable. Current input and output counts cannot establish reuse. |

## Coverage and companion inventory

This first proposal has **97 scope items** (83 IN, 11 OUT, 3 TBD) and
**five objectives**. All 13 D requirements have IN rows. The three PRD
questions (Q1–Q3) and two compatibility and measurement questions (Q4–Q5) remain open.
Package and deliverable fields are deliberately empty for every row.
All five objectives await deliverable mapping in Group 2. Cross-register
and structure checks need that later work.

| File | Package role | Authoritative content for this proposal |
| --- | --- | --- |
| Decomposition.md | Working surface | Basis, interpretation, vocabulary, objectives, signals and open issues |
| [ScopeLedger.csv](ScopeLedger.csv) | Authoritative companion register | SSOW statements, classifications, sources, objective links and issue references |

There are no derived publications. The accepted PRD governs any discrepancy.
