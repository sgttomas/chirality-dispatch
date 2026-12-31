---
name: dispatch-product-requirements
description: Delegate a bounded Chirality TASK from T3 Code to a local Pi worker and recover its contribution.
metadata:
  kind: proposal
  surface: requirements
---
# Chirality Dispatch

**Draft for direction.** The owner wants T3 to receive the worker's full
answer for tasks explicitly cleared for sharing. The delegation design and
first trial below are proposed. The [running proof](../README.md) retains
its synthetic inputs and restricted returns.

## The work Dispatch should make possible

An agent working with me in T3 Code should be able to give a local Pi worker
one piece of work, stay responsible for the whole, and use the worker's actual
answer. I should be able to change the assignment, see what happened to it
and inspect what the caller relied on. A worker should need only the role,
brief, sources, method and tools relevant to its contribution.

Running Pi directly can give one person a short prompt. Dispatch earns its
place when multiple T3 conversations need the same local capacity, an
enforceable limit on what each worker can do and a reliable way to recover
work after the caller disconnects.

## Who assigns, who returns, who integrates

Use the division of responsibility in [Chirality Library 5.4.0](https://github.com/sgttomas/chirality-library/tree/library-v5.4.0).
The caller can work directly or delegate when that helps. The two caller
roles below are the first proposed uses. Other Type 1 callers remain outside
this trial.

| Participant | Responsibility |
| --- | --- |
| Owner | Set purpose, model and effort choices, grants and sharing limits. Reserve consequential decisions and acceptance. |
| [HELP_HUMAN](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_HELP_HUMAN.md) in T3 | Agent 0 can assign a bounded contribution directly and check how the return fits the owner's objective. |
| [WORKING_ITEMS](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_WORKING_ITEMS.md) in T3 | When responsible for implementation, divide work, coordinate contributors, check their evidence, carry repairs and integrate the result. Remain in the top-level undertaking. |
| [TASK](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_TASK.md) in Pi | Complete one bounded assignment, check and repair it within authority, clean up and return to the caller. Report a false premise, missing source, conflict or need for coordination. Start no agents. |
| Dispatch operator | Configure local access and capacity, inspect retained evidence and reconcile uncertain outcomes on the Pro. |

The caller checks the return against the actual work, owns follow-through
and accounts for the delegate's cleanup. A manager can integrate several
results. No manager is required between Agent 0 and TASK. A Dispatch job
does not create a T3 thread or make the worker a project manager.

## A first useful assignment

Use two invented passages from a versioned source cleared for sharing.

| Reference | Passage |
| --- | --- |
| A | The supplier sends the revised list before release. |
| B | The supplier sends the revised list within five days after release. |

Agent 0 could send this brief directly. An implementation manager could
assign the same comparison while preparing a larger revision.

> Compare the timing obligations in A and B at revision 1. Read only those
> passages. Quote the words that matter and check each quote against its
> source. Identify any assumption needed to call them inconsistent. Return
> the answer and evidence references to me. Leave resolution to the owner.
> Make no edits.

For this cleared task, T3 should receive the worker's complete answer.
An illustrative return follows.

> A says “before release” and B says “within five days after release.”
> I checked both quotations against revision 1. If both refer to the same
> submission and release, their timing conflicts. Neither passage says
> whether a second submission is expected. I cannot settle that from A and B.

The qualification matters. A count of one conflict would lose it. The caller
can inspect the evidence, question the premise and commission a follow-up
using an authorised third passage. The first answer remains available with
its original basis. The worker cannot fetch that passage on its own authority.

Repeat with sharing withheld. The caller should learn what happened and
how to locate the evidence locally without receiving the answer. This
second case tests the boundary with identical work on either side of it.

## The assignment and return

**D-01 · Brief.** Accept a new bounded objective in the caller's words.
Carry the purpose, open question, relevant context and source revisions,
permitted reads, writes and tools, expected output, checks, reserved choices,
integrator and return route. Allow a brief alone or a supplied method.
The caller must be able to change the question without changing Dispatch.
A job type or a skill name alone is insufficient to convey the assignment.

**D-02 · Worker context.** Start fresh work in stock Pi on the selected
local model. Provide the applicable TASK instructions and project rules,
with only the authorised context and tools. Exclude the T3 system prompt,
parent transcript, unrelated sessions and ambient home configuration.
Report unavailable selections without substitution. Only an explicit,
authorised continuation can reuse a Pi session.

**D-03 · Sources and authority.** Supply the actual materials or a verified
route to the intended revisions on the worker host. A link on the caller's
machine does not establish access on the Pro. Resolve a supplied skill from
its selected source and check role eligibility and resources. Report
missing or incompatible material, stop the dependent part and preserve
useful independent work. Enforce the intersection of project grants, brief
and host capabilities. A role, skill, source or worker request grants no
additional access. Report unsupported permissions before promising work.

**D-04 · Return.** For an assignment explicitly cleared for sharing with the
caller, return the full final answer, including qualifications, checks,
evidence references, work location where applicable and unresolved matters.
Preserve wording and disclose partial completion. Never silently replace
the answer with counts, a summary or truncated text. Distinguish worker
statements, independent checks and the caller's acceptance. No separate
report file is required.

Clearance applies to the answer for the identified assignment and recipient.
It does not release session history, credentials, private diagnostics or
tool traces. Check the permitted inputs and destination before work and
the effective clearance again at retrieval. A follow-up that adds sources
needs its own clearance. If sharing is absent, revoked or uncertain, retain
the answer locally. The proposed fallback gives an authorised caller safe
status and an opaque evidence reference only. Never expose withheld content
through questions, intermediate messages, errors or retries.

**D-05 · Examination and repair.** Keep the effective brief, source identities,
worker selection, controls, answer and check results available to the
authorised reviewer on the Pro. Make missing or expired evidence explicit.
A caller must be able to inspect the result after restart, ask for a scoped
repair and distinguish each contribution. For changed work, account for
the authorised targets, reconciliation, checks and cleanup. A successful
run alone cannot establish correctness, integration or human acceptance.
Where a worker cannot finish, its return must identify the obstacle, what
it completed and what the caller needs to resolve.

## Control across conversations

**D-06 · Receipt and access.** Bind work to the authenticated client and
project. Acknowledgement means durable receipt. Identical retries within
scope recover the same job. Changed content under that key conflicts.
An ID alone grants no access. Protect every operation, including retrieval
of a previously cleared answer. An inaccessible ID reveals nothing about
another project.

**D-07 · Shared capacity.** Bound active and waiting work across callers.
Reserve capacity atomically. Allow a caller to decline to queue. Keep other
eligible projects moving under sustained demand. Disjoint assignments can
proceed concurrently. The integrator identifies overlapping writes before
delegation.

**D-08 · Interaction.** Let the caller retrieve a question, answer it,
redirect active work within its authority and request a distinct follow-up.
Distinguish a requested direction from one delivered to Pi. Preserve
ordering, earlier answers and the link between jobs. A late direction must
never silently start new work.

**D-09 · Interruption.** Keep the job observable independently of a client
timeout. Enforce separate waiting and execution limits across host sleep.
On withdrawal, stop outstanding work where possible and suppress late
success. Account separately for any admitted operation. Preserve unknown
outcomes after interruption and never replay uncertain work automatically.

| What T3 observes | What the caller can rely on |
| --- | --- |
| Busy | Nothing accepted. Retry later. |
| Lost submission reply | Repeat the same request with the same key. |
| Queued | The job is durable. No worker has been reserved. Withdrawal is possible. |
| Running or awaiting input | Check progress or intervene within scope. A question can expire. |
| Withdrawal requested | Cleanup is pending. An operation may still finish. |
| Finished | Retrieve the permitted return and check status. An unchecked category differs from zero. |
| Failed or cancelled | Check the reason and outstanding effects before commissioning new work. |
| Outcome unknown | Refer to the local operator. Hold uncertain capacity until reconciled. A recovered receipt can settle an effect without proving job success. |

## System boundary and evidence

T3 owns conversation and coordination. Keep MCP as the caller interface.
Dispatch admits assignments, enforces permissions and resource limits,
conveys controls and returns, and preserves evidence. Stock Pi owns execution,
tools and session history through its private RPC interface. oMLX runs
the owner's selected model on the Pro and manages inference. Projects
supply their methods, sources and task-specific checks. Agent profiles,
assessment of professional judgment, a second agent environment and a
workflow engine are outside Dispatch. Phase 3 remains omitted.

At revision `11c1d7c`, the [MCP interface](../src/http.ts) and
[ledger](../src/ledger.ts) provide scoped asynchronous jobs. Conversations
with the same credential share control. [Submission and verification](../src/register.ts)
accept one packet and can recompute its exact answer. [Qualification](qualification.md)
observed a 107-character role without T3 history at the inference HTTP boundary.
[Interactive review](phase2.md) used fixed choices and simulated effects.
[Phase 4](phase4.md) verified 192 warm synthetic jobs and selected three
active slots for that workload. The [proof contract](contract.md) identifies
the retired Engine references for admission and recovery.

None of those trials exercised a new brief, an arbitrary source or the return
of a full answer. The trusted worker lacks an OS sandbox. A tool list alone
cannot qualify private inputs or writes. The current proof grants no such use.

## How to examine the proposal

| Requirements | Future demonstration |
| --- | --- |
| D-01 to D-03 | Run the example directly from Agent 0 and through WORKING_ITEMS. Compare a plain brief with one using an eligible skill. Inspect model requests including tool turns. Try a missing source, incompatible skill, unavailable model, forbidden write and attempted delegation. Confirm the worker reports the obstacle without substituting a source, method or model or exceeding its grant. |
| D-04 to D-06 | Compare the complete authorised return with the local final answer, including a long answer and a qualification at its end. Withhold or revoke clearance, change projects and try a follow-up with restricted material. Inspect the entire MCP exchange for disclosure using synthetic markers. |
| D-05 and D-08 | Supply a false premise and a plausible but unsupported conclusion. Check the cited revision independently, request a repair, disconnect during a question and reconnect. Verify ordering, control delivery and access to both results. |
| D-06 to D-09 | Race clients, lose acknowledgements, saturate capacity and withdraw queued and active jobs. Advance time across deadlines and restart during work. Withhold a simulated receipt. Verify scope, actual launches, recovery without replay and capacity release after cleanup. |

Deliver a T3 connection, the Pro service and [operator guidance](operations.md)
for local inspection, recovery, capacity reduction and rollback. Preserve
access to existing evidence and the synthetic regression exercise. Resolve
compatibility with existing callers before replacing the installed service.

For validation, have the person directing work try an unseen synthetic
assignment, recover it after a disconnect and use the answer to revise the
next question. Compare the time and effort to reach a checked contribution
with direct Pi use. Check whether the caller can discover a bad assumption
without routinely reading the worker's session.

## Decisions to settle

| Question | Proposed treatment and decision point |
| --- | --- |
| What authority should the first TASK exercise? | Start with a read-only comparison over approved, revision-bound sources. Keep the brief capable of naming write targets. The owner determines when to include scoped edits. Before enabling them demonstrate confinement, disjoint ownership, repair and recovery. |
| Who can clear a return and who can retrieve it? | The owner defines the grant and recipient before enabling shared answers. Decide whether conversations sharing one credential may share results. Test revocation, mixed inputs and destination changes before allowing sensitive material. |
| How long must evidence remain usable? | Owner and operator agree on retention, expiry and retry behaviour before relying on turnover. |
| What load is useful? | Measure representative brief sizes, answer lengths and simultaneous jobs. The operator proposes limits for the owner before setting service targets. The synthetic three-slot setting is only a starting observation. |
