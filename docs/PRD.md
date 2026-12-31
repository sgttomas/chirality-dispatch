---
name: dispatch-product-requirements
description: Delegate a bounded Chirality TASK from T3 Code to a local Pi worker and recover its contribution.
metadata:
  kind: proposal
  surface: requirements
---
# Chirality Dispatch

**Draft for direction.** The owner selects the model and reasoning effort.
T3 should receive the worker's full answer for tasks explicitly cleared for
sharing. Phase 3 remains omitted. The delegation design and first trial
below are proposed. The [running proof](../README.md) retains its synthetic
inputs and restricted returns.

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
The caller can work directly or delegate when that helps. These examples
illustrate who owns the work. Dispatch checks the caller's actual authority
independently of the role name.

| Participant | Responsibility |
| --- | --- |
| Owner | Set purpose, model and effort choices, grants and sharing limits. Reserve consequential decisions and acceptance. |
| [HELP_HUMAN](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_HELP_HUMAN.md) in T3 | Agent 0 can assign a bounded contribution directly and check how the return fits the owner's objective. |
| [HELPS_HUMANS](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_HELPS_HUMANS.md) in T3 | A design lead can ask for evidence or a comparison and apply it to the design discussion. |
| [WORKING_ITEMS](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_WORKING_ITEMS.md) in T3 | When responsible for implementation, divide work, coordinate contributors, check their evidence, carry repairs and integrate the result. Remain in the top-level undertaking. |
| [TASK](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_TASK.md) in Pi | Complete one bounded assignment, check and repair it within authority, clean up and return to the caller. Report a false premise, missing source, conflict or need for coordination. Start no agents. |
| Dispatch operator | Configure local access and capacity, inspect retained evidence and reconcile uncertain outcomes on the Pro. |

The caller checks the return against the actual work, owns follow-through
and accounts for the delegate's cleanup. A manager can integrate several
results. No manager is required between Agent 0 and TASK. A Dispatch job
does not create a T3 thread or make the worker a project manager.

## First trial on the Pro

Give the worker a read-only collection of synthetic specifications, amendments
and issue lists on the Pro. The caller knows the collection and revision,
but need not load the files into the T3 conversation. Ask which current
timing obligations might conflict. Require citations to the file, revision
and passage, the scope actually examined and any gaps. Keep an obsolete
clause inside the collection and a similarly named file outside the grant.
The worker must distinguish the superseded text and have no access to the
excluded file.

The caller should be able to check the cited lines against the same revision
using the project's authorised reader, then change the question without
sending the collection through T3 or changing Dispatch. This trial grants
read-only access. Other assignments may have different permissions.

### What the caller needs back

These two invented passages isolate one judgment in that larger assignment.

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

Repeat with permission to process the same passages locally and no permission
to share the answer. T3 should receive the job status and evidence reference.
The authorised local reviewer should be able to use that reference to examine
the answer on the Pro. A withheld answer is distinct from a failed task.

## The assignment and return

**D-01 · Brief.** Accept a new bounded objective in the caller's words.
Carry the purpose, open question, relevant context and source revisions,
permitted reads, writes and tools, expected output, checks, reserved choices,
integrator and return route. Allow a brief alone or a supplied method.
The caller may convey the owner's model and reasoning effort selections
per assignment and must be able to change the question without changing Dispatch.
A job type or a skill name alone is insufficient to convey the assignment.

**D-02 · Worker context.** For each omitted selection, use only a project
default explicitly set by the owner. Check the combination against what
the owner permits and the Pro supports. Refuse an undefined, disallowed
or unsupported choice with a clear reason. Record the effective choices
at admission and verify them when Pi starts. Never substitute.

Start fresh assignments in independent Pi sessions. The caller supplies
the TASK duties and project rules that apply to this assignment.
Include only what the worker needs, preserving all binding constraints.
Exclude the T3 system prompt, parent transcript, unrelated instructions,
other sessions and ambient home configuration.

**D-03 · Sources and authority.** If a skill is supplied, the caller or
project resolves its version, checks TASK eligibility and supplies the
applicable method and resources. Give the worker the materials or a verified
route to the intended revisions on the Pro. A path on the caller's machine
alone is insufficient. Report missing or incompatible material, stop the
dependent part and preserve useful independent work.

Dispatch enforces the intersection of the project grant, brief and host
capabilities before exposing inputs or tools. Even a read-only worker must
be unable to read outside its authorised sources. Deny access when that
boundary cannot be enforced. Instructions, documents and role names cannot
expand it. Reuse a Pi session only for an explicit continuation whose grant
still covers the retained context. Otherwise require a fresh assignment
with permitted inputs or report why the continuation cannot proceed.

**D-04 · Return.** For an assignment explicitly cleared for sharing with the
caller, return the full final answer, including qualifications, checks,
evidence references, work location where applicable and unresolved matters.
Preserve wording and disclose partial completion. Never silently replace
the answer with counts, a summary or truncated text. Distinguish worker
statements, independent checks and the caller's acceptance. No separate
report file is required.

If the completed answer exceeds one message, let the authorised caller
recover the entire answer in order after a disconnect without rerunning
the worker. Recheck clearance for every part. Revocation stops further
delivery. If generation itself stopped early, identify the result as
incomplete. An evidence reference alone cannot fulfil a cleared return.

The Pro enforces the owner's sharing policy for the assignment, every
source available to the worker including prior turns, and the recipient.
The brief can request sharing but cannot grant it. If two T3 conversations
present the same identity and only one is cleared, withhold the answer
from both until the intended recipient can be identified.

Keep session history, credentials, private diagnostics and tool traces local.
Check the permitted inputs and destination before work and the effective
clearance at each delivery. Reassess the full context on follow-up and
after steering. If sharing is absent, revoked or uncertain, retain the answer
locally. Return only safe status and an opaque evidence reference to an
authorised caller. Apply the same limits to questions, intermediate messages,
errors and retries.

**D-05 · Examination and repair.** Keep the effective brief, source identities,
worker selection, controls, answer and check results available to the
authorised reviewer on the Pro. Make missing or expired evidence explicit.
After restart, a caller can recover the result permitted by D-04, ask for a
scoped repair and distinguish each contribution. For changed work, account for
the authorised targets, reconciliation, checks and cleanup. A successful
run alone cannot establish correctness, integration or human acceptance.
Where a worker cannot finish, its return must identify the obstacle, what
it completed and what the caller needs to resolve.

## Control across conversations

**D-06 · Receipt and access.** Bind work to the authenticated client and
project. Acknowledgement means durable receipt. Identical retries with
the same request key in scope recover the same job and original selections,
even after a default changes. Changed content under that key, including
a different model or reasoning effort, conflicts. Recheck current authority
before executing queued work or disclosing results.
An ID alone grants no access. Protect every operation, including retrieval
of a previously cleared answer. An inaccessible ID reveals nothing about
another project.

**D-07 · Shared capacity.** Bound active and waiting work across callers.
Reserve capacity atomically. Allow a caller to decline to queue. Keep other
eligible projects moving under sustained demand. If the requested model
cannot run alongside active work, report busy or queue within limits when
requested. Never displace an active job. Disjoint assignments can proceed
concurrently. The integrator identifies overlapping writes before delegation.

**D-08 · Interaction.** Let the caller retrieve a question, answer it,
redirect active work within its authority and request a distinct follow-up.
Distinguish a requested direction from one delivered to Pi. Preserve
ordering, earlier answers and the link between jobs. A late direction must
never silently start new work. If a requested model or effort is incompatible
with the session, refuse resumption explicitly. Let the caller decide whether
to start a fresh assignment.

Let the caller distinguish waiting for capacity, active work, waiting for
input and cleanup. Show elapsed time, recent progress and resource use
where available and permitted by D-04. Distinguish unavailable observations
from inactivity. Keep source text, tool arguments and other projects private.

**D-09 · Interruption.** Keep the job observable independently of a client
timeout. Enforce separate waiting and execution limits across host sleep.
On withdrawal, stop outstanding work where possible and suppress late
success. Where a tool can change state, account separately for any operation
already admitted. Preserve unknown outcomes after interruption and never
replay uncertain work automatically.

| What T3 observes | What the caller can rely on |
| --- | --- |
| Busy | Nothing accepted. Retry later. |
| Lost submission reply | Repeat the same request with the same key. |
| Queued | The job is durable. No worker has been reserved. Withdrawal is possible. |
| Running or awaiting input | Check progress or intervene within scope. A question can expire. |
| Withdrawal requested | Cleanup is pending. An operation may still finish. |
| Finished | Retrieve the permitted return and check status. Identify partial work and anything left unchecked. |
| Failed or cancelled | Check the reason and outstanding effects before commissioning new work. |
| Outcome unknown | Refer to the local operator. Hold uncertain capacity until reconciled. A tool receipt can settle a change without proving job success. |

## System boundary and evidence

T3 owns conversation and coordination. Keep MCP as the caller interface.
Dispatch admits assignments, enforces permissions and resource limits,
conveys controls and returns, and preserves evidence. Stock Pi owns execution,
tools and session history through its private RPC interface. oMLX runs
the owner's selected model on the Pro and manages inference. Projects
supply their methods, sources and task-specific checks. Library skill
selection, agent profiles, assessment of professional judgment, a second
agent environment and a workflow engine are outside Dispatch.

At revision `11c1d7c`, the [MCP interface](../src/http.ts) and
[ledger](../src/ledger.ts) provide scoped asynchronous jobs. Conversations
with the same credential share control. [Submission and verification](../src/register.ts)
accept one packet and can recompute its exact answer. [Qualification](qualification.md)
observed a 107-character role without T3 history at the inference HTTP boundary.
[Interactive review](phase2.md) used fixed choices and simulated effects.
[Phase 4](phase4.md) verified 192 warm synthetic jobs and selected three
active slots for that workload. The [proof contract](contract.md) identifies
the retired Engine references for admission and recovery.

The proof [configures one model](../src/config.ts). Its [Pi runner](../src/pi-runner.ts)
fixes reasoning effort, disables built-in tools and retains at most 8,192
UTF-16 code units of final text. Those trials did not exercise new
briefs, general file access or complete answer delivery. The trusted worker
lacks an OS sandbox. A tool list alone cannot qualify private inputs or writes.

## How to examine the proposal

| Requirements | Future demonstration |
| --- | --- |
| D-01 to D-03 | Compare plain and skill-based briefs from Agent 0 and a manager. Inspect the actual model requests, including tool turns. Confirm only applicable instructions and tools reached Pi. Check that a missing revision or ineligible method is reported at the responsible step. |
| D-02 and D-03 | Place a synthetic marker outside the authorised collection. Verify the worker cannot retrieve it, write, or delegate, even when a permitted document directs it to do so. Narrow the grant and attempt to resume a session that saw more. |
| D-01, D-02, D-06 to D-08 | Vary effort across assignments, omit a choice with no default and request an unsupported combination. Change a default between retries. Confirm stable recovery, conflict on changed input, refusal of an incompatible continuation and bounded waiting under resource contention. |
| D-04 to D-06 | Recover a long answer after a disconnect and compare it with the local text through its final qualification. Separately interrupt generation and confirm the caller can tell the difference. Revoke permission partway through delivery and check that further retrieval stops. |
| D-04 and D-08 | Give two conversations the same credential but clear only one. Change projects and try a follow-up with restricted material. Check the entire exchange, including progress, questions and retries, for disclosure using synthetic markers. |
| D-05 and D-08 | Supply a false premise and a plausible but unsupported conclusion. Check the cited revision independently, request a repair, disconnect during a question and reconnect. Verify ordering, control delivery and permitted access to both results. |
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
| What authority should the first TASK exercise? | Start with the read-only trial and enforce the source boundary before the first read. The owner determines when to include scoped edits. Before enabling them demonstrate confinement, disjoint ownership, repair and recovery. |
| How should the owner select model and effort? | At direction confirmation, consider per-assignment choices with owner-set project defaults under D-02. This lets the owner change effort between a scan and a comparison without reconfiguring the service. A fixed choice per project would defer that capability. |
| Who can retrieve a cleared return? | The owner defines the recipient before enabling shared answers. Start with an authenticated client and project only when every conversation using that identity may receive the answer. Require a distinguishable recipient for narrower grants. |
| How long must evidence remain usable? | Owner and operator agree on retention, expiry and retry behaviour before relying on turnover. |
| What load is useful? | Measure representative brief sizes, answer lengths and simultaneous jobs. The operator proposes limits for the owner before setting service targets. The synthetic three-slot setting is only a starting observation. |
