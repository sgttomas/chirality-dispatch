---
name: dispatch-product-requirements
description: Bring a practitioner's own local models into a distributed team of agents through Pi.
metadata:
  kind: proposal
  surface: requirements
---
# Chirality Dispatch

**Draft for direction.** The [running proof](../README.md) supports one
synthetic exercise. This document describes the proposed product.

## Purpose

Chirality Dispatch lets practitioners choose how their own local models
contribute to a distributed team of agents. The practitioner decides what
to entrust to a local worker, which model it runs and what it needs to
know. From the conversation where they direct the team, they can inspect
the work, redirect it and decide how to use the result.

Organising and directing such teams is a fundamental capability Chirality
is developing. It puts the [Thesis and Framework](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/docs/thesis/CHIRALITY_FRAMEWORK.md)
into practice. A person can delegate substantial work while retaining
judgment about what matters and what to rely on. App, Project and SWBPIPE
extend that capability into professional practice. Each application
determines how agents participate in its work.

## The work Dispatch should make possible

While I work with an agent in T3 Code on a delivery plan, I want a local
worker to check the dates against the latest amendments. If it finds a
conflict, I want to see which amendment it used, correct its brief if
necessary and have my coordinating agent show me what changes in the
plan. I should be able to do this without opening a terminal on the Pro
or copying messages between sessions.

The T3 agent can itself run in Pi. For example, Agent 0 or WORKING_ITEMS
using T3's Pi provider can assign a TASK to a separate Pi session on the
Pro. The same Dispatch operations should work with a cloud-backed caller.
The caller can read the worker's thread. The worker receives the assignment
without inheriting T3's system prompt or the caller's conversation.

### Project setup

Configure the Dispatch connection once for a trusted T3 project. Its
conversations share access to the project's Dispatch threads. Sending a
brief, reading answers and following up require no separate sharing
approval. A caller using a cloud provider can send thread content to that
provider as part of its context. The owner chooses the environment and
providers appropriate for the work.

Dispatch relies on the existing project connection and the worker's
configured workspace and tools. Per-task clearance, a separate permission
system for individual conversations and a new filesystem sandbox are
outside this proposal.

## Who assigns, who returns, who integrates

Use the division of responsibility in [Chirality Library 5.4.0](https://github.com/sgttomas/chirality-library/tree/library-v5.4.0).
The T3 caller can work directly or delegate. Agent 0 and either manager
can use the same project connection.

| Participant | Responsibility |
| --- | --- |
| Owner | Choose the purpose, environment, models and reasoning effort. Reserve consequential decisions and acceptance. |
| [HELP_HUMAN](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_HELP_HUMAN.md) in T3 | Agent 0 can assign a bounded contribution directly and check how the return fits the owner's objective. |
| [HELPS_HUMANS](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_HELPS_HUMANS.md) in T3 | A design lead can ask for evidence or a comparison and apply it to the design discussion. |
| [WORKING_ITEMS](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_WORKING_ITEMS.md) in T3 | When responsible for implementation, divide work, coordinate contributors, check their evidence, carry repairs and integrate the result. Remain in the top-level undertaking. |
| [TASK](https://github.com/sgttomas/chirality-library/blob/library-v5.4.0/agents/AGENT_TASK.md) in Pi | Complete one bounded assignment, check and repair it within authority, clean up and return to the caller. Report a false premise, missing source, conflict or need for coordination. Start no agents. |
| Dispatch operator | Set up the service, manage capacity and reconcile uncertain outcomes on the Pro. |

Agent 0 can assign work directly. The caller checks the return, integrates
it and accounts for cleanup. A **TASK thread** is the conversation with
one Pi worker, including its follow-ups. A **job** is one assignment or
follow-up in that thread. Dispatch makes the thread available through MCP.
This does not require a second top-level T3 conversation.

## First trial on the Pro

Start in T3 with Agent 0 or WORKING_ITEMS running through the Pi provider.
Give the caller a reference to a collection of synthetic specifications,
amendments and issue lists on the Pro. Ask it to delegate a comparison
of timing obligations and report which ones may conflict. The worker
should identify superseded text, cite the file, revision and passage for
each finding, and flag gaps. This example needs no edits.

1. Choose the local worker's model and reasoning effort independently of
   the caller. Start the TASK from the conversation. While it runs, have
   the caller prepare a provisional delivery plan from the issue list.
2. Inspect the worker's progress and answer a question from T3. Redirect
   the worker to the current amendments while it is working.
3. Reconnect from another conversation in the same project. Find the TASK
   by its brief and read its complete answer.
4. Check a surprising citation by opening the relevant tool call and
   result. Ask the same worker to reconsider the finding in light of an
   amendment. Compare the original and revised answers. Check how much
   of the earlier input the worker reused and how soon it began responding.
5. In the original conversation, have the caller retrieve the revised
   finding and show which planned dates it affects. The person directing
   the work decides whether to revise the plan or seek clarification.

Repeat with a cloud-backed T3 caller, keeping the local worker selection
and brief fixed. In both cases the caller should be able to integrate
the contribution without loading the whole collection or the entire
worker thread into its own context.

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

An illustrative full answer follows.

> A says “before release” and B says “within five days after release.”
> I checked both quotations against revision 1. If both refer to the same
> submission and release, their timing conflicts. Neither passage says
> whether a second submission is expected. I cannot settle that from A and B.

A count of one conflict would lose that qualification. The caller can
inspect the passages in the thread and ask the worker to check a third
passage for a second submission. The first answer stays available.

## The assignment and return

**D-01 · Brief.** Start a TASK with a plain-language assignment. Use the
project's configured workspace, tools, model and effort defaults so the
caller only needs to supply what differs for this task. The brief can
include sources, a method, expected output, checks, work limits, reserved
choices and who will integrate the result. The caller can convey the
owner's model and reasoning effort selections per assignment.

Return a stable thread reference and job receipt promptly. Handle request
keys, retries and connections on the caller's behalf. The person directing
the work should not have to manage identifiers, author a configuration
file for each task or register a new kind of job.

**D-02 · Worker context.** The owner can choose the local worker's model
and reasoning effort independently of the T3 caller's provider, model
and effort. For each omitted selection, use only a project default
explicitly set by the owner. Check the combination against what
the owner permits and the Pro supports. Refuse an undefined, disallowed
or unsupported choice with a clear reason. Record the effective choices
at admission and verify them when Pi starts. Never substitute.

Start fresh assignments in independent Pi sessions even when both agents
use the same provider and model. The caller supplies the applicable TASK
duties and project rules. Keep the T3 system prompt, parent transcript,
unrelated sessions and ambient home configuration out of the worker's
context.

**D-03 · Working materials.** Let the worker use the project's ordinary
Pi tools and workspace on the Pro. A brief can refer to files there
without copying their contents into T3. If a skill is supplied, the
caller or project resolves its version, checks TASK eligibility and
supplies the applicable method and resources. Identify missing files,
wrong revisions or unavailable tools in the thread. Continue work that
can be completed independently and ask the caller for what is missing.

**D-04 · Answer and thread access.** Return the worker's complete final
answer to the T3 caller by default. Preserve its wording, qualifications,
evidence references and unresolved matters. Identify partial work and
distinguish the worker's claims from independently performed checks.

From T3, let the caller find active and past TASK threads by brief, status
and recent activity. It can read the full ordered thread or just the part
it needs, including the assignment, worker messages, questions, answers,
steering, tool calls and their results, reported errors and follow-ups.
It can request changes since its last read. Reading the thread must not
start a worker turn or append history to the worker's prompt.

If a response spans several messages, make the complete text retrievable
in order across a disconnect, without gaps, duplicates or a rerun. If
generation itself ended early, show that the answer is incomplete. Keep
routine status checks small so the caller can inspect a long tool result
only when useful.

**D-05 · Examination and repair.** From a finding in T3, let the caller
trace the work to the relevant turn, source revision, tool output and
checks. Preserve the original contribution when the caller requests a
correction. For changed work, identify affected files, what was checked
and what still needs attention. A successful run alone cannot establish
correctness, integration or human acceptance.

After a service restart the caller can reopen the thread and recover
earlier answers through Dispatch. Show any missing or expired history
and whether the Pi session can still be continued. Keep routine inspection
and repair in T3. The operator handles uncertain outcomes on the Pro.

## Control across conversations

**D-06 · Receipt and recovery.** Use the existing client and project
identity. Another conversation with the same connection can find, read
and control the same TASK. Acknowledgement means durable receipt.
Identical retries with the same request key recover the same job and
original selections, even after a default changes. Changed content under
that key, including a different model or reasoning effort, conflicts.

**D-07 · Shared capacity.** Bound active and waiting work across callers.
Reserve capacity atomically. Allow a caller to decline to queue. Keep other
eligible projects moving under sustained demand. If the requested model
cannot run alongside active work, report busy or queue within limits when
requested. Never displace an active job. Disjoint assignments can proceed
concurrently. The integrator identifies overlapping writes before delegation.

**D-08 · Interaction.** From T3, let the caller answer a question, steer
active work, stop it or send a follow-up in the same TASK thread. Show
whether the worker received a direction. Keep turns in order, even when
two conversations act at once. Report a late or conflicting instruction
without silently starting new work. A follow-up gets its own job and
uses the earlier context. If the requested continuation is incompatible
with the session, explain why and let the caller choose whether to start
fresh.

Let the caller wait for a question or completion, or return later to
check the thread. The person directing the work should not have to keep
asking T3 to check again. Show whether work is queued, running, waiting
for input or cleaning up.
Include elapsed time, recent activity and resource use where available.
Distinguish unavailable observations from inactivity.

**D-09 · Interruption.** Keep the job observable independently of a client
timeout. Enforce separate waiting and execution limits across host sleep.
On withdrawal, stop outstanding work where possible and suppress late
success. Where a tool can change state, account separately for any operation
already admitted. Preserve unknown outcomes after interruption and never
replay uncertain work automatically.

| What T3 observes | What the caller can rely on |
| --- | --- |
| Busy | Nothing accepted. Retry later. |
| Lost submission reply | The caller can recover the original job by retrying the same request. |
| Queued | The job is durable. No worker has been reserved. Withdrawal is possible. |
| Running or awaiting input | Check progress or intervene within scope. A question can expire. |
| Withdrawal requested | Cleanup is pending. An operation may still finish. |
| Finished | Read the full answer and checks. Identify partial work and anything left unchecked. |
| Failed or cancelled | Check the reason and outstanding effects before commissioning new work. |
| Outcome unknown | Refer to the local operator. Hold uncertain capacity until reconciled. A tool receipt can settle a change without proving job success. |

## Prompt caching across turns

On a long TASK, a short follow-up should let oMLX reuse work it has already
done. Pi can send the full conversation again. When the opening sequence
of tokens matches a prefix still in cache, oMLX can skip prefill for the
reused tokens and process the remaining input. Reopening a Pi session
recovers the conversation. It does not guarantee a cache hit.

**D-10 · Stable prefix.** Across compatible turns, preserve the system
instructions, tool definitions and their order, including when a new Pi
process resumes the thread. Keep changing values such as job IDs, timestamps
and progress counters out of the prefix. Apply necessary changes to the
assignment, tools or model even when they reduce reuse.

**D-11 · Append new work.** Append instructions, tool results, steering
and follow-ups in conversation order. Leave earlier messages intact when
continuing the same work. If Pi must compact the context, preserve the
thread record and make the compaction visible when examining cache reuse.

**D-12 · Per-request measurements.** Let the caller inspect usage in T3
for each worker inference request, including several within one turn.
Show total input tokens, cached input tokens, fresh input tokens, output
tokens and time to first token. Count each input token once, with fresh
input equal to total input less cached input. Measure from the worker's
inference request to the first generated token, separately from time in
the Dispatch queue. Mark missing measurements as unavailable.

**D-13 · Recovery without cache.** After eviction or an inference server
restart, allow full prefill from the saved Pi context. Preserve the brief,
prior results, pending instructions and checks. Never repeat a tool action
to rebuild the cache. If execution was interrupted, apply D-09 before
continuing.

## System boundary and evidence

T3 Code and Pi are the chosen upstream dependencies. T3 is where the
practitioner directs the team, including work with frontier models. Stock Pi
runs each local TASK with its own instructions, tools and session history.
Pi can also run the coordinating agent inside T3.

Dispatch manages local assignments and shared capacity. Through MCP,
the T3 caller can assign, inspect, steer and continue a TASK. Dispatch
uses Pi's private RPC interface to work with the local session. oMLX runs the
selected model on the Pro and owns inference and prefix caching.
Dispatch preserves opportunities for reuse and reports what oMLX reused.

Projects supply their methods, sources and task-specific checks. This
proposal requires no integration with a particular professional application.
Replacing T3, supporting additional control environments and building a
workflow engine are outside scope. Phase 3 remains omitted. Dispatch
leaves skill selection, agent profiles and assessment of professional
judgment to others.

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
UTF-16 code units of final text. It exposes fixed review choices and counts.
The proposed free-form assignments, full thread access and end-to-end
use with Pi as both caller and worker still need demonstration.

The [interactive proof](../test/interactive.test.ts) preserves prior
messages but removes the review tool on recheck. That change can break
the matching prefix early. The runner records input and output counts
without a separate cache-read count. Phase 4 measured job throughput
and latency on short requests. Reuse on long TASK threads remains unmeasured.

## How to examine the proposal

| Requirements | Future demonstration |
| --- | --- |
| D-01 to D-03 | Run the first trial from both caller setups with a plain brief and an eligible skill. Verify the selected local model and effort stayed the same when the caller changed. Inspect worker requests for the intended instructions, sources and tools. Confirm the parent's prompt and history stay out. Try a missing revision. |
| D-01, D-02, D-06 to D-08 | Vary effort, omit a choice with no default and try an unsupported combination. Change a default between retries. Verify stable recovery, conflict on changed input and a clear explanation if continuation is impossible. |
| D-04 to D-06 | Reconnect from a second project conversation without the job ID. Find the thread, recover a long answer through its last qualification and compare the ordered messages and tool results with the Pi session. Read only new activity. Verify no extra turn ran. Separately interrupt generation and identify the incomplete answer. |
| D-05 and D-08 | Wait for a question, disconnect and answer it on return. Trace an unsupported conclusion to the source the worker used. Ask for a correction in the same thread. Check both contributions, their evidence and the delivery of each instruction. |
| D-06 to D-09 | Race callers, lose acknowledgements, saturate capacity and withdraw queued and active jobs. Restart during work. Withhold a simulated receipt. Verify recovery without replay and release of capacity after cleanup. |
| D-10 and D-11 | Use a long synthetic brief, a tool result, steering and a short follow-up. Resume in a fresh Pi process. Compare the rendered token prefixes and the appended messages. Repeat with a deliberate tool change and with compaction. |
| D-12 | Compare the same follow-up with and without a cached prefix while keeping the model loaded. Demonstrate fewer fresh input tokens on a hit. Reconcile T3's counts and timings with the inference measurements. Check that missing usage stays distinguishable from zero. |
| D-09 and D-13 | Evict the prefix between turns, then repeat after restarting the inference server. Confirm the worker can use prior evidence and follow the correction under the same acceptance checks. Verify that completed tool calls were never replayed. |

Deliver a T3 connection, the Pro service and [operator guidance](operations.md)
for local inspection, recovery, capacity reduction and rollback. Preserve
access to existing evidence and the synthetic regression exercise. Resolve
compatibility with existing callers before replacing the installed service.

For validation, have the person directing work try an unseen synthetic
assignment from a configured T3 project. Compare the time and steps to a
checked contribution with direct Pi use. Observe whether they can recover
a thread, diagnose a wrong answer and get a correction without leaving T3,
copying identifiers or repeating the brief. Ask them to identify which
decision the local contribution informed and what evidence supports it.

## Decisions to settle

| Question | Proposed treatment and decision point |
| --- | --- |
| How should the owner select model and effort? | At direction confirmation, consider per-assignment choices with owner-set project defaults under D-02. This lets the owner change effort between a scan and a comparison without reconfiguring the service. |
| How long should threads remain available? | Owner and operator agree on how far back callers need to find, read and resume work before relying on retention or turnover. |
| What load is useful? | Measure cache reuse, fresh prefill and time to first token on representative threads, alone and with a Pi caller sharing local inference capacity. Include long responses and simultaneous jobs. The operator proposes limits for the owner before setting service targets. The synthetic three-slot setting is only a starting observation. |
