# Interactive register review

[Phase 4](phase4.md) supersedes the single-slot limit, immediate successor handoff and question deadline.

The Phase 1 inline and lookup contracts remain in force. Review adds a durable
Pi session per assignment chain, still under the same global execution limit.
Only demo-01 and fixed choices are admitted. A new review never opens a prior session.

## Acceptance contract

1. A worker calls ask_register before seeing any records. Its question is visible
   through get_job. A client in scope can answer all_records or exclude_r4.
   The question expires with the execution deadline. No permission or path is supplied.
2. While this tool is waiting, steer_job can narrow the active check to basis or
   revisions. Persist one selection, submit it with RpcClient.steer and distinguish
   queued from observed delivery. A different selection conflicts. Do not turn a
   late steer into another turn. Verify the narrowed output independently.
3. follow_up reserves one successor for an interactive job. The same request ID
   deduplicates. A second distinct successor conflicts. A queued successor starts
   only after a verified completion, after cleanup and in the same persisted Pi
   session. A fresh execution can also continue a completed review after restart.
   A recheck asks for both checks using just the prior selection in context.
4. Cancel a waiting or active job, or just its queued child. Withdraw pending
   questions and reject late controls. Suppress queued work on parent failure.
   On a crash, hold uncertain work for local inspection without retry.
5. A simulated operation can be requested only as a successor. An authorized Pi
   tool may submit one synthetic marker. Record admission before execution. Once
   admitted the marker can finish after cancellation. Track not_started, in_flight,
   applied, failed and unknown separately from the job. Recover a lost receipt from
   the local simulated register without repeating the operation.
6. Keep session contents, answers and errors private. Only opaque identifiers,
   closed choices, validated counts, status codes and effect state cross MCP.

All controls must reject unrelated clients. Test the real Pi protocol against
synthetic loopback responses, then qualify the same paths with Qwen4-35B.

## Session and control decisions

The T3 client owns a project-scoped credential. Different conversations using that
credential share control. The service accepts a single choice of each kind per review.
Identical retries recover the state. A competing choice conflicts and a new control
after its safe point returns `too_late`.

The model calls one fixed extension tool, which pauses while the coordinator
selects records. The answer is delivered through a one-use file in the private
temporary worker home. The runner sends the optional steer through Pi's actual
RPC client before releasing that tool. A queued acknowledgement alone is insufficient.
Dispatch checks for the steering message in the stream and validates the answer against
the selected rows and focus. A category outside the check is omitted from MCP findings.

Dispatch queues a successor in SQLite instead of Pi's in-memory prompt queue.
That gives the successor an independent evidence ID, a separate deadline and an
admission decision after verification. One transaction releases the parent slot and
reserves it for the successor. Cancelling a queued child leaves its parent alone.
If the parent cannot complete, the queued job terminates without starting Pi.

The session is durable, the process disposable. The next worker opens the chain's
exact Pi session ID under a private directory and checks the provider, model and
presence of prior messages. A recheck gets no tools or fresh packet. It must use
the previous tool result. Failed or interrupted work cannot seed another turn.
A new review has a fresh session. No general conversation history browser is exposed.

The simulation writes a single row in the private mock_register table keyed by job ID.
It has a 1.5-second admission-to-resolution delay to make withdrawal observable.
The service waits for that independent outcome even after the Pi worker exits.
This does not qualify any external system for writes.

## Qualification on 31 December 2026 UTC

All live model runs used Qwen4-35B-A3B-oQ8e-mtp through oMLX on the Pro.
Both hosts passed the type check and 21 tests. The automated protocol exercises
used real Pi 1.12.0 with a deterministic loopback model. The isolated crash test
terminated only a disposable service on each host. It observed orphan exit,
retained the uncertain slot, prevented automatic replay and cancelled the queued
operation. The installed service was restarted only when idle.

| Live exercise | Observation |
| --- | --- |
| Answer and steer | The worker paused. After client reconnect the coordinator selected three records and narrowed the check to basis. Pi reported delivery. Dispatch verified one missing basis. |
| Queued follow-up | Six earlier Pi messages were present. Both checks on the three records gave one missing basis and one conflict. The fourth record was never supplied. |
| Control run | Selecting the full packet without steering produced one missing basis and two conflicts, including on recheck. |
| Resume after launchd restart | A fresh worker recovered the earlier session with nine prior messages. |
| Cancel before admission | The waiting review and queued marker were cancelled. The marker stayed not_started. |
| Cancel after admission | Pi aborted and exited before effect resolution. Dispatch recorded cancelled and applied separately. |
| Success and controlled failure | Successful delivery produced one marker. The failure exercise returned failed with no marker. |
| Lost receipt | The job held the slot as unknown. A local inspection found one marker, no live worker group and idle oMLX. Reconciliation confirmed applied without replay, released the slot and preserved the unknown job outcome. |

The six-tool MCP contract was exercised over private HTTPS and through the registered
stdio transport. This already-running T3 conversation retained its original three
tool definitions. It directly retrieved the interactive results and question and
cancelled a waiting worker. The new steering, answer and follow-up tools were
called through the SDK using the same transport. A fresh T3 conversation is needed
for the expanded tool list.

The first steered trial exposed a reporting ambiguity. A field with zero could mean
that nothing was checked. The final version omits that field and the repeated live
trial confirmed it. The proof is deliberately restricted to these fixed choices,
one steering point and one successor at a time. No arbitrary instructions, other
models, private project packets or real engineering writes were exercised.
