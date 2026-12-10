#!/usr/bin/env python3
"""Replay saved answers through the new grammar and separate application/scoring.

This command never performs inference and never changes historical receipts.
Every row in the supplied normalized corpus receives one outcome, including
unavailable answers. Coverage below 64,800 is explicitly incomplete.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import select
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from evaluation.array_identities_intent import normalize_response, unordered
from workbench.scoring import equal
from prepare_corpus import annotations, read_jsonl, write_gzip


def sha(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True,
                                    separators=(',', ':')).encode()).hexdigest()


class Worker:
    def __init__(self, stderr, timeout, implementation):
        self.stderr = stderr
        self.timeout = timeout
        self.implementation = implementation
        self.process = None
        self.start()

    def start(self):
        env = {**os.environ,'DAIL_GRAMMARFORGE':str(HERE/'vendor/grammar-forge/index.cjs')}
        self.process = subprocess.Popen(['node', str(self.implementation/'parser_worker.cjs')], env=env,
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=self.stderr, text=True, bufsize=1)

    def parse(self, row, case):
        # The allowlist is an explicit expected-answer leakage boundary.
        payload = {'reply': row['reply'], 'initial_state':case['initial_state'],
                   'array_identities':case['array_identities'],
                   'reply_completed':row.get('reply_completed',True)}
        try:
            self.process.stdin.write(json.dumps(payload,ensure_ascii=False,separators=(',',':'))+'\n')
            self.process.stdin.flush()
            ready, _, _ = select.select([self.process.stdout],[],[],self.timeout)
            if not ready:
                raise TimeoutError('Parser worker exceeded per-reply time limit')
            line = self.process.stdout.readline()
            if not line:
                raise RuntimeError('Parser worker exited without a response')
            return json.loads(line)
        except (OSError, ValueError, TimeoutError, RuntimeError) as exc:
            self.stop()
            self.start()
            return {'ok':False, 'operations':None, 'error':str(exc),
                    'diagnostics':{'worker_failure':True}}

    def stop(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()


def baseline(row, case):
    result = {'baseline_applied':False, 'baseline_replay_exact':False,
              'baseline_normalized_patch':None, 'baseline_error':None}
    try:
        observed = normalize_response(row['reply'],case['initial_state'],row['output_format'],
                                      case['array_identities'],reply_completed=row.get('reply_completed',True),
                                      relax_edit_rules=True,literal_path_text=True)
        result.update(baseline_applied=True, baseline_normalized_patch=observed['normalized_patch'],
                      baseline_replay_exact=equal(unordered(observed['final_state']),unordered(case['expected_state'])),
                      baseline_state_sha256=sha(unordered(observed['final_state'])))
    except Exception as exc:
        result['baseline_error'] = str(exc)
    return result


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--corpus',default=str(HERE/'corpus'))
    cli.add_argument('--output',default=str(HERE/'results'))
    cli.add_argument('--starter',action='store_true',help='Replay only the supplied 617 starter IDs')
    cli.add_argument('--limit',type=int)
    cli.add_argument('--max-seconds',type=float,default=2400)
    cli.add_argument('--reply-timeout',type=float,default=5)
    cli.add_argument('--skip-baseline',action='store_true')
    cli.add_argument('--baseline-replay', type=Path,
                     help='Reuse verified legacy-reference outcomes from an unchanged corpus; the new parser still runs on every saved reply')
    args=cli.parse_args()
    started=time.monotonic()
    corpus=Path(args.corpus)
    out=Path(args.output)
    out.mkdir(parents=True,exist_ok=True)
    coverage_snapshot=json.loads((corpus/'coverage.json').read_text()) if (corpus/'coverage.json').exists() else None
    corpus_hashes={name:hashlib.sha256((corpus/name).read_bytes()).hexdigest() for name in ('cases.json.gz','replies.jsonl.gz')}
    for name in ('coverage.json','inaccessible.jsonl.gz','known-roster.jsonl.gz'):
        if (corpus/name).exists():
            corpus_hashes[name]=hashlib.sha256((corpus/name).read_bytes()).hexdigest()
    dependency_paths = sorted(path for path in (HERE/'vendor/grammar-forge').rglob('*')
                              if path.is_file() and path.suffix in ('.cjs','.js','.json'))
    dependency_paths += sorted((ROOT/'intent_parser').rglob('*.py'))
    dependency_paths += [ROOT/'evaluation/array_identities_intent.py',ROOT/'evaluation/output_formats.py',
                         ROOT/'workbench/scoring.py',HERE/'replay.py',HERE/'prepare_corpus.py']
    dependency_hashes={str(path.relative_to(ROOT)):hashlib.sha256(path.read_bytes()).hexdigest()
                       for path in dependency_paths}
    cases=json.load(gzip.open(corpus/'cases.json.gz','rt'))
    rows=list(read_jsonl(corpus/'replies.jsonl.gz'))
    baseline_cache = None
    baseline_cache_provenance = None
    if args.baseline_replay:
        if args.skip_baseline:
            cli.error('--baseline-replay and --skip-baseline are mutually exclusive')
        previous_summary = json.loads((args.baseline_replay.parent/'summary.json').read_text())
        if previous_summary['corpus_source_sha256'] != corpus_hashes:
            raise ValueError('Cached baseline corpus differs from current replay input')
        previous_rows = list(read_jsonl(args.baseline_replay))
        baseline_cache = {row['result_id']:row for row in previous_rows}
        if len(baseline_cache) != len(previous_rows) or set(baseline_cache) != {row['result_id'] for row in rows}:
            raise ValueError('Cached baseline result ID roster differs from corpus')
        for row in rows:
            previous = baseline_cache[row['result_id']]
            for field in ('case_id','model_config','variant_id','output_format','reply_sha256'):
                if previous.get(field) != row.get(field):
                    raise ValueError('Cached baseline metadata differs: '+row['result_id']+':'+field)
            if isinstance(row.get('reply'),str) and 'baseline_replay_exact' not in previous:
                raise ValueError('Cached baseline lacks legacy reference outcome: '+row['result_id'])
        baseline_cache_provenance = {'path':str(args.baseline_replay),
            'sha256':hashlib.sha256(args.baseline_replay.read_bytes()).hexdigest(),
            'verified_same_corpus':True,
            'scope':'Legacy-reference fields only; all available replies rerun through the current parser and application'}
    if args.starter:
        ids={r['result_id'] for r in read_jsonl(HERE/'starter/replies.jsonl.gz')}
        rows=[r for r in rows if r['result_id'] in ids]
    if args.limit:
        rows=rows[:args.limit]
    _, current=annotations()
    counts=Counter()
    by_model=defaultdict(Counter)
    baseline_mismatches=[]
    parser_files=[HERE/name for name in ('parser.cjs','dail.grammar','application.py','parser_worker.cjs')]
    implementation=out/'implementation'
    implementation.mkdir(exist_ok=True)
    source_hashes={}
    for path in parser_files:
        content=path.read_bytes()
        (implementation/path.name).write_bytes(content)
        source_hashes[path.name]=hashlib.sha256(content).hexdigest()
    app_spec=importlib.util.spec_from_file_location('frozen_replay_application',implementation/'application.py')
    app_module=importlib.util.module_from_spec(app_spec)
    app_spec.loader.exec_module(app_module)
    apply_operations=app_module.apply_operations
    worker_log=(out/'parser-worker.log').open('w')
    worker=Worker(worker_log,args.reply_timeout,implementation)
    outcomes=[]
    try:
        with (out/'replay.jsonl').open('w',encoding='utf-8') as stream:
            for index,row in enumerate(rows):
                outcome={k:row.get(k) for k in ('result_id','case_id','model_config','variant_id','output_format',
                                              'reply_sha256','evidence_source','selection_rule','reply_completed')}
                outcome.update(baseline_exact=row['result_id'] not in current,
                               baseline_label=current.get(row['result_id'],{}).get('primary_label'),
                               parsed=False,applied=False,new_exact=False,status='replayed')
                case=cases[row['case_id']]
                if time.monotonic()-started > args.max_seconds:
                    outcome.update(status='not_replayed_deadline',new_exact=None,error='Replay budget reached')
                elif not isinstance(row.get('reply'),str):
                    outcome.update(status='inaccessible_reply',new_exact=None,error='Saved evidence contains no selected textual reply')
                else:
                    if not args.skip_baseline:
                        if baseline_cache is None:
                            outcome.update(baseline(row,case))
                        else:
                            outcome.update({key:value for key,value in baseline_cache[row['result_id']].items()
                                            if key.startswith('baseline_') and key not in ('baseline_exact','baseline_label')})
                        if outcome['baseline_replay_exact'] != outcome['baseline_exact']:
                            baseline_mismatches.append(row['result_id'])
                    parsed=worker.parse(row,case)
                    outcome.update(parsed=bool(parsed.get('ok')),operations=parsed.get('operations'),
                                   diagnostics=parsed.get('diagnostics'))
                    if not parsed.get('ok'):
                        outcome['error']=parsed.get('error') or parsed.get('diagnostics',{}).get('error') or 'Grammar rejected reply'
                    else:
                        try:
                            applied=apply_operations(case['initial_state'],parsed['operations'],case['array_identities'],relax_edit_rules=True)
                            # Expected final state is first accessed by the scorer here.
                            exact=equal(unordered(applied['final_state']),unordered(case['expected_state']))
                            outcome.update(applied=True,new_exact=exact,
                                           normalized_patch=applied['normalized_patch'],
                                           application_policy=applied.get('application_policy'),
                                           actual_state_sha256=sha(unordered(applied['final_state'])))
                            if (not exact or not outcome['baseline_exact'] or
                                outcome.get('baseline_state_sha256') != outcome['actual_state_sha256']):
                                outcome['actual_state']=applied['final_state']
                        except Exception as exc:
                            outcome['error']=str(exc)
                if outcome['status']=='replayed':
                    outcome['transition']=('retained_pass' if outcome['baseline_exact'] else 'recovered') if outcome['new_exact'] else ('regression' if outcome['baseline_exact'] else 'remaining_failure')
                    outcome['newly_applied_wrong']=bool(outcome['applied'] and not outcome['new_exact'] and not outcome.get('baseline_applied'))
                    outcome['changed_wrong_effect']=bool(outcome['applied'] and not outcome['new_exact'] and outcome.get('baseline_applied') and outcome.get('baseline_state_sha256')!=outcome.get('actual_state_sha256'))
                    for key,value in [('replayed',True),('exact',outcome['new_exact']),('failed',not outcome['new_exact']),
                                      ('applied',outcome['applied']),('parsed',outcome['parsed']),
                                      ('gains',outcome['transition']=='recovered'),('regressions',outcome['transition']=='regression'),
                                      ('newly_applied_wrong',outcome['newly_applied_wrong']),('changed_wrong_effect',outcome['changed_wrong_effect'])]:
                        if value:
                            counts[key]+=1
                            by_model[row['model_config']][key]+=1
                else:
                    counts[outcome['status']]+=1
                outcomes.append(outcome)
                stream.write(json.dumps(outcome,ensure_ascii=False,separators=(',',':'))+'\n')
                if (index+1)%100==0:
                    stream.flush()
                    print(f'{index+1}/{len(rows)} exact={counts["exact"]} gains={counts["gains"]} regressions={counts["regressions"]} elapsed={time.monotonic()-started:.1f}s',file=sys.stderr,flush=True)
    finally:
        worker.stop()
        worker_log.close()
    write_gzip(out/'replay.jsonl.gz',outcomes,jsonl=True)
    summary={'mode':'offline_saved_reply_replay','live_inference':False,'historical_receipts_modified':False,
             'target_trials':64800,'supplied_records':len(rows),'counts':dict(counts),
             'by_model':{k:dict(v) for k,v in by_model.items()},
             'elapsed_seconds':time.monotonic()-started,'parser_source_sha256':source_hashes,
             'source_changed_during_replay':{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in parser_files
                                             if hashlib.sha256(p.read_bytes()).hexdigest()!=source_hashes[p.name]},
             'implementation_snapshot':'implementation/',
             'dependency_sha256':dependency_hashes,
             'runtime':{'python':sys.version.split()[0],
                        'node':subprocess.check_output(['node','--version'],text=True).strip()},
             'baseline_mismatches':baseline_mismatches,
             'legacy_baseline_cache':baseline_cache_provenance,
             'complete':counts['replayed']==64800,
             'cohort_coverage_complete':len(rows)==64800 and len({r['result_id'] for r in outcomes})==64800,
             'eligible_reply_replay_complete':counts['replayed']==sum(isinstance(r.get('reply'),str) and r.get('reply_completed') is True for r in rows),
             'corpus_coverage':coverage_snapshot,'corpus_source_sha256':corpus_hashes,
             'input_contract':['reply','initial_state','array_identities','reply_completed'],
             'score_policy':'exact JSON equality after recursively sorting database arrays; typed bool/number distinction retained'}
    (out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps({k:v for k,v in summary.items() if k!='corpus_coverage'},indent=2))
    return 0


if __name__=='__main__':
    raise SystemExit(main())
