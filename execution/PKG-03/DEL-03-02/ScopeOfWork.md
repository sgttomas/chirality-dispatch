---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-03-02
package_id: PKG-03
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-003, SOW-019, SOW-021, SOW-022, SOW-023, SOW-024, SOW-025, SOW-027, SOW-032, SOW-033, SOW-035, SOW-052]
package_objective_refs: [OBJ-002, OBJ-003, OBJ-004, OBJ-005]
---

# DEL-03-02 · Thread reading

## Purpose and Objective Traceability

A second conversation can find work by its brief and read only the material needed to continue examining it.

[PRD](../../../docs/PRD.md) · D-04–D-06 and D-09

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-002, OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Thread queries, MCP reads, caller paging and tests.

The journal supplies the durable thread. The Pi adapter checks present session availability without prompting. Q2 leaves retention horizons open. Only DEL-04-02 decides whether a continuation can begin.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-10, IF-18, IF-20, IF-24, IF-25 and IF-33

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Discover only accessible TASK records (SOW-003, SOW-021, SOW-022, SOW-027, SOW-035, SOW-052).
- **AC-001** — Search by brief, status and recent activity includes active and past TASKs in the connected scope even after client timeout. Proof and foreign records stay inaccessible by search, cursor and exact ID. Routine status omits long tool bodies.

- **REQ-002** — Read without advancing the worker (SOW-019, SOW-022, SOW-023, SOW-024, SOW-025, SOW-032).
- **AC-002** — Full, selective and incremental reads use independent positions. Recovered answers and event ranges contain every requested part exactly once, in order, without appending prompt history or starting a turn.

- **REQ-003** — Distinguish readability from resumability (SOW-033, SOW-032).
- **AC-003** — A retained answer stays readable when the associated session expires or disappears. Missing history, known expiry and uncertain lookup are distinguishable from an available session.

## Production and Verification Method — Praxeology

Find active and past threads and read full, selective or incremental history without side effects. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Seed known active, finished, proof and foreign jobs with colliding briefs. Use C from two shared conversations and a denied scope. Compare each filtered result set with the seeded list. Try crossed IDs and positions and fetch one long result separately.

- **VER-002** — Executable check — Disconnect two readers at different boundaries, append new events, restart and resume each. Compare concatenated ranges, full tool payloads and last qualification with the independent stream. Compare prompt bytes and invocation counts before and after reads.

- **VER-003** — Executable check — Remove just the disposable session after a successful turn and retain the journal, then test explicit expiry, unavailable lookup, missing history and a valid binding. Check each reported condition without a new turn.

## Governing Values and Decisions — Axiology

Reduce routine reading without losing the exact return or exposing another project.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-002, OBJ-003 | REQ-001 | AC-001 | VER-001 | Expected populations, denial cases and payload comparison |
| OUT-001 | OBJ-002, OBJ-004, OBJ-005 | REQ-002 | AC-002 | VER-002 | Per-reader cursor traces against source |
| OUT-001 | OBJ-002, OBJ-005 | REQ-003 | AC-003 | VER-003 | Independent history and session cases |
