#!/usr/bin/env python3
"""Verify a saved replay's exact coverage, scoring hashes, and source provenance.

This is an offline evidence audit. It performs no parsing, repairs, inference,
or manual labeling. The output includes reproducible comparison breakdowns.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(HERE))
from evaluation.array_identities_intent import unordered
from prepare_corpus import annotations, read_jsonl
from replay import sha


def file_sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def metrics(row):
    replayed = row['status'] == 'replayed'
    return {
        'records': 1,
        'replayed': int(replayed),
        'unavailable': int(not replayed),
        'old_passes_replayed': int(replayed and row['baseline_exact']),
        'old_failures_replayed': int(replayed and not row['baseline_exact']),
        'exact': int(replayed and row['new_exact']),
        'failed': int(replayed and not row['new_exact']),
        'parsed': int(replayed and row['parsed']),
        'applied': int(replayed and row['applied']),
        'gains': int(row.get('transition') == 'recovered'),
        'regressions': int(row.get('transition') == 'regression'),
        'newly_applied_wrong': int(row.get('newly_applied_wrong', False)),
        'changed_wrong_effect': int(row.get('changed_wrong_effect', False)),
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--results', default=str(HERE/'results/final'))
    cli.add_argument('--corpus', default=str(HERE/'corpus'))
    args = cli.parse_args()
    output, corpus_path = Path(args.results), Path(args.corpus)
    summary = json.loads((output/'summary.json').read_text())
    corpus_rows = list(read_jsonl(corpus_path/'replies.jsonl.gz'))
    outcomes = list(read_jsonl(output/'replay.jsonl.gz'))
    missing = list(read_jsonl(corpus_path/'inaccessible.jsonl.gz'))
    cases = json.load(gzip.open(corpus_path/'cases.json.gz','rt'))
    current = annotations()[1]
    corpus = {r['result_id']:r for r in corpus_rows}
    results = {r['result_id']:r for r in outcomes}
    assert len(corpus) == len(corpus_rows), 'Duplicate corpus result ID'
    assert len(results) == len(outcomes), 'Duplicate replay result ID'
    assert set(results) == set(corpus), 'Replay does not cover known IDs exactly'
    slot = lambda r:(r['model_config'],r['case_id'],r['variant_id'])
    present_slots, missing_slots = set(map(slot,corpus_rows)), set(map(slot,missing))
    assert len(present_slots) == len(corpus_rows), 'Duplicate present slot'
    assert len(missing_slots) == len(missing), 'Duplicate unavailable slot'
    assert not present_slots & missing_slots, 'Overlapping present/missing slots'
    assert len(present_slots | missing_slots) == 64800, 'Incorrect full slot roster'
    assert set(current) <= set(corpus), 'A baseline failure ID is unaccounted for'
    expected_hash = {key:sha(unordered(case['expected_state'])) for key,case in cases.items()}
    counts, failure_stages = Counter(), Counter()
    groups = {key:defaultdict(Counter) for key in
              ('model','format','variant','baseline_label','operation','evidence_source')}
    worker_failures = 0
    for key,row in results.items():
        source = corpus[key]
        for field in ('case_id','variant_id','model_config','output_format','reply_sha256'):
            assert row[field] == source[field], f'Metadata mismatch: {key}:{field}'
        assert row['baseline_exact'] == (key not in current), f'Baseline mismatch: {key}'
        usable = isinstance(source.get('reply'),str) and source.get('reply_completed') is True
        assert (row['status'] == 'replayed') == usable, f'Available reply not replayed: {key}'
        if usable:
            assert row['reply_sha256'] == hashlib.sha256(source['reply'].encode()).hexdigest()
            if row['applied']:
                assert row['new_exact'] == (row['actual_state_sha256'] == expected_hash[row['case_id']]), f'Scoring hash mismatch: {key}'
                if 'actual_state' in row:
                    assert sha(unordered(row['actual_state'])) == row['actual_state_sha256'], f'State hash mismatch: {key}'
            else:
                assert row['new_exact'] is False, f'Unapplied reply scored exact: {key}'
            if not row['new_exact']:
                failure_stages['grammar_rejected' if not row['parsed'] else
                               'application_rejected' if not row['applied'] else
                               'applied_wrong_state'] += 1
        else:
            assert row['new_exact'] is None, f'Unavailable reply scored: {key}'
        worker_failures += bool((row.get('diagnostics') or {}).get('worker_failure'))
        measurements = metrics(row)
        counts.update(measurements)
        labels = {
            'model':row['model_config'], 'format':row['output_format'],
            'variant':row['variant_id'],
            'baseline_label':row['baseline_label'] or 'baseline_pass',
            'operation':row['case_id'].split('__')[1],
            'evidence_source':row['selection_rule'].split(':')[0],
        }
        for dimension,label in labels.items():
            groups[dimension][label].update(measurements)
    for key in ('replayed','exact','failed','parsed','applied','gains','regressions',
                'newly_applied_wrong','changed_wrong_effect'):
        assert counts[key] == summary['counts'].get(key,0), f'Summary mismatch: {key}'
    assert worker_failures == 0, 'A parser worker failed; inspect outcomes'
    for name,expected in summary['corpus_source_sha256'].items():
        assert file_sha(corpus_path/name) == expected, f'Corpus source changed: {name}'
    for name,expected in summary['parser_source_sha256'].items():
        assert file_sha(output/'implementation'/name) == expected, f'Snapshot mismatch: {name}'
        assert file_sha(HERE/name) == expected, f'Final implementation changed: {name}'
    for name,expected in summary.get('dependency_sha256',{}).items():
        assert file_sha(ROOT/name) == expected, f'Dependency changed: {name}'
    assert not summary['source_changed_during_replay'], 'Replay used a superseded implementation'
    plain = output/'replay.jsonl'
    if plain.exists():
        assert gzip.decompress((output/'replay.jsonl.gz').read_bytes()) == plain.read_bytes(), 'Compressed result differs'
    audit = {
        'verified':True, 'known_result_ids':len(results), 'full_cohort_slots':64800,
        'all_available_replies_replayed':True, 'complete_cohort_replayed':counts['replayed']==64800,
        'missing_unknown_id_slots':sum(r['result_id'] is None for r in missing),
        'known_unavailable_replies':counts['unavailable'],
        'current_baseline_failures_accounted':len(current),
        'worker_failures':worker_failures,
        'input_hashes_verified':True, 'implementation_hashes_verified':True,
        'dependency_hashes_verified':True, 'scoring_hashes_verified':True,
        'outcome_sha256':file_sha(output/'replay.jsonl.gz'),
        'verification_tool_sha256':file_sha(Path(__file__)),
    }
    breakdown = {'counts':dict(counts),'failure_stages':dict(failure_stages),
                 **{'by_'+key:{label:dict(values) for label,values in sorted(group.items())}
                    for key,group in groups.items()}}
    (output/'verification.json').write_text(json.dumps(audit,indent=2)+'\n')
    (output/'breakdown.json').write_text(json.dumps(breakdown,indent=2)+'\n')
    print(json.dumps(audit,indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
