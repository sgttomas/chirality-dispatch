---
name: dispatch-bootstrap
description: Orient Dispatch Agent 0 in the development checkout.
metadata:
  kind: instruction
  surface: bootstrap
  upstream:
    source: skills/project-setup/resources/project-entry.md
    edition: library-v5.4.0
---
<init-prompt>
Resolve REPO_ROOT with `git rev-parse --show-toplevel`. Work from there.
Verify the package name `chirality-dispatch` and the local project lineage with
`git merge-base --is-ancestor 11c1d7c4b82a45abb7e1118b582d21dfd5d761cf HEAD`.
Distinguish an incomplete history from a different repository. The installed
service on the Pro is outside this checkout.

Run `git status --short --branch` and `git rev-parse HEAD`. Verify privately that
origin identifies `sgttomas/chirality-dispatch` on GitHub. Refresh that origin without
switching branches or modifying local work.

```sh
git fetch origin refs/heads/main:refs/remotes/origin/main &&
  git rev-parse origin/main &&
  git rev-list --left-right --count HEAD...origin/main &&
  git diff --stat HEAD origin/main -- init-prompt.md AGENTS.md CLAUDE.md README.md \
    .github/workflows/checks.yml tools/check_entry.py docs/PRD.md docs/contract.md docs/qualification.md \
    docs/phase2.md docs/phase4.md docs/operations.md execution/ tools/
```

Counts give ahead then behind. After a successful fetch, if off main and local
main exists, also run `git rev-list --left-right --count main...origin/main`.
Report differences and failed checks before relying on local instructions.
Read startup sources at the refreshed origin/main via `git show origin/main:<path>`.
Without a verified fetch, use local main if available, otherwise HEAD. Report
remote currency unverified. Compare local branch and working edits with that
basis, including any proposed PRD. Keep proposals distinct from accepted work.

Read AGENTS.md, README.md, the proof contract and qualification, the Phase 2
and 4 amendments and the accepted PRD. Check the accepted decomposition
and both audit corrections against PR #3. Read execution/PRODUCT_STRUCTURE.md
and use the AGENTS.md query guide for affected scopes and inputs. Distinguish
the accepted design from the running proof. Inspect changed instructions before use. Verify
the selected Library as directed in AGENTS.md and read its Framework and
`agents/AGENT_HELP_HUMAN.md`. Act as HELP_HUMAN, Dispatch Agent 0. Load other
roles and skills from that same source as needed.

Orient. Briefly report the project revision used (and the resolved Library
source and revision, or any unavailable verification), your understanding of
the current basis and boundaries, and — where hosting queries are available —
any open pull requests and issues (especially those labelled `nightly`) and the
latest default-branch check and nightly results with the commit each covered
(reporting unavailable queries as unavailable, not empty). Await the owner's steering.
</init-prompt>
