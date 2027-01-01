---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-06-02
package_id: PKG-06
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-034, SOW-056, SOW-061, SOW-076, SOW-077]
package_objective_refs: [OBJ-002, OBJ-003, OBJ-004, OBJ-005]
---

# DEL-06-02 · Evidence and reconciliation

## Purpose and Objective Traceability

The operator can inspect an uncertain job and resolve a capacity hold without claiming the job succeeded.

[PRD](../../../docs/PRD.md) · D-05, D-09 and How to examine the proposal

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-002, OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Evidence reader, local commands and turnover tests.

Keep evidence inspection and reconciliation local. The journal supplies records to the commands and direct benchmark and project readers. Session inspection is a separate operation. Q2 and Q4 govern reliance on retained formats.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-07 through IF-11, IF-27 and IF-33

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Reproduce retained evidence locally (SOW-034, SOW-076, SOW-077).
- **AC-001** — Earlier records remain inspectable by evidence or job identity. Rechecking uses saved inputs and preserves category omissions. Report missing session context separately. Benchmark and project readers retain claim and timing information through the journal.

- **REQ-002** — Release only on independent evidence (SOW-056, SOW-061).
- **AC-002** — Only the local operator can clear a held reservation after confirming exit, drainage and resolution of relevant effects. Preserve unknown job state and separate tool outcomes. An unverified external effect cannot be inferred from absence of a mock marker.

## Production and Verification Method — Praxeology

Provide local evidence access and operator reconciliation without altering historical outcomes. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Comparison with a named reference — DEL-06-01 expected sets and old-format rows. Retrieve by job and evidence ID before and after reopening. Include complete, narrowed, absent-turn and corrupted cases and a distinct saved synthetic packet with different expected sets from the default fixture. Remove only the session. Check the reader outputs, held jobs and queue observations against the independent inventory. Require no new inference or remote evidence return.

- **VER-002** — Executable check — Attempt remote, premature and duplicate release. Vary worker exit, unaccounted inference, missing and confirmed receipts independently. Require a hold when any necessary evidence is absent. Confirm exactly one release after reconciliation and compare job status, individual operation outcomes by identity and invocation counts before release, after release and after restart. Contrast an absent simulated marker with an unresolved ordinary operation. Reject unknown relabelled as successful.

## Governing Values and Decisions — Axiology

Recover confirmed capacity without destroying evidence or inferring external effects from the simulated marker.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-002, OBJ-003, OBJ-005 | REQ-001 | AC-001 | VER-001 | Local reader comparison and session availability |
| OUT-001 | OBJ-003, OBJ-004, OBJ-005 | REQ-002 | AC-002 | VER-002 | Decision cases and unchanged historical outcomes |
