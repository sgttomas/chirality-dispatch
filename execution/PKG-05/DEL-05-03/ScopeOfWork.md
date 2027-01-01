---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-05-03
package_id: PKG-05
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-065, SOW-066, SOW-067, SOW-068, SOW-069]
package_objective_refs: [OBJ-002, OBJ-004]
---

# DEL-05-03 · Usage in T3

## Purpose and Objective Traceability

A caller can examine one turn in T3 without an aggregate hiding a missing request.

[PRD](../../../docs/PRD.md) · D-11 and D-12

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-002, OBJ-004

## Deliverable Definition — Ontology

- **OUT-001** — Usage view, MCP detail and comparison tests.

Present the correlated measurements and compaction record through the existing scoped reader. The operator compares actual inference observations under Q5. Transport fixtures establish presentation only.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-10, IF-13, IF-18 and IF-20

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Expose complete request detail (SOW-065, SOW-066, SOW-067).
- **AC-001** — The selected turn shows compaction and the ordered attempts with their input breakdown and output. Counts agree with the observation contract without recomputing from a different population.

- **REQ-002** — Preserve timing and missing data (SOW-068, SOW-069).
- **AC-002** — First-token time remains separate from queue delay. Missing counts and timings remain unavailable through retrieval, including dependent fresh counts.

## Production and Verification Method — Praxeology

Expose request-level observations and compaction alongside the correct turn. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Pass the complete U set through C including retries before and after headers, partial frames and each independently omitted field. Match every expected request to exactly one displayed attempt or explicit gap. Inspect a second turn with similar IDs, probe foreign reads and compare before and after compaction. Confirm small status is unchanged.

- **VER-002** — Executable check — Vary queue time alone. Read present zero, missing and valid readings after reconnect. Compare each returned value, unit and availability with the raw fixture schedule. Reject a hidden attempt, a substituted zero or a combined latency.

## Governing Values and Decisions — Axiology

Keep routine status small while preserving the meaning and availability of every displayed measurement.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-002, OBJ-004 | REQ-001 | AC-001 | VER-001 | Selected detail compared to the full attempt inventory |
| OUT-001 | OBJ-004 | REQ-002 | AC-002 | VER-002 | Timing and field-presence differences |
