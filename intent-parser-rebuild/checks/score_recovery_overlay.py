#!/usr/bin/env python3
"""Carry the published manual no-op decisions onto a verified recovery replay."""
import argparse, gzip, hashlib, importlib.util, json, sys
from collections import Counter, defaultdict
from pathlib import Path
HERE=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(HERE.parent))
from evaluation.array_identities_intent import unordered
from workbench.scoring import equal
spec=importlib.util.spec_from_file_location('review',HERE/'review.py')
review=importlib.util.module_from_spec(spec);spec.loader.exec_module(review)

def sha(value):return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--results',type=Path,default=HERE/'results/recovery')
    cli.add_argument('--prior',type=Path,default=HERE/'results/final/review/noop-wrong')
    args=cli.parse_args()
    replay={r['result_id']:r for r in review.jsonl(args.results/'replay.jsonl.gz')}
    decisions={r['result_id']:r for r in review.jsonl(args.prior/'scoring-decisions.jsonl')}
    prior_annotations={r['result_id']:r for r in review.jsonl(args.prior/'annotations.jsonl')}
    cases=json.load(gzip.open(HERE/'corpus/cases.json.gz','rt'))
    output=args.results/'review/noop-wrong';output.mkdir(exist_ok=True)
    scored={};out_decisions=[];counts=Counter();dimensions={name:defaultdict(Counter) for name in ('model_config','output_format','variant_id')}
    for key,row in replay.items():
        score=row['new_exact']; manual_credit=False
        if key in decisions:
            prior=decisions[key];case=cases[row['case_id']]
            assert equal(unordered(case['initial_state']),unordered(case['expected_state'])), 'Manual no-op task changed'
            unchanged=not row['applied'] or row.get('actual_state_sha256')==sha(unordered(case['initial_state']))
            manual_credit=bool(prior['scored_exact'] and unchanged and not row['new_exact'])
            score=bool(row['new_exact'] or manual_credit)
            out_decisions.append({**prior,'published_exact':row['new_exact'],'scored_exact':score,
                'prior_scored_exact':prior['scored_exact'],'state_would_remain_unchanged':unchanged,
                'manual_credit_applied':manual_credit,'reply_sha256':row['reply_sha256'],
                'effect_signature':review.effect_signature(row)})
        scored[key]=score
        values={'trials':1,'parser_passes':int(row['new_exact'] is True),'scored_passes':int(score is True),
            'scored_failures':int(score is False),'unavailable':int(score is None),'manual_noop_credits':int(manual_credit)}
        counts.update(values)
        for name,group in dimensions.items():group[row[name]].update(values)
    annotations=[]
    for key,entry in prior_annotations.items():
        row=replay[key]
        annotations.append({**entry,'parser_rejected':not row['parsed'],'applied':row['applied'],
            'current_new_exact':row['new_exact'],'current_effect_signature':review.effect_signature(row),
            'annotation_basis':'Prior reply interpretation retained; current parser/application status refreshed'})
    raw_judgments={r['result_id']:r for r in review.jsonl(args.results/'review/all-current-judgments.jsonl')}
    remaining=[]
    for key,row in raw_judgments.items():
        if scored[key] is True:continue
        if key in prior_annotations:
            note=prior_annotations[key]
            row={**row,'primary_label':'noop_wrong','previous_primary_label':row['primary_label'],
                 'explanation':note['explanation'],'manual_overlay_source':str(args.prior/'annotations.jsonl')}
        remaining.append(row)
    remaining_ids={row['result_id'] for row in remaining}
    assert remaining_ids=={key for key,score in scored.items() if score is not True}
    review.write_jsonl(output/'scoring-decisions.jsonl',out_decisions)
    review.write_jsonl(output/'annotations.jsonl',annotations)
    review.write_jsonl(output/'all-current-adjusted-judgments.jsonl',remaining)
    summary={'source_replay':'../../replay.jsonl.gz','source_replay_sha256':hashlib.sha256((args.results/'replay.jsonl.gz').read_bytes()).hexdigest(),
        'prior_scoring_decisions_sha256':hashlib.sha256((args.prior/'scoring-decisions.jsonl').read_bytes()).hexdigest(),
        'prior_manual_decisions':len(decisions),'prior_manual_passes':sum(r['scored_exact'] for r in decisions.values()),
        'prior_manual_failures':sum(not r['scored_exact'] for r in decisions.values()),
        'manual_passes_lost':sum(r['prior_scored_exact'] and not r['scored_exact'] for r in out_decisions),
        'manual_passes_now_parser_exact':sum(r['prior_scored_exact'] and r['published_exact'] for r in out_decisions),
        'counts':dict(counts),'remaining_judgment_count':len(remaining),'remaining_judgment_roster_exact':True,
        'remaining_labels':dict(Counter(r['primary_label'] for r in remaining)),
        **{'by_'+name:{k:dict(v) for k,v in group.items()} for name,group in dimensions.items()},
        'policy':'Reuse prior no-op credits only if the actual state still remains unchanged; no new manual pass decisions introduced.'}
    (output/'adjusted-summary.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps({k:v for k,v in summary.items() if not k.startswith('by_')},indent=2))

if __name__=='__main__':main()
