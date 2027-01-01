---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-06-01
package_id: PKG-06
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-076, SOW-077, SOW-078]
package_objective_refs: [OBJ-005]
---

# DEL-06-01 · Proof compatibility baseline

## Purpose and Objective Traceability

A maintainer can detect a broken synthetic caller or lost historical evidence before changing the service.

[PRD](../../../docs/PRD.md) · System boundary and How to examine the proposal

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Proof caller cases and synthetic turnover fixture.

Create disposable synthetic references from A, C and P. Freeze the expected observations independently of later changes. Actual evidence and live credentials stay with the operator.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-07, IF-08, IF-21 and IF-31

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Establish the proof caller baseline (SOW-077, SOW-078).
- **AC-001** — Record the exact six operations, scoped controls, stable retry and visibility rules. A full check has one missing basis and two conflicts. An unchecked category stays absent.

- **REQ-002** — Preserve historical inputs for independent replay checks (SOW-076, SOW-077).
- **AC-002** — Disposable prior-format records include original packet, scoped identities, evidence, events, outcomes and a resumable synthetic session. Include a noninteractive database without turn data and a saved synthetic packet with independently determined sets different from the default. Known answers derive from the four records.

## Production and Verification Method — Praxeology

Capture the existing caller and evidence expectations in repeatable synthetic cases. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Comparison with a named reference — README proof operations, contract and Phase 2 cases. Exercise both SDK transports with isolated identities. Compare exact discovery, inline and lookup counts, narrowed review, continuation, denial, withdrawal and restart. Compare duplicate and changed requests under one key including priority changes, reject free-form proof inputs and check both MCP fields for raw answer and error markers. Reject extra tools and a zero replacing an omitted category.

- **VER-002** — Executable check — Recompute the missing and conflicting record sets independently. Reopen paired and database-only copies, test full and narrowed answers, omit one expected ID and corrupt another. Demonstrate detection of both defects without re-executing a job.

## Governing Values and Decisions — Axiology

Keep the regression small without losing a category, caller or historical case.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-005 | REQ-001 | AC-001 | VER-001 | Caller inputs and expected responses by route |
| OUT-001 | OBJ-005 | REQ-002 | AC-002 | VER-002 | Synthetic turnover cases, expected sets and corruption results |
