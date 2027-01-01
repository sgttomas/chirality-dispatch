---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-03-03
package_id: PKG-03
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-020, SOW-022, SOW-028, SOW-029, SOW-030, SOW-031, SOW-034, SOW-096]
package_objective_refs: [OBJ-002, OBJ-003]
---

# DEL-03-03 · Examine a correction

## Purpose and Objective Traceability

The integrator can challenge a citation and compare the correction with the original reasoning and checks.

[PRD](../../../docs/PRD.md) · D-04, D-05 and D-09

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-002, OBJ-003

## Deliverable Definition — Ontology

- **OUT-001** — Evidence projection, detail response and comparison tests.

Project the relevant evidence from the thread. The caller requests repairs and decides how to integrate them. Uncertain operations go to the local operator.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-10, IF-18 and IF-20

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Trace a disputed finding (SOW-022, SOW-028, SOW-029, SOW-034).
- **AC-001** — From each answer the caller reaches its own turn, exact source revision and passage, tool call, result and checks. Earlier contributions remain accessible through correction in T3.

- **REQ-002** — Show the limits of the correction (SOW-020, SOW-030, SOW-031, SOW-096).
- **AC-002** — Identify affected files, partial work, performed and missing checks, evidence origin and unresolved matters. A successful job cannot imply an independent check or owner acceptance.

## Production and Verification Method — Praxeology

Link the earlier and revised contributions to source passages, checks and outstanding work. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Use M with a misleading citation and two revisions bearing similar text. Trace both answers in reverse through the recorded calls and independently open each cited passage. Reject links to the latest revision when the earlier one was used.

- **VER-002** — Executable check — Seed changed, unchanged and unchecked synthetic files plus an unverified worker assertion. Compare the projection to the complete change and check inventory. Include an unsupported conclusion in a successful job and a correction that leaves one gap open.

## Governing Values and Decisions — Axiology

Make a wrong finding easy to diagnose without rewriting the original contribution.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-002, OBJ-003 | REQ-001 | AC-001 | VER-001 | Paired citation and tool-result trace |
| OUT-001 | OBJ-002, OBJ-003 | REQ-002 | AC-002 | VER-002 | Expected change and evidence inventory |
