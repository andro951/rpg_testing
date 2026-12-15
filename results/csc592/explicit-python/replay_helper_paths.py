"""Replay literal helper programs with scalar path support, without running Python replies."""
import argparse
import ast
from collections import Counter
import csv
import gzip
import io
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parents[2]))
from evaluation.array_identities_intent import unordered
from evaluation.python_helper_paths import PythonHelpers
from workbench.scoring import equal

FENCE = re.compile(r"\A[ \t\r\n]*\x60{3}(?:python|py)?[ \t]*\r?\n", re.I)
TAIL = re.compile(r"(?:\r?\n|\A)[ \t]*\x60{3}[ \t\r\n]*\Z")
HELPERS = {"read", "update", "append", "remove", "move", "copy"}
DISPLAY = {"2b":"Qwen3.5-2B Q8_0", "4b":"Qwen3.5-4B Q8_0",
           "vl8b":"Qwen3-VL-8B-Instruct Q4_K_M", "9b-s":"Qwen3.5-9B Small Q4_K_S",
           "9b-m":"Qwen3.5-9B Medium Q4_K_M", "sol":"GPT Sol Medium",
           "luna-medium":"GPT Luna Medium", "luna-none":"GPT Luna None", "perchance":"Perchance"}


class OutsideLiteralScope(ValueError):
    pass


def extract(raw, saved_policy):
    if saved_policy != "outer_fence":
        return raw
    match = FENCE.match(raw)
    if not match:
        raise OutsideLiteralScope("Unrecognized saved fence")
    text = TAIL.sub("", raw[match.end():])
    if chr(96) * 3 in text:
        raise OutsideLiteralScope("Additional fences")
    return text


def replay_program(text, helpers=None, *, aliases=None, state=None, bounded_loops=False):
    """Interpret only literals, simple variables and direct calls to helper bindings."""
    if len(text) > 60000:
        raise OutsideLiteralScope("Reply outside bounded audit")
    tree = ast.parse(text)
    if sum(1 for _ in ast.walk(tree)) > 4000:
        raise OutsideLiteralScope("Program outside bounded audit")
    compile(tree, "<saved helper reply>", "exec")  # Syntax check only; never execute it.
    direct = helpers is None
    bindings = dict(aliases or {})
    if direct:
        bindings["state"] = state

    def native_call(node):
        receiver = value(node.func.value)
        name = node.func.attr
        allowed = {list: {"append", "extend", "insert", "remove", "pop", "copy", "clear", "index"},
                   dict: {"update", "pop", "copy", "clear", "get", "setdefault"}}
        if name not in allowed.get(type(receiver), ()):
            raise OutsideLiteralScope("Native method outside bounded replay")
        if any(k.arg is None for k in node.keywords):
            raise OutsideLiteralScope("Unpacking is not interpreted")
        return getattr(receiver, name)(*[value(n) for n in node.args],
                                       **{k.arg:value(k.value) for k in node.keywords})

    def value(node):
        if bounded_loops and isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            name = node.func.id
            if name in ("range", "str") and name not in bindings and not node.keywords:
                args = [value(arg) for arg in node.args]
                if name == "range" and all(type(arg) is int for arg in args):
                    seq = range(*args)
                    if len(seq) > 512:
                        raise OutsideLiteralScope("Range limit")
                    return seq
                if name == "str" and len(args) == 1 and type(args[0]) in (int,float,str,bool,type(None)):
                    return str(args[0])
                raise OutsideLiteralScope("Unsupported builtin arguments")
        if bounded_loops and isinstance(node, ast.BinOp) and isinstance(node.op, ast.Add):
            a, b = value(node.left), value(node.right)
            if type(a) is type(b) is str and len(a)+len(b) <= 4096:
                return a+b
            raise OutsideLiteralScope("Unsupported bounded addition")
        if direct and isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            return native_call(node)
        if not direct and isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in HELPERS:
            if any(k.arg is None for k in node.keywords):
                raise OutsideLiteralScope("Unpacking is not interpreted")
            return getattr(helpers, node.func.id)(*[value(n) for n in node.args],
                                                  **{k.arg: value(k.value) for k in node.keywords})
        if isinstance(node, ast.Name):
            if node.id in bindings:
                return bindings[node.id]
            raise OutsideLiteralScope("Unbound name")
        if isinstance(node, ast.List):
            return [value(n) for n in node.elts]
        if isinstance(node, ast.Tuple):
            return tuple(value(n) for n in node.elts)
        if isinstance(node, ast.Dict) and all(k is not None for k in node.keys):
            return {value(k):value(v) for k,v in zip(node.keys,node.values)}
        if isinstance(node, ast.Subscript):
            return value(node.value)[value(node.slice)]
        try:
            result = ast.literal_eval(node)
        except (ValueError, TypeError) as exc:
            raise OutsideLiteralScope(type(node).__name__) from exc
        if result is None or type(result) in (bool, str, int, float):
            return result
        raise OutsideLiteralScope("Non-JSON literal")

    # Validate statement shapes before any helper call.
    budget = [6000]
    def valid_name(node):
        return isinstance(node, ast.Name) and node.id not in HELPERS | {"state"}
    def valid_statements(body):
        for stmt in body:
            if isinstance(stmt, (ast.Pass, ast.Expr)):
                continue
            if isinstance(stmt, ast.Assign) and len(stmt.targets) == 1:
                target = stmt.targets[0]
                if valid_name(target) or ((direct or bounded_loops) and isinstance(target, ast.Subscript)):
                    continue
            if bounded_loops and isinstance(stmt, ast.For) and valid_name(stmt.target) and not stmt.orelse:
                valid_statements(stmt.body)
                continue
            raise OutsideLiteralScope(type(stmt).__name__)
    def run(body):
        for stmt in body:
            budget[0] -= 1
            if budget[0] < 0:
                raise OutsideLiteralScope("Statement budget")
            if isinstance(stmt, ast.Assign):
                target = stmt.targets[0]
                assigned = value(stmt.value)
                if isinstance(target, ast.Name):
                    bindings[target.id] = assigned
                else:
                    container = value(target.value)
                    if type(container) not in (dict, list):
                        raise OutsideLiteralScope("Target must be a JSON container")
                    container[value(target.slice)] = assigned
            elif isinstance(stmt, ast.Expr):
                value(stmt.value)
            elif isinstance(stmt, ast.For):
                seq = value(stmt.iter)
                if type(seq) not in (range, list, tuple) or len(seq)>512:
                    raise OutsideLiteralScope("Loop iterable or length")
                for element in seq:
                    budget[0] -= 1
                    if budget[0] < 0:
                        raise OutsideLiteralScope("Loop budget")
                    bindings[stmt.target.id] = element
                    run(stmt.body)
    valid_statements(tree.body)
    run(tree.body)
    return state if direct else helpers.state


def build():
    audit = []
    counts = Counter()
    new_exact = Counter()
    original_csv = list(csv.DictReader((ROOT / "comparison.csv").open(encoding="utf-8")))
    for origin in ("local", "hosted"):
        with (ROOT / origin / "manual-failures.csv").open(encoding="utf-8", newline="") as f:
            labels = {(r["arm"],r["model"],r["case"]):r for r in csv.DictReader(f)}
        with gzip.open(ROOT / origin / "trials.jsonl.gz", "rt", encoding="utf-8") as f:
            for row in map(json.loads, f):
                r, score = row["receipt"],row["execution_score"]
                key = (r["arm"],r["model"],r["case"])
                if score["exact_match"]:
                    continue
                label = labels[key]
                assert label["raw_sha256"] == score["raw_sha256"]
                error = ""
                if r["arm"] != "python":
                    disposition = "direct_arm_unaffected"
                elif r["receipt_status"] != "answered":
                    disposition = "no_completed_reply"
                else:
                    helpers = PythonHelpers(r["initial"],r["identities"])
                    try:
                        after = replay_program(extract(r["raw"],score["extraction"]), helpers)
                        correct = equal(unordered(after),unordered(r["expected"]))
                        if correct and helpers.scalar_path_calls:
                            disposition = "recovered_scalar_path"
                            new_exact[(origin,r["model"],r["case"].endswith("__no_op"))] += 1
                        elif correct:
                            disposition = "outside_change_scope_exact"
                        else:
                            disposition = "wrong_state_after_replay"
                    except (OutsideLiteralScope, SyntaxError, RecursionError) as exc:
                        disposition,error = "outside_literal_subset",str(exc)
                    except (ValueError, TypeError, KeyError, IndexError) as exc:
                        disposition,error = "helper_rejected",str(exc)
                audit.append(dict(origin=origin,arm=r["arm"],model=r["model"],case=r["case"],
                                  manual_label=label["label"],disposition=disposition,
                                  detail=error,raw_sha256=score["raw_sha256"]))
                counts[disposition] += 1
    return audit, new_exact, counts, original_csv


def csv_text(rows):
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
    return stream.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    audit, gains, counts, comparison = build()
    assert len(audit) == 1082
    print(dict(counts))
    print("Recoveries by origin, model, no-op:", dict(gains))
    models = {v:k for k,v in DISPLAY.items()}
    for row in comparison:
        model = models[row["model"]]
        origin = row["origin"]
        for suffix,is_noop in (("direct_edit",False),("no_op",True)):
            old = int(row["helper_"+suffix+"_exact"])
            gain = gains[origin,model,is_noop]
            row["helper_"+suffix+"_original_exact"] = old
            row["helper_"+suffix+"_recovered"] = gain
            row["helper_"+suffix+"_exact"] = old+gain
        diff = int(row["no_helper_direct_edit_exact"]) - int(row["helper_direct_edit_exact"])
        row["change_percentage_points"] = f'{100*diff/int(row["direct_edit_cases_per_arm"]):.1f}'
    for name,rows in (("helper-path-audit.csv",audit),("comparison-single-path.csv",comparison)):
        text = csv_text(rows)
        p = ROOT / name
        if args.check:
            assert text == p.read_text(encoding="utf-8"), name
        else:
            p.write_bytes(text.encode())


if __name__ == "__main__":
    main()
