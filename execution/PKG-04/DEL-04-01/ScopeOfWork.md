---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-04-01
package_id: PKG-04
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-035, SOW-044, SOW-045, SOW-046, SOW-054, SOW-059]
package_objective_refs: [OBJ-002, OBJ-003]
---

# DEL-04-01 · Direction delivery

## Purpose and Objective Traceability

Conversations sharing a project can direct an active worker without accidentally starting another turn.

[PRD](../../../docs/PRD.md) · D-06, D-08 and D-09

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-002, OBJ-003

## Deliverable Definition — Ontology

- **OUT-001** — Direction transitions, worker controls, MCP commands and race tests.

Bind each instruction to the intended turn and question or safe delivery point. Keep the worker’s observation separate from the caller’s submission. A new follow-up is a distinct job.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-09, IF-10, IF-14, IF-15, IF-17, IF-19 and IF-20

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Serialize active controls (SOW-035, SOW-044, SOW-046, SOW-059).
- **AC-001** — Same-scope callers can answer, steer and stop. Competing or late directions are reported without overwriting the winner or silently creating more work. An expired question cannot be answered.

- **REQ-002** — Verify delivery and withdrawal (SOW-045, SOW-054).
- **AC-002** — Report delivery only for the intended instruction observed by the worker. Stop requests withdrawal and cannot convert a late result into success.

## Production and Verification Method — Praxeology

Serialize questions, answers, steering and stop at the intended turn and expose delivery. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Race two conversations at an open question in C and P. Send identical and conflicting answers, a steering instruction, stop and a delayed response on both sides of expiry. Check one ordered disposition per instruction against worker turns. Repeat from a denied scope. Compare worker events and committed dispositions and reject any extra turn or change by a denied caller.

- **VER-002** — Executable check — Queue a direction and withhold delivery. Inject identical wording under the wrong instruction ID on the right turn and the right ID on the wrong turn. Require undelivered until the worker observes the exact instruction and turn. Compare reported delivery with independent worker events. Stop during delivery and require cleanup and no late success.

## Governing Values and Decisions — Axiology

Keep intervention prompt while protecting turn order and exposing failed delivery.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-002, OBJ-003 | REQ-001 | AC-001 | VER-001 | Submitted directions, dispositions and resulting turns |
| OUT-001 | OBJ-002, OBJ-003 | REQ-002 | AC-002 | VER-002 | Enqueue, worker observation and abort comparison |
