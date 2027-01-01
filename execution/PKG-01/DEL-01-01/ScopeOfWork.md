---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-01-01
package_id: PKG-01
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-004, SOW-005, SOW-006, SOW-009, SOW-010, SOW-011, SOW-012, SOW-014, SOW-016]
package_objective_refs: [OBJ-001, OBJ-003]
---

# DEL-01-01 · Owner choices

## Purpose and Objective Traceability

A caller can describe what matters once and change either worker choice without inheriting the caller’s own settings.

[PRD](../../../docs/PRD.md) · D-01–D-03

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-003

## Deliverable Definition — Ontology

- **OUT-001** — Project settings schema, resolver and selection tests.

Resolve only new requests. The journal compares retries before invoking policy. The project supplies permission, capability and method facts. The caller checks TASK eligibility before supplying a method. Q1 leaves presentation to the owner.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-05

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Preserve the assignment in project context (SOW-004, SOW-005, SOW-014, SOW-016).
- **AC-001** — A plain brief retains its supplied sources, versioned eligible method and resources, expected output, checks, integration owner, limits and reserved choices alongside TASK duties and project rules. Unchanged workspace and tool settings come from the project.

- **REQ-002** — Resolve model and effort independently (SOW-006, SOW-009, SOW-010, SOW-012).
- **AC-002** — Each explicit selection wins. Each omission uses only the owner’s corresponding explicit project default. Keep the original omissions distinct from the effective pair passed to admission.

- **REQ-003** — Refuse an unusable combination (SOW-011).
- **AC-003** — An undefined, disallowed or locally unsupported combination yields a specific refusal with no launchable substitute.

## Production and Verification Method — Praxeology

Resolve a project brief and effective pair from supplied policy and capability facts. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Resolve a minimal brief and one with distinct markers in every field. Compare the result field by field, including limits and reserved decisions, against the supplied brief and project inputs. Reject silent replacement or loss.

- **VER-002** — Executable check — Cross both omissions with two default sets and two caller configurations. Assert the expected pair and original presence bits for every combination. Change only caller settings and require identical worker choices.

- **VER-003** — Executable check — Remove one default, disallow one otherwise valid pair and vary local support while holding the permitted list fixed. Check distinct reasons and absence of an executable result. Include a permitted supported control.

## Governing Values and Decisions — Axiology

Reduce setup per assignment while keeping every effective choice attributable to the owner.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001 | REQ-001 | AC-001 | VER-001 | Input and resolved brief |
| OUT-001 | OBJ-001, OBJ-003 | REQ-002 | AC-002 | VER-002 | Selection truth table |
| OUT-001 | OBJ-001 | REQ-003 | AC-003 | VER-003 | Refusals and successful control |
