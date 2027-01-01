---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-03-01
package_id: PKG-03
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-019, SOW-020, SOW-022, SOW-025, SOW-026, SOW-031, SOW-032, SOW-096]
package_objective_refs: [OBJ-002, OBJ-003, OBJ-005]
---

# DEL-03-01 · Lossless return

## Purpose and Objective Traceability

The caller can examine the actual return even after a service restart or a change to the worker’s prompt.

[PRD](../../../docs/PRD.md) · D-04, D-05 and D-09

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-002, OBJ-003, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Event and answer storage with round-trip tests.

Preserve an ordered record independently of the Pi session. Proof verification remains specific to the fixed exercise. A stored worker statement is a claim, even when the job succeeded.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-08 and IF-10

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Preserve ordered, scoped history (SOW-019, SOW-022, SOW-025, SOW-032).
- **AC-001** — Every supplied message, tool call and result, direction, answer and reported error retains its thread, job, turn, sequence and origin. Compaction, effect and attempt events survive reopening. Preserve exact answer wording through the final qualification.

- **REQ-002** — Preserve completeness and provenance (SOW-020, SOW-026, SOW-031, SOW-096).
- **AC-002** — Early generation termination remains visible alongside partial work, checks and unresolved matters. A successful run neither verifies arbitrary claims nor establishes integration or acceptance.

## Production and Verification Method — Praxeology

Store ordered worker events and the full answer separately from proof verification and generation state. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Write independently enumerated events from two scopes with interleaved turns, repeated text and split Unicode beyond 8,192 units. Reopen after interrupted delivery and compare the complete population, order, identities and content against the source stream. Probe foreign and proof IDs, requiring no records or mutations from the TASK reader in either case.

- **VER-002** — Executable check — Store matching text with normal, length and aborted endings. Compare terminal metadata and separate independent checks from worker reports. Feed an unsupported conclusion and a valid proof count. Fail on implied endorsement or partial work shown as complete.

## Governing Values and Decisions — Axiology

Keep inspection inexpensive without sacrificing completeness or confusing verification with generation.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-002, OBJ-005 | REQ-001 | AC-001 | VER-001 | Source event manifest versus reopened journal |
| OUT-001 | OBJ-002, OBJ-003 | REQ-002 | AC-002 | VER-002 | Completion and evidence classification |
