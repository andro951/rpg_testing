"""Replay the saved Phase Two RFC 6902 cohort, preserving the original scores."""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent
sys.path[:0] = [str(ROOT), str(ROOT.parents[1])]
from build_tables import obs_key, records, special_text
from evaluation.array_identities_intent import unordered
from workbench.scoring import apply, equal, parse

FROZEN = 'observation/rfc-json-patch-frozen/trial-scores.jsonl.gz'
CORRECTED = 'observation/rfc-json-patch-corrected/trial-scores.jsonl.gz'


def score_reply(reply, initial, expected):
    """Score one saved patch against the literal initial state, then compare outcomes."""
    text = special_text(reply)
    policy = 'special_case_fence' if text != reply else 'strict'
    try:
        patch = parse(text)
    except (ValueError, RecursionError) as exc:
        return dict(parsed=False, applied=False, application_policy=policy,
                    new_exact=False, outcome='invalid_json', error=str(exc))
    if not isinstance(patch, list):
        return dict(parsed=True, applied=False, application_policy=policy,
                    new_exact=False, outcome='invalid_patch', error='Patch must be an array of operations')
    try:
        actual = apply(initial, patch, 'json_patch')
    except (ValueError, TypeError, KeyError, IndexError, RecursionError) as exc:
        return dict(parsed=True, applied=False, application_policy=policy,
                    new_exact=False, outcome='invalid_patch', error=str(exc))
    exact = equal(unordered(actual), unordered(expected))
    return dict(parsed=True, applied=True, application_policy=policy, new_exact=exact,
                outcome='exact' if exact else 'wrong_state')


def replay():
    frozen = {}
    for row in records(FROZEN):
        key = obs_key(row)
        assert key not in frozen
        frozen[key] = row
    indexed = {}
    for *values, shard in records('observation/source-receipts/rfc-json-patch-index.jsonl.gz'):
        key = tuple(values)
        assert key not in indexed
        indexed[key] = shard
    assert set(indexed) == {k for k, row in frozen.items() if row['available']}
    evaluated = {}
    for shard in sorted(set(indexed.values())):
        for receipt in records('observation/source-receipts/' + shard):
            key = obs_key(receipt)
            assert key not in evaluated and indexed[key] == shard
            reference = receipt['reference']
            initial, expected = reference['source']['initial_state'], reference['expected_state']
            reply = receipt['reply']
            result = score_reply(reply, initial, expected)
            evaluated[key] = result
    assert set(evaluated) == set(indexed)
    for key, row in frozen.items():
        result = evaluated.get(key, dict(outcome='no_saved_reply', parsed=None, applied=None,
                                        application_policy=None, new_exact=None))
        yield {**row, 'frozen_exact': row['new_exact'], **result}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    rows = list(replay())
    assert len(rows) == 9984
    assert sum(row['available'] for row in rows) == 9677
    assert sum(row['frozen_exact'] is True for row in rows) == 4541
    same = Counter((row['frozen_exact'], row['new_exact']) for row in rows)
    print('Old -> corrected:', dict(same))
    print('Corrected dispositions:', dict(Counter(row['outcome'] for row in rows)))
    path = ROOT / CORRECTED
    if args.check:
        assert rows == list(records(CORRECTED))
    else:
        path.parent.mkdir(exist_ok=True)
        body = ''.join(json.dumps(r, ensure_ascii=False, separators=(',', ':'), sort_keys=True) + '\n' for r in rows)
        path.write_bytes(gzip.compress(body.encode(), mtime=0))


if __name__ == '__main__':
    main()
