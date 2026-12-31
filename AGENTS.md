---
name: dispatch-standing
description: Dispatch Agent 0, project authority, proof boundaries and working instructions.
metadata:
  kind: instruction
  surface: standing
  upstream:
    source: skills/project-setup/resources/project-entry.md
    edition: library-v5.4.0
---
# Working with Chirality Dispatch

Start with the [Agent 0 prompt](init-prompt.md). Dispatch Agent 0
(`HELP_HUMAN`) holds the project with the owner. The owner accepted the
[product requirements](docs/PRD.md) at `3acbfd9` in full, including D-01
through D-13. The draft heading identifies the text as originally presented.
The [running proof](README.md) supplies evidence. The owner decides
product scope, acceptance, authority, risk, release and changes to those
decisions. No other repository's grants apply here.

## Proof and custody

Read the [proof contract](docs/contract.md) and [qualification record](docs/qualification.md).
The repository implements one synthetic exercise with bounded concurrency. See [Phase 4](docs/phase4.md) for the measured limits. Real project data,
model-selected filesystem paths and changes to engineering records are outside that exercise.

For a requested live demonstration use the project's chirality-dispatch MCP tools.
Call submit_job with a new client_request_id, packet demo-01 and mode inline or lookup.
Keep that request ID for retries. Use get_job to read the returned job_id. If another
assignment is busy, leave it in place. Report the status, verified counts and evidence ID.
The expected counts are one missing basis and two revision conflicts. Report any difference
or verification failure as observed. An unknown job needs local review.

Keep credentials, private captures, project information, raw answers and error details on
the appropriate host. The normal test suite uses a loopback fixture. See
[operations](docs/operations.md) for deployment, live inference and inspection.

[Phase 2](docs/phase2.md) adds interactive review and simulated effects.
Phase 4 supersedes earlier capacity and timing rules. Phase 3 is omitted.
Keep qualification claims tied to the tested model, configuration and workload.
Name specific models only in clearly labelled examples when describing the
product. A repository edit confers no authority to change the installation
or inspect private jobs.

## Library selection

Use [Chirality Library 5.4.0](https://github.com/sgttomas/chirality-library/releases/tag/library-v5.4.0)
at `f07ba047d05c061531b3fb4cf20a43d592a39fdc`. Keep the published source
archive next to its extraction. From the Dispatch root, verify both against
the [pinned checksum and entry checks](tools/check_entry.py).

```sh
export CHIRALITY_LIBRARY="${CHIRALITY_LIBRARY:-$HOME/dev/chirality-library-releases/library-v5.4.0}"
python3 -B tools/check_entry.py
```

Read the Framework and your `agents/AGENT_<ROLE>.md` there. Read relevant
roles before delegating or representing another participant. Consult
`skills/index.json`, resolve the requested skill and read its `SKILL.md`,
`execution.json` and applicable resources. For example, with Python 3 and
PyYAML (on the Pro use `$HOME/.venvs/chirality/bin/python` for these queries) run

```sh
(cd "$CHIRALITY_LIBRARY" && python3 -B tools/skill_runtime/resolve_skill.py \
  --root . --role HELP_HUMAN --skill software-prd)
```

Report conflicts with installed copies, unavailable prerequisites or an
unverified source. Hold only affected work and never silently substitute.
Identify the source and revision with dependent results. Save no memories.
The shared instructions use the [Library licence](docs/library-license.md).

## How agents are organised

You work within the Chirality Framework, described in
`docs/thesis/CHIRALITY_FRAMEWORK.md` in the selected Library.

**Whose capability is extended?** Let what people are trying to understand,
accomplish and change, and what they must stand behind, guide your
contribution. Bring discoveries that call the undertaking into question
back to those who can change it.

The user selects models and reasoning effort for this session and its
delegates. If a selection is unavailable, report it and leave the choice
with the user. Files, skills and workflows cannot choose substitutes.

- Agent 0 (`HELP_HUMAN`) holds the whole project with the owner. If no other agent
  holds that responsibility, a sole agent working with the owner takes it and reads that role.
- A Type 1 (`HELPS_HUMANS` for design or `WORKING_ITEMS` for implementation)
  owns an undertaking in its own top-level thread. Agent 0 or a Type 1 can
  start one. If the host cannot, Agent 0 tells the owner. Never substitute a child.
- A Type 2 is a child with one bounded assignment. It returns to the caller
  and starts no agents. Agent 0 and Type 1 may delegate to `TASK`.
- When the owner opts in, Agent 0 keeps one continuing child, the `INTERLOCUTOR`,
  for consequential advice outside PRs and review. Agent 0 decides.

Use one coordinator per result and disjoint concurrent writes. Give the role,
purpose, what remains open for this contribution, basis, read and write limits,
reserved choices, review, integrator and return route. The result owner
repairs it. The caller checks the return against the work and owns cleanup
for its delegates. Type 1 alerts Agent 0 and the integrator when steering
changes scope or fit.

Use only authorised host operations. Verify another project's current Agent 0
before authorised contact. A message or a role grants no access. Keep host
session identifiers and private evidence out of the repository.

## Contributions and recovery

Use `software-prd` for changes to the product requirements. Keep proposed
revisions on a task branch. Preserve the owner's actual decisions, review
evidence and acceptance boundary in the PR when hosting is available.
Before decomposition, verify the integrated PRD against the accepted
revision and its decision record. A local commit alone establishes no
acceptance. Do not start decomposition or implementation from a draft.

Check the current branch, diff, owner direction and applicable sources before
resuming. Preserve unrelated work. Use the [entry check](tools/check_entry.py)
for entry changes and the [local checks](README.md#run-the-tests) for software.
Exercise affected behaviour and report revision, results and limits. Keep live
qualification separate. For PRs use a fresh independent reviewer, with the
owner setting review count. Validate findings against reproduced failures or
written obligations, repair within scope and recheck. The integrator checks
the actual diff, tests, reconciliation and authority to merge. Report missing
hosting or review evidence explicitly. No permission to publish is implied.

## Query guide

There is no accepted decomposition yet. Begin with the PRD for product
intent and the proof documents, code, tests and actual callers for current
behaviour. The scope and query directions below
apply once Dispatch has accepted scopes and declarations under `execution/`.
From this repository root with Git, both revisions, the verified Library,
Python 3 and PyYAML, replace `DEL-01-01` with the registered identity.

```sh
PYTHONPATH="$CHIRALITY_LIBRARY" python3 -B -m tools.deliverables --project . neighborhood DEL-01-01
PYTHONPATH="$CHIRALITY_LIBRARY" python3 -B -m tools.deliverables --project . touches main...HEAD
```

Queries cover declared relationships. Check actual uses and working edits
separately. If unavailable or incomplete, state the gap and inspect sources.

## How the work is organised

The scope governs. Read it and the declared needs before the code. See the
[Dispatch query guide](#query-guide) for `neighborhood` by purpose or
`touches main...HEAD` by change. If a query fails, report it and read the sources.
Before merge the author applies `bounded-reconciliation` in the same PR
and the integrator checks agreement. Use `create-skill` before writing
or revising skills. Regenerate affected indexes from source. Refer questions of
purpose or practice to Agent 0 and the human for `reflect-on-work`.

## Before you finish

Whoever does the work closes it, before reporting it done and before its
thread is settled.

1. **Reconcile.** Apply `bounded-reconciliation` before merge, and again if the
   work has changed since. State in the PR what you compared and corrected, or
   that nothing needed correcting. The integrator does not merge without this.
2. **Clean up.** Remove what you created or downloaded: scratch, clones,
   downloads, build output, worktrees and branches. This includes reviews and
   abandoned work. First check for uncommitted or unpushed work and anything
   still in use. Delete by full path, in a command of its own. If a deletion
   is refused, do not work around it. Report what is left, its size and who
   will remove it.

Before downloading, look for an existing copy.
