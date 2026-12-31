# Dispatch 0.1 proof contract

This is the original Phase 0 and 1 scope. [Phase 2](phase2.md) extends it with a
separate review mode, scoped control operations and synthetic markers.
[Phase 4](phase4.md) supersedes the single-slot and server-wide idle rules.

## Phase 0 scope

T3 assigns one synthetic register check. Pi 1.12.0 owns each local run and oMLX owns
inference. Dispatch owns authorization, admission, evidence and verification.
This proof accepts no project files, arbitrary instructions, model names, paths,
environment variables or tool definitions over MCP. No production writes, pool,
scheduling, workflow execution or multi-turn conversations.

The design uses the [Engine handover](https://github.com/sgttomas/chirality-engine/blob/efd6394fd635c42fb872b397fe4e1569c794a60e/docs/assignment.md)
and [closeout](https://github.com/sgttomas/chirality-engine/blob/c1ec19b/CLOSEOUT.md) as behavioural references.
No Engine code or runtime dependency.

## Assignment and authority

* One configured bearer per client and project. Every operation uses the authenticated scope.
  Unknown and inaccessible job IDs give the same answer. No reliance on MCP session state.
* submit_job accepts a client_request_id, packet demo-01 and mode inline or lookup.
  In one immediate SQLite transaction check the scoped request key, compare the input
  digest, reserve the only slot and persist the assignment. An identical retry returns
  the same ID even after completion. Changed input conflicts. A busy refusal consumes
  no key. Return immediately. Losing the acknowledgement never justifies new work.
* get_job accepts a job_id. Read its current state or final verified outcome after any
  reconnect. No automatic completion turn, cloud notification or human acceptance implied.
* cancel_job is idempotent. Withdrawal dominates a late answer. Only the local operator
  may clear an uncertain slot after checking the process and inference server.
* accepted → running → completed, verification_failed or failed. Explicit cancel or
  execution deadline requests draining. A transport timeout is independent of the
  execution deadline. Preserve unknown outcomes through restart, never auto-replay.
  Release capacity only after cleaning up the process and confirming inference is idle.
  In this proof an unrelated oMLX load can conservatively delay release.
* Store the input snapshot, profile identity, evidence ID, execution events, decision and
  local answer on the Pro. Reopening the database must not require a live T3 client.
  A checked result describes this fixture only. It cannot authorize an engineering change.

## Synthetic acceptance exercise

Compare the required and received revisions and find records missing a basis.
A has the whole packet in the task and zero tools. B must fetch the packet through
one fixed in-memory lookup. No shell, arbitrary filesystem access, outbound MCP or
automatic discovery. Only the trusted role and task are supplied. Examine actual model
request bodies. Verify the full set of record IDs per category independently. The caller
gets server-generated counts, state, opaque IDs and fixed reason codes. Reject prose,
extra keys, duplicate IDs, partial answers and invalid tool use. Keep raw evidence local.

| Failure or observation | Passing result |
| --- | --- |
| Concurrent clients or lost reply | One reservation, stable scoped retry, conflict and busy distinguished |
| Missing, invalid or unrelated credentials | No cross-scope visibility or cancellation |
| HTTP disconnect, slow model, early event | Result still retrievable, one execution |
| Command times out after submission | No blind resubmission |
| Pi dies, service restarts or cleanup unconfirmed | Unknown held for local reconciliation |
| Cancel during lookup or inference | Record activity, stop child, confirm drain before reuse |
| Invalid answer or internal error includes a marker | No marker or raw error reaches a client |
| Model payload capture | Expected role, task and permitted tools only, no T3 or home context |
| Turnover | Reopen the local ledger and reproduce verification from retained evidence |

Before permitting writes, simulate a write that finishes after cancellation. Account
separately for not started, applied, failed and unresolved effects. Steering and follow-up
also require separate acceptance tests. These belong to later phases.
