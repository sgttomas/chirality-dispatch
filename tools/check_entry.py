"""Compare the Dispatch entry and its Library sources with the pinned release."""

import hashlib
import os
from pathlib import Path
import re
import tarfile


ROOT = Path(__file__).resolve().parents[1]
EDITION = "library-v5.4.0"
DIGEST = "5e194fdf87cebe3a8b6cd4181b1f2d4bc2f03116fe5862b1930c8d0fb421a286"
LIBRARY = Path(os.environ.get("CHIRALITY_LIBRARY", Path.home() / "dev/chirality-library-releases" / EDITION))


def check_release():
    archive = LIBRARY.parent / "chirality-library-5.4.0-source.tar.gz"
    if not archive.is_file() or not LIBRARY.is_dir():
        raise SystemExit(f"Need {archive} and its extraction at {LIBRARY}")
    expected = set()
    with archive.open("rb") as stream:
        if hashlib.sha256(stream.read()).hexdigest() != DIGEST:
            raise SystemExit("Library archive checksum mismatch")
        stream.seek(0)
        with tarfile.open(fileobj=stream, mode="r:gz") as release:
            for member in release:
                if member.isfile():
                    path = LIBRARY / member.name.split("/", 1)[1]
                    expected.add(path)
                    if not path.is_file() or path.read_bytes() != release.extractfile(member).read():
                        raise SystemExit(f"Missing or changed Library source {path}")
    for path in LIBRARY.rglob("*"):
        if path.is_symlink():
            raise SystemExit(f"Unexpected Library symlink {path}")
        if path.is_file() and path not in expected:
            if path.parent.name != "__pycache__" or path.suffix != ".pyc":
                raise SystemExit(f"Extra Library source {path}")
    print(f"Verified {len(expected)} sources at {LIBRARY} ({EDITION})")


def check_entry():
    if (ROOT / "CLAUDE.md").read_bytes() != b"@AGENTS.md\n":
        raise SystemExit("CLAUDE.md must point to AGENTS.md")
    entry = (ROOT / "AGENTS.md").read_text()
    guide = (LIBRARY / "skills/project-setup/resources/project-entry.md").read_text()
    common = guide.split("```markdown\n", 1)[1].split("```", 1)[0]
    common = common.replace("[LOCAL: link to the project query guide]", "[Dispatch query guide](#query-guide)")
    for section in re.split(r"(?m)(?=^## )", common):
        if section.strip() and section.strip() not in entry:
            raise SystemExit(f"Check shared passage {section.splitlines()[0]}")
    for name in ("AGENTS.md", "init-prompt.md"):
        if f"edition: {EDITION}" not in (ROOT / name).read_text():
            raise SystemExit(f"Check Library edition in {name}")
    for doc in [ROOT / name for name in ("AGENTS.md", "init-prompt.md", "README.md", "docs/PRD.md")]:
        if doc.name == "PRD.md" and not doc.exists():
            continue
        for target in re.findall(r"\]\(([^)]+)\)", doc.read_text()):
            if "://" in target:
                continue
            path = target.partition("#")[0]
            linked = (doc.parent / path).resolve() if path else doc
            if not linked.is_file() or ROOT not in linked.parents:
                raise SystemExit(f"Invalid local link in {doc.name} to {target}")
    print("Dispatch entry, shared passages and local file links verified")


if __name__ == "__main__":
    check_release()
    check_entry()
