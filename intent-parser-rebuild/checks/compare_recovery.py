#!/usr/bin/env python3
"""Compare a follow-up replay with the published rebuild, preserving manual overlays."""
from collections import Counter, defaultdict
import argparse, gzip, hashlib, json
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]

def rows(path):
    opener = gzip.open if str(path).endswith('.gz') else open
    with opener(path, 'rt', encoding='utf-8') as stream:
        for line in stream:
            if line.strip():
                yield json.loads(line)

def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()

def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--results',type=Path,default=HERE/'results/recovery')
    cli.add_argument('--previous',type=Path,default=HERE/'results/final')
    cli.add_argument('--partial',action='store_true')
    args=cli.parse_args()
    old={r['result_id']:r for r in rows(args.previous/'replay.jsonl.gz')}
    replay_path=args.results/('replay.jsonl' if args.partial else 'replay.jsonl.gz')
    new={r['result_id']:r for r in rows(replay_path)}
    if not args.partial:
        assert old.keys()==new.keys(), 'Different replay ID rosters'
    corpus={r['result_id']:r for r in rows(HERE/'corpus/replies.jsonl.gz')}
    judgments={r['result_id']:r for r in rows(args.previous/'review/all-current-judgments.jsonl')}
    prior_scoring={r['result_id']:r for r in rows(args.previous/'review/noop-wrong/scoring-decisions.jsonl')}
    cases=json.load(gzip.open(HERE/'corpus/cases.json.gz','rt'))
    counts=Counter(); changed=[]; groups={}; adjusted=[]; by_model=defaultdict(Counter)
    audit=json.loads((HERE/'reviews/recovery/excluded-no-change.json').read_text())
    excluded={r['result_id'] for r in audit['records']}
    exclusions=[]
    for key,row in new.items():
        prev=old[key]
        case=cases[row['case_id']]
        assert row['reply_sha256']==prev['reply_sha256']
        kinds=[]
        if row.get('new_exact') is True and prev.get('new_exact') is False: kinds.append('gain')
        if row.get('new_exact') is False and prev.get('new_exact') is True: kinds.append('regression')
        if row.get('applied') and not row.get('new_exact'):
            if not prev.get('applied'): kinds.append('newly_applied_wrong')
            elif row.get('actual_state_sha256')!=prev.get('actual_state_sha256'): kinds.append('changed_wrong_effect')
        if prev.get('new_exact') is None:
            assert row.get('new_exact') is None
        for name in kinds: counts[name]+=1
        label=judgments.get(key,{}).get('primary_label')
        if label=='correct_unparsed':
            counts['correct_unparsed_candidates']+=1
            counts['correct_unparsed_recovered' if row.get('new_exact') else 'correct_unparsed_remaining']+=1
            if prior_scoring.get(key,{}).get('scored_exact'):
                counts['correct_unparsed_already_manual_pass']+=1
                counts['excluded_target_now_parser_exact']+=bool(row.get('new_exact'))
            else:
                counts['targeted_candidates']+=1
                counts['targeted_recovered' if row.get('new_exact') else 'targeted_remaining']+=1
        if kinds:
            source=corpus[key]; case=cases[row['case_id']]
            item={'result_id':key,'changes':kinds,'previous_label':label,
                'reply':source['reply'],'initial_state':case['initial_state'],
                'array_identities':case['array_identities'],'task':case.get('task'),
                'expected_state':case['expected_state'],'previous':prev,'current':row}
            changed.append(item)
            signature=digest([source['reply'],case['initial_state'],case['array_identities'],
                prev.get('normalized_patch'),row.get('normalized_patch'),kinds])
            if signature not in groups: groups[signature]={'group_id':len(groups)+1,'group_signature':signature,'count':0,'ids':[],**item}
            groups[signature]['count']+=1;groups[signature]['ids'].append(key)
        if key in excluded:
            unchanged=(row.get('new_exact')==prev.get('new_exact') and row.get('applied')==prev.get('applied') and row.get('normalized_patch')==prev.get('normalized_patch'))
            exclusions.append({'result_id':key,'unchanged':unchanged,'parser_exact':row.get('new_exact')})
        # Preserve an existing manual pass only if its no-change precondition still holds.
        prior=prior_scoring.get(key)
        decision=dict(prior) if prior else {'result_id':key,'scored_exact':row.get('new_exact'),'manual_scoring_reason':None}
        if prior:
            unchanged_state=(not row.get('applied') or row.get('actual_state_sha256')==digest_state(case['initial_state']))
            decision.update(published_exact=row.get('new_exact'),state_would_remain_unchanged=unchanged_state,
                scored_exact=(True if row.get('new_exact') else bool(prior['scored_exact'] and unchanged_state)))
            if prior['scored_exact'] and not decision['scored_exact']:
                counts['manual_overlay_pass_lost']+=1
        else:
            decision['scored_exact']=row.get('new_exact')
        adjusted.append(decision)
        if row.get('new_exact') is None:
            counts['unavailable']+=1;by_model[row['model_config']]['unavailable']+=1
        else:
            counts['parser_passes' if row['new_exact'] else 'parser_failures']+=1
            counts['adjusted_passes' if decision['scored_exact'] else 'adjusted_failures']+=1
            by_model[row['model_config']]['parser_passes' if row['new_exact'] else 'parser_failures']+=1
            by_model[row['model_config']]['adjusted_passes' if decision['scored_exact'] else 'adjusted_failures']+=1
    for key in ('gain','regression','newly_applied_wrong','changed_wrong_effect','manual_overlay_pass_lost'):
        counts[key] += 0
    counts['net_parser_gain']=counts['gain']-counts['regression']
    result={'comparison':'published grammar rebuild f0da83f to follow-up recovery',
            'partial':args.partial,'compared_rows':len(new),'counts':dict(counts),
            'previous_parser_passes':59894,'previous_adjusted_passes':60506,
            'change_groups':len(groups),'excluded_no_change':exclusions,
            'all_excluded_no_change_unchanged':all(r['unchanged'] for r in exclusions),
            'by_model':{k:dict(v) for k,v in by_model.items()}}
    name='partial-delta' if args.partial else 'delta'
    (args.results/(name+'.json')).write_text(json.dumps(result,indent=2)+'\n')
    with gzip.open(args.results/(name+'-changes.jsonl.gz'),'wt',encoding='utf-8') as stream:
        for row in changed:stream.write(json.dumps(row,ensure_ascii=False,separators=(',',':'))+'\n')
    (args.results/(name+'-groups.json')).write_text(json.dumps(list(groups.values()),ensure_ascii=False,indent=2)+'\n')
    print(json.dumps({k:v for k,v in result.items() if k not in ('by_model','excluded_no_change')},indent=2))

def digest_state(value):
    # Use the same unordered database-array canonicalization as the scorer.
    import sys
    sys.path.insert(0,str(HERE.parent))
    from evaluation.array_identities_intent import unordered
    return digest(unordered(value))

if __name__=='__main__':main()
