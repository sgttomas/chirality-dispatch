---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-04-02
package_id: PKG-04
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-029, SOW-032, SOW-033, SOW-037, SOW-038, SOW-046, SOW-047, SOW-048, SOW-064, SOW-070, SOW-071]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-003, OBJ-004, OBJ-005]
---

# DEL-04-02 · Same-thread continuation

## Purpose and Objective Traceability

The practitioner can ask the same worker to reconsider an answer without erasing it or replaying an earlier action.

[PRD](../../../docs/PRD.md) · D-05, D-06, D-08, D-11 and D-13

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Session binding, follow-up operation and resume tests.

Use the journal for original contributions and the bound Pi session for continuation. Check both again at launch. Q2 leaves their retention periods open. A caller chooses whether to start fresh.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-02, IF-09, IF-10, IF-16, IF-18, IF-19, IF-20, IF-25, IF-33 and IF-34

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Commit one ordered successor (SOW-029, SOW-037, SOW-038, SOW-046, SOW-047).
- **AC-001** — A compatible follow-up gets its own job in the same thread. Concurrent decisions against the same predecessor serialize. Repeating the same key recovers its original job and selections. Changed input conflicts.

- **REQ-002** — Validate continuation before prompting (SOW-032, SOW-033, SOW-048).
- **AC-002** — Even after a service or Pi restart, verify scoped session, workspace, prior context, selection and predecessor at use. On incompatibility, explain it without launching a replacement or losing the answer.

- **REQ-003** — Resume without repeating effects (SOW-047, SOW-064, SOW-070, SOW-071).
- **AC-003** — Append the follow-up after prior results and pending instructions. Saved context permits prefill without a cache hit. Interrupted work remains subject to recovery before continuation.

## Production and Verification Method — Praxeology

Give each compatible follow-up a new job and resume only the intended saved session. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Race two conversations on the same expected predecessor and drop the winning acknowledgement. Restart the caller bridge and retry the pending successor after both defaults change. Change the parent, model and effort separately under its key. Check one winning transition, original selections on delayed start and no extra launch on stale input.

- **VER-002** — Executable check — Restart each process independently in P. Hold session and pair fixed, vary provider and agent retry and compaction overrides separately, and compare actual settings, request attempts and compaction behaviour on resume against IF-34 before trusting continuation. Remove or swap a session between inspection and launch, change compatibility and try an unrelated scope. Verify zero prompts on refusal, a readable original and a fresh session only on explicit new intent. Compare declared tool names, schemas and order at resume and exercise a required change independently of the compatible case.

- **VER-003** — Executable check — Resume a compatible session in a new process with the cache absent. Compare ordered messages with the original transcript and an independent tool-call count. Repeat with an unresolved operation. Require the correction to use prior evidence and the interrupted case to stay held without replay.

## Governing Values and Decisions — Axiology

Preserve continuity only when the earlier context is actually compatible.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-002, OBJ-003, OBJ-004 | REQ-001 | AC-001 | VER-001 | Parent, thread and job sequence versus requests |
| OUT-001 | OBJ-001, OBJ-002, OBJ-005 | REQ-002 | AC-002 | VER-002 | Inspection, recheck and actual session identity |
| OUT-001 | OBJ-002, OBJ-003, OBJ-004 | REQ-003 | AC-003 | VER-003 | Prompt sequence and independent action totals |
