---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-05-02
package_id: PKG-05
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-051, SOW-066, SOW-067, SOW-068, SOW-069, SOW-074]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-004]
---

# DEL-05-02 · Request observations

## Purpose and Objective Traceability

The caller can tell how much input was reused on each inference attempt and how soon generation began.

[PRD](../../../docs/PRD.md) · D-08, D-12 and System boundary

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-004

## Deliverable Definition — Ontology

- **OUT-001** — Inference observation adapter, correlated events and timing fixtures.

Supply request observations and synthetic U cases independently of the cleanup decision. Q5 requires actual attempt identity and field availability before interpreting live data. Header arrival and payload callbacks alone do not establish the measured population.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-03, IF-12, IF-13, IF-14, IF-17 and IF-29

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Account for attempts independently of message count (SOW-051, SOW-066, SOW-069, SOW-074).
- **AC-001** — Every worker request, including retries and multiple requests in a turn, has a distinct observation or an explicit gap. Missing, inconsistent and unmatchable data remain unavailable. Preserve measured zero.

- **REQ-002** — Reconcile token units (SOW-066, SOW-067, SOW-069).
- **AC-002** — For each supported observation report total input, cached input, fresh input and output. Fresh is total less cached, including fresh cache writes once. Absent fields invalidate dependent calculations. A normalized default cannot establish presence.

- **REQ-003** — Measure generation onset (SOW-068, SOW-069).
- **AC-003** — Elapsed time runs from the worker inference request to the first generated token of that request. Missing endpoints leave time unavailable. Queue time is separate.

## Production and Verification Method — Praxeology

Associate available input, cache, output and first-token observations with each worker inference attempt. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Drive U from a separately counted loopback server, including two requests per turn, a reply lost before headers, a failed attempt after headers followed by a successful retry with distinct times and partial or absent usage, absent usage, zero cache and inconsistent records. Reconcile all attempts and turn bindings in both directions. Repeat DEL-02-03 release controls even when the usage stream appears complete.

- **VER-002** — Executable check — Inject raw frames for total 200, cached 150 and output 17. Expect fresh 50 even when some fresh input is written to cache. Compare zero and omitted cached counts, cached exceeding total and a missing final frame. Omit total, cached and output in turn with the other fields present. Require only supported values and no invented dependent counts. Reject double counting and fabricated derived values.

- **VER-003** — Executable check — Vary queue delay, request instant, headers, empty stream events and first generated token independently. Compare durations with a controlled clock per attempt. Omit the token or request timestamp and check missing state.

## Governing Values and Decisions — Axiology

Improve attribution and timing accuracy without inventing zeros or weakening worker release conditions.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-002, OBJ-004 | REQ-001 | AC-001 | VER-001 | Independent attempt list, observed rows and explicit gaps |
| OUT-001 | OBJ-004 | REQ-002 | AC-002 | VER-002 | Raw fixture fields versus derived counts |
| OUT-001 | OBJ-004 | REQ-003 | AC-003 | VER-003 | Event instants and separate queue and token durations |
