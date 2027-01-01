---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-01-05
package_id: PKG-01
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-004, SOW-005, SOW-014, SOW-015, SOW-016, SOW-017, SOW-018]
package_objective_refs: [OBJ-001]
---

# DEL-01-05 · Working materials

## Purpose and Objective Traceability

The worker can use local project materials without bringing a whole collection into T3.

[PRD](../../../docs/PRD.md) · D-01–D-03

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001

## Deliverable Definition — Ontology

- **OUT-001** — Materials adapter, caller instructions and synthetic tests.

The caller or project resolves a supplied skill and checks TASK eligibility. The worker receives the applicable resources and ordinary configured Pi tools. Keep effect accounting under DEL-02-05 and direction delivery under DEL-04-01.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-05, IF-14, IF-15 and IF-30

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Use the intended materials (SOW-004, SOW-005, SOW-014, SOW-015, SOW-016).
- **AC-001** — A brief can name local revisions. The worker sees the intended workspace, tools, method version, resources and rules without ambient context or an ineligible skill.

- **REQ-002** — Continue independent work through a gap (SOW-017, SOW-018).
- **AC-002** — The thread identifies each missing file, wrong revision or unavailable tool and asks for the missing input while retaining the check that can proceed.

## Production and Verification Method — Praxeology

Bring the selected method, tools and project references into a TASK and surface gaps for clarification. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Use M and P with distinguishable revisions and resources. Capture the request and local tool result, confirm the referenced revision and compare all declarations against the eligible method. Repeat with a rejected method and a foreign marker. Inspect the caller input for unnecessary file contents.

- **VER-002** — Executable check — Withhold each dependency in turn while leaving one independent passage available. Inspect the actual question, completed independent comparison and response to an answer. Fail on silent substitution, false completion or loss of the independent result.

## Governing Values and Decisions — Axiology

Reduce copying without widening the brief or hiding gaps in the source basis.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001 | REQ-001 | AC-001 | VER-001 | Method and request comparison |
| OUT-001 | OBJ-001 | REQ-002 | AC-002 | VER-002 | Gap cases and independent findings |
