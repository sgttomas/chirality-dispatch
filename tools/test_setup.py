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

    def setUp(self):
        self.candidate = deepcopy(self.report)
        self.coverage = self.candidate["coverage"]

    def compare(self):
        setup.check_selection(self.rows, self.candidate, self.text)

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

    def test_missing_correction_case(self):
        needs = self.coverage["declarations"]["DEL-05-04"]["needs"]
        needs.remove(next(n for n in needs if n["from"] == "DEL-03-04"))
        self.assertIn("DEL-05-03", {n["from"] for n in needs})
        with self.assertRaisesRegex(SystemExit, "missing examination inputs"):
            self.compare()


if __name__ == "__main__":
    unittest.main()
