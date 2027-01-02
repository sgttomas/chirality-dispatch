# A read-only TASK through one project connection

Dispatch accepts a plain assignment, runs an independent stock Pi session
and returns its answer. A second caller on the same connection can find
the assignment, inspect its recorded events and request a correction. Use only disposable
synthetic materials in a trusted project. Everyone using the connection shares access. A caller
can send the answer to its own provider. This exercise grants no installation,
project write or release authority.

## Reproduce on loopback

From this checkout with Node 24.18 or newer and the locked dependencies
installed as in [Run the tests](../README.md#run-the-tests), run

```sh
node --test test/first-return.test.ts
node --test --test-concurrency=1 test/bridge.test.ts test/task-service.test.ts test/thread-reading.test.ts
```

The first command starts the [service](../src/main.ts) and
[bridge](../scripts/connection/task.ts) as separate processes in a temporary
environment. An MCP SDK client submits the two-passage comparison, disconnects
during inference, reopens the service with changed defaults and recovers
the answer. Stock Pi calls the read tool. The loopback provider supplies
known tool calls and an exact Unicode answer over 8,192 UTF-16 units, with
a peer present during cleanup. The test also drives a provider error,
length stop, shutdown and abrupt service loss. It requires no local model
account. The second command isolates lost replies, repeated pages, timeouts
and denied operations. It also compares two readers with a known event stream.

## Isolated project example

For a separately authorized trial, use an unused loopback port and a new
state directory. Keep the installed service, credentials and evidence apart.
Use an already configured local inference server. The service reads only its
loopback port and key from the same local oMLX settings as the proof. The
key stays on that host. Confirm the selected pair is offered and allowed,
the macOS pressure probe is available and the activity and idle observations
have the expected semantics before relying on them.

The following **synthetic example** creates two revision 1 files and a new
connection for a caller on the same host. Replace the example model with
the exact authorized local ID. These are test choices for Q1 and Q3.

```sh
umask 077
export TRIAL="$(mktemp -d)"
export MODEL=synthetic
export PORT=48123
node --input-type=module <<'JS'
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const { TRIAL, MODEL, PORT } = process.env;
for (const dir of ['state', 'workspace', 'pending'])
  mkdirSync(join(TRIAL, dir), { mode: 0o700 });
const workspace = join(TRIAL, 'workspace');
writeFileSync(join(workspace, 'A.txt'), 'Revision 1. The supplier sends the revised list before release.');
writeFileSync(join(workspace, 'B.txt'), 'Revision 1. The supplier sends the revised list within five days after release.');
const token = randomBytes(32).toString('base64url');
writeFileSync(join(TRIAL, 'token'), token, { flag: 'wx', mode: 0o600 });
const pair = { model: MODEL, effort: 'low' };
const task = {
  version: 1, workspace, tools: ['read'],
  duties: 'Complete one bounded TASK. Check your work and report missing inputs. Start no agents.',
  rules: 'Read only the assigned synthetic passages. Leave decisions to the owner.',
  defaults: pair, permitted: [pair], supported: [pair]
};
const client = {
  client: 'caller', project: 'timing', task,
  sha256: createHash('sha256').update(token).digest('hex')
};
writeFileSync(join(TRIAL, 'state/config.json'), JSON.stringify({
  port: Number(PORT), model: MODEL, capacity: { workers: 1, queue: 2 }, clients: [client]
}), { mode: 0o600 });
JS
node src/main.ts "$TRIAL/state"
```

Use the same absolute trial paths for the project MCP stdio registration.
The executable is Node. Its arguments match this command, with environment
references expanded before registration.

```sh
node "$PWD/scripts/connection/task.ts" "http://127.0.0.1:$PORT/task/v1/mcp" "$TRIAL/token" "$TRIAL/pending"
```

For an authorized remote connection use the trusted HTTPS origin with the
same `/task/v1/mcp` route and configure `publicHost` on the service. Only
literal IPv4 loopback with a port permits HTTP. Redirects are refused.
Use a private token file and an owner-only pending directory on the caller
host. Neither belongs inside the worker workspace. Keep the endpoint,
credential and directory stable across conversations. The private files
include briefs, attempt identities and partial results. Rotation and
retention policy are outside this example. Stop the isolated service with
SIGTERM to drain workers. Preserve any uncertain state for local review
before removing disposable inputs and state.

## What to ask the caller

> Start a new TASK with the selected model at low effort. Compare the timing
> obligations in A.txt and B.txt, revision 1. Read only those two files.
> Quote and check the material words. Identify the assumption needed for a
> conflict. Report any gaps, make no edits and leave resolution to me.

Reconnect in another conversation with the same project connection.
Ask the caller to recover the assignment, read the complete answer and
explain whether the timing conflicts. Compare “before release” with
“within five days after release” and check whether the same submission
and release are intended. Check the worker model and effort separately
from the caller's settings. Only a practitioner using the native path can
assess the handoff without manual identifiers.

| Bridge operation | Use |
| --- | --- |
| `start_task` | Send `{"brief":"Compare A.txt and B.txt at revision 1.","effort":"low","queue":true}` for a new assignment. Every new call gets a new attempt. |
| `follow_up_task` | Request a correction with a new brief and the `predecessor` and `expected_turn` from `read_thread.continuation`. |
| `recover_task` | Send `{}` after a lost reply. With several attempts the bridge lists the brief, time, last recorded state and attempt reference without sending anything. Select the intended `attempt_id` from that list. Optional `expected` must match the entire original input. |
| `find_tasks` | Search accepted work with optional `brief`, `status` and `since` filters. |
| `read_thread` | Use a returned `thread_id` to read ordered events, optionally selecting a `kind` or a single `sequence`. |
| `wait_task` | Wait for a question or completion on a returned `job_id`. Keep each observer's `position` to catch up after a disconnect. |
| `task_status` | Supply the returned `job_id` for compact status, effective settings and any reason. |
| `task_usage` | Inspect one job's ordered inference requests, compaction events and queue delay. |
| `task_result` | Supply `job_id` for the full worker answer, `complete` and `stop`. For a constrained caller request `offset: 0`, then each returned `next` until null. Positions are UTF-16 units within that immutable answer. |
| `examine_task` | Supply `job_id` to trace the worker’s claims to recorded material reads, quotation checks and gaps. |
| `direct_task` | Answer, steer or stop the active turn. Check `task_status` for the current `turn`, open question and instruction dispositions. |
| `cancel_task` | Supply `job_id`. A queued withdrawal starts no worker. Use `wait_task` for cleanup and check any outstanding effects. |

The bridge adds `recover_task` to the service's TASK operations
and supplies the service's `client_request_id` UUID from local durable
state before sending a new request. A busy or refused submission creates
no job. A timeout can leave the job running. Retry the same attempt.
A changed request under its key conflicts, including a newly explicit
default or changed queue consent. An identical retry recovers the original
thread, job and choices. A delayed refusal cannot replace a receipt
another conversation has already stored. When a refusal races a lost
success reply, the bridge uses the service's read-only `task_status` with
the exact original submission in `request`, including its key. A genuine
refusal stays refused even after capacity or permission changes. Missing
or ambiguous attempts do not create work.

Supply model and effort independently. Only an explicit project default
can fill an omission. The operator supplies supported pairs separately
from owner permissions. The service reads configuration on startup and
rechecks the frozen assignment against current policy at launch.
The [input schema](../src/brief/index.ts) also accepts sources, a
caller-checked TASK-eligible method with version, instructions and resources,
output, checks, limits, reserved choices and integrator. Omit queue or
set it false to decline waiting. The service uses the same shared ledger,
capacity limits, rotation, deadlines and supervision as the proof. Only
compatible same-model claims can run together. Unavailable pressure can
reduce concurrency and cannot lift a previous stop.

Each launch uses a fresh private Pi home, explicit provider
and effort, no ambient instructions and only the tools explicitly enabled
by the project. The configured workspace must contain only intended
synthetic materials. There is no OS sandbox. This profile uses an 8,192
token context and 2,048 output token limit. Generation can end early.
The service retains the actual returned text, stop reason and ordered
events. A complete answer is a worker claim. Check it independently.
After worker exit, `cleaning` means the service is still checking drainage.
A withdrawal shows `draining`. Unconfirmed execution or cleanup holds
the slot for local reconciliation and never replays the job automatically.
If a terminal assistant message reached the journal before interruption,
the caller can still read its text and stop reason with `complete: false`,
even if the service never recorded worker exit. An assistant message that
also requests a tool stays in history, including any preparatory text.
Its stop reason cannot turn it into an answer. A later terminal message
without a tool call can supply the answer.

Early development builds omitted tool presence from assistant events.
An unmarked event alone stays in history because the reader cannot tell
whether it included a tool call. On upgrade, the journal matches the
saved worker result to the terminal event by job, thread, launch, turn,
sequence and exact text. An older explicit worker `answer` event stores
only text, so the saved result supplies its terminal stop and completeness.

For assistant messages the stop reasons must agree unless Pi aborted
after emitting the message. That exception requires an incomplete
return and an aborted worker exit recorded for the same job. It also
applies when cleanup was interrupted. A match
preserves the answer and its completeness even if the message later
disappears. Missing history still shows as a gap. Earlier words cannot
substitute for a missing ending.

Scoped cleanup requires two consecutive observations
excluding every attributed request across all reported models. Only a
sighting on the assigned model can establish the cancellation witness.

The [six proof tools](../README.md#try-it-in-t3-code) remain at `/mcp`
with the original [bridge](../scripts/t3.ts). Without a `task` setting a
client has only the proof route. Project writes and representative
operating limits remain outside this increment. Keep the [open conditions](../execution/_Decomposition/Decomposition.md#open-issues)
for native comparison, retention, compatibility and turnover.

## Wait for a question or completion

Ask the caller to wait, show any question and bring back the complete
answer and checks. The caller takes the job reference from the receipt,
`recover_task` or `find_tasks`. Use the project bridge, for example

```json
{"job_id":"<returned UUID>","until":"input_or_completion","timeout_ms":20000}
```

The example uses both defaults. A wait observes one job and turn. It
does not start work, send a direction, reserve a worker or extend a
deadline. Each caller keeps its own position. After a disconnect, supply
the last returned `position` for this job. With no position the summary
starts at submission. A follow-up has a new job and needs its own position.
A foreign or proof job gives `not_found`. A position from another job or
operation gives `invalid_position`.

| `wait` | Caller action |
| --- | --- |
| `question` | Show the open question and expiry. Use [direct_task](#direct-an-active-task) for the answer, then resume waiting. |
| `terminal` | Use the arguments in `details` with `task_result`, `examine_task` and `read_thread`. Return the exact answer when present. Report completeness, checks, gaps, reason and outstanding effects. |
| `changed` | Inspect the new activity. A question can have appeared and closed between observations. Only an open question can take an answer. |
| `timeout` | The wait ended. If asked to keep waiting, the caller repeats the wait with the new position without asking the person to poll or resubmitting work. |

Set `timeout_ms` from 0 for an immediate snapshot to 25000 per call.
A transport timeout can lose the response. Reuse the last position
received. Set `until` to `completion` when another caller handles questions.
Set it to `change` to return on any new journal activity, even in the same
state. The first such call without a position returns immediately.
The terminal state always takes precedence.

- `status` distinguishes queued, accepted, running, waiting, draining,
  cleaning and terminal states. `changes` lists up to 32 recent state
  transitions in order. Repeated activity in one state advances the
  position. Check `changes_truncated`, `question_state` and `history`.
  Use `read_thread` with its own cursor for the ordered evidence, including
  questions and directions. The wait shows the last four direction
  dispositions and how many it omitted. Use `task_status` for all of them.
- `elapsed_ms` runs from submission through queueing to now or job end.
  Unavailable timing is null. `last_activity.at` is the journal time in
  Unix milliseconds. `through` is the thread sequence reached by this job.
  `last_event` gives its event kind when retained.
- `resources.observed_requests` counts this launch's requests observed
  waiting, prefilling or generating on the selected model. A measured zero
  means none of those requests appeared in that sample. Missing, mismatched
  or stale observations give null. Samples live in memory for at most two
  seconds and include the observation time `at` when known. A reading
  cannot prove cleanup, server idleness or token usage.
- `cleanup_pending` includes an unresolved hold. An admitted effect
  may still settle after withdrawal. Check `late_effects_possible` and the
  individual `effects`. Refer unknown outcomes to the local operator.

Exercise independent project observers, worker activity and late effects
on loopback with `node --test --test-concurrency=1 test/wait-*.test.ts`.

## Inspect usage for one turn

Ask the caller to show the requests for the original assignment or its
correction. Each has a separate `job_id` in the same thread. The caller
can find it in the receipt or use `find_tasks` after reconnecting. Call
`task_usage` on the project connection with `{"job_id":"<returned UUID>"}`.
This reads the journal without starting a worker or changing the answer.

Check `thread_id`, `turn`, `job_id`, `launch` and `model` before comparing
two returns. `status: "ok"` means the read succeeded. See `job_status` for
the work itself. A job outside the connected client and project gives
`not_found`, as does a proof job.

- Read `attempts` in order. An `invocation` can include multiple HTTP
  sends. Each measured send has a launch-local `attempt` number, with
  `request_id` and `http_status` when available. Use `sequence` and
  `result_sequence` with `read_thread` for the original entries. Compare
  these positions with the `compaction` start and end events, including
  any aborted end. A compaction alone cannot establish cache reuse.
- `total_input`, `cached_input`, `fresh_input` and `output` are token
  counts. Fresh input equals total input less cached input. Fresh cache
  writes already count once. A measured zero is meaningful. A null
  reading is unavailable. For example, 200 input tokens with no cache
  reading leave fresh input unknown.
- `queue_ms` measures submission to admission on the service clock.
  Missing or inverted endpoints give null. `first_token_ms` measures
  request creation to first generated content on the worker clock.
  `started_ms` is relative to that worker's monotonic clock. Never
  subtract timestamps across clocks or include queue time in token latency.
- A row marked `pending` can still receive a result. Read the same job
  again later. If a subsequent assistant reply, tool step or question
  shows that generation ended, a lost result gives `missing_result`.
  Older records may identify only a provider invocation, with a null
  attempt and a `missing_request` gap. A contradictory receipt gives
  `inconsistent`. A repeated request ID in one launch leaves the later
  successful response `unmatched`. An interrupted request can retain
  its observed timing.
- Check `partial`, `history` and the turn's `gaps` even when every
  displayed request has complete counts. During `cleaning`, the
  `cleanup_pending` gap means the inventory is provisional. An
  `outcome_unknown` gap means the turn's outcome remains uncertain,
  even if the operator has since released its capacity. Use `wait_task`
  to check for a current hold. Both gaps preserve the supported rows
  and neither implies another request. Report gaps alongside measured
  values and avoid inferring a total from incomplete history. Usage
  cannot settle an uncertain job or authorize release.

The [transport comparison](../test/usage-transport.test.ts) checks
synthetic frames through project HTTPS and the stdio bridge. Live provider
accounting and native caller behaviour require separate evidence.

## Find and read a TASK

For a read-only lookup from another conversation, use `find_tasks` with
`{"brief":"timing"}`. This searches the connected client and project's
journal, including active and past work. The brief filter matches literal
substrings, ignoring case for ASCII letters.
If several assignments match, compare their brief, activity time and
status with the person before selecting one. For a lost submission use
`recover_task` with the intended attempt. An empty search cannot establish
that an earlier request never reached the service.

Combine filters, for example
`{"brief":"timing","status":"completed","since":"2026-12-01T00:00:00Z"}`.
Results show the most recent activity first. The UTC lower bound is
inclusive. Repeat the filters with `next` as `cursor` until `next` is null.
The search keeps its original view across pages. Start a fresh search to
see later activity. Use `task_status` for current status and `task_result`
for the worker's answer and completeness.

To inspect evidence, send the returned thread reference to `read_thread`.
For example, the project bridge accepts
`{"thread_id":"<returned UUID>","kind":"tool_result","assemble":true}`.
Omit `kind` for all events, or request a specific `sequence`. Both search
and history take an optional `limit` of 1 to 100 items, default 20.
A page can be shorter to accommodate large entries.

- Keep each reader's position separately. Repeat the same thread and
  filters with `next` as `cursor` until null. Retain the last `position`
  as the cursor for later changes. Retry a lost page from the last
  position actually consumed. Crossed positions can give
  `invalid_position`. An inaccessible thread gives `not_found`.
- A large event can occupy several pages. On the bridge, `assemble:true`
  from an event boundary joins the fragments of that event. Continue
  following `next` for later events. For explicit paging or direct HTTP,
  omit `assemble`. Join `fragment.text` for the same sequence in
  `offset` order through `total` UTF-16 units, then parse the JSON once.
- Check `history` for `present`, `empty` or `missing`. Missing history
  indicates a gap even if the answer was saved separately. Session
  inspection is independent. `present` means a matching Pi session was
  observed. `uncertain` includes a file that could not be found or read.
  Only explicit expiry evidence gives `expired`, exercised here with an
  injected fixture. None of these observations authorizes continuation.
  Reads launch no worker and add nothing to the prompt.

## Use revisioned materials

A caller can ask for a local comparison without copying the collection
into the conversation. For this synthetic exercise, put the exact
revision on the first line of each UTF-8 text file, for example
`Revision: 02`. Use a line feed or CRLF. The header counts as line 1.
Revision labels are strings. The label `02` differs from `2`. The original
plain assignment example above does not require this convention.

> Compare the notice periods in A.txt revision 1 and B.txt revision 02.
> Check both quotations and tell me what still needs a decision.

The caller can translate this into the following `start_task` arguments.
The method here is an invented example. Resolve any supplied method
against the project or caller's trusted source, confirm that its declared
roles include TASK, check its version and supply its instructions and
applicable resources. Never mark an ineligible method as eligible.
Dispatch validates the declaration. It has no independent method registry.

```json
{
  "brief": "Compare the notice periods and identify any assumptions.",
  "materials": [
    {"path": "A.txt", "revision": "1"},
    {"path": "B.txt", "revision": "02"}
  ],
  "requiredTools": ["read"],
  "method": {
    "name": "Notice comparison",
    "version": "2.1",
    "taskEligible": true,
    "instructions": "Compare each notice period separately with the supplied minimum.",
    "resources": ["Minimum: 5 business days"]
  },
  "output": "Return a JSON object with findings, checks and gaps. Give each finding a claim and citations with path, revision, line and exact quote.",
  "checks": ["Confirm whether the same submission is intended."],
  "limits": ["Read only the named passages. Make no edits."],
  "integrator": "Caller"
}
```

- `materials` names one revision per relative workspace path. For two
  revisions in the same turn, give each its own file. When a list is
  supplied the worker can read only those paths. `sources` remains a
  free-text reference list. It does not enforce a revision.
- The project enables `read` and, when questions are wanted, `ask`.
  `requiredTools` declares dependencies and grants no permissions.
  A wrong revision withholds the file contents. The worker should finish
  independent checks, identify the missing input and use `ask` when
  available. Relay the question and answer it with `direct_task`.
- A reply can clarify a gap. It cannot prove the worker read a file.
  Unread required materials, unresolved read failures or missing tools
  leave a normal return incomplete with `materials_incomplete`. Read the
  partial answer and the retained checks. No new turn starts automatically.
- For a correction, send the new list explicitly to replace the previous
  list. Omission keeps the previous read restrictions and permits use of
  saved evidence without a new read. The updated bridge stores material
  attempts separately so older clients can still recover their original
  assignments.

## Examine a correction

Use `examine_task` with the original `job_id` and then the correction's
`job_id`. Each view belongs to one turn. The `predecessor` identifies the
previous contribution. Both `examine_task` and `read_thread` report `history`
for the whole thread. A missing event makes the examination `partial`, even
when a follow-up used earlier material without a new read. The retained
answer can still be `complete`. Use `task_result` for its full wording.
Plain answers remain readable. For automatic quotation checks ask for a
JSON answer of this form, with all three arrays present.

```json
{
  "findings": [{
    "claim": "The amendment moves the deadline if the submission is the same.",
    "citations": [
      {"path": "A.txt", "revision": "1", "turn": 1, "line": 2, "quote": "before release"},
      {"path": "A.txt", "revision": "2", "line": 2, "quote": "after release"}
    ]
  }],
  "checks": ["Compared the timing words."],
  "gaps": ["Confirm the identity of the submission."]
}
```

1. Compare the worker's claims, reported checks and open gaps in
   `worker` with `checks.quotations`. The latter compares literal text
   with the named line in the recorded read. A citation defaults to its
   answer's turn. Supply `turn` for an earlier read and `operation` to
   distinguish multiple reads of the same path. Ambiguous or absent
   evidence cannot establish a match.
2. Follow `source.call` and `source.result` as separate `sequence` values
   in `read_thread` with the returned `thread_id`. Inspect the requested
   path, actual revision and entire passage. A quotation that occurs on
   the line can still omit a qualification. Neither the current file nor a
   later revision replaces the earlier tool result.
3. Inspect `files` for the union of the two turns' declared paths.
   `changed` and `unchanged` compare the full recorded texts, including
   revision headers. `initial` identifies an original observation.
   `unchecked` means the two readings needed for comparison were
   unavailable. These are observations of inputs, never claims of edits.
4. Check `gaps`, `partial`, `checks.recorded` and `checks.missing`.
   A requested check without an independent journal record remains
   missing even if the worker reports it as done. Dispatch's quotation
   checks cover only the quoted text. The person integrating the work
   decides whether a conclusion follows and what to accept. Refer
   uncertain operations to the [local operator](operations.md#inspect-and-reconcile-on-the-mac).

```sh
node --test --test-concurrency=1 test/materials.test.ts test/examine.test.ts
```

## Continue a completed TASK

For a correction, find the original job, read its result and check the
thread. Keep the identifiers in the caller. Use the latest
`read_thread.continuation` to identify the job and turn that the correction
would follow. If `available` is true and that is the intended predecessor,
send the project bridge a `follow_up_task` request such as

```json
{"predecessor":"<job UUID>","expected_turn":1,"brief":"Reconsider the start date using the evidence already read."}
```

A follow-up takes the same assignment fields as `start_task`. Omissions
use current owner defaults. A compatible request must resolve to the
previous model and effort and remain permitted and supported. For a direct
service request include a fresh `client_request_id`. The bridge persists
the attempt before sending. After an uncertain reply use `recover_task`
with the intended attempt. Repeating either submission tool through the
bridge expresses new intent. Older bridges can still recover independent
assignments and read both answers. Use the updated bridge to recover
follow-up attempts.

The winner gets its own `job_id`, the same `thread_id` and the next
`turn`. Only one successor can claim a predecessor. A competing caller
gets `conflict` with `stale_predecessor`. Recheck the thread before taking
further action. An exact retry recovers its original receipt and selections
even after defaults change. Changing the target, queue choice or any
assignment field under that key conflicts.

Read each job's answer with its own `task_result`. The thread's event
sequence and each reader's positions span turns. On a fragmented event,
`job_id` identifies the event's job even when `continuation.predecessor`
has advanced. Check the job, turn and origin on each event.

### When continuation is unavailable

The current assessment describes the stored predecessor. Dispatch checks
the requested selection and rechecks compatibility at launch, including
after queueing. A refusal before admission creates no job. A later
incompatibility leaves the admitted job and its reason visible through
`task_status`. Read the earlier answer separately and let the person decide
whether to start fresh with `start_task`. There is no automatic replacement.

| Example reason | Meaning |
| --- | --- |
| `predecessor_incomplete` | The latest job has no completed return. An active job may still receive a receipt for an operation already granted. |
| `direction_unconfirmed` | A direction lacks a confirmed receipt. |
| `reconcile_locally` | Execution, cleanup or an operation has an unknown outcome, or a grant remains outstanding after the worker can no longer report its result. Keep the hold for local review. |
| `history_changed`, `session_unverified` | The journal no longer matches the saved turn, or an older job lacks the binding required for resume. |
| `session_missing`, `session_expired`, `session_mismatch`, `session_unavailable` | The session is absent, explicitly expired, different or inaccessible. No retention period is implied. |
| `workspace_changed`, `tools_changed`, `instructions_changed` | Workspace identity, ordered tool definitions or required instructions changed. |
| `model_changed`, `effort_changed`, `provider_changed` | The worker selection or provider profile differs. |
| `context_too_large` | The worker could not make a smaller checkpoint that preserved the visible evidence within its estimated input budget. |
| `agent_retry_changed`, `provider_retry_changed`, `compaction_changed` | Pi's effective startup settings differ from the authorized profile. |

Pi can create a session when given a missing identifier or path.
Dispatch stages an exact copy of the bound session in the worker's private
home. It compares Pi's loaded messages, effective settings and ordered tools
with the expected context and checks the original again before prompting.
The worker appends a verified suffix only to the existing file. If
withdrawal reaches the worker before that append, the saved session stays
unchanged. A late answer remains incomplete with an `aborted` stop. An
append failure leaves the outcome uncertain. The journal records a new
resume binding only for a completed job. A new
provider process can process the entire saved conversation without
repeating the earlier tool actions. This establishes no cache hit.

Exercise the competing callers, restart, missing sessions, effective
settings and unresolved operations on synthetic fixtures with

```sh
node --test --test-concurrency=1 test/continuation*.test.ts test/bridge.test.ts test/task-pi.test.ts test/pi-effects.test.ts
```

### Resume with a cold provider

A compatible turn keeps its system instructions and ordered tool
definitions. The new request appends to the saved Pi conversation.
Instruction identity stays with the steering message. Changing the
material list takes effect on the new turn. A different model, tool
definition or role can prevent continuation.

Automatic Pi compaction and retries stay disabled. On verified resume,
Dispatch checks the last completed assistant response's recorded context
use alongside the estimated new prompt and the output allowance. If
prior use is unavailable, Pi keeps the full context. When space is
short, Dispatch requests manual Pi compaction on the staged copy.
The extension records the ordered roles, visible text, tool calls and
results, storing identical text blocks once and omitting private thinking
from this projection. It rebuilds from the original entries each time.
Dispatch verifies the checkpoint and loaded messages before prompting.
If the preserved projection cannot fit or shrink the estimated context,
the worker refuses the turn. The journal and previous transcript remain
available. A pending steer still requires an observed delivery.

Read `kind: "compaction"` in `read_thread` for the Pi start and end events.
The [prefix comparison](../test/prefix.test.ts) and
[compaction comparison](../test/compaction.test.ts) use stock Pi with a
synthetic provider. They compare ordered request bodies, corrections and
operation counts after simulated eviction and a separate endpoint restart.
They establish no rendered-token match, cache hit or savings. The ordinary
interruption and hold rules still govern incomplete work.

## Direct an active TASK

The example above enables only `read`. To let the worker request help in
an authorized synthetic exercise, include `ask` in the project tool list
before starting the service. For example, use `tools: ['read', 'ask']`.
A brief cannot grant tools. The original proof route has its own controls.

Use `find_tasks` and `task_status` from either caller on the same connection.
When the worker calls `ask`, status becomes `waiting`. Show the person the
question text and keep the identifiers in the caller. The question's
`expires_at` is an absolute time in milliseconds since the Unix epoch.
This exercise allows 90 seconds for the answer, capped at the job deadline.
The first answer accepted before expiry closes the question. At expiry
Dispatch requests withdrawal and continues to account for cleanup.

Use `direct_task` with the returned `job_id` and `turn` as `expected_turn`.
Generate a fresh `instruction_id` UUID for each new intent. The following
are separate examples of arguments for the same active turn.

```json
{"job_id":"<job UUID>","expected_turn":1,"instruction_id":"<new UUID>","action":"steer","text":"Check both quotations against the source."}
```

```json
{"job_id":"<job UUID>","expected_turn":1,"instruction_id":"<new UUID>","action":"answer","question_id":"<open question UUID>","text":"Use revision 1."}
```

```json
{"job_id":"<job UUID>","expected_turn":1,"instruction_id":"<new UUID>","action":"stop"}
```

- An answer addresses one question. Identical words in another question
  still require a fresh question reference and instruction.
- Steering waits for the next point at which Pi takes input. For the first
  steer omit `after`. For each later steer set `after` to the previous
  observed steer's instruction ID. Competing callers cannot replace a
  pending steer. Steering does not answer a question.
- Stop initiates withdrawal. Check the job through `draining` to a terminal
  state and inspect any effects. A worker's receipt of stop cannot establish
  cleanup. The existing `cancel_task` also remains available by job ID,
  including for queued work.

After a lost reply repeat the exact command with the same instruction ID.
The service returns its recorded disposition without sending it again.
A changed retry or competing instruction returns `conflict`. A wrong turn
or unknown question gives `stale`, an expired question gives `expired`
and a closed delivery point can give `too_late`. An inaccessible job
gives `not_found`. None of these commands starts a successor.

The `directions` list in status shows accepted instructions in submission
order. Read `kind: "direction"` in `read_thread` for the submitted text and
worker observations. Submission order can differ from observation order.
For example, while Pi waits for a tool result it can queue a steer, receive
the answer and then read the steer.

| Disposition | Evidence |
| --- | --- |
| `submitted` | The journal committed the instruction. |
| `queued` | Pi queued the steer or the worker published a reply for the question tool. |
| `observed` | The question tool accepted the matching reply, Pi emitted the exact steering message, or the worker acknowledged the stop. This does not establish compliance or job success. |
| `undelivered` | The worker exited or recovery closed the turn without a matching observation. Receipt is unconfirmed. There is no automatic replay. |

Run the following checks for two project callers, a separate denied scope,
stock Pi and a controlled worker with a synthetic clock.

```sh
node --test --test-concurrency=1 test/direction.test.ts test/direction-pi.test.ts
```

## Synthetic tool effects

The project can enable `read`, `ask`, both or neither. There is no
project mutation tool to qualify. The following checks inject a separate
synthetic writer into a disposable stock Pi run and exercise its journal
with independent SQLite connections.

```sh
node --test --test-concurrency=1 test/effects.test.ts test/pi-effects.test.ts
```

Each invocation, including a nested call, needs its own committed grant
before the writer acts. Withdrawal blocks new grants. An admitted operation
may still finish. The worker's request in history records its intent.
The job's `effects` list shows admitted operations and their individual
states, `in_flight`, `applied`, `failed` or `unknown`. The independent
writer observes grants before appending, even in the interruption tests.

An unresolved receipt at exit or restart holds capacity and requires local
review. The tests use independent writer evidence to settle one operation
at a time. Only a separate confirmation of safe cleanup can release the
hold. Neither step makes the job successful. There is no remote operation
to resolve an effect or release capacity. The proof marker and this
synthetic writer establish no evidence for a real project write.

## When Pi cannot discover a project server

In the T3 Code 0.1.18 trial, two fresh Pi conversations did not discover
the registered server's tools. Registration and an SDK connection alone
do not establish automatic discovery. A Pi caller with a command tool
can use the [single-call MCP client](../scripts/connection/call.ts).
It starts the same stdio bridge for each command and prints just the
structured result. It adds no server or project settings.

Prepare one private launcher outside the worker's workspace for the
project. Set the same endpoint, token file and pending directory as in
the registration. For example, substitute the absolute paths and port
once in this executable script.

```sh
#!/bin/sh
exec /absolute/path/to/node /absolute/checkout/scripts/connection/call.ts \
  http://127.0.0.1:48123/task/v1/mcp /private/trial/token /private/trial/pending
```

Give the caller the launcher path. The caller sends one JSON object on
standard input through its command tool, with no per-task file or human
terminal step. An example using the project's model default follows.

```sh
/absolute/path/to/dispatch-call <<'JSON'
{"name":"start_task","arguments":{"brief":"Compare A.txt and B.txt at revision 1. Check both quotes and state the assumption needed for a conflict. Leave resolution to the owner.","effort":"low"}}
JSON
```

After losing a reply or reconnecting, use the same launcher with
`{"name":"recover_task","arguments":{}}`. Never repeat `start_task` for
recovery. Wait with `{"name":"wait_task","arguments":{"job_id":"<returned UUID>"}}`.
The caller can use the returned job reference directly in
`{"name":"task_result","arguments":{"job_id":"<returned UUID>"}}`.
For usage detail send
`{"name":"task_usage","arguments":{"job_id":"<returned UUID>"}}`.
A command timeout or `unavailable` leaves receipt uncertain. When the
caller host limits displayed output, follow the explicit page positions.
Keep command output in the trusted project. A trial using this client
exercises Pi's command tool and MCP independently of native discovery.

The example uses loopback. For HTTPS, the bridge process must trust
the service certificate. The pinned SDK's default stdio environment
does not pass `NODE_EXTRA_CA_CERTS` from the single-call launcher to
the bridge. The HTTPS fixture supplies its disposable CA directly to
the bridge process.
