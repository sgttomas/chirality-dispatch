"""Check that a local setup comparison detects omissions left by pair-only checks."""

import csv
from copy import deepcopy
import sys
import unittest

import check_setup as setup


class Selection(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        setup.check_release()
        sys.path.insert(0, str(setup.LIBRARY))
        from tools.validation import validate_setup_crosschecks

        with (setup.REGISTERS / "Deliverables.csv").open(newline="") as source:
            cls.rows = list(csv.DictReader(source))
        cls.text = setup.BASIS.read_text()
        cls.report = validate_setup_crosschecks.run(setup.EXECUTION, main_document=setup.BASIS)
        cls.original = setup.read_declarations(cls.rows)

    def setUp(self):
        self.candidate = deepcopy(self.report)
        self.coverage = self.candidate["coverage"]
        self.declarations = deepcopy(self.original)

    def compare(self):
        setup.check_selection(self.rows, self.candidate, self.text, self.declarations)

    def test_complete_selection(self):
        self.compare()

    def test_missing_scope(self):
        self.coverage["scopes"].pop()
        with self.assertRaisesRegex(SystemExit, "population"):
            self.compare()

    def test_unread_order(self):
        self.coverage["orders"].pop()
        with self.assertRaisesRegex(SystemExit, "missed an allocation order"):
            self.compare()

    def test_dropped_use(self):
        needs = self.coverage["declarations"]["DEL-04-02"]["needs"]
        needs.remove(next(n for n in needs if n["from"] == "DEL-04-01"))
        self.assertIn("DEL-04-01", {n["from"] for n in needs})
        with self.assertRaisesRegex(SystemExit, "separate uses"):
            self.compare()

    def test_copied_writer_use_preserves_count(self):
        key = "DEL-04-02"
        for field in ("condition", "when"):
            with self.subTest(field=field):
                self.declarations = deepcopy(self.original)
                uses = [n for n in self.declarations[key]["needs"] if n["from"] == "DEL-04-01"]
                self.assertEqual(len(uses), 4)
                uses[1][field] = "  " + uses[0][field].upper()
                with self.assertRaisesRegex(SystemExit, f"distinct {field}"):
                    self.compare()

    def test_missing_pi_inputs(self):
        for key in ("DEL-02-05", "DEL-01-05"):
            for source in ("external:pi-runtime", "doc:test/pi.test.ts", "doc:test/interactive.test.ts"):
                with self.subTest(key=key, source=source):
                    self.declarations = deepcopy(self.original)
                    needs = self.declarations[key]["needs"]
                    needs.remove(next(n for n in needs if n["from"] == source))
                    with self.assertRaisesRegex(SystemExit, f"{key} missing Pi fixture"):
                        self.compare()

    def test_pi_input_without_trigger(self):
        needs = self.declarations["DEL-02-05"]["needs"]
        del next(n for n in needs if n["from"] == "external:pi-runtime")["when"]
        with self.assertRaisesRegex(SystemExit, "missing Pi fixture"):
            self.compare()

    def test_missing_correction_case(self):
        needs = self.coverage["declarations"]["DEL-05-04"]["needs"]
        needs.remove(next(n for n in needs if n["from"] == "DEL-03-04"))
        self.assertIn("DEL-05-03", {n["from"] for n in needs})
        with self.assertRaisesRegex(SystemExit, "missing examination inputs"):
            self.compare()


if __name__ == "__main__":
    unittest.main()
