---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-04-03
package_id: PKG-04
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-027, SOW-049, SOW-050, SOW-051, SOW-052, SOW-059, SOW-060, SOW-096, SOW-097]
package_objective_refs: [OBJ-002, OBJ-003]
---

# DEL-04-03 · Waiting and progress

## Purpose and Objective Traceability

A practitioner can wait for a question or result without repeatedly asking T3 to poll.

[PRD](../../../docs/PRD.md) · D-04, D-08 and D-09

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-002, OBJ-003

## Deliverable Definition — Ontology

- **OUT-001** — Event wait, status view, caller handling and timeout tests.

A wait observes a job. It does not own execution or initiate another turn. Keep long results separately accessible from routine activity.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-10, IF-12, IF-18, IF-19, IF-20 and IF-24

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Wait independently of job lifetime (SOW-027, SOW-049, SOW-050, SOW-052, SOW-059).
- **AC-001** — A caller can wait for input or completion and reconnect later. Queued, running, waiting and cleanup remain distinct. Expired questions and missed events are visible without another worker turn.

- **REQ-002** — Report material progress and limits (SOW-051, SOW-060, SOW-096, SOW-097).
- **AC-002** — Show elapsed time, activity and resource use where known. Distinguish zero from unavailable. Show pending cleanup and possible late effects, full answer and checks on completion, or failure reason and outstanding effects on failure or cancellation.

## Production and Verification Method — Praxeology

Wait for input or completion and show activity and resource observations without driving work. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Use C to disconnect before and after a question, completion and expiry. Advance each state between reads and reconnect. Compare notifications and current status to the journal, including concurrent readers and no change to prompt count. Check small status with a large tool result.

- **VER-002** — Executable check — Inject known timestamps and missing, idle and active samples. Compare observations and terminal details with the event, answer and operation inventories. Include a cancelled job with an applied effect and a finished answer with unchecked work.

## Governing Values and Decisions — Axiology

Reduce attention spent polling without obscuring inactivity, missing data or unfinished effects.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-002, OBJ-003 | REQ-001 | AC-001 | VER-001 | Observer positions and job events |
| OUT-001 | OBJ-002, OBJ-003 | REQ-002 | AC-002 | VER-002 | Status and outcome comparison by state |
