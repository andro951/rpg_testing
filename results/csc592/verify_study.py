"""Validate canonical trial identity and enumerate coverage by experiment/setup."""
import argparse
import csv
import gzip
import json
from collections import Counter
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--write", type=Path, help="Write the per-setup CSV to this path")
args = parser.parse_args()
root = Path(__file__).resolve().parent
observed = set()
groups = Counter()

def load(name):
    with gzip.open(root / name, "rt", encoding="utf-8") as stream:
        yield from map(json.loads, stream)

def add(study, model, setup, case, status, exact):
    identity = (study, model, setup, case)
    if identity in observed:
        raise ValueError(f"Duplicate trial: {identity}")
    observed.add(identity)
    if status == "scored" and not isinstance(exact, bool):
        raise ValueError(f"Non-boolean score for {identity}")
    groups[(study, model, setup, "planned")] += 1
    groups[(study, model, setup, status)] += 1
    groups[(study, model, setup, "exact")] += status == "scored" and exact is True

roster = {r["result_id"]: r for r in load("explicit-structured/corpus/known-roster.jsonl.gz")}
assert len(roster) == 64800
replayed = set()
for r in load("explicit-structured/replay/replay.jsonl.gz"):
    rid = r["result_id"]
    assert rid not in replayed and rid in roster
    replayed.add(rid)
    model, variant, fmt, case = (r[k] for k in ("model_config", "variant_id", "output_format", "case_id"))
    assert all(r[k] == roster[rid][k] for k in ("model_config", "variant_id", "output_format", "case_id"))
    add("explicit-structured", model, f"{variant}/{fmt}", case,
        "scored" if r["status"] == "replayed" else "unavailable_prior_runaway", r.get("new_exact"))
assert replayed == set(roster)

for cohort, paths in {
    "observation-custom": (
        "observation/custom-frozen/trial-scores.jsonl.gz",
        "observation/custom-follow-up/frozen-gap-disposition.jsonl.gz",
    ),
    "observation-rfc-json-patch": ("observation/rfc-json-patch-corrected/trial-scores.jsonl.gz",),
}.items():
    for name in paths:
        for r in load(name):
            setup = "/".join(r[k] for k in ("guidance", "review", "output_format", "input_format"))
            status = "scored" if r["available"] else r.get("disposition", "unavailable")
            add(cohort, r["model"], setup, r["case"], status, r["new_exact"])

with (root / "explicit-python/helper-path-audit.csv").open(encoding="utf-8", newline="") as f:
    recoveries = {(r["origin"], r["arm"], r["model"], r["case"]): r["raw_sha256"]
                  for r in csv.DictReader(f) if r["disposition"] == "recovered_scalar_path"}
assert len(recoveries) == 282

for origin in ("hosted", "local"):
    for r in load(f"explicit-python/{origin}/trials.jsonl.gz"):
        receipt = r["receipt"]
        score = r["execution_score"]
        model, arm, case = (receipt[k] for k in ("model", "arm", "case"))
        assert tuple(score[k] for k in ("model", "arm", "case")) == (model, arm, case)
        receipt_sha = recoveries.pop((origin, arm, model, case), None)
        if receipt_sha is not None:
            assert arm == "python" and not score["exact_match"] and receipt_sha == score["raw_sha256"]
        add("explicit-python", model, arm, case, "scored", score["exact_match"] or receipt_sha is not None)
assert not recoveries

columns = ["planned", "scored", "exact", "unavailable_prior_runaway", "verified_runaway_marker",
           "watchdog_after_long_generation", "no_canonical_result", "assumed_runaway",
           "rerun_watchdog", "rerun_unavailable", "unavailable"]
setups = sorted({key[:3] for key in groups})
expected = {
    "explicit-structured": (64800, 64018),
    "observation-custom": (44928, 43914),
    "observation-rfc-json-patch": (9984, 9677),
    "explicit-python": (4320, 4320),
}
for name, (planned, scored) in expected.items():
    actual = tuple(sum(groups[(*s, c)] for s in setups if s[0] == name) for c in ("planned", "scored"))
    assert actual == (planned, scored), (name, actual)
    print(f"{name}: {scored:,} scored / {planned:,} planned")
assert all(sum(groups[(*s, c)] for c in columns[1:] if c != "exact") == groups[(*s, "planned")] for s in setups)
if args.write:
    with args.write.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["experiment", "model", "setup", *columns])
        for s in setups:
            writer.writerow([*s, *(groups[(*s, c)] for c in columns)])
