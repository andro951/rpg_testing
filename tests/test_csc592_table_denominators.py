import importlib.util
from pathlib import Path
import unittest


spec = importlib.util.spec_from_file_location(
    "csc592_build_tables",
    Path(__file__).resolve().parents[1] / "results" / "csc592" / "build_tables.py",
)
tables = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tables)


class FullRosterAccuracyTests(unittest.TestCase):
    def test_unscorable_trial_is_a_failure_not_an_exclusion(self):
        rows = [
            {"intent": True},
            {"intent": False},
            {"intent": None, "no_reply": "documented_runaway"},
            {"intent": None, "no_reply": "assumed_runaway"},
            {"intent": None, "no_reply": "interrupted_unclassified"},
        ]
        row, = tables.aggregate(rows, (), ("intent",))
        self.assertEqual((row["planned"], row["intent_scored"], row["intent_failed"]), (5, 2, 4))
        self.assertEqual(tables.display(row), "1/5 (20.00%)")

    def test_all_unscorable_is_zero_not_not_applicable(self):
        row, = tables.aggregate([{"intent": None, "no_reply": "documented_runaway"}], (), ("intent",))
        self.assertEqual(tables.display(row), "0/1 (0.00%)")
        self.assertEqual(tables.display(None), "n/a")

    def test_peaks_include_setups_with_unscorable_trials(self):
        rows = [
            {"model": "m", "format": "a", "planned": 3, "intent_scored": 2, "intent_exact": 2},
            {"model": "m", "format": "b", "planned": 3, "intent_scored": 3, "intent_exact": 1},
            {"model": "m", "format": "c", "planned": 3, "intent_scored": 3, "intent_exact": 2},
        ]
        self.assertEqual(tables.peak(rows, ("model",), "intent", 3), [rows[0], rows[2]])
