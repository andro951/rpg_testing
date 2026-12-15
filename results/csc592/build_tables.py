"""Rebuild the CSC 592 result tables from checked-in saved scores; no model calls."""
import argparse
import csv
import gzip
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parents[1]))
from evaluation.format_compliance import validate

MODELS = {
    '2b': 'Qwen3.5 2B', '4b': 'Qwen3.5 4B', 'vl8b': 'Qwen3-VL 8B',
    '9b-s': 'Qwen3.5 9B Small', '9b-m': 'Qwen3.5 9B Medium',
    'perchance': 'Perchance', 'luna-none': 'GPT Luna None',
    'luna-medium': 'GPT Luna Medium', 'sol': 'GPT Sol Medium',
}
SCHEMA = ('model', 'operation', 'input', 'format', 'review', 'guidance')
POLICIES = ('strict', 'special_case', 'intent', 'review_adjusted_intent')
OBS_KEY = ('guidance', 'model', 'review', 'output_format', 'input_format', 'case')
OPS = ('update', 'append', 'remove', 'move', 'copy', 'no_op')
FENCE = re.compile(r'\A[ \t\r\n]*\x60\x60\x60(?:jsonpatch|json|text)?[ \t]*\r?\n', re.I)
END_FENCE = re.compile(r'(?:\r?\n|\A)[ \t]*\x60\x60\x60[ \t]*(?:\r?\n[ \t\r\n]*)?\Z')


def records(path):
    path = ROOT / path
    opener = gzip.open if path.suffix == '.gz' else open
    with opener(path, 'rt', encoding='utf-8') as f:
        yield from map(json.loads, f)


def csv_rows(path):
    with (ROOT / path).open(encoding='utf-8', newline='') as f:
        yield from csv.DictReader(f)


def no_op_control(case):
    return 'no_op' in case.split('__')


def labels_for(case):
    return next((op for op in OPS if op in case.split('__')), 'other')


def special_text(reply):
    """Remove one outer Markdown fence; also tolerate a missing closing fence."""
    m = FENCE.match(reply)
    return END_FENCE.sub('', reply[m.end():]) if m else reply


def gates(reply, fmt, exact):
    # Measure exact-state answers that survive each syntax gate on the same replies.
    # The gates never get an oracle; exact is the stored independent state verdict.
    if exact is None:
        return None, None
    if not exact or not isinstance(reply, str):
        return False, False
    strict = validate(reply, fmt)['compliant'] is True
    return strict, strict or validate(special_text(reply), fmt)['compliant'] is True


def phase1():
    replies = {r['result_id']: r for r in records('explicit-structured/corpus/replies.jsonl.gz')}
    adjusted = {r['result_id']: r['scored_exact']
                for r in records('explicit-structured/review/noop-wrong/scoring-decisions.jsonl')}
    for a in records('explicit-structured/replay/replay.jsonl.gz'):
        k = a['result_id']
        exact = a['new_exact']
        evidence = replies.get(k, {})
        assert exact is None or k in replies
        if evidence and exact is not None:
            assert evidence['reply_sha256'] == a['reply_sha256']
        strict, special = gates(evidence.get('reply'), a['output_format'], exact)
        inp, *review = a['variant_id'].split('__')
        yield dict(zip(SCHEMA + POLICIES, (a['model_config'], labels_for(a['case_id']),
            inp, a['output_format'], 'on' if review else 'off', 'custom',
            strict, special, exact, adjusted.get(k, exact))))


def obs_key(r):
    return tuple(r[k] for k in OBS_KEY)


def observations(custom):
    base = 'custom-frozen' if custom else 'rfc-json-patch-frozen'
    rows = list(records(f'observation/{base}/trial-scores.jsonl.gz'))
    if custom:
        rows += list(records('observation/custom-follow-up/frozen-gap-disposition.jsonl.gz'))
    assert len({obs_key(r) for r in rows}) == len(rows)
    if custom:
        shard_rows = defaultdict(set)
        for r in records('observation/source-receipts/custom-index.jsonl.gz'):
            shard_rows[r[-1]].add(tuple(r[:-1]))
        keep = {obs_key(r) for r in rows if r['available']}
        assert set().union(*shard_rows.values()) == keep
        by_key = {obs_key(r): r for r in rows}
        gated = {}
        for shard, keys in sorted(shard_rows.items()):
            seen = set()
            for src in records(f'observation/source-receipts/{shard}'):
                k = obs_key(src)
                assert k in keys and k not in seen
                seen.add(k)
                r = by_key[k]
                gated[k] = gates(src['reply'], r['output_format'], r['new_exact'])
            assert seen == keys
    for r in rows:
        exact = r['new_exact']
        assert r['available'] == (type(exact) is bool)
        dims = (r['model'], labels_for(r['case']), r['input_format'], r['output_format'],
                'off' if r['review'] in ('No', 'none') else 'on', r['guidance'])
        values = (*gated.get(obs_key(r), (None, None)), exact, exact) if custom else (exact,)
        yield dict(zip(SCHEMA + (POLICIES if custom else ('intent',)), dims + values))


def archive_baseline():
    seen = set()
    for r in csv_rows('tables/phase1-rfc-evidence.csv'):
        key = tuple(r[k] for k in ('model','review','guidance','case'))
        assert key not in seen
        seen.add(key)
        values = tuple({'true': True, 'false': False, '': None}[r[p+'_exact']]
                       for p in ('strict','special_case','archived'))
        yield dict(zip(SCHEMA + ('strict','special_case','archived'),
            (r['model'], labels_for(r['case']), 'normal_json', 'json_patch', r['review'], r['guidance'], *values)))
    assert len(seen) == 8640


def aggregate(rows, by, policies):
    grouped = {}
    for r in rows:
        k = tuple(r[d] for d in by)
        g = grouped.setdefault(k, Counter())
        g['planned'] += 1
        for policy in policies:
            score = r[policy]
            g[policy + '_scored'] += type(score) is bool
            g[policy + '_exact'] += score is True
    out = []
    for k, g in sorted(grouped.items()):
        d = dict(zip(by, k))
        d.update(planned=g['planned'])
        for p in policies:
            n, a = g[p+'_scored'], g[p+'_exact']
            d.update({p+'_exact': a, p+'_scored': n, p+'_unavailable': g['planned']-n,
                p+'_pct_scored': pct(a,n), p+'_pct_planned': pct(a,g['planned'])})
        out.append(d)
    return out


def pct(a,n):
    return f'{100*a/n:.2f}' if n else ''


def group(rows, by):
    d = defaultdict(list)
    for row in rows:
        d[tuple(row[k] for k in by)].append(row)
    return d


def peak(rows, ties_by, policy, planned):
    results = []
    for _, g in group(rows, ties_by).items():
        complete = [r for r in g if r['planned'] == r[policy+'_scored'] == planned]
        if complete:
            m = max(r[policy+'_exact'] for r in complete)
            results.extend(r for r in complete if r[policy+'_exact'] == m)
    return results


def table(lines, header, rows):
    lines.extend(['| '+' | '.join(header)+' |', '| '+' | '.join(['---']*len(header))+' |'])
    for row in rows:
        lines.append('| '+' | '.join(map(str, row))+' |')
    lines.append('')


def display(r,p='intent'):
    if not r or not r[p+'_scored']:
        return 'n/a'
    return f"{r[p+'_exact']:,}/{r[p+'_scored']:,} ({r[p+'_pct_scored']}%)"


def lookup(rows, model):
    return next((r for r in rows if r.get('model')==model), None)


def semantic():
    labels = defaultdict(Counter)
    scored = defaultdict(Counter)
    for r in records('observation/custom-frozen/manual-failures.jsonl.gz'):
        labels[r['model']][r['label']] += 1
    for r in records('observation/custom-frozen/trial-scores.jsonl.gz'):
        scored[r['model']]['scored'] += 1
        scored[r['model']]['exact'] += r['new_exact'] is True
    fields = sorted(set().union(*(set(x) for x in labels.values())))
    out = []
    for model, c in [*scored.items(), ('all',sum(scored.values(),Counter()))]:
        l = labels[model] if model != 'all' else sum(labels.values(),Counter())
        s, a = c['scored'],c['exact']
        assert a + l.total() == s
        potential = a + l['correct_edit_rejected'] + l['correct_with_supported_extra']
        out.append(dict(model=model, scored=s, exact=a, measured_pct=pct(a,s),
            **{n:l[n] for n in fields}, hypothetical_exact=potential,
            hypothetical_pct=pct(potential,s)))
    return out


def build():
    a = list(phase1())
    b = list(observations(True))
    r = list(observations(False))
    sources = [('phase1-custom', a, POLICIES),('phase2-custom', b, POLICIES[:3]),
               ('phase2-rfc', r, ('intent',))]
    sources.insert(1,('phase1-rfc', list(archive_baseline()), ('strict','special_case','archived')))
    out = {}
    totals = {}
    for name, rows, policies in sources:
        p1 = name.startswith('phase1')
        cohorts = [('direct-edit',[z for z in rows if z['operation']!='no_op']),
                   ('no-op',[z for z in rows if z['operation']=='no_op'])] if p1 else [('all',rows)]
        settings, setups, peaks = [], [], []
        totals[name] = {}
        for cohort, rs in cohorts:
            totals[name][cohort] = aggregate(rs, (), policies)[0]
            dims = ('model','input','format','review','guidance')
            g = aggregate(rs,dims,policies)
            setups.extend(dict(cohort=cohort,**x) for x in g)
            p = 'intent' if 'intent' in policies else 'special_case'
            size = (40 if cohort=='no-op' else 200) if p1 else 312
            indexes = [('model',)] + [('model',d) for d in dims[1:]]
            for ix in indexes:
                peaks.extend(dict(cohort=cohort,peak_by='+'.join(ix),**x)
                             for x in peak(g,ix,p,size))
            for d in ('all',*SCHEMA):
                names = ('model',) if d in ('all','model') else ('model',d)
                settings.extend(dict(cohort=cohort,dimension=d,**{k:x.pop(k,'') for k in SCHEMA},**x)
                                for x in aggregate(rs,names,policies))
            settings.extend(dict(cohort=cohort,dimension='overall',**{k:'' for k in SCHEMA},**x)
                            for x in aggregate(rs,(),policies))
            for d in SCHEMA[1:]:
                settings.extend(dict(cohort=cohort,dimension=d,**{k:x.pop(k,'') for k in SCHEMA},**x)
                                for x in aggregate(rs,(d,),policies))
        out[name+'-setups.csv'] = setups
        out[name+'-settings.csv'] = settings
        out[name+'-peaks.csv'] = peaks
    audit = semantic()
    out['phase2-semantic-audit.csv'] = audit
    py = list(csv_rows('explicit-python/comparison.csv'))
    out['python-comparison.csv'] = py
    direct = [x for x in out['phase1-custom-settings.csv'] if x['cohort']=='direct-edit' and x['dimension']=='all']
    noop = [x for x in out['phase1-custom-settings.csv'] if x['cohort']=='no-op' and x['dimension']=='all']
    obs = [x for x in out['phase2-custom-settings.csv'] if x['dimension']=='all']
    rfc = [x for x in out['phase2-rfc-settings.csv'] if x['dimension']=='all']
    best1 = [x for x in out['phase1-custom-peaks.csv'] if x['cohort']=='direct-edit' and x['peak_by']=='model']
    best2 = [x for x in out['phase2-custom-peaks.csv'] if x['peak_by']=='model']
    base = [x for x in out.get('phase1-rfc-setups.csv',[]) if x['cohort']=='direct-edit' and x['review']=='off' and x['guidance']=='bare']
    p1base = [x for x in out['phase1-custom-setups.csv'] if x['cohort']=='direct-edit' and x['review']=='off' and x['input']=='normal_json']
    isolated=[]
    for m in MODELS:
        # Fixed input and review, same alternative format in both parser columns.
        g=[z for z in p1base if z['model']==m and z['intent_scored']==200]
        defaults = [z for z in g if z['format']=='json_dot']
        if not g or not defaults:
            continue
        x=defaults[0]
        y=max(g, key=lambda z:(z['special_case_exact'],z['intent_exact'],z['format']))
        isolated.append(dict(model=m,case_count=200,reference_custom_format=x['format'],
            best_special_case_format=y['format'],reference_special_case_exact=x['special_case_exact'],
            alternative_special_case_exact=y['special_case_exact'],reference_intent_exact=x['intent_exact'],
            alternative_intent_exact=y['intent_exact']))
    out['phase1-fixed-format-parser.csv'] = isolated
    comparisons=[]
    for m in MODELS:
        br=lookup(base,m); best=lookup(best1,m); second=lookup(best2,m)
        comparisons.append(dict(model=m,model_name=MODELS[m],
          phase1_json_patch_baseline_exact=br['special_case_exact'] if br else '',
          phase1_json_patch_baseline_scored=br['special_case_scored'] if br else '',
          phase1_best_custom_exact=best['intent_exact'] if best else '',
          phase1_best_custom_scored=best['intent_scored'] if best else '',
          phase2_best_custom_exact=second['intent_exact'] if second else '',
          phase2_best_custom_scored=second['intent_scored'] if second else ''))
    out['model-comparison.csv']=comparisons
    lines = ['# CSC 592 result tables','',
      'Rebuilt from saved trial evidence. No model calls or changes to the published Intent verdicts.',
      '', 'All display percentages use scored replies. CSVs also show how much of the planned roster passed. Unavailable replies are never scored failures or silently pooled with answered trials.',
      '', 'For custom formats, Strict requires exact state plus the requested syntax. Special Case additionally permits one outer Markdown fence (untagged, json, text, or jsonpatch, including a missing closing fence). Both are syntax gates over the same saved Intent state verdicts, not independent parser executions or the older slide counts. Review-adjusted Intent applies only the separate published Phase 1 no-op decisions. RFC Patch remains a separate cohort.',
      '', '## Phase 1: direct edits', '']
    table(lines,['Model','Strict','Special Case','Intent','Unavailable','JSON Patch baseline','Best custom setup'],
          [(MODELS[m],display(lookup(direct,m),'strict'),display(lookup(direct,m),'special_case'),
           display(lookup(direct,m)),lookup(direct,m)['intent_unavailable'],display(lookup(base,m),'special_case'),
           display(lookup(best1,m))) for m in MODELS])
    lines+=['The JSON Patch baseline is ordinary JSON input, bare instructions, and self-review off. It applies standard positional JSON Patch after the Special Case fence cleanup. It uses the same initial and expected state as the custom-format benchmark in each case. The original archived verdicts are also available in the CSVs. The best custom score is a selected maximum across fully scored 200-case settings. It is not an isolated parser effect. Every tied setup is in the peak CSV.',
      '', '## Phase 1: no-op controls', '']
    table(lines,['Model','Intent','Review-adjusted Intent','Unavailable'],
          [(MODELS[m],display(lookup(noop,m)),display(lookup(noop,m),'review_adjusted_intent'),
            lookup(noop,m)['intent_unavailable']) for m in MODELS])
    lines+=['## Phase 2: observation-driven updates','']
    table(lines,['Model','Strict','Special Case','Intent','Unavailable','Best complete custom setup','JSON Patch, all setups'],
        [(MODELS[m],display(lookup(obs,m),'strict'),display(lookup(obs,m),'special_case'),
          display(lookup(obs,m)),lookup(obs,m)['intent_unavailable'],display(lookup(best2,m)),
          display(lookup(rfc,m))) for m in MODELS if lookup(obs,m)])
    lines+=['Custom observation totals combine the frozen data and the post-freeze follow-up. No-op observations remain part of Phase 2. The chosen setup matrix is not factorial; setting averages are descriptive, not controlled effects.',
        '', '## Phase 2: potential recovery in the frozen manual audit','']
    table(lines,['Model','Measured','Correct edit rejected','Correct with supported extra','Hypothetical ceiling'],
        [(MODELS.get(x['model'],'All models'),f"{x['exact']:,}/{x['scored']:,} ({x['measured_pct']}%)",
          x['correct_edit_rejected'],x['correct_with_supported_extra'],
          f"{x['hypothetical_exact']:,}/{x['scored']:,} ({x['hypothetical_pct']}%)") for x in audit])
    lines+=['The hypothetical column credits only those two manual categories, assumes no regressions, and is not a measured parser score. The audit denominator is the frozen 42,175 replies, not the combined observation roster.',
        '', '## Python: explicit edits','']
    table(lines,['Model','Helper, direct edits','No helper, direct edits','Helper, no-op','No helper, no-op'],
        [(x['model'], f"{x['helper_direct_edit_exact']}/{x['direct_edit_cases_per_arm']}",
          f"{x['no_helper_direct_edit_exact']}/{x['direct_edit_cases_per_arm']}",
          f"{x['helper_no_op_exact']}/{x['no_op_cases_per_arm']}",
          f"{x['no_helper_no_op_exact']}/{x['no_op_cases_per_arm']}") for x in py])
    lines+=['## Direct-edit and observation results by setting','',
        'These are pooled summaries of the tested setups. For per-model rows, use the setting CSVs below. The RFC rows are a separate test arm.',
        '']
    pooled=[]
    for label, source, cohort in [('Phase 1 custom','phase1-custom','direct-edit'),
            ('Phase 1 RFC','phase1-rfc','direct-edit'),('Phase 2 custom','phase2-custom','all'),
            ('Phase 2 RFC','phase2-rfc','all')]:
        for row in out[source+'-settings.csv']:
            dim=row['dimension']
            if row['cohort']!=cohort or row['model'] or dim not in ('operation','input','format','review','guidance'):
                continue
            pooled.append((label,dim,row[dim],display(row,'strict') if 'strict_scored' in row else 'n/a',
                display(row,'special_case') if 'special_case_scored' in row else 'n/a',
                display(row,'intent') if 'intent_scored' in row else 'n/a'))
    table(lines,['Cohort','Setting','Value','Strict','Special Case','Intent'],pooled)
    lines+=['## Detailed CSVs','',
        'Phase 1 RFC evidence contains normalized trial identities, archived verdicts, the two RFC replay verdicts, and the hashes of the saved receipts. An interrupted trial has no score. The source is the December 8 baseline archives and the later verified saved receipts. The Python comparison uses the saved execution scores, not an output-format gate.','']
    for name,_,_ in sources:
        lines.append(f'- {name}: [By setting]({name}-settings.csv), [every setup]({name}-setups.csv), [all tied best complete setups]({name}-peaks.csv).')
    lines+=['- [Cross-phase model comparison](model-comparison.csv), [fixed-input custom format/parser comparison](phase1-fixed-format-parser.csv), [semantic audit](phase2-semantic-audit.csv), and [Python comparison](python-comparison.csv).',
      '- Rebuild from the repository root with: python results/csc592/build_tables.py. Use --check to verify that every generated file is current.','']
    return out,'\n'.join(lines),totals


def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('--check',action='store_true')
    args=ap.parse_args()
    out, md, totals=build()
    import io
    rendered={'README.md':md,'totals.json':json.dumps(totals,indent=2,sort_keys=True)+'\n'}
    for name,rows in out.items():
        assert rows,name
        csvout=io.StringIO(newline='')
        w=csv.DictWriter(csvout,fieldnames=list(rows[0]),lineterminator='\n')
        w.writeheader()
        w.writerows(rows)
        rendered[name]=csvout.getvalue()
    dest=ROOT/'tables'
    if not args.check:
        dest.mkdir(exist_ok=True)
    for name,data in rendered.items():
        p=dest/name
        if args.check:
            assert p.read_text(encoding='utf-8')==data, name
        else:
            p.write_bytes(data.encode('utf-8'))
    assert totals['phase1-custom']['direct-edit']['intent_exact']==51455
    assert totals['phase1-custom']['no-op']['review_adjusted_intent_exact']==9051
    assert totals['phase2-custom']['all']['intent_exact']==34236
    assert totals['phase2-custom']['all']['intent_scored']==43914
    assert totals['phase2-rfc']['all']['intent_scored']==9677
    print(f'{len(rendered)} tables and index files '+('verified' if args.check else 'rebuilt'))


if __name__=='__main__':
    main()
