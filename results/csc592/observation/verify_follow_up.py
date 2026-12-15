"""Verify that post-freeze scores cover distinct previously unavailable cases."""
import csv
import gzip
import json
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parent
dims = ("guidance", "model", "review", "output_format", "input_format", "case")
def key(row):
    return tuple(row[field] for field in dims)
def read(path):
    with gzip.open(path, "rt", encoding="utf-8") as f:
        return list(map(json.loads, f))
def tally(rows):
    score = Counter()
    for r in rows:
        score["slots"] += 1
        if r["available"]:
            assert isinstance(r["new_exact"], bool)
            score["available"] += 1
            score["exact"] += r["new_exact"]
        else:
            assert r["new_exact"] is None
            score["unavailable"] += 1
    return dict(score)
frozen = read(root / "custom-frozen/trial-scores.jsonl.gz")
later = read(root / "custom-follow-up/frozen-gap-disposition.jsonl.gz")
with (root / "custom-frozen/frozen-gap-ledger.csv").open(encoding="utf8", newline="") as f:
    gaps = {key(row) for row in csv.DictReader(f)}
assert len(frozen) == len(set(map(key, frozen))) == 42175
assert len(later) == len(set(map(key, later))) == len(gaps) == 2753
assert set(map(key, later)) == gaps
assert set(map(key, frozen)).isdisjoint(gaps)
totals = {
    "planned_custom": len(frozen)+len(later),
    "frozen": tally(frozen),
    "follow_up": tally(later),
    "combined": tally(frozen+later),
    "dispositions": dict(Counter(r["disposition"] for r in later)),
    "available_rows_per_model": dict(Counter(r["model"] for r in later if r["available"])),
}
print(json.dumps(totals, indent=2, sort_keys=True))
