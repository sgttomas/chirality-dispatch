---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-02-03
package_id: PKG-02
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-012, SOW-052, SOW-054, SOW-056, SOW-061, SOW-073, SOW-074]
package_objective_refs: [OBJ-001, OBJ-003, OBJ-004, OBJ-005]
---

# DEL-02-03 · Worker lifetime

## Purpose and Objective Traceability

A caller can lose contact without losing supervision. A finished child alone cannot establish that its inference has drained.

[PRD](../../../docs/PRD.md) · D-02, D-09 and System boundary

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Supervisor, activity adapter and process tests.

The supervisor binds each launch to the admitted model and effort. It reports exit and upstream observations separately to coordination. Pressure observation belongs to MOD-07. Scheduling and the decision to release the durable claim remain outside the process probe.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-04, IF-12, IF-14, IF-17, IF-29, IF-34 and IF-35

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Keep the worker supervised across disconnect and abort (SOW-012, SOW-052, SOW-054, SOW-073, SOW-074).
- **AC-001** — The frozen pair reaches the intended launch. Losing a client does not abort it. Withdrawal requests abort and accounts for remaining group members. Sequenced compaction, operation and request events cross IPC intact.

- **REQ-002** — Account for every attempt before scoped release (SOW-056, SOW-061, SOW-074).
- **AC-002** — Establish complete attempt attribution or demonstrate provider retries are effectively disabled and account for every original request. Require group exit and confirmed drainage. If attribution is uncertain require independent cleanup evidence such as server-wide idle after exit, otherwise report a hold for local reconciliation.

- **REQ-003** — Bound the pressure command (SOW-073, SOW-074).
- **AC-003** — The macOS probe distinguishes valid pressure levels from timeout, nonzero exit, malformed, missing or stale output. Unavailable observations confer no extra admission or release authority.

## Production and Verification Method — Praxeology

Supervise a selected launch independently of transport and report exit and inference cleanup separately. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Drive P with a selected pair and known event sequence. Disconnect the caller, then separately cancel while a child delays exit. Compare emitted and received events by kind, order and identity. Check group state independently and reject a clean result while any member lives.

- **VER-002** — Executable check — Count attempts at loopback independently of hooks. Lose a response before headers, keep its work active, complete a retry and another request beside a real peer. Three attempts with two balanced IDs must not yield clean. Confirm enabled versus disabled retry counts against actual attempts. With complete IDs and global idle withheld, try an idle wrong model, inconsistent activity counts, then a matching request still waiting, prefilling or generating. Reject clean in each case. Repeat with missing, duplicate and unbalanced records, late activity and cancellation. Require a hold without independent drainage, then verified release under idle or complete attribution with a remaining peer.

- **VER-003** — Executable check — Inject command results for normal, warning, critical and each failure mode through IF-35. Check the sysctl pressure key, bounded wait, parsed value and missing state separately. Reject silent normal on error. Confirm command semantics on the chosen macOS version before native reliance under Q6.

## Governing Values and Decisions — Axiology

Release proven capacity promptly without guessing which requests belong to a peer.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-003, OBJ-004, OBJ-005 | REQ-001 | AC-001 | VER-001 | Launch, event and exit trace |
| OUT-001 | OBJ-001, OBJ-003, OBJ-004, OBJ-005 | REQ-002 | AC-002 | VER-002 | Server attempt population versus receipts, sightings, exit and cleanup verdict |
| OUT-001 | OBJ-001, OBJ-004, OBJ-005 | REQ-003 | AC-003 | VER-003 | Probe cases, timing and host confirmation |
