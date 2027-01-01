---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-02-05
package_id: PKG-02
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-034, SOW-054, SOW-055, SOW-056, SOW-060, SOW-061, SOW-071, SOW-097]
package_objective_refs: [OBJ-002, OBJ-003, OBJ-004, OBJ-005]
---

# DEL-02-05 · Effect accounting

## Purpose and Objective Traceability

A person deciding whether to commission more work can distinguish job cancellation from a tool change that still took effect.

[PRD](../../../docs/PRD.md) · D-05, D-09 and D-13

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-002, OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Operation journal, hook, receipt channel and fault tests.

Bind each operation to a job, turn and tool call, including nested calls. The operator reconciles uncertain outcomes. Q9 requires evidence for each supported kind of mutation. The simulated register is evidence only for that simulation.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-09, IF-10, IF-11, IF-14, IF-17 and IF-30

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Require admission before a change (SOW-054, SOW-055, SOW-060).
- **AC-001** — A tool must await a durable grant. A refusal, stale turn or cancellation before the grant cannot mutate. A granted operation may finish after job withdrawal.

- **REQ-002** — Keep outcomes independent through recovery (SOW-034, SOW-055, SOW-056, SOW-061, SOW-071, SOW-097).
- **AC-002** — Each operation retains its own outcome. A missing result remains unknown with capacity held. Reconciliation can settle a change without declaring job success. Neither restart nor cache recovery repeats a tool.

- **REQ-003** — Establish the limits of operation evidence (SOW-055, SOW-056).
- **AC-003** — A supported state-changing tool has an observable admission point and adequate evidence to resolve each claimed effect. Otherwise retain uncertainty and escalate locally.

## Production and Verification Method — Praxeology

Record operation admission before mutation and retain independent outcomes after withdrawal. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — In P, enumerate intended calls independently and capture all synthetic mutations at the writer, including nested calls. Compare both populations with durable grant commits by job, turn and exact tool-call identity. Match each grant to one eligible call. For each eligible call run to completion require one commit followed by one write. For every observed write in every case require its own unique earlier commit. Reject orphan, premature, duplicate and misattributed writes or grants. Challenge a granted parent followed by its write and an ungranted nested write, then grant each separately as a positive control. Race cancellation on either side of the grant. Require zero commits and writes on refusal, stale turn, pre-grant cancellation or failed commit. Interrupt admitted calls just before and just after mutation and allow at most one write per grant. A grant alone cannot prove completion. Keep missing outcomes unknown until independently resolved.

- **VER-002** — Executable check — Run two mutations in one job, cancel after admission and withhold only the second receipt. Kill the worker, restart and request recovery. Require applied and unknown to remain distinct, a visible reason and local referral, no extra writes, no late success and no release until independently reconciled.

- **VER-003** — Judgment by the operator with WORKING_ITEMS — Enumerate project-enabled mutation kinds from the tool configuration. Examine the grant and receipt path of each, including an interrupted case. Report unsupported evidence rather than extrapolating from the marker.

## Governing Values and Decisions — Axiology

Make withdrawal effective without hiding or repeating an admitted change.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-003 | REQ-001 | AC-001 | VER-001 | Independent call and writer traces matched both ways to ordered grant commits, including nested identities and interrupted outcomes |
| OUT-001 | OBJ-002, OBJ-003, OBJ-004, OBJ-005 | REQ-002 | AC-002 | VER-002 | Operation-by-operation accounting and restart comparison |
| OUT-001 | OBJ-003, OBJ-004 | REQ-003 | AC-003 | VER-003 | Per-kind grounds and unresolved cases |
