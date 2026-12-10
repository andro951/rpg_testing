"""Validator-only collection identity metadata; no types, values or prompt input.

Paths use exact property strings and None for an array-element template.
A null id_field selects primitive elements by their own values.
All current formats share the intent grammar. Retired evaluator pins cannot be replayed as this version.
"""
from __future__ import annotations

import copy
import hashlib
import platform
import re
import unicodedata
from pathlib import Path

from intent_parser.patch import IntentError, assert_json
from intent_parser.parse import _json
from workbench import dot_paths, value_paths
from workbench.domain import canonical, digest
from workbench.scoring import apply as apply_rfc, at, changes, equal, parse
from .dot_separators_v2 import _resolution_parts

from .schema_free_intent import ParserGap


VERSION = 'array-identities-intent-v3'
OUTPUT_FORMATS = ('json_dot', 'json_slash', 'path_list', 'literal_line',
                  'end_marked_line', 'two_line_text', 'typed_lines', 'free_format')
SOURCES = ('evaluation/array_identities_intent.py', 'evaluation/array_identity_map.py', 'evaluation/schema_free_intent.py', 'evaluation/output_formats.py',
           'evaluation/format_compliance.py', 'evaluation/hosts.py', 'evaluation/retired_contracts.py', 'evaluation/live_intent.py', 'evaluation/dot_separators_v2.py',
           'intent_parser/parse.py', 'intent_parser/patch.py', 'intent_parser/json_contract.py',
           'intent_parser/grammar-spec.json', 'workbench/domain.py', 'workbench/workflows.py',
           'workbench/scoring.py', 'workbench/dot_paths.py', 'workbench/value_paths.py')
encode_part = dot_paths.encode_part
scalar_text = dot_paths.scalar_text


def identity_info():
    root = Path(__file__).resolve().parents[1]
    data = {'version': VERSION,
            'source_hashes': {name: hashlib.sha256((root / name).read_bytes().replace(b'\r\n', b'\n')).hexdigest()
                              for name in SOURCES}}
    # Exact reviewed runner-only additions preserve the grading contract. Keep
    # raw sources/fingerprint visible; unknown future changes remain stale.
    from workbench.domain import read_json
    raw = digest(data)
    review = read_json(root / 'workbench/operational-source-compatibility.json')
    fingerprint = review.get('equivalent_array_identity_evaluators', {}).get(raw, raw)
    # Runtime version is saved provenance, not a cross-host source-compatibility gate.
    return {**data, 'python_version': platform.python_version(),
            'implementation_fingerprint': raw, 'fingerprint': fingerprint}


def configuration():
    info = identity_info()
    return {'version': VERSION, 'fingerprint': info['fingerprint']}


from .array_identity_map import IdentityMap


def _context(array_identities):
    return array_identities if isinstance(array_identities, IdentityMap) else IdentityMap(array_identities)


def id_field(array, array_identities, path=()):
    return _context(array_identities).field(array, tuple(path))


def identity(element, array, array_identities, path=()):
    key = id_field(array, array_identities, path)
    return element[key] if key is not None else element


def validate_data(state, array_identities):
    _context(array_identities).validate(state)


def _components(state, parts, array_identities, *, typed=False, slash=False, typed_parts=None):
    concrete = []
    template = ()
    for offset, part in enumerate(parts):
        part_is_typed = typed or slash or (typed_parts is not None and typed_parts[offset])
        if isinstance(state, dict):
            key = value_paths.property_name(part) if slash else scalar_text(part)
            if key not in state:
                raise IntentError('Missing existing field: ' + key)
        elif isinstance(state, list):
            wanted = _slash_identity(part) if slash else part
            key_field = id_field(state, array_identities, template)
            matches = [index for index, element in enumerate(state)
                       if (equal(element[key_field] if key_field is not None else element, wanted) if part_is_typed else
                           scalar_text(element[key_field] if key_field is not None else element) == scalar_text(wanted))]
            if not matches:
                index = array_identities.fallback_index(wanted, len(state), typed=part_is_typed)
                if index is not None:
                    matches.append(index)
            if len(matches) != 1:
                raise IntentError('Array ID must match exactly one element; no positional selectors')
            key = matches[0]
        else:
            raise IntentError('Path continues through a scalar')
        template += (None if isinstance(state, list) else key,)
        concrete.append(str(key))
        state = state[key]
    return state, concrete


def resolve(state, path, array_identities):
    """Resolve dot separators only if there is exactly one state interpretation."""
    array_identities = _context(array_identities)
    parts = _resolution_parts(path)
    found = {}
    def walk(value, offset, concrete, template, allow_index):
        if offset == len(parts):
            found[tuple(concrete)] = (value, concrete)
            return
        in_array = isinstance(value, list)
        if isinstance(value, dict):
            choices = [(key, key, child) for key, child in value.items()]
        elif in_array:
            field = id_field(value, array_identities, template)
            choices = [(scalar_text(child[field] if field is not None else child), str(i), child)
                       for i, child in enumerate(value)]
        else:
            return
        text = ''
        longest = max((len(key) for key, _, _ in choices), default=0)
        for end in range(offset, len(parts)):
            part, explicit = parts[end]
            if end > offset and explicit:
                break
            text = part if end == offset else text + '.' + part
            if len(text) > longest:
                break
            if text or end > offset or explicit:
                for name, key, child in choices:
                    if name == text:
                        walk(child, end + 1, concrete + [key], template + (None if in_array else key,), allow_index)
                    if len(found) > 1:
                        return
            if explicit:
                break
        if allow_index and in_array and all(name != parts[offset][0] for name, _, _ in choices):
            index = array_identities.fallback_index(parts[offset][0], len(value))
            if index is not None:
                walk(value[index], offset + 1, concrete + [str(index)], template + (None,), True)
    walk(state, 0, [], (), False)
    if not found and array_identities.relax_edit_rules:
        walk(state, 0, [], (), True)
    if len(found) > 1:
        raise IntentError('Ambiguous dot path; use percent escapes or explicit components')
    if not found:
        raise IntentError('Path must resolve to an existing field or unique ID; no positional selectors')
    return next(iter(found.values()))


def from_pointer(state, parts, array_identities):
    """Encode concrete parts (internal only) as canonical ID-based dot paths."""
    if isinstance(parts, str):
        from workbench.scoring import pointer
        parts = pointer(parts)
    encoded = []
    template = ()
    for part in parts:
        if isinstance(state, list):
            element = state[int(part)]
            encoded.append(encode_part(scalar_text(identity(element, state, array_identities, template))))
            template += (None,)
            state = element
        else:
            encoded.append(encode_part(part))
            template += (part,)
            state = state[part]
    return '.'.join(encoded)


def _slash_identity(part):
    # Quoted strings and JSON scalar spellings retain their types. A bare
    # non-JSON spelling is a literal string, never an inferred array position.
    if part.startswith('"') or part in ('true', 'false', 'null') or re.fullmatch(r'-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?', part):
        value = _json(part)
        if isinstance(value, (dict, list)):
            raise IntentError('Array ID must be a scalar')
        return value
    if not part or '"' in part:
        raise IntentError('Incomplete array ID')
    return value_paths.property_name(part)


def _reference(state, reference, array_identities):
    kind = reference.get('kind') if isinstance(reference, dict) else None
    if kind == 'dot':
        result = resolve(state, reference['text'], array_identities)
    elif kind == 'components':
        result = _components(state, reference['parts'], array_identities, typed_parts=reference.get('typed_parts'))
    elif kind == 'typed_components':
        result = _components(state, reference['parts'], array_identities, typed=True)
    elif kind == 'slash':
        result = _components(state, value_paths.tokens(reference['text']), array_identities, slash=True)
    else:
        raise IntentError('Missing lexical path provenance')
    if reference.get('reject_unsafe_fields'):
        node = state
        for part in result[1]:
            if isinstance(node, dict):
                if part in ('__proto__', 'prototype', 'constructor'):
                    raise IntentError('Unsafe typed-line object field')
                node = node[part]
            else:
                node = node[int(part)]
    return result


def _operation(state, raw, array_identities):
    op = raw.get('op')
    if op in ('move', 'copy'):
        if set(raw) != {'op', 'from', 'to'}:
            raise IntentError('Move and Copy require only source and destination paths')
        source, source_parts = _reference(state, raw['from'], array_identities)
        destination, destination_parts = _reference(state, raw['to'], array_identities)
        parent = at(state, source_parts[:-1]) if source_parts else None
        if not isinstance(parent, list):
            raise IntentError('Move and Copy select one existing source array element')
        if not isinstance(destination, list):
            raise IntentError('Move and Copy destination selects an existing array itself')
        if parent is destination:
            raise IntentError('Same-collection transfer unsupported')
        if destination_parts[:len(source_parts)] == source_parts:
            raise IntentError('Transfer into source or descendant unsupported')
        normalized = {'op': op, 'from': from_pointer(state, source_parts, array_identities),
                      'path': from_pointer(state, destination_parts, array_identities)}
        # These are custom collection transfers, not RFC move/copy. Append the
        # complete independent value first, so removal cannot shift a nested
        # destination's concrete index before it has been used.
        concrete = [{'op': 'add', 'path': value_paths.pointer(destination_parts) + '/-',
                     'value': copy.deepcopy(source)}]
        if op == 'move':
            concrete.append({'op': 'remove', 'path': value_paths.pointer(source_parts)})
        after = apply_rfc(state, concrete, 'json_patch')
        _context(array_identities).validate(after, check_paths=False)
        return normalized, after
    if op not in ('update', 'append', 'remove'):
        raise IntentError('Only Update, Add, Remove, Move and Copy are supported')
    fields = {'op', 'path'} if op == 'remove' else {'op', 'path', 'value'}
    if set(raw) != fields:
        raise IntentError('Missing or extra operation fields')
    target, parts = _reference(state, raw['path'], array_identities)
    parent = at(state, parts[:-1]) if parts else None
    if op == 'append':
        if not isinstance(target, list):
            raise IntentError('Add selects an existing array itself')
        pointer = value_paths.pointer(parts) + '/-'
    elif op == 'remove':
        if not isinstance(parent, list):
            raise IntentError('Remove selects one existing array element')
        pointer = value_paths.pointer(parts)
    else:
        if not array_identities.relax_edit_rules and (not isinstance(parent, dict) or isinstance(target, list)):
            raise IntentError('Update selects an existing object field, not a collection or whole array element')
        pointer = value_paths.pointer(parts)
    normalized = {'op': {'update': 'replace', 'append': 'add', 'remove': 'remove'}[op],
                  'path': from_pointer(state, parts, array_identities)}
    if op != 'remove':
        normalized['value'] = copy.deepcopy(raw['value'])
    concrete = {**normalized, 'path': pointer}
    after = apply_rfc(state, [concrete], 'json_patch')
    _context(array_identities).validate(after, check_paths=False)
    return normalized, after


def _choose(state, raw, array_identities):
    # These are state-dependent operation meanings, not alternate text readers.
    # Grammar recognizes the syntax; values never come from an expected answer.
    if 'semantic' in raw:
        semantic = raw['semantic']
        operation = {key: value for key, value in raw.items() if key != 'semantic'}
        if semantic == 'literal_add':
            if operation.get('op') != 'append':
                raise IntentError('Literal add requires its canonical append operation')
            if 'unlabeledPathValue' in operation:
                if set(operation) != {'op', 'unlabeledPathValue'}:
                    raise IntentError('Invalid literal add fields')
                candidates = []
                for candidate in operation['unlabeledPathValue']:
                    try:
                        result = _choose(state, {'op': 'append', 'semantic': semantic, **candidate}, array_identities)
                        if not any(equal(result[0], prior[0]) for prior in candidates):
                            candidates.append(result)
                    except (ValueError, KeyError, TypeError):
                        continue
                if len(candidates) != 1:
                    raise IntentError('Literal add path/value requires exactly one current-data interpretation')
                return candidates[0]
            if set(operation) != {'op', 'path', 'value'}:
                raise IntentError('Invalid literal add fields')
            target, concrete = _reference(state, operation['path'], array_identities)
            if array_identities.relax_edit_rules and not isinstance(target, list) and (
                    not concrete or not isinstance(at(state, concrete[:-1]), dict)):
                raise IntentError('Add selects an existing array or object field')
            return _operation(state, {**operation, 'op': 'append' if isinstance(target, list) else 'update'}, array_identities)
        if semantic not in ('numeric_delta', 'typed_remove'):
            raise IntentError('Unknown operation semantics')
        expected = {'op', 'path', 'value'} if semantic == 'numeric_delta' else {'op', 'path'}
        if set(operation) != expected:
            raise IntentError('Invalid semantic operation fields')
        old, concrete = _reference(state, operation['path'], array_identities)
        parent = at(state, concrete[:-1]) if concrete else None
        if semantic == 'numeric_delta':
            if operation['op'] != 'update' or not isinstance(parent, dict) or type(old) not in (int, float) or type(operation['value']) not in (int, float):
                raise IntentError('Numeric change requires an existing numeric object field and numeric delta')
            value = old + operation['value']
            assert_json(value)
            operation = {**operation, 'value': value}
        else:
            if operation['op'] != 'remove':
                raise IntentError('Typed removal requires Remove')
            if isinstance(parent, dict) and not isinstance(old, (dict, list)):
                operation = {'op': 'update', 'path': operation['path'], 'value': None}
        return _operation(state, operation, array_identities)
    if 'unlabeledPaths' in raw:
        if set(raw) != {'op', 'unlabeledPaths'} or raw.get('op') not in ('move', 'copy'):
            raise IntentError('Unlabeled source/destination requires Move or Copy')
        paths = raw['unlabeledPaths']
        if not isinstance(paths, list) or len(paths) != 2:
            raise IntentError('Two unlabeled paths required')
        candidates = []
        for source, destination in (paths, paths[::-1]):
            try:
                candidates.append(_operation(state, {'op': raw['op'], 'from': source,
                                                      'to': destination}, array_identities))
            except (ValueError, KeyError, TypeError):
                continue
        if len(candidates) != 1:
            raise IntentError('Unlabeled source/destination requires exactly one current-data interpretation')
        return candidates[0]
    if 'unlabeledPathValue' not in raw:
        return _operation(state, raw, array_identities)
    candidates = []
    for candidate in raw['unlabeledPathValue']:
        try:
            result = _operation(state, {'op': raw['op'], **candidate}, array_identities)
            if not any(equal(result[0], prior[0]) for prior in candidates):
                candidates.append(result)
        except (ValueError, KeyError, TypeError):
            continue
    if len(candidates) != 1:
        raise IntentError('Unlabeled path/value requires exactly one current-data interpretation')
    return candidates[0]


def apply_patch(initial_state, patch, array_identities):
    """Apply canonical dot operations, e.g. a separately stored reference patch."""
    if not isinstance(patch, list):
        raise IntentError('Expected an array of operations')
    array_identities = _context(array_identities)
    state = copy.deepcopy(initial_state)
    validate_data(state, array_identities)
    normalized = []
    for operation in patch:
        if not isinstance(operation, dict):
            raise IntentError('Operation must be an object')
        op = {'replace': 'update', 'add': 'append', 'remove': 'remove',
              'move': 'move', 'copy': 'copy'}.get(operation.get('op'))
        if op is None:
            raise IntentError('Unsupported reference operation')
        if op in ('move', 'copy'):
            if set(operation) != {'op', 'from', 'path'}:
                raise IntentError('Reference Move and Copy require only op, from and path')
            raw = {'op': op, 'from': {'kind': 'dot', 'text': operation['from']},
                   'to': {'kind': 'dot', 'text': operation['path']}}
        else:
            raw = {**operation, 'op': op, 'path': {'kind': 'dot', 'text': operation.get('path')}}
        current, state = _operation(state, raw, array_identities)
        normalized.append(current)
    return {'normalized_patch': normalized, 'final_state': state}


def is_blank_reply(raw):
    """An actual text reply containing no visible content."""
    return isinstance(raw, str) and all(
        char.isspace() or unicodedata.category(char) in ('Cc', 'Cf') for char in raw
    )


def normalize_response(raw, initial_state, output_format='json_dot', array_identities=None,
                       *, reply_completed=False, relax_edit_rules=False, literal_path_text=True):
    """Normalize an edit, allowing a blank no-op only for a completed reply."""
    blank = reply_completed and is_blank_reply(raw)
    if type(raw) is not str or (not blank and not raw.strip()):
        raise IntentError('A nonempty original textual response is required')
    if output_format not in OUTPUT_FORMATS:
        raise IntentError('Unknown output format: ' + str(output_format))
    context = _context(array_identities)
    state = copy.deepcopy(initial_state)
    validate_data(state, context)
    from .output_formats import decode
    parsed = ({'operations': [], 'diagnostics': {'reader': 'completed_blank_reply'}}
              if blank else decode(raw, output_format, state, identity_context=context,
                                   literal_path_text=literal_path_text))

    def apply_operations(identity_context):
        current_state = state
        normalized_patch = []
        for operation in parsed['operations']:
            current, current_state = _choose(current_state, operation, identity_context)
            normalized_patch.append(current)
        return normalized_patch, current_state

    try:
        normalized, state = apply_operations(context)
    except (ValueError, KeyError, TypeError, IndexError):
        if not relax_edit_rules:
            raise
        declarations = [{'path': list(path), 'id_field': field} for path, field in context.fields.items()]
        normalized, state = apply_operations(IdentityMap(declarations, relax_edit_rules=True))
    return {'normalized_patch': normalized, 'final_state': state,
            'diagnostics': parsed['diagnostics'],
            'runtime': {'python_version': platform.python_version()},
            'raw_sha256': hashlib.sha256(raw.encode('utf-8', errors='surrogatepass')).hexdigest()}


def unordered(value):
    """Canonical comparison view; execution and saved actual data keep their order."""
    if isinstance(value, dict):
        return {key: unordered(child) for key, child in value.items()}
    if isinstance(value, list):
        children = [unordered(child) for child in value]
        return sorted(children, key=canonical)
    if type(value) is float and value.is_integer():
        return int(value)
    return value


def score_final(test, actual):
    _context(test['source'].get('array_identities')).validate(actual, check_paths=False)
    before, expected, got = map(unordered, (test['source']['initial_state'], test['expected_state'], actual))
    _context(test['source'].get('array_identities')).validate(test['expected_state'], check_paths=False)
    required, predicted = changes(before, expected), changes(before, got)
    shared = required.keys() & predicted.keys()
    correct = sum(equal(required[key], predicted[key]) for key in shared)
    return {'valid': True, 'exact_match': equal(expected, got), 'actual_state': copy.deepcopy(actual),
            'state_exact_match': equal(expected, got), 'array_order': 'irrelevant',
            'required_changes': len(required), 'correct_changes': correct,
            'missed_changes': len(required.keys() - predicted.keys()), 'wrong_values': len(shared) - correct,
            'unsupported_changes': len(predicted.keys() - required.keys()),
            'precision': correct / len(predicted) if predicted else None,
            'recall': correct / len(required) if required else None}


def expected_patch_diagnostic(test, variant, normalized):
    """Diagnostic only. Even a broken reference must never change pass/fail."""
    if 'expected_patch' not in variant:
        return {'expected_patch_match': None, 'expected_patch_mismatch': None,
                'expected_patch_diagnostic': 'No reference patch was supplied.'}
    try:
        expected = apply_patch(test['source']['initial_state'], variant['expected_patch'], test['source'].get('array_identities'))
        if not equal(unordered(expected['final_state']), unordered(test['expected_state'])):
            raise IntentError('Reference patch does not produce the expected final state')
        matches = equal(normalized, expected['normalized_patch'])
        return {'expected_patch_match': matches, 'expected_patch_mismatch': not matches,
                'expected_normalized_patch': expected['normalized_patch'],
                'expected_patch_diagnostic': 'Normalized patch matches the reference.' if matches else
                    'Normalized patch differs from the reference; final-state correctness alone determines pass/fail.'}
    except (ValueError, KeyError, TypeError) as exc:
        return {'expected_patch_match': None, 'expected_patch_mismatch': None,
                'expected_patch_diagnostic': 'Reference patch unavailable: ' + str(exc)}


def validate_selection(test, variant):
    """Validate the pinned contract and return its recovery settings."""
    result = variant.get('result', {})
    selected = result.get('evaluator')
    current = configuration()
    supports_literal_paths = selected == current
    supports_blank = supports_extended_edits = supports_literal_paths
    if not supports_literal_paths:
        from workbench.domain import read_json
        review = read_json(Path(__file__).resolve().parents[1] / 'workbench/operational-source-compatibility.json')
        historical = review.get('historical_array_identity_evaluators', {}).get(current['fingerprint'], [])
        if not any(selected == {'version': VERSION, 'fingerprint': pin} for pin in historical):
            raise ValueError('Unknown or stale schema-free evaluator; explicitly compile a new evaluator configuration')
        supports_blank = selected['fingerprint'] in review.get('completed_blank_array_identity_evaluators', [])
        supports_extended_edits = selected['fingerprint'] in review.get('relaxed_edit_array_identity_evaluators', [])
    if result.get('representation') != 'dot_patch_v1':
        raise ValueError(VERSION + ' requires canonical dot_patch_v1 results')
    if result.get('output_format', 'json_dot') not in OUTPUT_FORMATS:
        raise ValueError('Unsupported schema-free output_format')
    if 'expected_state' not in test:
        raise ValueError('Schema-free scoring requires a final-state oracle')
    validate_data(test['source']['initial_state'], test['source'].get('array_identities'))
    _context(test['source'].get('array_identities')).validate(test['expected_state'], check_paths=False)
    def walk(steps):
        for step in steps:
            yield step
            yield from walk(step.get('steps', []))
    final = next((step for step in walk(variant.get('steps', [])) if step['id'] == result.get('step')), None)
    if final is None or final.get('type') != 'generate' or final.get('output', {}).get('type', 'text') != 'text':
        raise ValueError('Schema-free evaluation requires a text final generation step')
    return supports_blank, supports_extended_edits, supports_literal_paths
