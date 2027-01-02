# Operator turnover

**Keep installed replacement on hold.** Use this checklist on disposable
synthetic state. Lowering capacity keeps the current program and evidence.
Restoring an earlier program requires a separate compatibility decision.
Neither exercise authorizes an installation, a live request or deletion.

## Inventory

1. Pause new work from every caller, including local automation and pending
   retries. Record the time, service PID, app revision and lock, Node and Pi
   versions, state path, private configuration and provider references.
   Include the service account, launch arguments, route and trust settings.
   Keep this inventory, outputs and backups private on their respective hosts.
2. Compare the [server setup](operations.md#server) with each registration
   below. The service runs `node src/main.ts "$STATE_DIR"` on loopback, one
   instance per ledger. Use the intended absolute Node and app paths, an
   owner-only state directory and separate private caller storage. Match
   the credential digest and client/project scope without printing secrets.
   Expand the script names below to absolute paths. For remote access match
   the service's `publicHost` and verify HTTPS trust in each bridge process.

| Caller | Absolute Node arguments in order | Check |
| --- | --- | --- |
| [Proof](operations.md#t3-code) | `scripts/t3.ts`, trusted HTTPS URL ending in `/mcp`, 0600 token file | Six tools. Service `model` selects proof inference. |
| [Project](first-return.md#isolated-project-example) | `scripts/connection/task.ts`, trusted HTTPS URL ending in `/task/v1/mcp`, 0600 token file, 0700 pending directory | Eleven service tools plus bridge recovery. Only literal `http://127.0.0.1:PORT` also works for a local project. Match the version 1 `task` policy, workspace, rules, duties, tools and supported and permitted pairs separately from defaults. |

3. From the current app root set `STATE_DIR` to the absolute private state
   directory. Use known `JOB_ID` and `EVIDENCE_ID` values for the last two
   commands. Omit the timings line for a pre-ticket database. These reads
   start no recovery. Capacity here comes from the configuration on disk.
   A running process can still have old limits or a lower pressure ceiling.
   Run inspection on working state or a disposable copy. Keep the protected
   originals closed.

```sh
node --input-type=module - "$STATE_DIR" <<'JS'
import { config, database } from './src/config.ts'
import { EvidenceReader } from './src/journal/evidence.ts'
const { capacity } = config()
const reader = new EvidenceReader(database)
try {
  console.log({ capacity, queuedOrHeld: reader.live() })
  console.table(reader.timings())
} finally {
  reader.close()
}
JS
node scripts/evidence.ts "$STATE_DIR"
node scripts/evidence.ts "$STATE_DIR" "$JOB_ID"
node scripts/evidence.ts "$STATE_DIR" "$EVIDENCE_ID"
```

4. Repeat both single reads per job. Compare job and evidence IDs, scope,
   request key and exact input including omissions, thread, turn, predecessor,
   selection, model and effort, claim times and sequence, status, reason,
   hold, launch, events, effects, receipts, findings and session. Use original
   submission records and scoped caller reads for fields absent locally.
   Compare full TASK results, completion, history and continuation separately.
   Keep pending attempts, refusal records and partial pages with their original
   endpoint and credential. A pending `recover_task` can **submit** work.
   Use reads only during inspection.
5. The recent list stops at 20. Timings cover ticketed jobs only. The live
   flag also checks older holds and queued work. Reconcile against the
   independent list of all retained IDs. Stop if that list is incomplete,
   the observations disagree or an earlier record cannot be checked.
   Separate reads can race. Repeat after quiescence and compare with the
   frozen copy.

## Reduce capacity and recover

| Observation | Operator action |
| --- | --- |
| Queued | Keep the original ticket. No worker yet. A queued withdrawal starts none. Check dependencies and the ten-minute limit from submission. |
| Accepted, running or waiting | Count the reservation. A question gets at most 90 seconds within five minutes from admission. A caller wait (TASK default 20 seconds, maximum 25) or disconnect changes neither limit. |
| Draining or cleaning | Inspect worker exit, request drainage and every admitted operation. Cancellation can suppress a late answer while an effect still applies. |
| Held, even with an ending recorded | Count it against capacity. Preserve unknown outcomes. Never infer safe release from a timer, PID alone, missing receipt or a new service PID. |

- [ ] On wake, reread after the scheduler checks elapsed wall time. Check
  expired questions, queue expiries, peers and pressure independently.
  Do not answer an expired question or start a replacement for uncertain work.
- [ ] For a planned reduction allow active work to settle. Pausing callers
  does not pause queue promotion. SIGTERM requests withdrawal of active work
  and waits for cleanup. A stop can interrupt a newly admitted job. If that
  risk is unacceptable, wait for quiescence. Save the original configuration.
- [ ] Change only `capacity` to `{"workers":1,"queue":0}`. Validate it with
  the inventory command. For a separately authorized macOS restart the
  [installer](../scripts/install-mac.sh) sets KeepAlive. Use
  `launchctl kill SIGTERM "gui/$(id -u)/local.chirality.dispatch"` and
  `launchctl print "gui/$(id -u)/local.chirality.dispatch"`. Verify a new PID,
  matching paths and a fresh `Dispatch ready` in the private service log.
  For a foreground run wait for exit before starting the same command again.
- [ ] Compare the inventory immediately. A smaller queue limit restricts new
  general requests. Existing eligible tickets survive. Dependent proof
  follow-ups have separate places. At one slot, even one unresolved hold
  blocks new starts. Check admission order and launches before reopening intake.
  Restore a higher limit only after checking holds, pressure and workload.
- [ ] After abrupt loss, previously active work that might have run becomes
  unknown and stays held. A dependent proof successor can be cancelled.
  Authorized, never-launched TASK reservations can resume within their
  original deadline. Check for removed access, changed context or expiry.
  Never replay an uncertain operation.
- [ ] Follow [local reconciliation](operations.md#inspect-and-reconcile-on-the-mac).
  Resolve each unknown TASK operation from independent writer evidence.
  Keep the hold until the recorded process and group have exited and the
  local release check confirms global idle, including peers. Normal worker
  cleanup can use request-specific evidence. Recheck the original status
  and receipts after release. Stop on refusal or missing evidence. For
  example, an interrupted proof reservation without a recorded launch
  stays held even if no process is visible.

## Rollback example

1. Before changing executables, require a complete inventory and no queued
   work, holds, outstanding effects or unexplained attempts. If any remain,
   keep the current evidence and reconcile locally. For a planned offline
   copy, [stop the route and service](operations.md#stop-or-replace-the-service)
   after quiescence. KeepAlive makes a signal alone unsuitable for this.
2. Preserve the latest state and the earlier snapshot separately. Pair each
   app and configuration with a consistent SQLite backup, all session files
   and matching caller stores at the same quiet point. Never copy just the
   database file from a live WAL database. The rehearsal closes all writers
   and readers before copying the whole tree. Record file lists, permissions
   and digests. Keep protected sources offline. Use a new independent copy
   for **each** probe, including startup, which can change the database.
3. Compare the entire copy with its source inventory **before opening any
   reader**. Even a read-only inspection of a closed WAL database can create
   `-wal` and `-shm` files without changing the database bytes. Preserve
   those files. Inspect only the working copy.
4. Compare the candidate with the latest inventory **before startup**.
   Recompute the relative file list and SHA-256 digests under `state/sessions`
   and compare them with the paired inventory recorded at quiescence.
   Keep this check separate from SQLite sidecars. Stop for any missing,
   extra or changed session file. A session can show `present` and its
   database record can verify even when the saved conversation has changed.
   Also stop for later jobs, even completed ones, changed events or receipts
   under the same ID, changed scopes or mismatched configuration. Preserve
   both sets for a separate recovery decision. Never overwrite later work
   or combine unrelated database and session versions.
5. Check the [compatibility matrix](caller-transition.md) against each
   retained format, script, parser, caller and registration. For example,
   0.2 at `5db8a4d` rejects both `capacity` and a client's `task` key.
   With matching proof-only configuration it started on a pre-ticket
   control but failed creating its single-slot index on a throwaway copy
   with two holds. **Never use the proof-only 0.2 executable with a database
   containing TASK jobs.** It lacks TASK route separation even if removing
   configuration fields lets it start on an idle copy.
6. For a compatible disposable restore use the same recorded absolute Pi
   working paths in an isolated environment. Keep the original workspace
   identity for TASK continuation. A new directory at the same path may
   fail this check. Never rewrite session headers. Repeat inspection and caller
   checks after startup. Only then exercise new synthetic controls on that
   copy. Compare all earlier reports again and verify source digests.
7. Record differences and any undocumented steps. Under [Q2 and Q4](../execution/_Decomposition/Decomposition.md#open-issues)
   the owner and operator still need separate horizons for finding work
   (scope, IDs and attempt records), reading it (journal, answers and
   evidence) and resuming it (matching session, workspace and policy).
   Inventory every installed consumer and resolve compatibility before
   replacement. Keep unknown uses on hold.

## Rehearsal checklist

Run from the repository root with [locked dependencies](../README.md#run-the-tests).
The fixtures supply their own temporary state, credentials and loopback peers.

```sh
node --test --test-concurrency=1 test/turnover-capacity.test.ts test/turnover-restore.test.ts
node --test --test-concurrency=1 test/admission.test.ts test/restart.test.ts test/withdrawal.test.ts test/reconciliation.test.ts
node --test --test-concurrency=1 test/legacy.test.ts test/usage-transport.test.ts test/first-return.test.ts
```

- [ ] At 3 workers and 16 general places find one waiting question, a running
  peer, an unknown writer with one applied and one unresolved operation,
  and one queued job. Advance the clock to question expiry. After stop and
  reopen at one worker and zero general places expect a failed question,
  two holds and the same ticket.
  Releasing the peer alone still blocks admission. Resolve the writer,
  independently prove cleanup and check one promotion with the original
  settings. Both unknown jobs retain their status.
- [ ] Reject each unsafe copy. On the paired restore verify the saved packet
  gives two missing bases and one conflict, the narrowed review gives only
  one missing basis and a new lookup gives one missing basis and two
  conflicts. Check denied controls, same-key recovery, changed-input conflict
  and no extra inference. The legacy recheck excluding R4 gives one of each.
- [ ] Check both tool lists, crossed routes, the same TASK attempt, complete
  answer and session, then compare every earlier ID and receipt. Record
  model calls independently. The combined caller test uses controlled
  worker replies. The separate Pi tests use a loopback model.

Separate Linux probes used the current service at `a7539be`. One restored
a closed database, session, configuration and pending store at the original
paths. Both stdio programs used HTTPS with an explicit test CA. The earlier
proof and TASK recovered without another model request. The 0.2 comparison
above used three fresh copies of a four-job fixture (one historical, two
held, one queued). The automated tests need only the current checkout
and its dependencies.

These Linux fixtures simulate elapsed time and interrupt disposable processes.
Actual sleep, macOS pressure, launchd, Tailscale, installed trust, native
callers, live inference and operator acceptance remain untested here.
