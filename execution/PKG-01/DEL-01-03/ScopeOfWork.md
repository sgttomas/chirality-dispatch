---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-01-03
package_id: PKG-01
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-001, SOW-002, SOW-003, SOW-004, SOW-005, SOW-006, SOW-007, SOW-019, SOW-024, SOW-035, SOW-040, SOW-072, SOW-073, SOW-078]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-003, OBJ-004, OBJ-005]
---

# DEL-01-03 · Project entry

## Purpose and Objective Traceability

Both caller types can submit and inspect a TASK through one trusted project connection while existing synthetic callers retain their contract.

[PRD](../../../docs/PRD.md) · D-01, D-04, D-06 and D-07

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Service entry, MCP schemas and transport tests.

Serve the first status and answer views from the same scoped reader later extended by DEL-03-02. Register only working operations. Preserve legacy configuration and startup invocation. Q1 keeps exact controls open and Q4 holds replacement.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-10, IF-18 and IF-20 through IF-23 and IF-32

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Bind every operation to its authorized population (SOW-001, SOW-002, SOW-003, SOW-035, SOW-072, SOW-078).
- **AC-001** — Derive client and project from the authenticated connection. Conversations sharing it see the same TASK. Neither a foreign connection nor the other route can access the record even by exact ID. Proof discovery stays separate.

- **REQ-002** — Carry the assignment and durable receipt (SOW-004, SOW-005, SOW-006, SOW-007, SOW-040, SOW-073).
- **AC-002** — Accept plain briefs with project settings and independent overrides, preserve queue consent and return the stable thread and job promptly after durable receipt. Validate the local inference endpoint and keep provider credentials local. Supply the compatible service registration example. Recovery precedes new claims at startup. Stop drains admitted work.

- **REQ-003** — Return the full answer by default (SOW-019, SOW-024).
- **AC-003** — Ordinary status is small. The default result preserves the worker’s wording, tail and incomplete state. Reading never triggers another worker turn or prompt append.

## Production and Verification Method — Praxeology

Expose assignment, receipt, small status and full answer retrieval under the project identity. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Drive C with valid, absent and unrelated credentials. Try shared and crossed project, client and route combinations for every advertised read and command. Verify denied calls produce neither content nor mutations. Compare discovery to the exact six proof tools and the enabled TASK catalogue.

- **VER-002** — Executable check — Use the service registration example with old and new configuration. Confirm recovery precedes any new claim. Try invalid and nonlocal inference endpoints and verify refusal before connection. Induce a provider error with a synthetic credential marker and check its absence from both MCP response fields. Hold inference open and lose a reply. Check persisted input, choices and consent before the receipt, recover the same reference after restart and refuse queuing when declined. Check outstanding work at shutdown.

- **VER-003** — Executable check — Request the stored long and interrupted answers through C without any detail flag and compare each assembled answer and status to the original stream. Count worker calls and compare prompt history around repeated reads. Test later command envelopes with examples before advertising them.

## Governing Values and Decisions — Axiology

Minimize handoff work while preventing disclosure between scopes or between proof and TASK records.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-002, OBJ-003, OBJ-005 | REQ-001 | AC-001 | VER-001 | Operation by identity and route table |
| OUT-001 | OBJ-001, OBJ-003, OBJ-005 | REQ-002 | AC-002 | VER-002 | Redacted configuration, receipt and restart traces |
| OUT-001 | OBJ-002, OBJ-004 | REQ-003 | AC-003 | VER-003 | Response and history comparison |
