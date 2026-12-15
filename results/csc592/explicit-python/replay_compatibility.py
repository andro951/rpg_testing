"""Fair Python compatibility replay for every saved trial in both arms."""
import argparse
import ast
import copy
from collections import Counter
import csv
import gzip
import hashlib
import json
from pathlib import Path

from replay_helper_paths import (
    ROOT, DISPLAY, OutsideLiteralScope, csv_text, extract, replay_program, equal, unordered,
)
from evaluation.array_identities_intent import _context
from evaluation.python_compatibility import CompatiblePythonHelpers, JSON_ALIASES
from evaluation.python_helper_paths import PythonHelpers

LIMITS = (OutsideLiteralScope, SyntaxError, RecursionError)
CANDIDATE_ERRORS = (ValueError, TypeError, KeyError, IndexError, OverflowError)


def states(text, receipt, mode, aliases):
    initial = copy.deepcopy(receipt["initial"])
    ids = receipt["identities"]
    if mode == "python-direct":
        state = replay_program(text, aliases=aliases, state=initial, bounded_loops=True)
    else:
        cls = CompatiblePythonHelpers if mode == "compatibility" else PythonHelpers
        state = replay_program(text, cls(initial, ids), aliases=aliases, bounded_loops=True)
    _context(ids).validate(state, check_paths=False)
    return state


def evaluate(text, receipt, mode, aliases):
    try:
        actual = states(text, receipt, mode, aliases)
    except LIMITS as exc:
        return "outside_interpreter", None, type(exc).__name__
    except CANDIDATE_ERRORS as exc:
        return "rejected", None, type(exc).__name__
    outcome = "exact" if equal(unordered(actual), unordered(receipt["expected"])) else "wrong_state"
    return outcome, actual, ""


def build():
    with (ROOT / "helper-path-audit.csv").open(encoding="utf-8", newline="") as f:
        prior = {(r["origin"],r["arm"],r["model"],r["case"]):r["raw_sha256"]
                 for r in csv.DictReader(f) if r["disposition"]=="recovered_scalar_path"}
    with (ROOT / "comparison-single-path.csv").open(encoding="utf-8", newline="") as f:
        comparison = list(csv.DictReader(f))
    ids = {display:key for key,display in DISPLAY.items()}
    counts, exact = Counter(), Counter()
    audited, seen = [], set()
    for origin in ("hosted","local"):
        with gzip.open(ROOT / origin / "trials.jsonl.gz", "rt", encoding="utf-8") as f:
            for record in map(json.loads,f):
                raw, old = record["receipt"],record["execution_score"]
                arm, model, case = (raw[key] for key in ("arm","model","case"))
                key = origin,arm,model,case
                assert key not in seen
                seen.add(key)
                sig = hashlib.sha256(raw["raw"].encode()).hexdigest()
                assert sig == old["raw_sha256"]
                historical = bool(old["exact_match"])
                if key in prior:
                    assert not historical and sig == prior[key] and arm == "python"
                published = historical or key in prior
                use_alias = False
                aliased = normalization = ""
                error = ""
                old_result = new_result = "unchanged"
                final = published
                state_changed = ""
                if raw["receipt_status"]!="answered":
                    assert not final
                    new_result = "no_completed_reply"
                else:
                    try:
                        text = extract(raw["raw"],old["extraction"])
                        tree = ast.parse(text)
                    except LIMITS:
                        new_result = "unchanged_invalid_syntax_or_wrapper"
                    else:
                        use_alias = any(isinstance(n,ast.Name) and isinstance(n.ctx,ast.Load)
                                        and n.id in JSON_ALIASES for n in ast.walk(tree))
                        dynamic = any(isinstance(n,ast.Name) and n.id in
                                      {"globals","locals","exec","eval","vars","__builtins__"}
                                      for n in ast.walk(tree))
                        if arm=="python-direct" and not use_alias:
                            new_result = "unchanged_namespace_access_outside_scope" if dynamic else "unchanged_no_alias_reference"
                        else:
                            before, original, _ = evaluate(text,raw,arm,{})
                            mode = "compatibility" if arm=="python" else arm
                            after, changed, error = evaluate(text,raw,mode,JSON_ALIASES)
                            old_result, new_result = before,after
                            if changed is not None:
                                state_changed = str(int(not equal(unordered(raw["initial"]),unordered(changed))))
                            if after=="exact":
                                final = True
                                if not published:
                                    path_only, _, _ = evaluate(text,raw,mode,{})
                                    aliased = str(int(path_only!="exact"))
                                    normalization = "literal_alias" if aliased=="1" else "helper_path_or_arguments"
                            elif published and after!="outside_interpreter":
                                final = False
                            if published and original is not None and changed is not None:
                                assert equal(unordered(original),unordered(changed)), ("Changed previous passing state",key)
                            if not published and after=="wrong_state" and before!="wrong_state":
                                counts[(arm,"newly_applied_wrong_state")] += 1
                                if state_changed == "1":
                                    counts[(arm,"new_wrong_mutation")] += 1
                if published and not final:
                    counts[(arm,"regression")]+=1
                if final and not published:
                    counts[(arm,normalization)]+=1
                counts[(arm,new_result)]+=1
                scope="no_op" if case.endswith("__no_op") else "direct_edit"
                exact[(origin,arm,model,scope)] += final
                audited.append(dict(origin=origin,arm=arm,model=model,case=case,scope=scope,
                    original_exact=int(historical),single_path_exact=int(published),
                    compatibility_exact=int(final),uses_json_alias=int(use_alias),
                    original_policy_replay=old_result,compatibility_replay=new_result,
                    reason=normalization,state_changed=state_changed,error_type=error,raw_sha256=sig))
    assert len(audited)==4320 and len(prior)==282 and prior.keys()<=seen
    for row in comparison:
        origin, model = row["origin"],ids[row["model"]]
        for prefix,arm in (("helper","python"),("no_helper","python-direct")):
            for scope in ("direct_edit","no_op"):
                key = prefix+"_"+scope+"_exact"
                row[prefix+"_"+scope+"_single_path_exact"] = row[key]
                row[key] = exact[origin,arm,model,scope]
                row[prefix+"_"+scope+"_compatibility_gain"] = row[key] - int(row[prefix+"_"+scope+"_single_path_exact"])
        diff = int(row["no_helper_direct_edit_exact"]) - int(row["helper_direct_edit_exact"])
        row["change_percentage_points"] = f'{100*diff/int(row["direct_edit_cases_per_arm"]):.1f}'
    return audited, comparison, counts


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check",action="store_true")
    args=parser.parse_args()
    audit, comparison, counts=build()
    assert not sum(counts[arm,"regression"] for arm in ("python","python-direct"))
    assert not sum(counts[arm,"new_wrong_mutation"] for arm in ("python","python-direct"))
    print(dict(counts))
    print("Totals by arm, scope, prior, compatibility:",dict(Counter(
        (r["arm"],r["scope"],r["single_path_exact"],r["compatibility_exact"]) for r in audit)))
    for file,rows in (("compatibility-audit.csv",audit),("comparison-compatibility.csv",comparison)):
        text=csv_text(rows)
        p=ROOT/file
        if args.check:
            assert text==p.read_text(encoding="utf-8"), file
        else:
            p.write_bytes(text.encode())


if __name__=="__main__":
    main()
