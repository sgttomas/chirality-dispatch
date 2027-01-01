"""Check the selected Dispatch contracts locally with the pinned Library."""

import csv
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

import yaml

from check_entry import LIBRARY, ROOT, check_release


EXECUTION = ROOT / "execution"
REGISTERS = EXECUTION / "_Decomposition"
BASIS = REGISTERS / "Decomposition.md"


def run(*command, cwd=LIBRARY):
    result = subprocess.run(command, cwd=cwd, stdout=subprocess.PIPE, text=True)
    if result.returncode:
        raise SystemExit(result.stdout or f"Command failed: {command}")
    return result.stdout


def check_scope(row):
    key = row["DeliverableID"]
    folder = EXECUTION / row["PackageID"] / key
    path = folder / "ScopeOfWork.md"
    run("zsh", "tools/validation/check_min_viable_fileset.sh", "--current", folder, key)
    declaration = yaml.safe_load((folder / "deliverable.yaml").read_text())
    if declaration["name"] != row["Name"]:
        raise SystemExit(f"{key} name differs from the register")
    run(sys.executable, "-B", "tools/scope_of_work/validate_scope_of_work.py", path,
        "--require-verification-kind")
    checklist = json.loads(run(sys.executable, "-B", "tools/scope_of_work/derive_review_checklist.py", path))
    if checklist["source"]["sha256"] != hashlib.sha256(path.read_bytes()).hexdigest():
        raise SystemExit(f"{key} checklist and scope disagree")
    return checklist["item_count"]


def check_selection(rows, report, text):
    coverage = report["coverage"]
    expected = {row["DeliverableID"] for row in rows}
    scopes = {item["id"] for item in coverage["scopes"]}
    if (not expected or len(expected) != len(rows) or scopes != expected
            or len(coverage["scopes"]) != len(rows) or set(coverage["declarations"]) != expected):
        raise SystemExit("Scope or declaration population differs from the register")

    allocation = text.split("## Allocation\n", 1)[1].split("\n## ", 1)[0]
    chains = [re.findall(r"DEL-\d\d-\d\d", line.split("order:", 1)[1])
              for line in allocation.splitlines() if "order:" in line]
    if not chains or chains != [entry["ids"] for entry in coverage["orders"]]:
        raise SystemExit("Setup reader missed an allocation order")
    pairs = [(a, b) for chain in chains for a, b in zip(chain, chain[1:])]
    observed = [pair for entry in coverage["orders"] for pair in entry["pairs"]]
    if (pairs != [(pair["earlier"], pair["later"]) for pair in observed]
            or any(pair["result"] not in {"direct", "duplicate"} for pair in observed)):
        raise SystemExit("Check every adjacent writer pair at the receiving declaration")

    # XSU deduplicates edges. Each shared part still needs its own use condition.
    for a, b in set(pairs):
        uses = [need for need in coverage["declarations"][b]["needs"] if need["from"] == a]
        if len(uses) < pairs.count((a, b)):
            raise SystemExit(f"{b} needs separate uses for the shared changes from {a}")
    exams = text.split("### Deliverable examinations\n", 1)[1].split("\n### ", 1)[0]
    cases = [re.findall(r"DEL-\d\d-\d\d", line) for line in exams.splitlines() if line.startswith("| DEL-")]
    if len(cases) != len(rows) or {case[0] for case in cases} != expected:
        raise SystemExit("Examination population differs from the register")
    for key, *inputs in cases:
        sources = {need["from"] for need in coverage["declarations"][key]["needs"]}
        missing = set(inputs) - sources
        if missing:
            raise SystemExit(f"{key} missing examination inputs {sorted(missing)}")
    print(f"{len(expected)} deliverables, {len(chains)} orders, {len(pairs)} writer uses")


def main():
    check_release()
    run(sys.executable, "-B", "tools/validation/validate_decomposition_registers.py",
        EXECUTION, "--families", "XRG,STR", "--strict", "--main-document", BASIS)
    with (REGISTERS / "Deliverables.csv").open(newline="") as source:
        rows = list(csv.DictReader(source))
    sys.path.insert(0, str(LIBRARY))
    from tools.validation import validate_setup_crosschecks as crosschecks

    report = crosschecks.run(EXECUTION, main_document=BASIS)
    if report["findings"] or report["skipped"]:
        crosschecks.print_report(report, 20)
        raise SystemExit(1)
    check_selection(rows, report, BASIS.read_text())
    count = sum(check_scope(row) for row in rows)
    print(f"{count} criteria in derived checklists")
    print(run(sys.executable, "-B", "tools/scope_of_work/check_boundary_owner_resolution.py",
              EXECUTION, "--show-not-checkable").strip())
    query = json.loads(subprocess.check_output(
        [sys.executable, "-B", "-m", "tools.deliverables", "--project", ".", "check"],
        cwd=ROOT, env={**os.environ, "PYTHONPATH": str(LIBRARY)}, text=True))
    for need in query["needs"]:
        if need["supplier"]["state"] == "unknown" and not need["from"].startswith("external:"):
            raise SystemExit(f"Unresolved supplier at {need['source']}")
    print(f"{len(query['needs'])} uses, {len(query['unknown'])} external, {len(query['cycles'])} cycles")
    print("Inspect input suitability, open conditions and verification meaning separately.")


if __name__ == "__main__":
    main()
