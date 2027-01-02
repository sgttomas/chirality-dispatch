# Chirality Dispatch

[Dispatch Agent 0 startup](init-prompt.md) · [Project instructions](AGENTS.md)

The [product requirements](docs/PRD.md) describe how practitioners can
direct their own local models through independent Pi TASK workers from
T3 Code. [PR #1](https://github.com/sgttomas/chirality-dispatch/pull/1)
records acceptance of the complete PRD at `3acbfd9`. Its original draft
heading remains part of the accepted text.

[PR #3](https://github.com/sgttomas/chirality-dispatch/pull/3) records
acceptance of the [division of work](execution/_Decomposition/Decomposition.md)
with both audit corrections. The [product structure](execution/PRODUCT_STRUCTURE.md)
describes the target. Find a contribution in the
[register](execution/_Decomposition/Deliverables.csv) and follow the
[query guide](AGENTS.md#query-guide) to its scope and inputs.

The [first read-only TASK](docs/first-return.md) uses an opt-in project
connection to send a plain brief, find its thread and retrieve the complete
worker answer. [Thread reads](docs/first-return.md#find-and-read-a-task)
include ordered events and changes since a previous read.
[Waiting](docs/first-return.md#wait-for-a-question-or-completion) lets
each caller observe questions, progress and completion across disconnects.
[Active directions](docs/first-return.md#direct-an-active-task) let another
caller on the same connection answer a question, steer the current job
or request withdrawal and check what reached the worker.
[A follow-up](docs/first-return.md#continue-a-completed-task) gets a new job
in the same thread after Dispatch verifies the journal and the saved Pi
session. Each job keeps its own answer.
[Cold recovery](docs/first-return.md#resume-with-a-cold-provider)
preserves evidence across provider restarts and records Pi compaction.
[Revisioned materials](docs/first-return.md#use-revisioned-materials)
let the worker check local passages and ask for missing inputs.
[Examine a correction](docs/first-return.md#examine-a-correction) to compare
both contributions with the recorded reads and see which checks are missing.
[Evidence inspection and reconciliation](docs/operations.md#inspect-and-reconcile-on-the-mac)
remain local operator commands. The [turnover checklist](docs/operator-turnover.md)
covers reduced capacity, interruption and disposable rollback.
The [caller compatibility matrix](docs/caller-transition.md) compares
the proof and project registrations on one service, including recovery
and earlier evidence. Installed consumers remain unverified under Q4.
[Tool effect tests](docs/first-return.md#synthetic-tool-effects) use a
separate synthetic writer available only to the test harness.
Run `node --test test/first-return.test.ts` after the locked install to
exercise the service, stdio bridge and stock Pi with loopback inference.

The instructions below apply to the separate synthetic proof. It returns
verified counts and keeps raw proof answers on the Pro.

## Running proof

Dispatch lets a T3 Code agent assign a fixed, synthetic engineering register check to a
fresh local Pi worker on a Mac. The worker uses oMLX. The caller can disconnect and
retrieve the verified counts later. Version 0.3 runs independent assignments
concurrently while keeping each interactive session in order. The Pro is
configured for three workers with a shared queue.

[Contract and acceptance cases](docs/contract.md) · [Interactive review](docs/phase2.md) · [Qualification record](docs/qualification.md) · [Operations](docs/operations.md)

[Phase 4 results and operating limits](docs/phase4.md)

## Try it in T3 Code

In the Dispatch project, ask an agent with the chirality-dispatch MCP tools to do the following.

> Submit a new demo-01 register check in lookup mode with a unique client_request_id.
> Remember the returned job_id. Use get_job to retrieve the verified result and evidence_id.

Each tool takes one JSON object. For the interactive sequence start with mode `review`.

| Tool | Input | Behaviour |
| --- | --- | --- |
| `submit_job` | `{"client_request_id":"proof-20261231-001","packet":"demo-01","mode":"lookup"}` | Returns a job ID immediately. Replace the request ID for new work. Reuse it after a lost reply. |
| `get_job` | `{"job_id":"<returned UUID>"}` | Reads the same record from any connection with the same client and project credentials. |
| `cancel_job` | `{"job_id":"<returned UUID>"}` | Requests withdrawal. Check get_job for the outcome. |
| `steer_job` | `{"job_id":"<review UUID>","focus":"basis"}` | While waiting, narrow the active review to basis or revisions. |
| `answer_job` | `{"job_id":"<review UUID>","selection":"exclude_r4"}` | Resolve the select_records question with all_records or exclude_r4. |
| `follow_up` | `{"job_id":"<review UUID>","client_request_id":"follow-up-001","action":"recheck"}` | Queue a fresh check of both categories on the selected records. Returns a separate job and evidence ID. |

`inline` supplies the four synthetic records directly and disables all tools.
`lookup` requires one call to `lookup_register`, which reads the same records
from memory and takes no arguments. No user-provided prompt, path or model enters Pi.
A full check should report one missing basis and two revision conflicts.

For an interactive demonstration, start a review, read its question, queue a recheck,
steer to basis, then answer exclude_r4. The first job should report one missing basis.
The recheck should also report the one remaining revision conflict. Only checked
categories appear in findings. See [Phase 2](docs/phase2.md) for the live evidence
and the simulated operation cases.

To queue work when all slots are reserved, include `"priority":"normal"` in
`submit_job` or `follow_up`. Other choices are `background` and `urgent`.
A queued job has its own ID. Read or cancel it like an active job. Priorities
apply within each project. Omit priority for immediate submission or a busy
response. A follow-up to a running review still waits on its parent.

A busy response reserves nothing. A conflict means an incompatible retry or
a second choice for an already reserved step. Check an unavailable or timed-out submission by repeating the
same request. An unknown outcome requires local reconciliation. Completion is retrieved
by the caller. There is no native T3 child thread, completion notification or automatic
engineering approval.

## Run the tests

Use Node 24.18 or newer and OpenSSL on macOS or Linux. Node executes the TypeScript source directly.
The tests use real Pi 1.12.0 with a loopback model fixture. They require no API account.

```sh
npm ci --ignore-scripts
npm run check
npm test
DISPATCH_SLOW_PROOF=1 node --test test/pi.test.ts
```

The optional final command exercises a model response delayed by 61 seconds.
See [operations](docs/operations.md) for the live checks.

### Compare synthetic request observations

```sh
node --test --test-concurrency=1 test/usage*.test.ts test/task-usage.test.ts test/request-*.test.ts test/supervision.test.ts test/compaction.test.ts
```

For each TASK launch, the [Pi extension](src/pi/extension.ts) observes
local completions requests at Node's HTTP client and reads parsed stream
frames before Pi normalizes them. The journal pairs `measurement` events
by launch and request ordinal. An invocation can span several attempts.
Missing boundaries and interrupted requests leave gaps. The worker's
monotonic clock measures milliseconds from request creation to the first
observed generated text, reasoning or tool payload. Queueing, headers and
empty deltas supply neither endpoint.

The [stream comparison](src/inference/usage.ts) preserves supported
fields and measured zero. Fresh input equals total input less cache reads.
Writes already count as fresh input. Missing or conflicting fields leave
dependent counts unavailable. The fixtures compare these observations
with independent loopback requests. They exercise retries only in a
disposable profile rejected by normal startup verification. The worker
still requires independent exit and drainage evidence.

Use [`task_usage`](docs/first-return.md#inspect-usage-for-one-turn) with the
job ID to read one turn through project HTTPS or stdio. The view keeps
attempts in journal order and shows compaction and queue delay separately.
Live field coverage, timing and rendered-token evidence
remain open under [Q5](execution/_Decomposition/Decomposition.md#open-issues).

## Check the setup

From the repository root use Git, zsh, Python 3.12+ with PyYAML, the
[verified Library](AGENTS.md#library-selection) and the Node dependencies
installed above. These local comparisons leave the hosted workflow unchanged.

```sh
export CHIRALITY_LIBRARY="${CHIRALITY_LIBRARY:-$HOME/dev/chirality-library-releases/library-v5.4.0}"
python3 -B tools/check_entry.py
python3 -B tools/check_setup.py
python3 -B tools/test_setup.py
python3 -B tools/check_activation.py
python3 -B tools/test_activation.py
```

The setup check compares the full register with local scopes, checklists,
declarations and order. Inspect the actual verification entries, evidence and
conditions separately. To derive an individual review checklist, run

```sh
python3 -B "$CHIRALITY_LIBRARY/tools/scope_of_work/derive_review_checklist.py" \
  execution/PKG-02/DEL-02-03/ScopeOfWork.md
```

The activation check reads current contents at Git-tracked paths. Stage new
files before checking. It compares ownership, static TypeScript references,
test discovery, comment hygiene and workflow step purposes. The proof and
exercise readers now use the journal. Review dynamic calls, SQL, configuration,
comment meaning and actual caller behaviour separately. The controls exercise
wrong results in memory. Keep native comparison, practitioner validation and
representative load measurement separate from the loopback suite.

## Design

The project-scoped [T3 transport](scripts/t3.ts) reads a private local token file
and carries MCP messages over HTTPS. The [listener](src/http.ts) authenticates each
request. The [ledger](src/ledger.ts) stores the accepted input before dispatch,
records results and enforces shared SQLite reservations across clients.
[Dispatch](src/dispatch.ts) owns the assignment lifetime independently of HTTP.
A separate [process group](src/worker.ts) runs [Pi RPC](src/pi-runner.ts) with
a fresh home. A small [extension](src/lookup.ts) fixes the role and tool surface.
[Verification](src/register.ts) checks the exact record IDs before exposing counts.

Both paths are limited to trusted synthetic inputs. A restricted tool list and a clean environment
do not provide an operating system sandbox. The trusted worker runs as the logged-in user.
Real project data and project writes are outside both exercises. Only the
opt-in TASK route accepts a plain assignment and project tool settings.

## Licence

Chirality Dispatch is available under the [MIT License](LICENSE).
The shared project instructions include material from Chirality Library,
also distributed under the [MIT License](docs/library-license.md).
