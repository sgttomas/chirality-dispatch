# Operating the proof

## Server

Run the checked-out code as the logged-in user on a Mac with oMLX running locally.
Use a fixed Node 24.18+ install and run `npm ci --ignore-scripts` in the app folder.
The deployed layout uses `~/.local/share/chirality-dispatch/app` for code and
`~/.local/share/chirality-dispatch/state` for private data. Keep that state directory
outside the checkout, owned by the service user and mode 0700. Never commit a token.

The service reads the local port and inference key from the existing
`~/.omlx/settings.json`. Only the loopback OpenAI-compatible endpoint is used.
The worker receives that inference credential in its restricted environment.
It receives no Dispatch bearer or T3 settings. Use only the trusted, pinned code
and synthetic packet. This uses the existing oMLX credential, with the authority
of that credential.

Example private `state/config.json` with placeholders to replace on each
installation. Use the exact owner-selected model ID configured in oMLX.
The proof takes this setting from the service configuration for all jobs.

```json
{
  "port": 42631,
  "capacity": {"workers": 3, "queue": 16},
  "publicHost": "your-mac.your-tailnet.ts.net",
  "model": "<local model ID>",
  "clients": [
    {"client":"t3","project":"synthetic","sha256":"<64 lowercase hex digits>"}
  ]
}
```

Provision each client separately. Generate the token on the client machine using a
private directory. Copy just its digest and the chosen client and project labels into
the service configuration. This example refuses to overwrite an existing token.

```sh
umask 077
mkdir -p ~/.config/chirality-dispatch
python3 - <<'PY'
from pathlib import Path
import secrets, hashlib
file = Path.home() / ".config/chirality-dispatch/t3.token"
token = secrets.token_urlsafe(32)
with file.open("x") as out:
    out.write(token)
print(hashlib.sha256(token.encode()).hexdigest())
PY
```

The authenticated client and project form the scope. T3 conversations using
the same registration share access to jobs in that scope, including control
of a waiting review. The proof has no conversation-specific permissions.
Use distinct scopes and credentials to test separation. Change or remove a
digest and restart the idle service to rotate or revoke a token. Protect the
whole account and its backups.

For an interactive run, use `npm start`. For a persistent service, install from the
app directory and choose one unused tailnet-only HTTPS port. Verify that the chosen
port is free before adding it. Keep all unrelated Serve routes in place.

```sh
bash scripts/install-mac.sh
tailscale serve --bg --https=42631 http://127.0.0.1:42631
tailscale serve status
launchctl print "gui/$(id -u)/local.chirality.dispatch"
```

The LaunchAgent runs during the user's login session. Sleep, logout or loss of
network may interrupt availability. The service does not start oMLX. Do not
enable a public listener. Credentials are required even from loopback.

## Operating limits

The [Phase 4 qualification](phase4.md) covers one to four slots for the
model, host and synthetic workload recorded there.
The deployment uses three and a 16-entry general queue. Omitting capacity on a
fresh configuration selects one slot and zero general waiting entries. Set workers
between 1 and 4 and queue between 0 and 128. Keep one service per ledger.

The scheduler samples macOS pressure and oMLX activity. At 90% of oMLX's soft
memory limit, new admissions contract to a single slot. OS warning or critical
pressure, non-OK oMLX pressure or reaching the soft limit pauses starts.
In the current source, missing or stale readings limit admission to at most
one and cannot raise a lower ceiling, including after restart. Existing work is
allowed to drain. Repeated cleanup uncertainty, high latency, other large
workloads or longer prompts warrant reducing the configured cap to one or two.
A missing request ID may require waiting for global idle. Check held jobs before
increasing capacity. Do not release an uncertain reservation to raise throughput.

### Capacity rollback

1. Quiesce submitters. Inspect active and queued work locally using
   `sqlite3 -readonly ../state/dispatch.sqlite "SELECT id,status,held FROM jobs WHERE held=1 OR status='queued'"`.
   Allow admitted operations to settle. Cancel only authorized waiting jobs and
   reconcile any uncertain outcomes. Preserve the private state and configuration.
2. Set only `capacity` to `{"workers":1,"queue":0}` in the private config.
   Keep existing client scopes and credentials. Run
   `launchctl kill SIGTERM "gui/$(id -u)/local.chirality.dispatch"`.
   KeepAlive restarts the service. Check the new PID and read
   `SELECT workers,queue FROM limits` on the local ledger. A smaller limit
   does not discard previously queued work.
3. Verify a single lookup and its evidence. To roll back the executable as well,
   stop the idle service, retain the current ledger and sessions, and restore the
   preserved 0.2 app and its matching configuration. The old binary requires no
   queued or held work and does not accept the capacity field. Never overwrite a
   newer ledger with the pre-upgrade snapshot without accounting for later work.

### Repeating the tests

Use an isolated checkout while the service and other oMLX clients are idle.
These commands run actual inference outside the installed dispatcher's reservations.
All three scripts require the exact model ID recorded in the
[Phase 4 measurements](phase4.md#measurements). Check the qualification
configuration against that ID before running them. The scripts reject
other models even when the service accepts their configuration.
Use a private qualification state folder with the same configuration and a copy
of a quiescent ledger. Keep outputs local. The pair test aborts only its own worker.

```sh
node scripts/pair.ts "$STATE_DIR"
node scripts/projects.ts "$STATE_DIR"
node scripts/bench.ts "$STATE_DIR" 3 24
```

For warm tests, load the Phase 4 model first. Use limits 1 through 4 and then reverse
order. Check memory and results between batches. For a separate cold observation
run `node scripts/bench.ts "$STATE_DIR" 1 cold` only with the model already
unloaded. The script does not unload any model.

## T3 Code

This registration serves the six proof tools. For TASKs, use the
[project registration](first-return.md#isolated-project-example). Check
the [caller compatibility matrix](caller-transition.md) for tested
combinations, certificate limits and the outstanding installed inventory.

Register a project MCP command named `chirality-dispatch` using the absolute Node
executable and three arguments. Supply the absolute path to `scripts/t3.ts` on the
client, the private HTTPS URL ending in `/mcp`, and the absolute path of the client's
0600 token file. Keep the token itself out of T3 arguments and settings. The shim
uses the official SDK transports. Closing it leaves the independent service alive.
Open a fresh project conversation to load a new registration.

```sh
node scripts/stdio-proof.ts "$MCP_URL" "$TOKEN_FILE"
npm run prove -- "$MCP_URL" "$FIRST_TOKEN_FILE" "$SECOND_TOKEN_FILE"
```

The second exercise requires two distinct authorized scopes and a free slot. Its last
request tests cancellation during execution or startup. Adjust CANCEL_DELAY_MS to
change timing. An already finished request cannot be cancelled. Neither command
deletes recorded jobs.

## Inspect and reconcile on the Mac

```sh
cd ~/.local/share/chirality-dispatch/app
node scripts/evidence.ts ../state
node scripts/evidence.ts ../state "$EVIDENCE_ID"
node scripts/evidence.ts ../state "$JOB_ID"
```

The local reader opens the private ledger read-only. With no identifier it
lists recent jobs. Supply either identifier for a single report. Keep the
output on the operator host. It includes launch events and any local
reconciliation evidence.

For a completed proof, check `recordMatches` and `verified` against the
saved packet. Unchecked categories stay omitted. A missing packet cannot
select the default exercise. A failed comparison exits nonzero. TASK
answers carry no proof verdict. For these jobs inspect the recorded thread,
turn, launch, model, effort, predecessor and individual effects. A claim,
when available, gives queue order and times. Earlier records can lack
tickets or turns. A cancelled follow-up that never left the queue can
still identify its original review after a replacement takes its place.
The reader checks the queue and cancellation records and the scoped
parent chain. This exception applies only to local inspection.

Read `session` separately. A missing local copy, uncertain lookup and a
matching session have different meanings. An assignment without session
intent can show `none`. Neither the evidence reader nor the benchmark
and project readers recover or release jobs by reading them.

SQLite uses WAL. Take a consistent SQLite backup for turnover, keeping the backup
under the same access restrictions. For interactive review also retain the private Pi session directory at
`state/sessions/<session_id>`. It contains local history. A database backup
alone can reproduce the evidence but cannot resume the conversation. Back up
both while quiescent. The proof has no automatic retention policy.

A five-minute job deadline is independent of client timeouts. On cancellation the
supervisor requests abort, allows five seconds for shutdown, then terminates any
remaining process group. It checks process exit and
request-specific release through oMLX activity, falling back to global idle when
necessary. Unconfirmed release holds the affected slot as unknown. Never retry such an assignment
under a new ID until someone accounts for it. After a crash, inspect the recorded
launch PID and its process group, check oMLX activity, and confirm the absence of
outstanding work before using the following local-only command.

```sh
node scripts/reconcile.ts ../state "$JOB_ID" --confirmed-exited
```

The command checks the exact recorded launch. When the journal names
a model for the job, the proof launch must match it. Both the group and its
leader must have exited. The inference server must independently report
zero active requests, waiting requests and loading models, including
peers. The journal rechecks launch and receipt evidence before releasing
the hold once. Missing, conflicting or unavailable evidence leaves the
reservation in place. The job keeps its original status, including
`unknown`. Release does not repeat any action or certify an answer.

For an unresolved TASK operation, inspect the actual writer's independent
record first. If that evidence establishes an outcome, supply one private
JSON record on standard input for the exact grant. Include `job`, `thread`,
`turn`, `launch`, `operation`, `name`, the matching `parent` for a nested
operation, `outcome` (`applied` or `failed`) and a nonempty `evidence`
description. Omit the summary's `status` field. Keep the record in private
operator storage. The current exercise has only a disposable synthetic
writer.

```sh
node scripts/reconcile.ts ../state "$JOB_ID" --resolve-effect < "$PRIVATE_RECEIPT"
```

This settles only that operation. Verify each outcome separately, then
use the exit confirmation above when all release conditions hold.
Do not infer an outcome from a missing ordinary receipt. Only the
registered proof simulation can resolve an admitted marker through
presence or absence in its own database after exit and drainage.
The simulated writer records its result and any marker in one transaction.
A lost receipt has an `unknown` result and a marker. An interruption
after admission but before that transaction leaves neither. If the
recorded action, admission, result or marker disagree, the reader reports
`recordMatches: false` and release is refused. Preserve the evidence for
local investigation.

A cancelled job can carry an applied effect. Neither command is an MCP
operation. No real project writer is qualified here.

For a temporary live request audit while the service is idle, run
`node scripts/capture.ts ../state` locally. This uses actual inference capacity.
Quiesce submissions first since the recorder runs separately from admission.
It captures synthetic JSON bodies and local results under a new private
`capture-*` directory, without request headers. The recorder closes at the end.
Normal execution has no recorder.

## Run the interactive proof

Use the same client arguments as above. The first command performs a steered review
and a queued recheck through the project transport. The second withdraws a question
with a pending successor. Omit DISPATCH_STDIO for a direct HTTPS client.

```sh
DISPATCH_STDIO=1 node scripts/interactive.ts "$MCP_URL" "$TOKEN_FILE" review
node scripts/interactive.ts "$MCP_URL" "$TOKEN_FILE" withdraw_question
```

A new session can also use the exercise `unsteered`. Save the last completed
job ID of a chain. Supply that ID as the fourth argument for `recheck`,
`simulate_apply`, `cancel_admitted`, `simulate_failure` or
`simulate_lost_receipt`. Each adds one successor. A failed, cancelled or
unresolved job ends that chain. The lost receipt case intentionally holds the
slot until local reconciliation. Run it only with access to the operator command.
A question can wait up to 90 seconds within the five-minute execution deadline. A disconnected
client can reconnect to answer. No other prompt or control is accepted.

## Stop or replace the service

Check for held jobs before changing code. Stop the private route and service, then
preserve the state. These commands address only this installation and port.

```sh
tailscale serve --https=42631 off
launchctl bootout "gui/$(id -u)/local.chirality.dispatch"
```

Unregister the project MCP command when retiring the installation. No automatic
uninstall removes evidence or credentials.
