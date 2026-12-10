#!/usr/bin/env python3
"""Prepare the saved retained cohort without model calls or expected-answer input.

Full receipts are authoritative. Published hosted call journals can be joined to
the frozen test specs only by an exact match of their initial system/user prompt.
Unmatched or conflicting evidence is recorded, never guessed. Missing receipts
remain explicit missing slots, not replayed failures or fabricated result IDs.
"""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import importlib.util
import json
from pathlib import Path
import sys
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
FORMATS = {'json_dot', 'json_slash', 'literal_line', 'path_list', 'typed_lines'}
MODELS = ('2b', '4b', '9b-s', '9b-m', 'vl8b', 'perchance', 'sol', 'luna-medium', 'luna-none')
REVIEW_QUESTIONS = {
    'Does this answer look correct? Yes or no.',
    'Does this answer look correct? Start with Yes or No on its own line. '
    'Then provide a natural-language justification of your decision. '
    'If Yes, explain why the answer is correct. If No, explain both what is right '
    'and what is wrong with the answer; if nothing is right, say so. '
    'Review the answer against the original request, including its output format.'}


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True,
                                    separators=(',', ':')).encode()).hexdigest()


def read_jsonl(path):
    opener = gzip.open if str(path).endswith('.gz') else open
    with opener(path, 'rt', encoding='utf-8') as stream:
        yield from (json.loads(line) for line in stream if line.strip())


def write_gzip(path, data, *, jsonl=False):
    with path.open('wb') as raw:
        with gzip.GzipFile(filename='', mode='wb', fileobj=raw, mtime=0) as stream:
            if jsonl:
                for row in data:
                    stream.write((json.dumps(row, ensure_ascii=False, separators=(',', ':'))+'\n').encode())
            else:
                stream.write((json.dumps(data, ensure_ascii=False, separators=(',', ':'))+'\n').encode())


def annotations():
    spec = importlib.util.spec_from_file_location('saved_failure_judgments', ROOT/'docs/failure-review/query.py')
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    frozen = {r['result_id']: r for r in mod.read_annotations()}
    current = {r['result_id']: r for r in mod.current_annotations()}
    return frozen, current


def classify_model(record, source, known):
    key = record.get('case_id', record.get('result_id'))
    if key in known:
        return known[key]['model_config']
    identity = record.get('provenance', {}).get('identity', {})
    model = record.get('model_id', '')
    if not model and record.get('calls'):
        call = record['calls'][0]
        response = call.get('response') or call.get('received_before_settlement') or {}
        model = response.get('request', {}).get('model') or response.get('raw_response', {}).get('model', '')
    if 'sol' in model:
        return 'sol'
    if 'luna' in model:
        if 'luna-none' in source or identity.get('effort') == 'none':
            return 'luna-none'
        if identity.get('effort') == 'medium':
            return 'luna-medium'
        return None
    low = model.lower()
    if 'perchance' in low:
        return 'perchance'
    if 'vl' in low and '8b' in low:
        return 'vl8b'
    if '2b' in low:
        return '2b'
    if '4b' in low:
        return '4b'
    if '9b' in low:
        return '9b-s' if 'q4_k_s' in low else '9b-m' if 'q4_k_m' in low else None
    return None


def selected_answer(record):
    """Select the saved final answer; review prose is never a replacement answer."""
    if isinstance(record.get('outputs', {}).get('patch'), str):
        answers = [c for c in record.get('calls', [])
                   if c.get('call_kind') in (None, 'initial_answer', 'replacement_answer')
                   and c.get('step', 'patch') == 'patch']
        last = answers[-1] if answers else {}
        complete = (not last.get('incomplete') and not last.get('timed_out') and
                    last.get('finish_reason', 'stop') in ('stop', 'provider_completed'))
        return record['outputs']['patch'], complete, 'outputs.patch'
    selected = None
    completed = False
    selected_index = None
    for i, call in enumerate(record.get('calls', [])):
        messages = call.get('messages', [])
        final_prompt = messages[-1].get('content') if messages else None
        if call.get('call_kind') == 'self_review' or final_prompt in REVIEW_QUESTIONS:
            continue
        response = call.get('response') or {}
        if not response and 'text' in call:
            response = call
        if not response:
            # A provider-completed answer can precede a local settlement error.
            # Read only its explicit final message blocks, never reasoning data.
            received = call.get('received_before_settlement', {}).get('raw_response', {})
            if received.get('status') == 'completed':
                final = [item for item in received.get('output', [])
                         if item.get('type') == 'message' and item.get('role') == 'assistant'
                         and item.get('status') == 'completed']
                chunks = [part['text'] for item in final for part in item.get('content', [])
                          if part.get('type') == 'output_text' and isinstance(part.get('text'),str)]
                if chunks:
                    response = {'text':'\n'.join(chunks), 'finish_reason':'provider_completed'}
        text = response.get('text')
        if isinstance(text, str):
            selected = text
            completed = (not response.get('incomplete') and not response.get('timed_out') and
                         response.get('finish_reason') in ('stop', 'provider_completed'))
            selected_index = i
    return selected, completed, 'last_answer_call:'+str(selected_index)


def prepare(args):
    frozen, current = annotations()
    cases = {}
    prompt_index = defaultdict(list)
    test_variants = {}
    for path in sorted((ROOT/'test_specs').glob('*.json')):
        test = json.loads(path.read_text())
        case_id = test.get('id', '')
        fmt = case_id.rsplit('__', 1)[-1]
        if fmt not in FORMATS or not case_id.startswith('s'):
            continue
        cases[case_id] = {**test['source'], 'expected_state': test['expected_state']}
        test_variants[case_id] = [v['id'] for v in test['variants']]
        for variant in test['variants']:
            steps = variant.get('steps', [])
            if not steps:
                continue
            prompt = [{'role':'system', 'content':test['instructions']},
                      {'role':'user', 'content':steps[0]['prompt']}]
            prompt_index[digest(prompt)].append((case_id, variant['id']))
    starter_cases = json.load(gzip.open(HERE/'starter/cases.json.gz', 'rt'))
    for case_id, case in starter_cases.items():
        if case_id in cases and digest(cases[case_id]) != digest(case):
            # Some source objects contain metadata beyond the three replay fields.
            a = {k:cases[case_id].get(k) for k in ('initial_state','array_identities','expected_state')}
            b = {k:case.get(k) for k in a}
            if digest(a) != digest(b):
                raise ValueError('Starter and test specs disagree: '+case_id)
        cases[case_id] = case
    records = {}
    conflicts = []
    skipped = Counter()
    raw_counts = Counter()
    source_hashes = {}
    evidence_ids = set()

    def add(row, priority):
        key = row['result_id']
        row['baseline_exact'] = key not in current
        row['baseline_provenance'] = 'exhaustive_current_manual_failure_roster'
        row['reply_sha256'] = hashlib.sha256(row['reply'].encode('utf-8')).hexdigest() if isinstance(row.get('reply'), str) else None
        # A transport/error overlay must not replace an already captured completed
        # canonical answer. The frozen review documents this for result 1042c8….
        priority += 10 if isinstance(row.get('reply'),str) and row.get('reply_completed') else 0
        row['_priority'] = priority
        prior = records.get(key)
        if prior:
            if prior.get('case_id') != row.get('case_id') or prior.get('model_config') != row.get('model_config') or prior.get('variant_id') != row.get('variant_id'):
                conflicts.append({'result_id':key,'problem':'identity_conflict','sources':[prior.get('evidence_source'),row.get('evidence_source')]})
                return
            if prior.get('reply') != row.get('reply') and priority == prior['_priority']:
                conflicts.append({'result_id':key,'problem':'same_priority_reply_conflict','sources':[prior.get('evidence_source'),row.get('evidence_source')]})
                return
            if priority <= prior['_priority']:
                return
        records[key] = row

    for row in read_jsonl(HERE/'starter/replies.jsonl.gz'):
        add({**row, 'reply_completed':True, 'evidence_source':'intent-parser-rebuild/starter/replies.jsonl.gz',
             'selection_rule':'provided_selected_reply', 'source_status':'completed'}, 3)

    def ingest(record, source):
        raw_counts['records'] += 1
        key = record.get('case_id', record.get('result_id'))
        if not isinstance(key, str) or len(key) != 64:
            skipped['no_trial_id'] += 1
            return
        evidence_ids.add(key)
        model = classify_model(record, source, frozen)
        if model not in MODELS:
            skipped['unresolved_model'] += 1
            return
        case_id = record.get('test_id')
        variant_id = record.get('variant_id')
        if case_id:
            if case_id not in cases:
                skipped['outside_retained_formats_or_cases'] += 1
                return
            definition = record.get('test_definition', {})
            captured = {**definition.get('source', {}), 'expected_state':definition.get('expected_state')}
            if captured.get('initial_state') is not None and captured.get('expected_state') is not None:
                keys = ('initial_state','array_identities','expected_state')
                if digest({k:cases[case_id].get(k) for k in keys}) != digest({k:captured.get(k) for k in keys}):
                    conflicts.append({'result_id':key,'problem':'captured_case_differs_from_specs','source':source})
                    return
        else:
            calls = record.get('calls') or []
            if not calls:
                skipped['journal_without_calls'] += 1
                return
            prompt = calls[0].get('messages', [])[:2]
            candidates = prompt_index.get(digest(prompt), [])
            if not candidates:
                skipped['journal_prompt_not_exact_spec_match'] += 1
                return
            self_check = any(c.get('messages', [{}])[-1].get('content') in REVIEW_QUESTIONS for c in calls if c.get('messages'))
            candidates = [(cid,vid) for cid,vid in candidates if vid.endswith('__self_check') == self_check]
            if key in frozen:
                candidates = [(cid,vid) for cid,vid in candidates if cid == frozen[key]['case_id'] and vid == frozen[key]['variant_id']]
            if len(candidates) != 1:
                skipped['journal_prompt_identity_ambiguous'] += 1
                return
            case_id, variant_id = candidates[0]
        if variant_id not in test_variants.get(case_id, []):
            skipped['outside_variants'] += 1
            return
        reply, completed, selection = selected_answer(record)
        add({'result_id':key, 'case_id':case_id, 'variant_id':variant_id,
             'model_config':model, 'output_format':case_id.rsplit('__',1)[-1],
             'reply':reply, 'reply_completed':completed, 'source_status':record.get('status'),
             'evidence_source':source, 'selection_rule':selection,
             'metadata_join':'captured_definition' if record.get('test_id') else 'exact_initial_prompt_match'},
            2 if record.get('test_id') else 1)

    if not args.starter_only and not args.replay_evidence:
        for archive in sorted((ROOT/'results/csc592-completed-20261209').glob('earlier-model-run-receipts-*.zip')):
            source_hashes[str(archive.relative_to(ROOT))] = hashlib.sha256(archive.read_bytes()).hexdigest()
            with zipfile.ZipFile(archive) as z:
                for name in z.namelist():
                    if name.endswith('.json') and ('openai-study/' in name):
                        ingest(json.loads(z.read(name)), str(archive.relative_to(ROOT))+'!'+name)
            print('read', archive.name, 'retained', len(records), file=sys.stderr)
        for directory in args.source:
            base = Path(directory)
            for path in sorted(base.rglob('*.json')):
                try:
                    record = json.loads(path.read_text())
                except (ValueError, OSError):
                    skipped['unreadable_source'] += 1
                    continue
                if isinstance(record, dict) and ('test_definition' in record or 'calls' in record):
                    ingest(record, str(path))

    for directory in args.review_evidence:
        base = Path(directory)
        imported_cases = json.loads((base/'cases.json').read_text())
        for case_id, case in imported_cases.items():
            keys = ('initial_state','array_identities','expected_state')
            if case_id in cases and digest({k:cases[case_id].get(k) for k in keys}) != digest({k:case.get(k) for k in keys}):
                raise ValueError('Uploaded review evidence and specs disagree: '+case_id)
            cases[case_id] = case
        for path in (base/'cases.json',base/'indexed-replies.jsonl',base/'manifest.json',base/'current-manual-judgments.jsonl'):
            source_hashes['uploaded-review-evidence/'+path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
        for row in read_jsonl(base/'indexed-replies.jsonl'):
            if row['output_format'] not in FORMATS:
                skipped['uploaded_outside_formats'] += 1
                continue
            completed = row.get('reply_status') == 'completed'
            add({**row,'reply':row.get('reply') if completed else None,
                 'reply_completed':completed,'source_status':row.get('original_status'),
                 'evidence_source':'csc592-pro-handoff.zip!rpg_testing/intent-parser-rebuild/review-evidence/indexed-replies.jsonl',
                 'selection_rule':'uploaded_canonical_selected_reply' if completed else 'uploaded_reply_unavailable'}, 4)

    for directory in args.replay_evidence:
        base = Path(directory)
        manifest = json.loads((base/'manifest.json').read_text())
        if manifest.get('cohort_size') != 64800:
            raise ValueError('Unexpected full replay packet cohort size')
        imported_cases = json.load(gzip.open(base/'cases.json.gz','rt'))
        for case_id, case in imported_cases.items():
            keys = ('initial_state','array_identities','expected_state')
            if case_id not in cases or digest({k:cases[case_id].get(k) for k in keys}) != digest({k:case.get(k) for k in keys}):
                raise ValueError('Full replay packet and frozen specs disagree: '+case_id)
            cases[case_id] = case
        imported_labels = {r['result_id']:r for r in read_jsonl(base/'current-manual-judgments.jsonl')}
        if set(imported_labels) != set(current) or any(imported_labels[key]['primary_label'] != current[key]['primary_label'] for key in current):
            raise ValueError('Full replay packet baseline judgments disagree with frozen review')
        packet_rows = []
        for model in manifest['model_shards']:
            path = base/(model+'.jsonl.gz')
            source_hashes['uploaded-full-replay/'+path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
            for row in read_jsonl(path):
                if row['model_config'] != model or row['case_id'] not in cases or row['variant_id'] not in test_variants[row['case_id']]:
                    raise ValueError('Invalid full replay packet identity: '+row['result_id'])
                if row['baseline_exact'] != (row['result_id'] not in current):
                    raise ValueError('Full replay packet baseline score mismatch: '+row['result_id'])
                completed = row.get('reply_status') == 'completed'
                if completed and not isinstance(row.get('reply'),str):
                    raise ValueError('Completed packet reply has no saved text: '+row['result_id'])
                packet_rows.append(row)
                add({**row,'reply':row.get('reply') if completed else None,
                     'reply_completed':completed,'source_status':row.get('original_status'),
                     'evidence_source':'csc592-pro-replay.zip!'+path.name,
                     'selection_rule':'uploaded_full_canonical_reply' if completed else 'uploaded_full_reply_unavailable'}, 6)
        if len(packet_rows) != 64800 or len({r['result_id'] for r in packet_rows}) != 64800:
            raise ValueError('Full replay packet must contain 64,800 unique result IDs')
        for name in ('cases.json.gz','manifest.json','current-manual-judgments.jsonl','taxonomy.json','README.txt'):
            path = base/name
            source_hashes['uploaded-full-replay/'+name] = hashlib.sha256(path.read_bytes()).hexdigest()

    # Reviewed followups occupy the original slots only when their saved text exists.
    for name in ('luna-none-refusal-confirmation.json','9b-m-follow-up.json','4b-follow-up.json'):
        path = ROOT/'docs/failure-review/follow-ups'/name
        note = json.loads(path.read_text())
        key = note.get('original_result_id')
        if key in frozen and isinstance(note.get('selected_reply'),str):
            add({**{k:frozen[key][k] for k in ('result_id','case_id','variant_id','model_config','output_format')},
                 'reply':note['selected_reply'], 'reply_completed':True,
                 'source_status':'completed', 'evidence_source':str(path.relative_to(ROOT)),
                 'selection_rule':'reviewed_replacement',
                 'diagnostic_replacement':note.get('same_limits') is False}, 7)

    known = {key:{k:row[k] for k in ('result_id','case_id','variant_id','model_config','output_format')} for key,row in frozen.items()}
    known.update({key:{k:row[k] for k in ('result_id','case_id','variant_id','model_config','output_format')} for key,row in records.items()})
    if conflicts:
        raise ValueError('Conflicting saved evidence; refusing to select by score: '+json.dumps(conflicts))
    known_slots = {(r['model_config'],r['case_id'],r['variant_id']): r for r in known.values()}
    present_slots = {(r['model_config'],r['case_id'],r['variant_id']): r for r in records.values()}
    if len(present_slots) != len(records):
        raise ValueError('Multiple result IDs claim one retained cohort slot; reconcile receipts before replay')
    missing = []
    for model in MODELS:
        for case_id in sorted(test_variants):
            for variant_id in test_variants[case_id]:
                slot = (model,case_id,variant_id)
                if slot in present_slots:
                    continue
                prior = known_slots.get(slot)
                missing.append({'result_id':prior['result_id'] if prior else None,
                                'model_config':model, 'case_id':case_id, 'variant_id':variant_id,
                                'output_format':case_id.rsplit('__',1)[-1],
                                'status':'inaccessible',
                                'reason':'Saved receipt not present in accessible corpus; benchmark-machine checkouts unavailable.'})
    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    rows = sorted(records.values(), key=lambda r:(r['model_config'],r['case_id'],r['variant_id'],r['result_id']))
    for row in rows:
        row.pop('_priority',None)
    write_gzip(out/'cases.json.gz', cases)
    write_gzip(out/'replies.jsonl.gz', rows, jsonl=True)
    write_gzip(out/'inaccessible.jsonl.gz', missing, jsonl=True)
    write_gzip(out/'known-roster.jsonl.gz', sorted(known.values(),key=lambda r:r['result_id']), jsonl=True)
    available_replies = sum(isinstance(r.get('reply'),str) and r.get('reply_completed') is True for r in rows)
    missing_current_failure_ids = sorted(set(current) - set(records))
    summary = {'target_trials':64800, 'available_replies':available_replies,
               'available_records':len(rows), 'known_result_ids':len(known), 'inaccessible_slots':len(missing),
               'unavailable_known_replies':sum(not isinstance(r.get('reply'),str) for r in rows),
               'unreplayed_total':len(missing)+sum(not isinstance(r.get('reply'),str) for r in rows),
               'inaccessible_known_result_ids':sum(r['result_id'] is not None for r in missing),
               'inaccessible_unknown_result_ids':sum(r['result_id'] is None for r in missing),
               'slot_total':len(present_slots)+len(missing), 'available_by_model':dict(Counter(r['model_config'] for r in rows)),
               'current_baseline_failures':len(current),
               'current_baseline_failure_ids_accounted':len(set(current) & set(records)),
               'missing_current_baseline_failure_ids':missing_current_failure_ids,
               'archived_records_read':dict(raw_counts),
               'excluded_or_unresolved':dict(skipped), 'conflicts':conflicts,
               'archive_sha256':source_hashes,
               'full_roster_available':len(rows)==64800 and not missing and not conflicts,
               'all_completed_replies_available':bool(args.replay_evidence) and not missing and not conflicts,
               'full_replay_possible':available_replies==64800 and not missing and not conflicts,
               'input_rule':'Only reply, initial_state, array_identities and completion status reach parser; expected_state is scorer-only.',
               'missing_scope':('All 64,800 trial IDs are present; 782 original unavailable replies retain their saved status and prior judgment.' if args.replay_evidence and not missing else
                                'Local/Perchance old-pass receipts remain absent. Known unavailable replies and unknown result IDs are not counted as parser outcomes.')}
    if args.handoff_archive:
        summary['uploaded_handoff_sha256'] = hashlib.sha256(Path(args.handoff_archive).read_bytes()).hexdigest()
    (out/'coverage.json').write_text(json.dumps(summary,indent=2)+'\n')
    print(json.dumps(summary,indent=2))
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',default=str(HERE/'corpus'))
    parser.add_argument('--source',action='append',default=[],help='Additional complete receipt directory, repeatable')
    parser.add_argument('--review-evidence',action='append',default=[],help='Canonical indexed review packet directory, repeatable')
    parser.add_argument('--replay-evidence',action='append',default=[],help='Complete canonical model-sharded replay packet directory, repeatable; supersedes partial archives')
    parser.add_argument('--handoff-archive',help='Original uploaded packet ZIP; record its immutable SHA-256')
    parser.add_argument('--starter-only',action='store_true')
    return prepare(parser.parse_args())


if __name__ == '__main__':
    raise SystemExit(main())
