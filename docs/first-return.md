# A read-only TASK through one project connection

The first increment accepts a plain assignment, runs an independent stock
Pi session, and returns its answer. Use only disposable synthetic materials
in a trusted project. Everyone using the connection shares access. A caller
can send the answer to its own provider. This exercise grants no installation,
project write or release authority.

## Reproduce on loopback

From this checkout with Node 24.18 or newer and the locked dependencies
installed as in [Run the tests](../README.md#run-the-tests), run

```sh
node --test test/first-return.test.ts
node --test --test-concurrency=1 test/bridge.test.ts test/task-service.test.ts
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
and denied operations.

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
| `recover_task` | Send `{}` after a lost reply. With several attempts the bridge lists the brief, time, last recorded state and attempt reference without sending anything. Select the intended `attempt_id` from that list. Optional `expected` must match the entire original input. |
| `task_status` | Supply the returned `job_id` for compact status, effective settings and any reason. |
| `task_result` | Supply `job_id` for the full worker answer, `complete` and `stop`. For a constrained caller request `offset: 0`, then each returned `next` until null. Positions are UTF-16 units within that immutable answer. |
| `cancel_task` | Supply `job_id`. A queued withdrawal starts no worker. During cleanup check status until resolution or `unknown`. |

The service offers the same four job operations. The bridge adds recovery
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

Each launch uses a fresh private Pi working directory, explicit provider
and effort, no ambient instructions, and either the relative-path read
tool or no tools. The configured workspace must contain only intended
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
whether it included a tool call. An older saved terminal result remains
readable when consistent with the recorded events.

Scoped cleanup requires two consecutive observations
excluding every attributed request across all reported models. Only a
sighting on the assigned model can establish the cancellation witness.

The [six proof tools](../README.md#try-it-in-t3-code) remain at `/mcp`
with the original [bridge](../scripts/t3.ts). Without a `task` setting a
client has only the proof route. TASK history search, follow-ups, project
writes, usage reporting and representative operating limits remain outside
this increment. Keep the [open conditions](../execution/_Decomposition/Decomposition.md#open-issues)
for native comparison, retention, compatibility and turnover.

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
recovery. The caller can use the returned job reference directly in
`{"name":"task_result","arguments":{"job_id":"<returned UUID>"}}`.
A command timeout or `unavailable` leaves receipt uncertain. When the
caller host limits displayed output, follow the explicit page positions.
Keep command output in the trusted project. A trial using this client
exercises Pi's command tool and MCP independently of native discovery.
