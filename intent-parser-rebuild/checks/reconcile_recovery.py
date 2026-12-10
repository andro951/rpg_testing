#!/usr/bin/env python3
"""Bind independently read incremental recovery judgments to the final replay."""
import argparse, gzip, importlib.util, json
from pathlib import Path

HERE=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('review',HERE/'review.py')
review=importlib.util.module_from_spec(spec);spec.loader.exec_module(review)

def load_json(path):return json.loads(Path(path).read_text())

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--results',type=Path,default=HERE/'results/recovery')
    cli.add_argument('--decisions',type=Path,default=HERE/'reviews/recovery')
    args=cli.parse_args()
    current={r['result_id']:r for r in review.jsonl(args.results/'replay.jsonl.gz')}
    groups=load_json(args.results/'delta-groups.json')
    by_id={key:group for group in groups for key in group['ids']}
    prior={r['result_id']:r for r in review.jsonl(HERE/'reviews/overrides.jsonl')}
    reviewed_effects={r['result_id']:r for r in review.jsonl(args.decisions/'reviewed-effects.jsonl')}
    decisions={}
    for name in ('root-decisions.json','grammar-decisions.json','application-decisions.json'):
        for entry in load_json(args.decisions/name):
            ids=entry.get('result_ids') or entry.get('ids') or [entry['result_id']]
            for key in ids:
                if key in decisions:raise ValueError('Duplicate current decision '+key)
                if key not in by_id:raise ValueError('Decision outside changed-outcome set '+key)
                group=by_id[key]; row=current[key]
                if entry['group_id'] != group['group_id']:raise ValueError('Review group changed '+key)
                signature=review.effect_signature(row)
                evidence=reviewed_effects[key]
                if evidence['reply_sha256']!=row['reply_sha256'] or evidence['effect_signature']!=signature or evidence['group_id']!=group['group_id']:
                    raise ValueError('Reviewed snapshot effect changed in final run '+key)
                reviewed=group['current']
                if review.effect_signature(reviewed) != signature or reviewed['reply_sha256'] != row['reply_sha256']:
                    raise ValueError('Grouped effect differs from individual result '+key)
                if entry.get('effect_signature',signature) != signature:
                    raise ValueError('Independently reviewed effect changed '+key)
                label=entry.get('primary_label',entry.get('label'))
                comparison=entry.get('comparison') or (
                    'After interpreting the complete reply and its initial state, the applied final state equals the saved expected state.'
                    if row['new_exact'] else
                    'The supplied instruction is faithfully applied, but its final state differs from the requested state; no expected-answer repair is made.')
                decision={**entry,'result_id':key,'reply_sha256':row['reply_sha256'],
                    'effect_signature':signature,'primary_label':label,
                    'comparison':comparison,'reviewer':entry.get('reviewer',name.removesuffix('-decisions.json')),
                    'explanation':entry.get('explanation',entry['interpretation']),
                    'review_scope':'Incremental real-program recovery; expected data used only after interpretation',
                    'review_group_signature':group['group_signature']}
                for field in ('ids','result_ids','reviewed_ids'):decision.pop(field,None)
                decisions[key]=decision
    if decisions.keys()!=by_id.keys():raise ValueError('Incomplete changed-outcome decisions')
    stale=[]
    for key,decision in prior.items():
        if key not in decisions and decision['effect_signature'] != review.effect_signature(current[key]):stale.append(key)
    if stale:raise ValueError('Unreviewed changed prior override effects: '+str(stale))
    combined={**prior,**decisions}
    review.write_jsonl(args.decisions/'new-outcome-reviews.jsonl',decisions.values())
    review.write_jsonl(args.decisions/'overrides.jsonl',combined.values())
    summary=review.merge(args.results/'replay.jsonl.gz',args.decisions/'overrides.jsonl',args.results/'review',require_available_complete=True)
    print(json.dumps(summary,indent=2))

if __name__=='__main__':main()
