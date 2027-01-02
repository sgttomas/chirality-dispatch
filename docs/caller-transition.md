# Caller compatibility on one Dispatch service

**Keep replacement on hold.** The two registrations coexist in the
synthetic comparison. [Q4](../execution/_Decomposition/Decomposition.md#open-issues)
remains open because the operator has not identified the installed
consumers, their configurations or their retained records. A successful
read of one old job cannot establish compatibility for the installation.

This is the fixture portion of [DEL-06-03](../execution/PKG-06/DEL-06-03/ScopeOfWork.md).
The service under test is based on `e133ebc`. The [proof expectations](../test/legacy.ts)
come from DEL-06-01 at `cb822c9`. The proof client, bridge and three
caller commands are unchanged from the E1 reference at `11c1d7c`.
Both E1 and this service report package version `0.3.0`. Record the
source revision as well as the package version when comparing consumers.

## Reproduce the comparison

Use a repository checkout with the [locked dependencies](../README.md#run-the-tests).
These tests create temporary credentials, journals and loopback services.
They need no installed service, real records or model account.

```sh
node --test --test-concurrency=1 test/usage-transport.test.ts test/legacy.test.ts test/task-service.test.ts test/bridge.test.ts
node --test --test-concurrency=1 test/evidence.test.ts test/reconciliation.test.ts test/history.test.ts test/task-usage.test.ts
```

The [combined comparison](../test/usage-transport.test.ts) uses the real
MCP listener, SDK clients, both stdio programs, one ledger and controlled
worker responses. It discards the two HTTPS submission replies after the
server handles them, checks the saved identities before retrying and
compares the recovered jobs with that inventory. One client and project
use the same request key on both routes. The proof and TASK jobs have
different identities and each executes once. The proof caller recovers
the original evidence ID. The project caller reads all 18 attempts in
order. The separate [proof](../test/legacy.test.ts) and
[project](../test/first-return.test.ts) comparisons exercise stock Pi
1.12.0 with a loopback model. The combined fixture alone does not test
model behavior.

## Caller and registration matrix

| Consumer and boundary | Exercised result | Limits |
| --- | --- | --- |
| [Proof SDK](../scripts/client.ts) over HTTPS and [original stdio command](../scripts/t3.ts) with the HTTPS `/mcp` URL and private token file | Both expose exactly `submit_job`, `get_job`, `cancel_job`, `steer_job`, `answer_job` and `follow_up`. Inline and lookup give one missing basis and two conflicts. A basis-only answer omits the unchecked category. Rechecking after excluding R4 gives one of each. | Fixed packet and choices only. Changing input or priority under a used key conflicts, including changing omitted priority to explicit normal. |
| [Project service](../src/service/catalogue.ts) at `/task/v1/mcp` and [project stdio](../scripts/connection/task.ts) with the URL, private token file and private pending directory | Both expose `start_task`, `follow_up_task`, `direct_task`, `cancel_task`, `find_tasks`, `read_thread`, `wait_task`, `task_status`, `task_result`, `examine_task` and `task_usage`. Only the bridge adds `recover_task`. The queued TASK survives a bridge restart and can be withdrawn while a proof question remains open. | The service takes an explicit submission key. The bridge manages that key locally. The [project guide](first-return.md) covers the different arguments, full answer assembly and loopback HTTP exception. A proof-only credential receives no TASK access. |
| [Route separation](../test/task-service.test.ts) and [reconnects](../test/mcp.test.ts) | A proof ID on the TASK route, a TASK ID on the proof route and inaccessible IDs give `not_found` on the corresponding reads and controls. Wrong operation names fail discovery or invocation. Unknown names, extra scope arguments and free-form proof inputs are rejected. Both MCP text and structured results are checked for disclosure. | Same-scope conversations share control. The tests distinguish other clients from other projects. The proof returns checked counts and opaque IDs. Authorized TASK reads can return the worker's full text. |
| [Pending submissions and answers](../test/bridge.test.ts) | The bridge reads version 1 `.attempt`, `.followup` and `.materials` records. A delayed `.refusal` cannot replace a committed receipt. Ambiguous recovery submits nothing. Interrupted Unicode answers resume from saved `.page` positions. | Recovery depends on the same endpoint, credential and local directory. An older bridge that reads only `.attempt` cannot discover the newer record types. |
| Earlier project stdio clients against the current service | A separate HTTPS comparison opened the five-tool bridge at `eee7bc5`, the eleven-tool bridge at `7124f22`, the current bridge and then the first bridge again. All recovered the same first-turn job, status and exact 10,820 UTF-16-unit answer including its last qualification. One fixture worker ran. | Only the current bridge offered `task_usage`. This case used a plain assignment, shared pending storage and the same dependency lock. It did not exercise newer assignment features through older clients. |
| Pi-backed and cloud-backed T3 | The project protocol accepts the same inputs from SDK clients across conversations simulated by reconnects. The [earlier proof qualification](qualification.md) records native proof use on its tested version. | Neither native TASK caller was exercised here. SDK discovery cannot establish native discovery, rendering, host cancellation or provider behavior. Earlier Pi discovery limits are recorded in the [caller guide](first-return.md#when-pi-cannot-discover-a-project-server). |

### Command and trust checks

Separate disposable command runs used Linux, Node 26.15.1, the locked
MCP client 2.6.0, stock Pi and a synthetic inference endpoint. The service
offered both catalogues. These checks did not contact an installed host.

- [`prove.ts`](../scripts/prove.ts) passed inline, lookup, denied access,
  reconnect with the same key and cancellation over HTTPS. It receives
  the first receipt before reconnecting. The combined test separately
  exercises an undelivered reply.
- [`interactive.ts`](../scripts/interactive.ts) passed review, unsteered
  review, question withdrawal, recheck, simulated application, simulated
  failure, cancellation after admission and a lost simulated receipt over
  HTTPS. Cancellation after admission preserved the applied effect. A lost
  receipt left both job and effect unknown.
- [`stdio-proof.ts`](../scripts/stdio-proof.ts) with `--command` and the
  disposable CA supplied to the child passed lookup. The SDK also drove
  review and recheck through the proof bridge with explicit child trust.
  With `NODE_EXTRA_CA_CERTS` set only on the parent, default
  `stdio-proof.ts` and `DISPATCH_STDIO=1` interactive review failed TLS
  before any HTTP call or launch. Other interactive stdio modes were not
  tried with this setup.
- The [single-call project launcher](../scripts/connection/call.ts) works
  on loopback HTTP in the project tests. The SDK's default stdio environment
  omits the parent's `NODE_EXTRA_CA_CERTS` here too. Both HTTPS bridge
  fixtures give the test CA directly to the bridge. Endpoints trusted
  through an installed trust store remain unexamined.

## Configuration and evidence matrix

| Surface or retained format | Compared behavior | Unresolved combinations |
| --- | --- | --- |
| [Service configuration](../src/config.ts) and [startup](../src/main.ts) | [Proof-only startup](../test/restart.test.ts) omits capacity and uses the default one worker and no general queue. [TASK startup](../test/first-return.test.ts) uses a version 1 policy, one worker and two waiting places. A separate parser check accepted the [proof example](operations.md) with synthetic substitutions and a mixed configuration. It rejected repeated credentials, a different TASK version and inconsistent policies for one scope. | The [macOS installer](../scripts/install-mac.sh) invokes Node with the service entry and state directory. Its launch environment, hostnames, trust and effective model settings were not exercised. The [0.2 executable](operations.md#capacity-rollback) rejects the `capacity` field. Use its matching configuration for rollback. |
| [Local evidence command](../scripts/evidence.ts), earlier SQLite jobs and events without turns or tickets | Job and evidence IDs reproduce the stored packet's **two missing bases and one conflict** before and after reopen. Missing input, an omitted finding or a substituted ID fails verification. The same saved packet survives new TASK work. | [Earlier shapes](../test/legacy.ts) are synthetic reconstructions. No inference replay or claim about every historical database. |
| [Interactive evidence](../test/evidence.test.ts), JSON turns, simulated markers and paired Pi sessions | The paired copy resumes the original review. Removing the session alone preserves the saved verification and marker. A cancelled queued child needs corroborating queue, scope, cancellation and parent records. | A readable journal alone cannot resume a session. The copied session comparison preserves the original working directory. |
| [TASK v1 history](../test/history.test.ts), [earlier saved answers](../test/task-service.test.ts) and [usage](../test/task-usage.test.ts) | Reopen binds earlier answers to corroborating endings. Missing history stays visible. Old payload hooks supply no physical attempt count. Local TASK evidence reports identity and individual effects with null proof verdicts. | Missing or unverified sessions and changed tool schemas can block [continuation](../test/task-pi.test.ts). Strict parsers of single-job evidence from `11c1d7c` must allow the added `reason` and `session` fields, plus `claim` when a ticket exists and `task` for TASK jobs. |
| [Benchmark](../scripts/bench.ts) and [project](../scripts/projects.ts) readers | [Reader tests](../test/evidence.test.ts) cover claim order and times, cancelled queue entries, release categories and held jobs without tickets. | No inferred pre-ticket timing. The qualification programs, [pair](../scripts/pair.ts) and [capture](../scripts/capture.ts) were not run. They require separate live authority. |
| [Local reconciliation](../scripts/reconcile.ts) | [Disposable comparisons](../test/reconciliation.test.ts) check recorded launch, process and group exit, independent idle, outstanding operations and one-time release. Only proof simulation can use marker absence. Resolving a TASK operation and releasing a hold are separate. The job can remain unknown afterward. | No remote release command. Local command callers must handle a refused check and distinguish operation outcomes from job outcomes. |

## Remaining operator evidence

Before any replacement recommendation, the operator needs a private
inventory of the actual commands and versions, endpoint and credential
references, caller and project mappings, trust configuration, pending
stores, result parsers, automation, databases and paired sessions. Match
each consumer and retained format to an exercised row and record any
difference or missing case. Keep secrets and record contents private.
Unidentified uses, unresolved incompatibilities and unexamined installed
formats keep replacement on hold. This comparison establishes neither a
safe rollback nor a native caller qualification.
