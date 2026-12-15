"""Check that each available observation score has exactly one indexed source receipt."""
import gzip
import json
from pathlib import Path

base = Path(__file__).resolve().parent / "observation"
receipts = base / "source-receipts"
fields = ("guidance", "model", "review", "output_format", "input_format", "case")
families = {
    "custom": ("custom-frozen/trial-scores.jsonl.gz", "custom-follow-up/frozen-gap-disposition.jsonl.gz"),
    "rfc-json-patch": ("rfc-json-patch-corrected/trial-scores.jsonl.gz",),
}

def rows(path):
    with gzip.open(path, "rt", encoding="utf-8") as stream:
        for line in stream:
            yield json.loads(line)

def identity(row):
    return tuple(row[f] for f in fields)

for family, scores in families.items():
    expected = {identity(row) for file in scores for row in rows(base / file) if row["available"]}
    indexed = {}
    for *key, name in rows(receipts / f"{family}-index.jsonl.gz"):
        key = tuple(key)
        assert key not in indexed, f"Duplicate index key: {key}"
        indexed[key] = name
    actual = {}
    for path in (p for p in sorted(receipts.glob(f"{family}-*.jsonl.gz")) if not p.name.endswith("-index.jsonl.gz")):
        for row in rows(path):
            key = identity(row)
            assert key not in actual, f"Duplicate receipt: {key}"
            assert isinstance(row["reply"], str), f"Missing text reply: {key}"
            actual[key] = path.name
    assert set(actual) == expected and actual == indexed, f"Coverage or index mismatch: {family}"
    print(f"{family}: {len(actual):,} canonical source receipts")
