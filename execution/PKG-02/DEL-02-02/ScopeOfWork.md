---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-02-02
package_id: PKG-02
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-007, SOW-012, SOW-035, SOW-036, SOW-037, SOW-038, SOW-039, SOW-040, SOW-042, SOW-057, SOW-058, SOW-077]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-003, OBJ-005]
---

# DEL-02-02 · Durable claim

## Purpose and Objective Traceability

A durable receipt identifies exactly what Dispatch undertook even when the reply was lost and defaults changed.

[PRD](../../../docs/PRD.md) · D-01, D-02, D-06, D-07 and D-09

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-003, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Transaction and schema changes, migration and retry tests.

One transaction binds the original request, its effective choices, scoped identity, predecessor, evidence and reservation decision. Store layout stays private. Keep the proof priority rule with capacity policy and preserve historical evidence.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-05 through IF-09

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Identify a retry before resolving new defaults (SOW-007, SOW-035, SOW-036, SOW-037, SOW-038, SOW-012).
- **AC-001** — Only committed work receives a stable thread and job receipt. Original explicit values and omissions remain distinct. An identical scoped retry returns the same job and pair after defaults change. Changed content conflicts.

- **REQ-002** — Commit the capacity decision atomically (SOW-039, SOW-040, SOW-042, SOW-057, SOW-058).
- **AC-002** — Concurrent submit and promotion cannot overbook active or waiting capacity. Busy consumes no key. Queued work is durable and withdrawable without a worker. A promotion claims once with the original pair.

- **REQ-003** — Retain the proof through storage evolution (SOW-077).
- **AC-003** — The registered exercise retains its scoped retry semantics, priority handling, counts and earlier records through reopening and schema change.

## Production and Verification Method — Praxeology

Commit request identity, frozen choices, job and capacity claim or queue position together. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Race two connections on a key, drop the acknowledgement and reopen before retry. Change both defaults or clear them. Compare job, thread, original input and effective pair to the first commit. Change each choice, omission, brief, predecessor and queue consent independently. Check conflicts and a separate scope with the same key.

- **VER-002** — Executable check — Race for the last places in A including an incompatible model, queue refusal, two promotions and withdrawal. Inspect claims and tickets before and after restart. Verify no claim after refusal or queued withdrawal, key reuse after busy and one frozen claim for the winner.

- **VER-003** — Comparison with a named reference — the DEL-06-01 old-format cases and proof contract. Compare identities, categories, answers and replay behaviour on a disposable copy before and after migration. Include a database without interactive records.

## Governing Values and Decisions — Axiology

Keep acknowledgement prompt without weakening durability or reinterpreting earlier intent.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-002, OBJ-003 | REQ-001 | AC-001 | VER-001 | Independent submissions versus durable rows |
| OUT-001 | OBJ-003 | REQ-002 | AC-002 | VER-002 | Reservation and queue counts across transactions |
| OUT-001 | OBJ-005 | REQ-003 | AC-003 | VER-003 | Old-row comparison and recovery result |
