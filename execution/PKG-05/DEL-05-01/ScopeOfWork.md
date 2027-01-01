---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-05-01
package_id: PKG-05
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-047, SOW-062, SOW-063, SOW-064, SOW-065, SOW-070, SOW-071, SOW-074]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-003, OBJ-004]
---

# DEL-05-01 · Prefix and recovery

## Purpose and Objective Traceability

The worker can reuse a compatible prefix and still give the right answer when inference starts cold.

[PRD](../../../docs/PRD.md) · D-08, D-10, D-11 and D-13

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-003, OBJ-004

## Deliverable Definition — Ontology

- **OUT-001** — Prompt construction, compaction events and resume fixtures.

Preserve the ordered thread separately from the prompt sent for inference. Use the saved compatible Pi context. Q5 requires rendered-token evidence for a live reuse claim. A matching request body alone cannot establish a cache hit.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-01 through IF-03, IF-10, IF-14, IF-16 and IF-34

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Stabilize only compatible inputs (SOW-047, SOW-062, SOW-063, SOW-064, SOW-074).
- **AC-001** — System instructions, tool definitions and their order remain stable across compatible turns and process resume. Job IDs, clocks and counters stay outside the stable prefix. Required changes to assignment, tools and model take effect.

- **REQ-002** — Recover context independently of reuse (SOW-065, SOW-070, SOW-071).
- **AC-002** — Compaction is visible without altering the saved thread. After eviction or restart the worker retains brief, evidence, checks and pending directions for full prefill. Interruption rules take precedence over continuation.

## Production and Verification Method — Praxeology

Keep compatible rendered inputs stable through continuation and expose changes and compaction. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Compare captured P requests from a long brief through a tool result, steering and short follow-up in a new process. Vary volatile fields. Check earlier messages and ordered definitions exactly. Deliberately change a tool, instruction and permitted model and verify the intended difference or explicit incompatibility.

- **VER-002** — Executable check — Force compaction and clear a simulated cache, then restart the endpoint separately. Compare the saved transcript, compaction event and corrected response to the original fixture. Count every tool action independently, including a held interrupted action. Fail on any replay or lost instruction.

## Governing Values and Decisions — Axiology

Reduce fresh prefill without preserving obsolete instructions, losing evidence or repeating actions.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-002, OBJ-004 | REQ-001 | AC-001 | VER-001 | Prefix and append differences by input |
| OUT-001 | OBJ-002, OBJ-003, OBJ-004 | REQ-002 | AC-002 | VER-002 | Retained evidence and action count across recovery |
