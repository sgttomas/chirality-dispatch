---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-01-04
package_id: PKG-01
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-001, SOW-002, SOW-007, SOW-008, SOW-019, SOW-025, SOW-035, SOW-037, SOW-038, SOW-040, SOW-052, SOW-072]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-003, OBJ-005]
---

# DEL-01-04 · Caller recovery

## Purpose and Objective Traceability

A caller can recover an interrupted assignment without asking the practitioner to copy an ID or repeat the brief.

[PRD](../../../docs/PRD.md) · D-01, D-04, D-06, D-07 and First trial

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-003, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Project transport, pending request record and reconnect tests.

Use project stdio and the scoped service. The client persists attempt identity before sending. Include follow-up requests in this comparison once DEL-04-02 supplies the operation. Use a sample envelope before then. Include a registration example compatible with the service example. WORKING_ITEMS carries the first native comparison after hint 6 under Q6 and Q8.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-20, IF-24, IF-25, IF-26 and IF-28

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Recover only the intended submission (SOW-001, SOW-002, SOW-007, SOW-008, SOW-035, SOW-037, SOW-038, SOW-040, SOW-072).
- **AC-001** — Each new assignment or follow-up has a distinct durable pending attempt within its connection before sending. Explicit recovery reuses its key across a shim restart. Changed content conflicts. Neither identical words nor transport IDs identify a retry. Ambiguity starts nothing.

- **REQ-002** — Recover the whole response (SOW-019, SOW-025, SOW-052).
- **AC-002** — Persist the correct read position across disconnects. A timeout leaves the job observable and the assembled final response contains every part exactly once in order.

- **REQ-003** — Carry the first observable comparison (SOW-001, SOW-007, SOW-019).
- **AC-003** — From Pi-backed T3 the practitioner can commission the two-passage comparison, reconnect, read the qualified answer and explain the potential conflict with the intended worker settings.

## Production and Verification Method — Praxeology

Carry the brief and results across T3 reconnects and retry ambiguous submission with its original key. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Use the caller registration example in C, compare its invocation with the matching service example and check both old and new registrations. Submit two identical new briefs concurrently. Check both pending records before dispatch, lose the replies, restart the bridge and change defaults. On ambiguous intent show brief, time and status for both with zero sends. Explicitly recover each original job and pair independently. Vary model, effort and queue consent under that key. Verify conflict, no extra launch, foreign denial and a distinct job for explicit new intent. Check the old invocation and keep credentials out of messages.

- **VER-002** — Executable check — Cut the stream before, within and after the last qualification. Reopen twice and compare with the full independent fixture text, including repeated identical chunks. Check one execution and no duplicate or missing text.

- **VER-003** — Judgment by the practitioner with WORKING_ITEMS — Using H and PRD lines 111–130, compare both quotations and the same-submission assumption, confirm the effective pair and observe recovery without a terminal or manual key. If the native path is unavailable, report the comparison as unexamined even if SDK checks pass.

## Governing Values and Decisions — Axiology

Reduce reconnection effort while preserving the distinction between a retry and intentionally repeated work.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-002, OBJ-003, OBJ-005 | REQ-001 | AC-001 | VER-001 | Attempt ledger compared with service jobs |
| OUT-001 | OBJ-002, OBJ-003 | REQ-002 | AC-002 | VER-002 | Ordered delivery trace and execution count |
| OUT-001 | OBJ-001, OBJ-002, OBJ-003 | REQ-003 | AC-003 | VER-003 | Practitioner account and cited comparison |
