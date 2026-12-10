"""Filter or summarize the manually classified trials in this directory."""

import argparse
from collections import Counter
import json
from pathlib import Path


DIRECTORY = Path(__file__).resolve().parent
GROUP_FIELDS = ("primary_label", "model_config", "output_format", "case_id", "variant_id", "repair_group")


def read_annotations():
    for batch in sorted(DIRECTORY.glob("batch-*.jsonl")):
        with batch.open(encoding="utf-8") as stream:
            for line in stream:
                yield json.loads(line)


def current_annotations():
    follow_ups = DIRECTORY / "follow-ups"
    replacements = {}
    for file in ("luna-none-refusal-confirmation.json", "9b-m-follow-up.json", "4b-follow-up.json"):
        note = json.loads((follow_ups / file).read_text(encoding="utf-8"))
        replacements[note["original_result_id"]] = note
    replay = {}
    for file in ("relaxed-edit-replay.jsonl", "literal-path-replay.jsonl"):
        seen = set()
        with (follow_ups / file).open(encoding="utf-8") as stream:
            for entry in map(json.loads, stream):
                key = entry["result_id"]
                if key in seen:
                    raise ValueError(f"Duplicate replay result {key}")
                seen.add(key)
                replay.setdefault(key, []).append(entry)
    for row in read_annotations():
        key = row["result_id"]
        if key in replacements:
            replacement = replacements[key]
            row = {**row, "primary_label": replacement.get("manual_label"),
                   "tags": replacement.get("tags", []),
                   "explanation": replacement.get("explanation", "")}
        label = row["primary_label"]
        for delta in replay.pop(key, []):
            if delta["previous_label"] != label:
                raise ValueError(f"Replay label does not match the reviewed result {key}")
            label = delta["primary_label"]
            row = {**row, "explanation": delta["explanation"]}
        if label is None or label == "blank_reply":
            continue
        yield {**row, "primary_label": label}
    if replay:
        raise ValueError("Replay contains result IDs outside the review")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--label", help="Exact primary label")
    parser.add_argument("--model", help="Exact model configuration")
    parser.add_argument("--format", help="Exact output format")
    parser.add_argument("--case", help="Case ID prefix")
    parser.add_argument("--result", help="Result ID prefix")
    parser.add_argument("--group", action="append", choices=GROUP_FIELDS,
                        help="Group field. Repeat to cross-tabulate.")
    parser.add_argument("--rows", action="store_true", help="Print matching annotations as JSONL")
    parser.add_argument("--current", action="store_true", help="Apply the follow-ups and revised intent scores")
    parser.add_argument("--repair-group", help="Exact candidate rule group, or leftover")
    args = parser.parse_args()

    filters = {
        field: value
        for field, value in (
            ("primary_label", args.label),
            ("model_config", args.model),
            ("output_format", args.format),
        )
        if value is not None
    }
    annotations = current_annotations() if args.current else read_annotations()
    if args.repair_group is not None or "repair_group" in (args.group or []):
        path = DIRECTORY / "follow-ups/unparsed-rule-candidates.jsonl"
        with path.open(encoding="utf-8") as stream:
            groups = {row["result_id"]: row["group"] for row in map(json.loads, stream)}
        annotations = ({**row, "repair_group": groups[row["result_id"]]}
                       for row in annotations if row["result_id"] in groups)
    matches = (
        row for row in annotations
        if all(row[field] == value for field, value in filters.items())
        and row["case_id"].startswith(args.case or "")
        and row["result_id"].startswith(args.result or "")
        and (args.repair_group is None or row["repair_group"] == args.repair_group)
    )
    if args.rows or args.result:
        for row in matches:
            print(json.dumps(row))
        return

    fields = args.group or ["primary_label"]
    counts = Counter(tuple(row[field] for field in fields) for row in matches)
    print("\t".join([*fields, "count"]))
    for group, count in sorted(counts.items(), key=lambda item: (-item[1], item[0])):
        print("\t".join([*group, str(count)]))


if __name__ == "__main__":
    main()
