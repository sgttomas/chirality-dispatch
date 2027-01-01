---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-02-04
package_id: PKG-02
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-012, SOW-036, SOW-037, SOW-039, SOW-041, SOW-042, SOW-043, SOW-050, SOW-052, SOW-053, SOW-054, SOW-056, SOW-057, SOW-058, SOW-060, SOW-061, SOW-073, SOW-097]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-003, OBJ-004, OBJ-005]
---

# DEL-02-04 · Job execution

## Purpose and Objective Traceability

Project conversations see one job lifetime across queuing, execution, withdrawal, cleanup and restart.

[PRD](../../../docs/PRD.md) · D-02, D-06–D-09 and System boundary

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Dispatch transitions, recovery logic and restart tests.

Coordinate clocks, persisted transitions and supervised work independently of the transport. Apply admission policy to current observations. The operator settles uncertain capacity. The integrator checks disjoint writes before concurrency.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-06, IF-09, IF-10, IF-12, IF-17, IF-19 and IF-35

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Launch only eligible persisted work (SOW-012, SOW-036, SOW-037, SOW-039, SOW-041, SOW-042, SOW-043, SOW-057, SOW-058, SOW-073).
- **AC-001** — Both immediate and delayed starts consume one durable claim and the original effective pair. A configuration change cannot silently replace it. Check authorization and support at launch and refuse a revoked or unavailable pair without prompting. Eligible disjoint projects progress within capacity, including under sustained demand.

- **REQ-002** — Enforce independent clocks and visible withdrawal (SOW-050, SOW-052, SOW-053, SOW-054, SOW-060).
- **AC-002** — Queued, running, waiting for input and cleaning up remain observable without the client. Waiting and execution limits survive sleep. After withdrawal stop where possible, show pending cleanup and possible effects and suppress late success.

- **REQ-003** — Apply pressure without seizing active capacity (SOW-039, SOW-042, SOW-053).
- **AC-003** — Missing, stale or delayed pressure cannot expand admissions, postpone deadlines or evict active work. Warning and critical pressure constrain new starts under the applicable policy.

- **REQ-004** — Recover without replay (SOW-056, SOW-061, SOW-097).
- **AC-004** — Failures and cancellations retain reasons and outstanding effects. Unknown cleanup or execution keeps capacity held across restart. Recovery distinguishes eligible unsent work from possibly executed work and never repeats the latter.

## Production and Verification Method — Praxeology

Run persisted requests through a common lifecycle and preserve uncertainty on cancellation or restart. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Drive A through refusal, full queue, incompatible load, competing projects and a lost reply. Change defaults between receipt and promotion. Compare launches to the original rows, check one per winner and zero for busy or withdrawn work. Separately revoke permission only and remove support only before launch. Require reasons, zero prompts, no substitution and unchanged identity on retry.

- **VER-002** — Executable check — Disconnect during each state. Advance the clock over queue, question and execution limits separately. Race a late result against cancellation. Check expiry on wake, continued client-independent execution before deadline, typed journal events and absence of late success.

- **VER-003** — Executable check — Inject the full IF-35 observation set while another job runs. Stall refresh across a deadline and compare claims, expiration and peer completion. With capacity vacant and an eligible waiter, set critical pressure then send unavailable, stale and timeout samples. Require no increase in admissions or release of an unresolved claim until independent evidence, then verify exact starts under restored normal observations. A simulated clock does not establish host sleep behaviour.

- **VER-004** — Executable check — Kill a disposable service around launch, cleanup and an ambiguous provider retry. Withhold global idle and replay a wrong-model idle observation and inconsistent counts. Verify holds through restart. Reopen with changed access and compare the independent launch log, held slots, effects and reasons. Require no replay or promotion into an uncertain slot. Verify a confirmed clean peer can release its own capacity.

## Governing Values and Decisions — Axiology

Keep eligible work moving without turning a timeout into a repeat execution.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-003, OBJ-005 | REQ-001 | AC-001 | VER-001 | Receipt to launch reconciliation |
| OUT-001 | OBJ-002, OBJ-003 | REQ-002 | AC-002 | VER-002 | State sequence, clocks and final response |
| OUT-001 | OBJ-003 | REQ-003 | AC-003 | VER-003 | Pressure and deadline cross-product |
| OUT-001 | OBJ-003, OBJ-004, OBJ-005 | REQ-004 | AC-004 | VER-004 | Restart inventory and release decisions |
