---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-06-04
package_id: PKG-06
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-053, SOW-056, SOW-061, SOW-075, SOW-076, SOW-077, SOW-078]
package_objective_refs: [OBJ-003, OBJ-004, OBJ-005]
---

# DEL-06-04 · Operator turnover

## Purpose and Objective Traceability

An operator can reduce capacity, recover evidence and decide when rollback is safe.

[PRD](../../../docs/PRD.md) · D-09 and How to examine the proposal

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Operator guide, rollback example and rehearsal checklist.

Reconcile service and caller registration examples into one guide. Rehearse in disposable state. Q2 and Q4 require explicit retention and compatibility limits. Any installed change requires separate authority.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-08, IF-11, IF-22, IF-23 and IF-27

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Guide local inspection and reduced capacity (SOW-053, SOW-056, SOW-061, SOW-075).
- **AC-001** — The guide distinguishes queued, active, waiting, draining and held work, independent time limits, effects and evidence needed for release. A smaller limit preserves existing jobs and prevents unsafe new starts.

- **REQ-002** — Rehearse rollback and evidence preservation (SOW-075, SOW-076, SOW-077, SOW-078).
- **AC-002** — The procedure accounts for later jobs and matching configuration, database and session copies. It identifies incompatible callers and unsafe rollback conditions, and includes proof and evidence checks after a safe restore.

## Production and Verification Method — Praxeology

Describe and rehearse local inspection, capacity reduction, recovery and rollback. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Judgment by the operator — Follow the guide on disposable state with a queued job, expired question, live peer and unresolved effect. Rehearse wake, reduction and restart. Check inventory, preserved scopes, original selections and held capacity. Stop on uncertain evidence and record any undocumented step.

- **VER-002** — Comparison with a named reference — the DEL-06-03 compatibility matrix, DEL-06-01 synthetic expectations and DEL-06-02 local rechecks. Try an old binary with incompatible state, missing session and intervening work. Require the procedure to stop before destructive replacement. On a compatible disposable restore compare every job, earlier finding, registration and control.

## Governing Values and Decisions — Axiology

Shorten the recovery procedure without losing later work, releasing uncertain capacity or overwriting the only usable evidence.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-003, OBJ-004, OBJ-005 | REQ-001 | AC-001 | VER-001 | Walkthrough with before and after inventory |
| OUT-001 | OBJ-005 | REQ-002 | AC-002 | VER-002 | Rollback decision and paired restore comparison |
