# Phase 1 qualification

31 December 2026 UTC. Scope was the four-record synthetic demo-01 packet.
The test client ran on Linux with Node 26.15.1. The service ran as a macOS user
LaunchAgent with Node 24.18.0, Pi 1.12.0, oMLX 0.8.9 and Qwen4-35B-A3B-oQ8e-mtp.
The service uses authenticated Streamable HTTP over private tailnet HTTPS.

## What ran

| Check | Observation |
| --- | --- |
| TypeScript checks | Passed on Linux and macOS. |
| Automated suite | Nine tests passed on both hosts, including real Pi and a loopback model, withdrawal during a stream, two clients, scope checks and restart recovery. |
| Long inference | A simulated endpoint delayed the response by 61 seconds. Pi completed once and verification passed. |
| Live model, inline | A temporary loopback recorder forwarded one body unchanged to oMLX. The system message was exactly 107 characters. The request had zero tools and contained 886 bytes. |
| Live model, lookup | Two requests, 871 and 1,364 bytes. Both carried the same 107-character role and only lookup_register. The second included the tool result. One successful lookup. |
| Input control | Both initial requests contained just the role and generated assignment. Neither included T3 instructions or parent history. The capture inspected the HTTP request before oMLX applied any chat template. |
| Correctness | R2 lacked a basis. R3 and R4 had revision conflicts. Both modes passed exact-set verification. MCP returned counts and opaque IDs. |
| Remote clients | Two independently authorized MCP clients shared one running service. A second client saw busy on submission and could neither read nor cancel the first client's job. The first reconnected and recovered the same ID and result. |
| Cancellation during live inference | After oMLX reported an active request, the client requested cancellation. The ledger recorded draining, an aborted Pi turn, process group exit, server idle and cancelled. |
| Restart and turnover | Stopped the idle service and confirmed launchd restarted it with a new PID. Retrieved an earlier completed result with the same evidence ID over HTTPS. The local evidence command reproduced its counts. |
| T3 registration | Registered the project and MCP command. Read back the saved executable and arguments and ran them with the official MCP SDK client. Tool discovery, lookup submission and retrieval passed. |
| Access | An unauthenticated HTTPS request returned 401. The service listens on loopback. The HTTPS route is tailnet only. |

The initial authenticated capture failed because the Pi provider configuration used a bare
variable name. The corrected provider uses Pi's dollar-prefixed interpolation. The loopback
test now verifies the authorization header. No credential is recorded in the request body
captures.

## Remaining boundary

The existing T3 conversation did not load a newly registered tool. Verification used
the exact saved command through the MCP SDK. A fresh project agent invoking the tools
through T3's own tool picker remains unobserved. The two-client test used SDK clients
with distinct credentials. Two conversations sharing the configured project token
share the same authority.

The automated crash case reopens a database with an unfinished assignment.
The live daemon restart was idle. No live power loss or hardware failure was induced.
The idle check uses the server-wide active, waiting and loading counts. It cannot
attribute an oMLX request to a specific process. Another workload may delay release
or require local reconciliation. No OS sandbox, confidentiality qualification for
customer data, throughput claim or production write authority follows from these tests.

The private ledger and temporary capture files stay on the service host. They are
excluded from source control. See [operations](operations.md) for local inspection.
