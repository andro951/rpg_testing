"""Check canonical explicit-Python records, failures and coverage; no code execution."""
from collections import Counter, defaultdict
import argparse
import csv
import gzip
import hashlib
import json
from pathlib import Path

p = argparse.ArgumentParser(description=__doc__)
p.add_argument("dataset", type=Path, help="Directory containing hosted/ and local/")
p.add_argument("--allow-partial", action="store_true", help="Report partial coverage, never certify it")
p.add_argument("--report", type=Path)
a = p.parse_args()
inventory = {"hosted": {"luna-medium","luna-none","perchance","sol"},
             "local": {"vl8b","9b-s","9b-m","4b","2b"}}
arms = {"python","python-direct"}
baseline = set()
issues = []
summary = []
group_cases = defaultdict(set)
failures = {}
runaways = set()
labels = {}
reject = lambda message: issues.append(message)
for origin, models in inventory.items():
    trial_path = a.dataset / origin / "trials.jsonl.gz"
    label_path = a.dataset / origin / "manual-failures.csv"
    if not trial_path.is_file():
        reject(f"{origin}: missing canonical trials")
        continue
    with gzip.open(trial_path, "rt", encoding="utf-8") as inp:
        groups = defaultdict(Counter)
        for lineno, line in enumerate(inp, 1):
            bundle = json.loads(line)
            r = bundle["receipt"]
            e = bundle["execution_score"]
            key = tuple(r[k] for k in ["arm","model","case"])
            arm, model, case = key
            group = (arm,model)
            if arm not in arms or model not in models:
                reject(f"{origin}:{lineno}: unexpected identity {group}")
                continue
            if case in group_cases[group]:
                reject(f"{origin}:{lineno}: duplicate {key}")
                continue
            group_cases[group].add(case)
            if group == ("python","sol"):
                baseline.add(case)
            if tuple(e.get(k) for k in ("arm","model","case")) != key:
                reject(f"{origin}:{lineno}: score identity mismatch {key}")
            raw=r.get("raw")
            if not isinstance(raw, str) or r.get("receipt_status") not in {"answered","model_runaway"} or not isinstance(e.get("exact_match"),bool):
                reject(f"{origin}:{lineno}: unresolved trial {key}")
                continue
            digest = hashlib.sha256(raw.encode()).hexdigest()
            if digest != e.get("raw_sha256"):
                reject(f"{origin}:{lineno}: score digest mismatch {key}")
            if r["receipt_status"] == "model_runaway":
                runaways.add(key)
                proof = r.get("runaway_evidence", {})
                if e["status"] != "model_runaway_context_exhausted" or e["exact_match"] or proof.get("manual_verified") is not True:
                    reject(f"{origin}:{lineno}: inconsistent runaway disposition {key}")
            if not e["exact_match"]:
                failures[key] = digest
            scope = "no_op" if case.endswith("__no_op") else "direct_edit"
            groups[group][scope+"_scored"] += 1
            groups[group][scope+"_exact"] += int(e["exact_match"])
        for arm in sorted(arms):
            for model in sorted(models):
                g=groups[arm,model]
                summary.append(dict(origin=origin,arm=arm,model=model,
                    direct_edit_scored=g["direct_edit_scored"],direct_edit_exact=g["direct_edit_exact"],
                    no_op_scored=g["no_op_scored"],no_op_exact=g["no_op_exact"]))
    if not label_path.is_file():
        reject(f"{origin}: missing manual review table")
        continue
    with label_path.open(newline="",encoding="utf-8") as f:
        for row in csv.DictReader(f):
            key=tuple(row[k] for k in ("arm","model","case"))
            if key in labels:
                reject(f"{origin}: duplicate manual label {key}")
            labels[key] = row
            if not row.get("label") or not row.get("rationale"):
                reject(f"{origin}: incomplete manual label {key}")
for key in sorted(failures.keys() - labels.keys()):
    reject(f"unreviewed failure {key}")
for key in sorted(labels.keys() - failures.keys()):
    reject(f"manual label without matching failure {key}")
for key in runaways & labels.keys():
    if labels[key]["label"] != "model_runaway_context_exhausted":
        reject(f"runaway label mismatch {key}")
for key in failures.keys() & labels.keys():
    if labels[key].get("raw_sha256") != failures[key]:
        reject(f"manual label digest mismatch {key}")
if len(baseline) != 240 or sum(c.endswith("__no_op") for c in baseline)!=40:
    reject("sol/python reference does not cover 200 direct-edit and 40 no-op cases")
for origin, models in inventory.items():
    for arm in sorted(arms):
        for model in sorted(models):
            cases = group_cases[arm,model]
            if cases != baseline:
                reject(f"{origin}/{arm}/{model}: {len(baseline-cases)} missing reference cases; {len(cases-baseline)} unknown")
result={"verified_complete":not issues,"groups":summary,"issues":issues}
if a.report:
    a.report.write_text(json.dumps(result,indent=2)+"\n",encoding="utf-8")
print(json.dumps({"verified_complete":not issues,"groups":len(summary),"issue_count":len(issues),"first_issues":issues[:8]},indent=2))
raise SystemExit(bool(issues and not a.allow_partial))
