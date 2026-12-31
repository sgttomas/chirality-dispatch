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

Example private state/config.json, with placeholders to replace on each installation.

```json
{
  "port": 42631,
  "publicHost": "your-mac.your-tailnet.ts.net",
  "model": "Qwen4-35B-A3B-oQ8e-mtp",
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

The authenticated principal and project form the scope. Use distinct labels and
credentials to test separation. Change or remove a digest and restart the idle
service to rotate or revoke a token. Protect the whole account and its backups.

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

## T3 Code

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
```

This reads the private SQLite ledger, rechecks the answer against the saved input
and reports the event history. It never sends evidence to the cloud.
SQLite uses WAL. Take a consistent SQLite backup for turnover, keeping the backup
under the same access restrictions. The proof has no automatic retention policy.

A five-minute job deadline is independent of client timeouts. On cancellation the
supervisor requests abort, allows five seconds for shutdown, then terminates any
remaining process group. It checks for process exit and polls the local server for
idle. Unconfirmed release holds the slot as unknown. Never retry such an assignment
under a new ID until someone accounts for it. After a crash, inspect the recorded
launch PID and its process group, check oMLX activity, and confirm the absence of
outstanding work before using the following local-only command.

```sh
node scripts/reconcile.ts ../state "$JOB_ID" --confirmed-exited
```

It rechecks server idle, records the operator decision and releases only an unknown
reservation. Its outcome remains unknown.

For a temporary live request audit while the service is idle, run
`node scripts/capture.ts ../state` locally. This uses actual inference capacity.
Quiesce submissions first since the recorder runs separately from admission.
It captures synthetic JSON bodies and local results under a new private
`capture-*` directory, without request headers. The recorder closes at the end.
Normal execution has no recorder.

## Stop or replace the service

Check for held jobs before changing code. Stop the private route and service, then
preserve the state. These commands address only this installation and port.

```sh
tailscale serve --https=42631 off
launchctl bootout "gui/$(id -u)/local.chirality.dispatch"
```

Unregister the project MCP command when retiring the installation. No automatic
uninstall removes evidence or credentials.
