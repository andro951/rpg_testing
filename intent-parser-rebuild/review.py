#!/usr/bin/env python3
"""Reconcile explicit manual decisions with a saved DAIL replay.

Parser diagnostics never determine a taxonomy label. Existing judgments are
retained only for unchanged failures; every regression, newly applied wrong
edit, and recovered pass requires an explicit, evidence-bound review entry.
"""
from __future__ import annotations

import argparse
from collections import Counter
import gzip
import hashlib
import importlib.util
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
LEAVE_ALONE = {
    "wrong_edit", "wrong_noop", "runaway_reply", "correct_ambiguous",
    "no_edit_specified", "ambiguous_no_correct_reading",
}


def jsonl(path):
    path = Path(path)
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as stream:
        for n, line in enumerate(stream, 1):
            if line.strip():
                row = json.loads(line)
                if not isinstance(row, dict) or not row.get("result_id"):
                    raise ValueError(f"{path}:{n}: result_id required")
                yield row


def unique(rows, description):
    result = {}
    for row in rows:
        key = row["result_id"]
        if key in result:
            raise ValueError(f"Duplicate {description} result_id: {key}")
        result[key] = row
    return result


def write_jsonl(path, rows):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as stream:
        for row in sorted(rows, key=lambda item: item["result_id"]):
            stream.write(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n")


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def effect_signature(row):
    """Ignore changed diagnostic wording, bind review to the attempted effect."""
    effect = {
        "new_exact": row.get("new_exact"),
        "applied": bool(row.get("applied")),
        "normalized_patch": row.get("normalized_patch"),
        "actual_state_sha256": row.get("actual_state_sha256"),
    }
    return hashlib.sha256(canonical(effect).encode()).hexdigest()


def annotations():
    location = ROOT / "docs/failure-review/query.py"
    spec = importlib.util.spec_from_file_location("frozen_failure_review", location)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    current = unique(module.current_annotations(), "current baseline annotation")
    frozen = unique(module.read_annotations(), "frozen annotation")
    source = {}
    for path in sorted(location.parent.glob("batch-*.jsonl")):
        for row in jsonl(path):
            source[row["result_id"]] = str(path.relative_to(ROOT))
    chains = {key: [path] for key, path in source.items()}
    follow_ups = location.parent / "follow-ups"
    for name in ("luna-none-refusal-confirmation.json", "9b-m-follow-up.json", "4b-follow-up.json"):
        path = follow_ups / name
        note = json.loads(path.read_text())
        chains[note["original_result_id"]].append(str(path.relative_to(ROOT)))
    for name in ("relaxed-edit-replay.jsonl", "literal-path-replay.jsonl"):
        path = follow_ups / name
        for row in jsonl(path):
            chains[row["result_id"]].append(str(path.relative_to(ROOT)))
    for key, row in current.items():
        row["manual_judgment_sources"] = chains[key]
    taxonomy = json.loads((location.parent / "taxonomy.json").read_text())
    return current, frozen, source, taxonomy


def change_kind(row):
    if row.get("new_exact"):
        return "recovered_pass" if row.get("baseline_exact") is False else "retained_pass"
    if row.get("baseline_exact") is True:
        return "regression"
    if row.get("applied") and row.get("baseline_applied") is not True:
        return "newly_applied_wrong_edit"
    if row.get("applied") and row.get("changed_wrong_effect", True) and "baseline_normalized_patch" in row and canonical(row.get("normalized_patch")) != canonical(row.get("baseline_normalized_patch")):
        return "changed_wrong_edit"
    return "retained_failure"


def validate_override(review, row, labels):
    if review.get("reply_sha256") != row.get("reply_sha256"):
        raise ValueError("Review reply hash mismatch: " + row["result_id"])
    if review.get("effect_signature") != effect_signature(row):
        raise ValueError("Review effect mismatch: " + row["result_id"])
    for field in ("interpretation", "comparison", "reviewer"):
        if not isinstance(review.get(field), str) or not review[field].strip():
            raise ValueError(f"Review requires {field}: " + row["result_id"])
    if review.get("primary_label") is None:
        if not row.get("new_exact"):
            raise ValueError("Failure review cannot have null label: " + row["result_id"])
    elif row.get("new_exact") or review["primary_label"] not in labels:
        raise ValueError("Review label does not match outcome/taxonomy: " + row["result_id"])


def merge(replay_path, overrides_path, output_dir, require_complete=False, require_available_complete=False):
    replay = unique(jsonl(replay_path), "replay")
    overrides = unique(jsonl(overrides_path), "manual override") if overrides_path else {}
    current, frozen, sources, taxonomy = annotations()
    labels = taxonomy["primary_labels"]
    outside = set(overrides) - set(replay)
    if outside:
        raise ValueError(f"Review IDs outside replay: {sorted(outside)[:5]}")
    failures, passes, pending, retained, unreplayed = [], [], [], [], []
    for key, row in sorted(replay.items()):
        kind = change_kind(row)
        if row.get("new_exact") is None:
            pending.append({"result_id": key, "reason": "replay_unavailable", "evidence_source": row.get("evidence_source")})
            if key in current:
                previous = current[key]
                chain = previous.get("manual_judgment_sources", [sources[key]])
                unreplayed.append({
                    **previous, "evidence_source": row.get("evidence_source"),
                    "previous_judgment_source": chain[-1],
                    "previous_judgment_sources": chain,
                    "new_exact": None, "replay_status": row.get("status", "inaccessible_reply"),
                    "baseline_exact": row.get("baseline_exact"),
                    "actual_outcome_measured": False,
                    "review_status": "unavailable_prior_judgment_retained",
                    "retention_basis": "The current saved case-specific judgment is preserved. No new parser outcome or fresh review of the unavailable reply is claimed.",
                })
            continue
        base = {
            field: row.get(field) for field in (
                "result_id", "case_id", "model_config", "variant_id", "output_format",
                "baseline_exact", "new_exact", "parsed", "applied", "reply_sha256", "evidence_source",
            )
        }
        base.update(outcome_change=kind, effect_signature=effect_signature(row),
                    replay_status=row.get("status"), actual_outcome_measured=True)
        previous = current.get(key) or frozen.get(key)
        if previous:
            chain = previous.get("manual_judgment_sources", [sources[key]])
            base.update(previous_label=previous["primary_label"],
                        previous_judgment_source=chain[-1], previous_judgment_sources=chain)
        if key in overrides:
            review = overrides[key]
            validate_override(review, row, labels)
            record = {**base, **review, "review_status": "reviewed_current_evidence"}
            (passes if row["new_exact"] else failures).append(record)
        elif kind == "retained_failure" and key in current:
            previous = current[key]
            record = {
                **base, "primary_label": previous["primary_label"],
                "tags": previous.get("tags", []), "explanation": previous["explanation"],
                "review_status": "retained_existing_manual_judgment",
                "retention_basis": "Same result ID remains failed without a newly applied edit; existing case-specific judgment and evidence are preserved. This is not a claim of a fresh manual reading.",
            }
            failures.append(record)
            retained.append(record)
        elif kind != "retained_pass":
            pending.append({**base, "reason": kind + "_requires_manual_review", "previous_judgment": previous})
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=True)
    write_jsonl(output / "manual-judgments.jsonl", failures)
    write_jsonl(output / "reviewed-passes.jsonl", passes)
    write_jsonl(output / "pending-review.jsonl", pending)
    write_jsonl(output / "unreplayed-existing-judgments.jsonl", unreplayed)
    all_current = failures + unreplayed
    write_jsonl(output / "all-current-judgments.jsonl", all_current)
    failed_ids = {key for key, row in replay.items() if row.get("new_exact") is False}
    judged_ids = {row["result_id"] for row in failures}
    passed_ids = {key for key, row in replay.items() if change_kind(row) == "recovered_pass"}
    reviewed_pass_ids = {row["result_id"] for row in passes if row["outcome_change"] == "recovered_pass"}
    unavailable_count = sum(row["reason"] == "replay_unavailable" for row in pending)
    available_pending_count = len(pending) - unavailable_count
    counts = Counter(row["primary_label"] for row in failures)
    prior_counts = Counter(row["primary_label"] for row in unreplayed)
    combined_counts = counts + prior_counts
    remaining_known_ids = {key for key, row in replay.items() if row.get("new_exact") is not True}
    combined_ids = {row["result_id"] for row in all_current}
    if len(combined_ids) != len(all_current):
        raise ValueError("Duplicate current judgment across measured and unavailable rosters")
    summary = {
        "replay_file": str(replay_path),
        "replay_file_sha256": hashlib.sha256(Path(replay_path).read_bytes()).hexdigest(),
        "replay_rows": len(replay), "failed_trials": len(failed_ids),
        "current_failure_judgments": len(failures), "retained_existing_judgments": len(retained),
        "fresh_failure_reviews": len(failures) - len(retained),
        "recovered_passes": len(passed_ids), "reviewed_recovered_passes": len(reviewed_pass_ids),
        "pending_review": len(pending), "failure_roster_exact": failed_ids == judged_ids,
        "pending_available_outcome_reviews": available_pending_count,
        "unavailable_replay_records": unavailable_count,
        "unavailable_with_prior_judgment": len(unreplayed),
        "unavailable_without_current_failure_judgment": unavailable_count - len(unreplayed),
        "failure_roster_missing": len(failed_ids - judged_ids),
        "failure_roster_extraneous": len(judged_ids - failed_ids),
        "all_changed_outcomes_reviewed": not pending,
        "all_available_changed_outcomes_reviewed": available_pending_count == 0,
        "remaining_known_trials_including_unavailable": len(remaining_known_ids),
        "current_judgments_including_unavailable": len(all_current),
        "combined_roster_exact": remaining_known_ids == combined_ids,
        "combined_roster_missing": len(remaining_known_ids - combined_ids),
        "combined_roster_extraneous": len(combined_ids - remaining_known_ids),
        "unavailable_prior_labels": dict(sorted(prior_counts.items())),
        "combined_labels": dict(sorted(combined_counts.items())),
        "failed_leave_alone": {label: counts[label] for label in sorted(LEAVE_ALONE)},
        "remaining_labels": {label: counts[label] for label in sorted(set(labels) - LEAVE_ALONE)},
    }
    (output / "judgment-coverage.json").write_text(json.dumps(summary, indent=2) + "\n")
    lines = ["# Manual judgment reconciliation", "", "Counts apply only to the named replay file; they do not establish full 64,800-trial coverage.", "", "## Failed, leave alone", "", "| Label | Measured failures | Unavailable, prior judgment retained | Combined current judgments |", "| --- | ---: | ---: | ---: |"]
    lines.extend(f"| `{label}` | {counts[label]} | {prior_counts[label]} | {combined_counts[label]} |" for label in sorted(LEAVE_ALONE))
    lines.extend(["", "## Remaining labels", "", "| Label | Measured failures | Unavailable, prior judgment retained | Combined current judgments |", "| --- | ---: | ---: | ---: |"])
    lines.extend(f"| `{label}` | {counts[label]} | {prior_counts[label]} | {combined_counts[label]} |" for label in sorted(set(labels) - LEAVE_ALONE) if combined_counts[label])
    lines.extend(["", "## Coverage", "", f"- Failed trials: {len(failed_ids)}; current manual judgments: {len(failures)}.", f"- Existing judgments retained with provenance: {len(retained)}; freshly reviewed failures: {len(failures)-len(retained)}.", f"- Recovered passes: {len(passed_ids)}; explicitly reviewed recovered passes: {len(reviewed_pass_ids)}.", f"- Pending reviews of available changed outcomes: {available_pending_count}.", f"- Unavailable replay records: {unavailable_count}; those with a prior current failure judgment preserved separately: {len(unreplayed)}.", f"- Combined current judgments: {len(all_current)} for {len(remaining_known_ids)} known nonpassing or unavailable trial slots; exact ID coverage: {remaining_known_ids == combined_ids}.", "", "Unavailable replies are not newly measured parser failures. Their saved case-specific judgments remain in `unreplayed-existing-judgments.jsonl` and are excluded from the actual failed-replay roster. `all-current-judgments.jsonl` combines both rosters with explicit `new_exact: null`, `actual_outcome_measured: false`, and prior-retention status on unavailable entries.", "", "A pending row is not a fresh manual judgment. Parser diagnostics are retained in replay evidence and never converted to taxonomy labels.", ""])
    (output / "MANUAL-REVIEW.md").write_text("\n".join(lines))
    if require_complete and (failed_ids != judged_ids or pending):
        raise ValueError("Manual review incomplete; see pending-review.jsonl and judgment-coverage.json")
    if require_available_complete and (failed_ids != judged_ids or available_pending_count):
        raise ValueError("Available-outcome manual review incomplete; see pending-review.jsonl and judgment-coverage.json")
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--replay", required=True, type=Path)
    parser.add_argument("--overrides", type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--require-complete", action="store_true")
    parser.add_argument("--require-available-complete", action="store_true",
                        help="Require exact measured-failure coverage and reviewed available changes; keep unavailable records explicit.")
    args = parser.parse_args()
    print(json.dumps(merge(args.replay, args.overrides, args.output, args.require_complete, args.require_available_complete), indent=2))


if __name__ == "__main__":
    main()
