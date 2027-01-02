"""In-memory controls for the optional local checks."""

import json
from pathlib import Path
import unittest
from unittest.mock import patch

import check_activation as check


class Activation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.roots, cls.order = check.structure(Path(check.STRUCTURE).read_text())
        cls.workflow = Path(check.WORKFLOW).read_text()
        cls.scripts = json.loads(Path("package.json").read_text())["scripts"]
        cls.meta = check.compiler({
            "src/activity.ts": """
                import type { systemPressure } from './inference/pressure.ts';
                import { idle } from './worker.ts';
                const literal = '// TODO';
                // @ts-ignore
                const a = 1; /* FIXME */
            """,
            "src/inference/reader.ts": "export * from '../worker.ts';",
            "src/worker.ts": "new URL('./pi-runner.ts', import.meta.url);",
            "src/brief/resolve.ts": "await import('../ledger.ts');",
            "tools/fixture.mjs": "// const skipped = true;\n// PR #12\n",
        })

    def check_paths(self, paths, edges=(), *, files=None, roots=None):
        return list(check.boundaries(paths, roots or self.roots, self.order,
                                     paths if files is None else files, edges, {}))

    def test_mixed_roots(self):
        paths = {"src/activity.ts", "src/inference/pressure.ts", "src/inference/reader.ts", "src/worker.ts", "src/pi-runner.ts",
                 "src/brief/resolve.ts", "src/ledger.ts"}
        valid = [edge for edge in self.meta["edges"] if edge[-1] in {"type", "url"}]
        self.assertEqual(len(valid), 2)
        self.assertFalse(self.check_paths(paths, valid))
        self.assertIn("src/pi-runner.ts", self.check_paths(paths - {"src/pi-runner.ts"}, valid)[0])
        errors = self.check_paths(paths, self.meta["edges"])
        self.assertCountEqual([e.split()[0] for e in errors],
                              ["src/activity.ts", "src/inference/reader.ts", "src/brief/resolve.ts"])
        self.assertTrue(all("outside DependsOn" in e for e in errors))

    def test_ownership_and_selection(self):
        paths = {"src/admission.ts", "test/contract.test.ts"}
        self.assertFalse(self.check_paths(paths))
        self.assertIn("0 owners", self.check_paths(paths | {"src/new.ts"})[0])
        duplicate = self.roots | {"MOD-05": "src/"}
        self.assertIn("2 owners", self.check_paths(paths, roots=duplicate)[0])
        self.assertIn("outside tsconfig", self.check_paths(paths, files={"src/admission.ts"})[0])
        self.assertIn("outside npm test", self.check_paths(paths | {"test/group/lost.test.ts"})[0])
        self.assertIn("No product", self.check_paths({"test/contract.test.ts"})[0])
        for kind in ("type", "import"):
            self.assertFalse(self.check_paths(paths, [("src/admission.ts", "node:sqlite", kind)]))
            policy = "src/capacity/index.ts"
            self.assertTrue(self.check_paths({policy}, [(policy, "node:sqlite", kind)]))

    def test_journal_readers(self):
        for source in ("scripts/evidence.ts", "scripts/bench.ts", "scripts/projects.ts"):
            paths = {source, "src/journal/evidence.ts"}
            self.assertFalse(self.check_paths(paths, [(source, "src/journal/evidence.ts", "import")]))
            self.assertIn("outside the journal", self.check_paths(paths, [(source, "node:sqlite", "import")])[0])

    def test_removed_departures(self):
        for source, target in [
            ("src/activity.ts", "src/worker.ts"),
            ("src/inference/pressure.ts", "src/dispatch.ts"),
            ("src/worker.ts", "src/ledger.ts"),
            ("src/worker.ts", "src/dispatch.ts"),
            ("src/capacity/index.ts", "src/ledger.ts"),
        ]:
            self.assertTrue(self.check_paths({source, target}, [(source, target, "type")]))

    def test_hygiene(self):
        comments = self.meta["comments"] + list(check.other_comments("tools/a.py", "'# TODO'  # noqa"))
        comments += list(check.other_comments("scripts/b.sh", "# shellcheck disable=SC1000"))
        self.assertCountEqual([e.split(" ", 1)[1] for e in check.hygiene(comments)],
                              ["suppression", "deferral", "commented code", "trace", "suppression", "suppression"])

    def test_step_warrants(self):
        self.assertFalse(list(check.warrants(self.workflow, self.scripts)))
        for edit in ("", "      - run: npm run other\n"):
            workflow = self.workflow.replace("      - run: npm run check\n", edit)
            self.assertTrue(list(check.warrants(workflow, self.scripts)))
        narrower = self.scripts | {"test": "node --test test/pi.test.ts"}
        self.assertTrue(list(check.warrants(self.workflow, narrower)))

    def test_inactive_check_keeps_command_text(self):
        for marker, indent in (("run: npm test", "        "), ("runs-on: ubuntu-latest", "    ")):
            with self.subTest(marker=marker):
                conditional = self.workflow.replace(marker, f"if: false\n{indent}{marker}")
                self.assertIn("run: npm test", conditional)
                self.assertTrue(list(check.warrants(conditional, self.scripts)))
                enabled = conditional.replace("if: false", "if: true")
                self.assertFalse(list(check.warrants(enabled, self.scripts)))

    def test_weaker_comparisons_let_the_same_errors_pass(self):
        paths = {"src/activity.ts", "src/worker.ts"}
        forbidden = [("src/activity.ts", "src/worker.ts", "import")]
        self.assertTrue(self.check_paths(paths, forbidden))
        with patch.dict(self.order, {"MOD-07": {"MOD-09"}}):
            self.assertFalse(self.check_paths(paths, forbidden))

        unowned = paths | {"src/stray.ts"}
        self.assertTrue(self.check_paths(unowned))
        with patch.dict(check.OUTSIDE, {"other": "src/stray.ts"}):
            self.assertFalse(self.check_paths(unowned))

        bare = [("test/a.test.ts", 1, "// @ts-ignore")]
        self.assertTrue(list(check.hygiene(bare)))
        with patch.dict(check.HYGIENE):
            del check.HYGIENE["suppression"]
            self.assertFalse(list(check.hygiene(bare)))

        missing = self.workflow.replace("      - run: npm run check\n", "")
        self.assertTrue(list(check.warrants(missing, self.scripts)))
        with patch.dict(check.WARRANTS):
            del check.WARRANTS["npm run check"]
            self.assertFalse(list(check.warrants(missing, self.scripts)))


if __name__ == "__main__":
    unittest.main()
