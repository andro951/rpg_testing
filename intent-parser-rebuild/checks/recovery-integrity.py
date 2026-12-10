#!/usr/bin/env python3
"""Independently audit saved recovery evidence without rerunning the parser.

Run from any directory. Optional --archive checks the original full-replay ZIP;
the ordinary audit requires only committed repository files. This writes one
audit JSON and never changes parser code, receipts, scores, or judgments.
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime, timezone
import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import zipfile

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from evaluation.array_identities_intent import unordered
from workbench.scoring import equal

spec = importlib.util.spec_from_file_location("recovery_review", HERE / "review.py")
review = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review)


def check(condition, message):
    if not condition:
        raise ValueError(message)


def file_sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def value_sha(value):
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(encoded.encode()).hexdigest()


def keyed(path):
    opener = gzip.open if str(path).endswith(".gz") else open
    result = {}
    with opener(path, "rt", encoding="utf-8") as stream:
        for line in stream:
            if not line.strip():
                continue
            row = json.loads(line)
            key = row["result_id"]
            check(key not in result, f"Duplicate ID in {path}: {key}")
            result[key] = row
    return result


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--results", type=Path, default=HERE / "results/recovery")
    cli.add_argument("--previous", type=Path, default=HERE / "results/final")
    cli.add_argument("--corpus", type=Path, default=HERE / "corpus")
    cli.add_argument("--archive", type=Path, help="Optional supplied full-replay ZIP")
    cli.add_argument("--output", type=Path, default=HERE / "checks/recovery-integrity.json")
    args = cli.parse_args()
    previous = keyed(args.previous / "replay.jsonl.gz")
    current = keyed(args.results / "replay.jsonl.gz")
    corpus = keyed(args.corpus / "replies.jsonl.gz")
    check(len(current) == 64800, "Expected all 64,800 trial IDs")
    check(current.keys() == previous.keys() == corpus.keys(), "Different trial rosters")
    slots = {(r["model_config"], r["case_id"], r["variant_id"]) for r in current.values()}
    check(len(slots) == 64800, "Duplicate cohort slot")
    with gzip.open(args.corpus / "cases.json.gz", "rt", encoding="utf-8") as stream:
        cases = json.load(stream)
    summary = json.loads((args.results / "summary.json").read_text())
    expected_hashes = {key: value_sha(unordered(case["expected_state"])) for key, case in cases.items()}
    counts = Counter(replayed=0, unavailable=0, regressions=0, changed_wrong_effect=0, worker_failures=0)
    changed, gained, newly_wrong, beforepasses, afterpasses = set(), set(), set(), set(), set()
    for key, row in current.items():
        old, source = previous[key], corpus[key]
        for field in ("case_id", "variant_id", "model_config", "output_format", "reply_sha256"):
            check(old.get(field) == row.get(field) == source.get(field), f"Metadata mismatch {key}: {field}")
        usable = isinstance(source.get("reply"), str) and source.get("reply_completed") is True
        check((row["status"] == "replayed") == usable, f"Reply availability mismatch: {key}")
        if usable:
            counts["replayed"] += 1
            check(row["reply_sha256"] == hashlib.sha256(source["reply"].encode()).hexdigest(), f"Reply hash: {key}")
            if row["applied"]:
                check(row["new_exact"] == (row["actual_state_sha256"] == expected_hashes[row["case_id"]]), f"Scoring mismatch: {key}")
                if "actual_state" in row:
                    check(value_sha(unordered(row["actual_state"])) == row["actual_state_sha256"], f"Actual state hash: {key}")
            else:
                check(row["new_exact"] is False, f"Unapplied outcome credited: {key}")
        else:
            counts["unavailable"] += 1
            check(row["new_exact"] is None and old["new_exact"] is None, f"Unavailable outcome scored: {key}")
        counts["worker_failures"] += bool((row.get("diagnostics") or {}).get("worker_failure"))
        if row["new_exact"]:
            afterpasses.add(key)
        if old["new_exact"]:
            beforepasses.add(key)
        if row["new_exact"] and not old["new_exact"]:
            gained.add(key)
            changed.add(key)
        if old["new_exact"] and not row["new_exact"]:
            counts["regressions"] += 1
            changed.add(key)
        if row["applied"] and not row["new_exact"]:
            if not old["applied"]:
                newly_wrong.add(key)
                changed.add(key)
            elif row["actual_state_sha256"] != old["actual_state_sha256"]:
                counts["changed_wrong_effect"] += 1
                changed.add(key)
    check(counts["worker_failures"] == 0, "Parser worker failures remain")
    for name, actual in (("replayed", counts["replayed"]), ("inaccessible_reply", counts["unavailable"]),
                         ("exact", len(afterpasses)), ("failed", counts["replayed"] - len(afterpasses))):
        check(summary["counts"][name] == actual, f"Summary count mismatch: {name}")
    for group, base in (("parser_source_sha256", HERE), ("dependency_sha256", ROOT), ("corpus_source_sha256", args.corpus)):
        for name, expected in summary[group].items():
            check(file_sha(base / name) == expected, f"Source hash mismatch: {group}/{name}")
    for name, expected in summary["parser_source_sha256"].items():
        check(file_sha(args.results / "implementation" / name) == expected, f"Frozen implementation hash: {name}")
    check(not summary["source_changed_during_replay"], "Implementation changed during replay")

    all_judgments = keyed(args.results / "review/all-current-judgments.jsonl")
    measured_judgments = keyed(args.results / "review/manual-judgments.jsonl")
    check(all_judgments.keys() == set(current) - afterpasses, "Combined judgment roster mismatch")
    check(measured_judgments.keys() == {k for k, r in current.items() if r["new_exact"] is False}, "Measured judgment roster mismatch")
    reviews = keyed(HERE / "reviews/recovery/new-outcome-reviews.jsonl")
    check(reviews.keys() == changed, "Changed-outcome review roster mismatch")
    for key, entry in reviews.items():
        check(entry["reply_sha256"] == current[key]["reply_sha256"], f"Reviewed reply changed: {key}")
        check(entry["effect_signature"] == review.effect_signature(current[key]), f"Reviewed effect changed: {key}")
    excluded = json.loads((HERE / "reviews/recovery/excluded-no-change.json").read_text())["records"]
    for entry in excluded:
        key = entry["result_id"]
        check(review.effect_signature(previous[key]) == review.effect_signature(current[key]), f"Excluded no-change effect changed: {key}")

    old_decisions = keyed(args.previous / "review/noop-wrong/scoring-decisions.jsonl")
    decisions = keyed(args.results / "review/noop-wrong/scoring-decisions.jsonl")
    check(old_decisions.keys() == decisions.keys(), "Manual decision IDs changed")
    prior_credits, credits = set(), set()
    for key, decision in decisions.items():
        prior, row = old_decisions[key], current[key]
        case = cases[row["case_id"]]
        check(equal(unordered(case["initial_state"]), unordered(case["expected_state"])), f"Manual no-op task changed: {key}")
        unchanged = not row["applied"] or row["actual_state_sha256"] == value_sha(unordered(case["initial_state"]))
        check(decision["scored_exact"] == bool(row["new_exact"] or (prior["scored_exact"] and unchanged)), f"Unsupported manual score: {key}")
        check(decision["reply_sha256"] == row["reply_sha256"] and decision["effect_signature"] == review.effect_signature(row), f"Stale scoring evidence: {key}")
        if prior["scored_exact"]:
            prior_credits.add(key)
        if decision["scored_exact"]:
            credits.add(key)
    adjusted = afterpasses | credits
    adjusted_judgments = keyed(args.results / "review/noop-wrong/all-current-adjusted-judgments.jsonl")
    check(adjusted_judgments.keys() == set(current) - adjusted, "Adjusted judgment roster mismatch")
    old_judgments = keyed(args.previous / "review/all-current-judgments.jsonl")
    raw_target = {key for key, row in old_judgments.items() if row["primary_label"] == "correct_unparsed"}
    target = raw_target - prior_credits
    counts.update(previous_parser_exact=len(beforepasses), parser_exact=len(afterpasses), gains=len(gained),
                  newly_applied_wrong=len(newly_wrong), changed_trials_reviewed=len(reviews),
                  current_measured_judgments=len(measured_judgments), current_combined_judgments=len(all_judgments),
                  previous_adjusted_passes=len(beforepasses | prior_credits), adjusted_passes=len(adjusted),
                  prior_manual_credits=len(prior_credits), manual_credits_lost=len(prior_credits - credits),
                  raw_correct_unparsed=len(raw_target), raw_correct_unparsed_recovered=len(raw_target & afterpasses),
                  targeted_candidates=len(target), targeted_recovered=len(target & afterpasses),
                  targeted_remaining=len(target - afterpasses), adjusted_judgments=len(adjusted_judgments),
                  excluded_no_change_unchanged=len(excluded))
    delta = json.loads((args.results / "delta.json").read_text())
    for name, actual in (("gain", len(gained)), ("regression", counts["regressions"]),
                         ("newly_applied_wrong", len(newly_wrong)), ("targeted_candidates", len(target)),
                         ("targeted_recovered", len(target & afterpasses)), ("targeted_remaining", len(target - afterpasses)),
                         ("parser_passes", len(afterpasses)), ("adjusted_passes", len(adjusted))):
        check(delta["counts"][name] == actual, f"Delta count mismatch: {name}")

    archive = {"checked": False, "reason": "Optional source ZIP not supplied; committed corpus hashes verified."}
    if args.archive:
        checked = {}
        with zipfile.ZipFile(args.archive) as supplied:
            for name, expected in summary["corpus_coverage"]["archive_sha256"].items():
                member = name.removeprefix("uploaded-full-replay/")
                check(hashlib.sha256(supplied.read(member)).hexdigest() == expected, f"Uploaded archive member changed: {member}")
                checked[member] = expected
        archive = {"checked": True, "filename": args.archive.name, "sha256": file_sha(args.archive),
                   "members_verified": len(checked), "member_sha256": checked}
    evidence = {
        "current_replay": args.results / "replay.jsonl.gz",
        "previous_replay": args.previous / "replay.jsonl.gz",
        "current_summary": args.results / "summary.json",
        "changed_reviews": HERE / "reviews/recovery/new-outcome-reviews.jsonl",
        "current_judgments": args.results / "review/all-current-judgments.jsonl",
        "adjusted_judgments": args.results / "review/noop-wrong/all-current-adjusted-judgments.jsonl",
        "prior_manual_decisions": args.previous / "review/noop-wrong/scoring-decisions.jsonl",
        "current_manual_decisions": args.results / "review/noop-wrong/scoring-decisions.jsonl",
    }
    result = {
        "verified": True, "measured_at_utc": datetime.now(timezone.utc).isoformat(),
        "audit_scope": "Independent saved-evidence integrity audit; no parser execution or new manual interpretation claimed.",
        "known_result_ids": len(current), "cohort_slots": len(slots), "counts": dict(counts),
        "checks_passed": ["unique complete ID and slot coverage", "reply availability and metadata", "reply and state scoring hashes",
                          "current and frozen parser source hashes", "dependency and corpus hashes", "zero worker failures",
                          "exact raw and adjusted judgment rosters", "changed review reply and effect bindings",
                          "excluded no-change outcomes unchanged", "prior manual decisions preserved without duplicate credit",
                          "summary and incremental comparison counts"],
        "parser_source_sha256": summary["parser_source_sha256"],
        "dependency_sha256": summary["dependency_sha256"],
        "corpus_source_sha256": summary["corpus_source_sha256"],
        "evidence_sha256": {key: file_sha(path) for key, path in evidence.items()},
        "verifier_sha256": file_sha(Path(__file__)), "uploaded_archive": archive,
        "reproduce": "python intent-parser-rebuild/checks/recovery-integrity.py [--archive PATH_TO_FULL_REPLAY_ZIP]",
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({"verified": True, "counts": dict(counts), "uploaded_archive_checked": archive["checked"]}, indent=2))


if __name__ == "__main__":
    main()
