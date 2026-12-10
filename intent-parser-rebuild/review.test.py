"""Integrity checks for the manual-review completeness gate."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import review


class ReviewIntegrityTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.root = Path(self.directory.name)
        self.replay = self.root / "replay.jsonl"
        self.overrides = self.root / "overrides.jsonl"
        self.output = self.root / "out"
        self.row = {"result_id": "a" * 64, "reply_sha256": "b" * 64,
                    "baseline_exact": False, "new_exact": False,
                    "baseline_applied": False, "applied": False,
                    "normalized_patch": None}
        self.previous = {"result_id": self.row["result_id"],
                         "primary_label": "wrong_edit", "explanation": "The reply assigns the wrong number."}
        self.annotator = patch.object(review, "annotations", return_value=(
            {self.row["result_id"]: self.previous},
            {self.row["result_id"]: self.previous},
            {self.row["result_id"]: "docs/failure-review/batch-001.jsonl"},
            {"primary_labels": {"wrong_edit": "wrong", "correct_unparsed": "correct but rejected"}},
        ))
        self.annotator.start()

    def tearDown(self):
        self.annotator.stop()
        self.directory.cleanup()

    def save(self, *rows):
        self.replay.write_text("".join(json.dumps(row) + "\n" for row in rows))

    def test_retained_failure_has_one_provenanced_judgment(self):
        self.save(self.row)
        summary = review.merge(self.replay, None, self.output, True)
        self.assertTrue(summary["failure_roster_exact"])
        entry = next(review.jsonl(self.output / "manual-judgments.jsonl"))
        self.assertEqual(entry["previous_judgment_source"], "docs/failure-review/batch-001.jsonl")
        self.assertEqual(entry["review_status"], "retained_existing_manual_judgment")

    def test_newly_applied_wrong_edit_is_never_silently_labeled(self):
        self.save({**self.row, "applied": True, "normalized_patch": [{"op": "replace", "path": "x", "value": 7}]})
        with self.assertRaisesRegex(ValueError, "incomplete"):
            review.merge(self.replay, None, self.output, True)
        self.assertEqual(list(review.jsonl(self.output / "manual-judgments.jsonl")), [])
        pending = next(review.jsonl(self.output / "pending-review.jsonl"))
        self.assertEqual(pending["reason"], "newly_applied_wrong_edit_requires_manual_review")

    def test_retained_judgment_cites_latest_reviewed_followup(self):
        self.previous["manual_judgment_sources"] = [
            "docs/failure-review/batch-001.jsonl",
            "docs/failure-review/follow-ups/relaxed-edit-replay.jsonl",
        ]
        self.save(self.row)
        review.merge(self.replay, None, self.output, True)
        entry = next(review.jsonl(self.output / "manual-judgments.jsonl"))
        self.assertEqual(entry["previous_judgment_sources"], self.previous["manual_judgment_sources"])
        self.assertEqual(entry["previous_judgment_source"], self.previous["manual_judgment_sources"][-1])

    def test_changed_wrong_patch_also_requires_review(self):
        self.save({**self.row, "applied": True, "baseline_applied": True,
                   "normalized_patch": [{"op": "replace", "path": "x", "value": 7}],
                   "baseline_normalized_patch": [{"op": "replace", "path": "x", "value": 8}]})
        with self.assertRaisesRegex(ValueError, "incomplete"):
            review.merge(self.replay, None, self.output, True)

    def test_same_wrong_effect_can_retain_judgment_despite_number_serialization(self):
        self.save({**self.row, "applied": True, "baseline_applied": True,
                   "changed_wrong_effect": False,
                   "normalized_patch": [{"op": "replace", "path": "x", "value": 0}],
                   "baseline_normalized_patch": [{"op": "replace", "path": "x", "value": 0.0}]})
        summary = review.merge(self.replay, None, self.output, True)
        self.assertEqual(summary["retained_existing_judgments"], 1)
        self.assertEqual(summary["fresh_failure_reviews"], 0)

    def test_duplicate_result_cannot_satisfy_coverage(self):
        self.save(self.row, self.row)
        with self.assertRaisesRegex(ValueError, "Duplicate replay"):
            review.merge(self.replay, None, self.output)

    def test_stale_review_hash_is_rejected(self):
        row = {**self.row, "new_exact": True, "applied": True, "normalized_patch": []}
        self.save(row)
        override = {"result_id": row["result_id"], "primary_label": None,
                    "reply_sha256": "stale", "effect_signature": review.effect_signature(row),
                    "interpretation": "No edit.", "comparison": "Same state.", "reviewer": "test"}
        self.overrides.write_text(json.dumps(override) + "\n")
        with self.assertRaisesRegex(ValueError, "hash mismatch"):
            review.merge(self.replay, self.overrides, self.output, True)

    def test_unavailable_reply_keeps_prior_judgment_separate(self):
        self.save({**self.row, "new_exact": None, "status": "inaccessible_reply"})
        summary = review.merge(self.replay, None, self.output)
        self.assertEqual(summary["failed_trials"], 0)
        self.assertEqual(summary["current_failure_judgments"], 0)
        self.assertEqual(summary["unavailable_with_prior_judgment"], 1)
        entry = next(review.jsonl(self.output / "unreplayed-existing-judgments.jsonl"))
        self.assertEqual(entry["primary_label"], "wrong_edit")
        self.assertIsNone(entry["new_exact"])
        self.assertEqual(entry["review_status"], "unavailable_prior_judgment_retained")
        self.assertFalse(entry["actual_outcome_measured"])
        self.assertEqual(summary["current_judgments_including_unavailable"], 1)
        self.assertTrue(summary["combined_roster_exact"])
        self.assertEqual(summary["combined_labels"], {"wrong_edit": 1})
        self.assertEqual(len(list(review.jsonl(self.output / "all-current-judgments.jsonl"))), 1)
        self.assertTrue(summary["all_available_changed_outcomes_reviewed"])
        self.assertFalse(summary["all_changed_outcomes_reviewed"])
        review.merge(self.replay, None, self.output, require_available_complete=True)
        with self.assertRaisesRegex(ValueError, "incomplete"):
            review.merge(self.replay, None, self.output, require_complete=True)


if __name__ == "__main__":
    unittest.main()
