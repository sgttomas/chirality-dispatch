---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-06-03
package_id: PKG-06
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-001, SOW-002, SOW-072, SOW-073, SOW-076, SOW-077, SOW-078]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-005]
---

# DEL-06-03 · Caller transition

## Purpose and Objective Traceability

The owner can see which existing callers and evidence readers would survive a service replacement.

[PRD](../../../docs/PRD.md) · Project setup, System boundary and How to examine the proposal

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Compatibility matrix, caller suite and transition recommendation.

Compare the proof and TASK registrations independently on the same service. Q4 requires the operator to identify actual installed consumers before replacement. A synthetic comparison alone cannot establish their compatibility.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-20 through IF-26 and IF-28

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Compare both operation populations (SOW-001, SOW-002, SOW-072, SOW-073, SOW-077, SOW-078).
- **AC-001** — Both caller types can use the project entry. Each route exposes only its own catalogue and responses. Existing proof discovery, counts, scope denial and controls survive the complete TASK surface.

- **REQ-002** — Expose transition gaps (SOW-076, SOW-078).
- **AC-002** — The comparison accounts for every known caller, configuration and historical evidence format. An unidentified or incompatible use remains explicit before any recommendation to replace the installation.

## Production and Verification Method — Praxeology

Compare the existing synthetic route and new project route before any replacement. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Comparison with a named reference — DEL-06-01 exact caller cases and the IF-20 TASK catalogue. Drive C through old and new registrations including unknown operations, foreign IDs and same-identity route crossover. Exercise submission, readback and controls. Repeat proof retry and priority conflicts, invalid free-form inputs and both response-field disclosure checks. Fail on extra proof tools, missing TASK details or shared record visibility. Distinguish SDK evidence from native caller results.

- **VER-002** — Judgment by the operator with WORKING_ITEMS — Compare the operator’s consumer inventory, configuration examples and evidence formats with exercised cases and local rechecks. Identify unsupported or unexamined combinations and hold replacement while compatibility is unresolved.

## Governing Values and Decisions — Axiology

Reduce transition disruption without trading away scoped access or access to prior records.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-002, OBJ-005 | REQ-001 | AC-001 | VER-001 | Expected versus observed operations and denial effects |
| OUT-001 | OBJ-005 | REQ-002 | AC-002 | VER-002 | Compatibility matrix and bounded recommendation |
