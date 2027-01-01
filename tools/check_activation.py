"""Optional local comparison of the tracked proof with Dispatch's target structure."""

import io
import json
from pathlib import Path
import re
import subprocess
import tokenize

import yaml


STRUCTURE = "execution/PRODUCT_STRUCTURE.md"
WORKFLOW = ".github/workflows/checks.yml"
PROOF = {
    "MOD-04": "src/admission.ts",
    "MOD-05": "src/register.ts src/review.ts",
    "MOD-06": "src/ledger.ts",
    "MOD-07": "src/activity.ts src/pressure.ts",
    "MOD-08": "src/lookup.ts src/pi-runner.ts",
    "MOD-09": "src/worker.ts",
    "MOD-11": "src/dispatch.ts",
    "MOD-12": "src/main.ts src/config.ts src/http.ts",
    "MOD-13": "scripts/t3.ts",
    "MOD-14": "scripts/evidence.ts scripts/reconcile.ts",
}
OUTSIDE = {
    "entry": "AGENTS.md CLAUDE.md README.md init-prompt.md LICENSE",
    "configuration": ".editorconfig .gitattributes .gitignore .prettierrc.json "
                     "tsconfig.json package.json package-lock.json " + WORKFLOW,
    "exercises": "scripts/bench.ts scripts/capture.ts scripts/client.ts scripts/interactive.ts "
                 "scripts/pair.ts scripts/projects.ts scripts/prove.ts scripts/stdio-proof.ts",
    "installation": "scripts/install-mac.sh",
}
Q7 = {
    ("src/activity.ts", "src/worker.ts", "type"),
    ("src/pressure.ts", "src/worker.ts", "type"),
    ("src/pressure.ts", "src/ledger.ts", "type"),
    ("src/pressure.ts", "src/dispatch.ts", "type"),
    ("src/worker.ts", "src/dispatch.ts", "type"),
    ("src/worker.ts", "src/ledger.ts", "type"),
    ("src/admission.ts", "node:sqlite", "type"),
    ("scripts/evidence.ts", "node:sqlite", "import"),
    ("scripts/bench.ts", "node:sqlite", "import"),
    ("scripts/projects.ts", "node:sqlite", "import"),
}
WARRANTS = {
    "actions/checkout": "Examine the submitted head without saving checkout credentials.",
    "actions/setup-node": "Use the Node 24 runtime for direct TypeScript execution.",
    "python3 -B tools/check_entry.py": "Check the pinned Library and shared entry instructions.",
    "npm ci --ignore-scripts": "Install the locked proof dependencies without lifecycle scripts.",
    "npm run check": "Type-check the proof, scripts and tests together without emitting code.",
    "npm test": "Exercise scoped access, verification, recovery and cleanup on loopback.",
}


def structure(text):
    roots, order = {}, {}
    table = text.split("| ModuleID |", 1)[1].split("\n\n", 1)[0]
    for row in table.splitlines()[2:]:
        module, _, _, _, _, needs, _, standing, root, _ = (s.strip() for s in row.strip("|").split("|"))
        dependencies = set() if needs == "—" else set(needs.split(", "))
        if module in order or not dependencies <= order.keys():
            raise ValueError(f"{module} duplicate or out of dependency order")
        order[module] = dependencies
        if standing != "external":
            roots[module] = root + "/"
    if set(order) != {f"MOD-{i:02}" for i in range(1, 16)}:
        raise ValueError("Incomplete module table")
    return roots, order


def owners(path, roots):
    for name, paths in (PROOF | OUTSIDE).items():
        if path in paths.split():
            yield name
    for name, root in (roots | {d: d + "/" for d in ("docs", "execution", "tools", "test")}).items():
        if path.startswith(root):
            yield name


def boundaries(paths, roots, order, files, edges, dependencies):
    owned = {}
    for path in paths:
        names = list(owners(path, roots))
        if len(names) != 1:
            yield f"{path} has {len(names)} owners"
            continue
        owned[path] = names[0]
        if path.startswith(("src/", "test/", "scripts/")) and path.endswith(SOURCES) and path not in files:
            yield f"{path} outside tsconfig"
        test = re.search(r"\.(test|spec)\.[cm]?[jt]sx?$", path)
        if test and not re.fullmatch(r"test/[^/.][^/]*\.test\.ts", path):
            yield f"{path} outside npm test"
    if not any(owner in order and path.endswith(SOURCES) for path, owner in owned.items()):
        yield "No product sources"
    for source, target, kind in edges:
        owner = owned.get(source)
        if (source, target, kind) in Q7:
            continue
        if target == "node:sqlite":
            if owner not in {"MOD-06", "test", "tools"}:
                yield f"{source} imports SQLite outside the journal"
            continue
        if target == "@earendil-works/pi-coding-agent":
            provider = "MOD-01"
        elif target.startswith("node:") or target in dependencies:
            continue
        elif target in owned:
            provider = owned[target]
        else:
            yield f"{source} has no tracked or declared target for {target}"
            continue
        if owner in order and owner != provider and provider not in order[owner]:
            yield f"{source} ({owner}) -> {target} ({provider}) outside DependsOn"


SOURCES = (".ts", ".mts", ".cts", ".tsx", ".js", ".mjs", ".cjs", ".jsx")
HYGIENE = {
    "deferral": r"\b(todo|fixme|hack|xxx|workaround|deprecated)\b",
    "suppression": r"@ts-(ignore|nocheck|expect-error)|eslint-disable|prettier-ignore|\bnoqa\b|"
                   r"type:\s*ignore|pyright:\s*ignore|pylint:\s*disable|shellcheck\s+disable|"
                   r"(?:istanbul|c8|node:coverage) ignore",
    "trace": r"\b(PR\s*#?\d+|DEL-\d+-\d+|SOW-\d+|review[- ]round|this session|last session)\b",
    "commented code": r"^[\s/*#]*(?:\w+[.\w]*\(.*\)\s*;?$|(?:const|let|var|def|function|class|import)\s+\w+"
                      r"|\w+\s*=[^=]|return\s+.+;|(?:if|for|while)\s*\()",
}


def other_comments(path, text):
    if path.endswith(".py"):
        for token in tokenize.generate_tokens(io.StringIO(text).readline):
            if token.type == tokenize.COMMENT:
                yield path, token.start[0], token.string
    if path.endswith(".sh"):
        for number, line in enumerate(text.splitlines(), 1):
            found = re.search(r"(^|\s)#.*", line)
            if found:
                yield path, number, found.group()


def hygiene(comments):
    for path, line, text in comments:
        for problem, pattern in HYGIENE.items():
            if re.search(pattern, text, re.I | re.M):
                yield f"{path}:{line} {problem}"


def warrants(workflow, scripts):
    jobs = yaml.safe_load(workflow)["jobs"]
    job = jobs.get("checks", {})
    steps = job.get("steps", [])
    if any(item.get("if", True) is not True for item in [job, *steps]):
        yield f"{WORKFLOW} job or step no longer unconditionally scheduled"
    keys = [s["uses"].partition("@")[0] if "uses" in s else s["run"].strip() for s in steps]
    for i, key in enumerate(keys):
        if key.endswith("\npython3 -B tools/check_entry.py"):
            keys[i] = key.splitlines()[-1]
    if list(jobs) != ["checks"] or keys != list(WARRANTS) or any(not w.strip() for w in WARRANTS.values()):
        yield f"{WORKFLOW} steps and warrants disagree"
    expected = {"check": "tsc --noEmit", "test": "node --test --test-concurrency=1 test/*.test.ts"}
    if not expected.items() <= scripts.items():
        yield "Check the npm commands against their warrants"


def compiler(sources):
    command = ["node", "tools/check_activation.mjs"]
    result = subprocess.check_output(command, input=json.dumps(sources), text=True)
    return json.loads(result)


def check(paths):
    roots, order = structure(Path(STRUCTURE).read_text())
    package = json.loads(Path("package.json").read_text())
    meta = compiler({p: Path(p).read_text() for p in paths if p.endswith(SOURCES)})
    for path in paths:
        if path.endswith((".py", ".sh")):
            meta["comments"].extend(other_comments(path, Path(path).read_text()))
    dependencies = package["dependencies"] | package["devDependencies"]
    errors = list(boundaries(paths, roots, order, meta["files"], meta["edges"], dependencies))
    errors.extend(hygiene(meta["comments"]))
    errors.extend(warrants(Path(WORKFLOW).read_text(), package["scripts"]))
    installer = Path("scripts/install-mac.sh").read_text()
    if ("src/main.ts" not in paths or "app+'/src/main.ts'" not in installer
            or package["scripts"].get("start") != "node src/main.ts"):
        errors.append("Check installer and service entry paths together")
    if errors:
        raise SystemExit("\n".join(sorted(errors)))
    departures = Q7.intersection(map(tuple, meta["edges"]))
    print(f"{len(paths)} tracked paths, {len(meta['edges'])} references, {len(WARRANTS)} CI step warrants")
    print(f"{len(departures)} Q7 references remain. Review SQL, configuration and runtime bindings separately.")


if __name__ == "__main__":
    check(set(subprocess.check_output(["git", "ls-files", "-z"]).decode().split("\0")) - {""})
