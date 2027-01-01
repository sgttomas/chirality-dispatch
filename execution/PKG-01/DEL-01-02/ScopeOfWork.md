---
schema: chirality-deliverable-sow/v1
deliverable_id: DEL-01-02
package_id: PKG-01
decomposition_basis: execution/_Decomposition/Decomposition.md
project_scope_refs: [SOW-009, SOW-011, SOW-012, SOW-013, SOW-014, SOW-015, SOW-019, SOW-026, SOW-033, SOW-073, SOW-074]
package_objective_refs: [OBJ-001, OBJ-002, OBJ-003, OBJ-004, OBJ-005]
---

# DEL-01-02 · Independent worker

## Purpose and Objective Traceability

The practitioner gets a fresh local worker whose actual context and reasoning choices match the assignment.

[PRD](../../../docs/PRD.md) · D-02–D-04, D-05 and System boundary

[Objectives](../../_Decomposition/Decomposition.md#objectives) · OBJ-001, OBJ-002, OBJ-003, OBJ-004, OBJ-005

## Deliverable Definition — Ontology

- **OUT-001** — Pi launch adapter, extension and loopback tests.

Use stock Pi private RPC and local inference. Exercise an isolated read tool here. DEL-01-05 covers the broader materials case and DEL-04-02 decides whether to continue. Treat a best-effort lookup failure as inconclusive unless expiry is established.

[Product structure](../../PRODUCT_STRUCTURE.md#interface-register) · IF-01, IF-02, IF-03, IF-14, IF-33 and IF-34

## Completion and Reliance Basis — Epistemology

- **REQ-001** — Check the effective launch before prompting (SOW-009, SOW-011, SOW-012, SOW-073, SOW-074).
- **AC-001** — Private models.json and settings.json bind the selected local endpoint, provider, model, effort mapping and limits. Reference the credential indirectly. Verify actual provider and endpoint, the effective pair, agent retry, provider retry and compaction independently after overrides. Refuse a mismatched or unsupported pair before any inference.

- **REQ-002** — Isolate the session and tool context (SOW-013, SOW-014, SOW-015).
- **AC-002** — Fresh jobs start distinct sessions even for matching providers. Only intended instructions, materials and project tools enter the request. Keep parent history, unrelated sessions, ambient configuration and service credentials out.

- **REQ-003** — Preserve the worker result at the process boundary (SOW-019, SOW-026).
- **AC-003** — IPC carries exact text, stop reason and sequenced events bound to launch, job, thread and turn. Early termination stays distinct from a complete multi-part answer.

- **REQ-004** — Inspect without starting a turn (SOW-033).
- **AC-004** — Only a scoped session binding can identify the worker context. Report present, known expired or uncertain availability without prompting, trusting a caller path or modifying history.

## Production and Verification Method — Praxeology

Launch a fresh Pi TASK from a resolved brief and report the effective settings and exact final text. Use the [examination inputs](../../_Decomposition/Decomposition.md#examination-and-integrated-path) and [local needs](deliverable.yaml).

- **VER-001** — Executable check — Use P to vary each setting separately, including project overrides and a provider retry with agent retry disabled. Compare generated settings, observed provider attempts, compaction behaviour, RPC state and request destination. Count zero prompts on a mismatched pair and one intended launch on the control.

- **VER-002** — Executable check — Seed distinct synthetic markers in each allowed and forbidden source. Capture the actual loopback requests for two fresh jobs, compare full tool lists and prompt contents, exercise a project read and verify distinct session identities. Fail on extra or missing context.

- **VER-003** — Executable check — Drive split Unicode past 8,192 UTF-16 units with a final qualification. Compare the entire received text with the generated stream. Repeat with length stop and abort. Check ordering and identity on example tool, operation, compaction and inference events.

- **VER-004** — Executable check — Look up a saved disposable session, wrong workspace, missing file and confirmed expiry with the same journal record. Compare identity, transcript bytes and prompt count before and after. A missing file alone cannot prove expiry.

## Governing Values and Decisions — Axiology

Minimize inherited context without dropping the intended project rules or a final qualification.

## Output and Evaluation Matrix

| Output | Objective refs | Requirement/claim refs | Acceptance refs | Verification refs | Evidence expectation |
|---|---|---|---|---|---|
| OUT-001 | OBJ-001, OBJ-003, OBJ-004, OBJ-005 | REQ-001 | AC-001 | VER-001 | Sanitized configuration comparison and attempt counts |
| OUT-001 | OBJ-001 | REQ-002 | AC-002 | VER-002 | Request comparison and session identities |
| OUT-001 | OBJ-002 | REQ-003 | AC-003 | VER-003 | Stream and IPC differences by event |
| OUT-001 | OBJ-002 | REQ-004 | AC-004 | VER-004 | Read-only session inspection cases |
