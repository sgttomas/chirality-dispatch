---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-02-01
package_id: PKG-02
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-039, SOW-040, SOW-041, SOW-042, SOW-043, SOW-057, SOW-058]
package_objective_refs: [OBJ-003]
---

# DEL-02-01 · Capacity decision

## Purpose and Objective Traceability

A practitioner can share limited local capacity without one project monopolizing starts or a new request displacing active work.

[PRD](../../../docs/PRD.md) · D-07 and D-09

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-003

## Deliverable Definition — Ontology

- **OUT-001** — Scheduling rules and fairness tests.

Decide from a supplied snapshot. DEL-02-02 owns atomic persistence and the integrator identifies overlapping writes before delegation. Q3 leaves numerical limits to the owner.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-06

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Respect capacity and caller intent (SOW-039, SOW-040, SOW-042, SOW-057, SOW-058).
- **AC-001** — A free compatible claim may start. Incompatible or saturated work queues only by consent within waiting bounds, without claiming a worker. Busy accepts nothing and displaces nobody.

- **REQ-002** — Preserve progress for eligible work (SOW-041, SOW-043).
- **AC-002** — Sustained demand from one project cannot starve another eligible project. Independent assignments can occupy separate available slots.

## Production and Verification Method — Praxeology

Decide admission from active claims, eligible projects, waiting bounds and model compatibility. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Enumerate free, full and held snapshots with compatible and incompatible models at both sides of each bound, with and without consent. Check every decision against the admissible set determined by the capacity and consent rules, including zero queue. Reject starts that exceed either bound or move an active job.

- **VER-002** — Executable check — Continuously replenish one project while a second waits. Trace eligible opportunities and actual selections across repeated rotations. Include incompatible and blocked predecessors. Require progress for each eligible project and simultaneous disjoint starts when capacity allows.

## Governing Values and Decisions — Axiology

Increase useful concurrency without sacrificing fair progress or overrunning capacity.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-003 | REQ-001 | AC-001 | VER-001 | Snapshot and expected decision table |
| OUT-001 | OBJ-003 | REQ-002 | AC-002 | VER-002 | Per-project eligibility and start sequence |
