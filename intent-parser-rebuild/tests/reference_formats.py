#!/usr/bin/env python3
"""Check all current reference tasks in each of the five retained presentations.

This complements saved-trial replay. These are generated fixtures, not model
inference or additional benchmark observations. Only reply/state/identities
are sent to the parser; expected states remain in this scoring process.
"""
import json
from pathlib import Path
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(HERE), str(HERE.parent)]
from application import apply_operations
from evaluation.array_identities_intent import unordered
from prompt_builder.builder import compile_test, discover, load_case
from prompt_builder.reference_output import encode
from workbench.scoring import equal


def main():
    began = time.monotonic()
    worker = subprocess.Popen(['node', str(HERE/'parser_worker.cjs')], stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    total = 0
    failures = []
    try:
        for name in discover()['test_cases']:
            case = load_case(name)
            for form in ('json_dot', 'json_slash', 'path_list', 'literal_line', 'typed_lines'):
                test = compile_test(case, form, input_formats=['normal_json'])
                variant = test['variants'][0]
                source = test['source']
                reply = encode(source['initial_state'], variant['expected_patch'], form,
                               source['array_identities'])
                request = {'reply': reply, 'initial_state': source['initial_state'],
                           'array_identities': source['array_identities']}
                worker.stdin.write(json.dumps(request, ensure_ascii=False)+'\n')
                worker.stdin.flush()
                parsed = json.loads(worker.stdout.readline())
                total += 1
                error = None
                try:
                    if not parsed['ok']:
                        raise ValueError(str(parsed.get('diagnostics')))
                    actual = apply_operations(source['initial_state'], parsed['operations'],
                                              source['array_identities'])['final_state']
                    if not equal(unordered(actual), unordered(test['expected_state'])):
                        raise ValueError('Applied state differs from independently retained expected state')
                except Exception as exc:
                    error = str(exc)
                if error:
                    failures.append({'case': name, 'format': form, 'error': error, 'reply': reply})
    finally:
        worker.stdin.close()
        worker.wait(timeout=10)
        worker.stdout.close()
        worker.stderr.close()
    report = {'scope': 'Generated canonical reference fixtures, not saved trials',
              'total': total, 'passed': total-len(failures), 'failed': len(failures),
              'elapsed_seconds': round(time.monotonic()-began, 3), 'failures': failures}
    target = HERE/'checks'/'reference-formats.json'
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n')
    print(json.dumps({key:value for key,value in report.items() if key!='failures'}))
    for row in failures[:20]:
        print(json.dumps(row, ensure_ascii=False))
    return bool(failures)


if __name__ == '__main__':
    raise SystemExit(main())
