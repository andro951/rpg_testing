"""Apply independently recognized DAIL operations using the benchmark contract.

This module never reads the task, expected state, output format, or prior score.
It reuses the existing state validator/application layer, not the old parser.
The fresh grammar supplies typed component references and unresolved *roles*;
the host resolves those roles against the current sequential state.
"""
from __future__ import annotations

import copy
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from evaluation.array_identities_intent import _choose, validate_data
from evaluation.array_identity_map import IdentityMap
from intent_parser.patch import IntentError
from workbench.dot_paths import scalar_text
from workbench.scoring import equal


def _lower_reference(reference, state):
    """Resolve a grammar-declared optional display-root label against data."""
    if not isinstance(reference, dict) or not reference.get('display_root'):
        return reference
    result = copy.deepcopy(reference)
    marker = result.pop('display_root')
    if marker not in ('root', '<root>', 'dot') or result.get('kind') != 'components':
        raise IntentError('Invalid grammar display-root marker')
    parts = result.get('parts')
    if not isinstance(parts, list) or not parts or parts[0] != marker:
        raise IntentError('Display-root marker must identify the first path component')
    # A real property wins; quoted components never receive display_root in IR.
    if not isinstance(state, dict) or marker not in state:
        result['parts'] = parts[1:]
        for name in ('typed_parts', 'explicit_parts', 'quoted_parts'):
            if name in result:
                result[name] = result[name][1:]
        result.pop('separators', None)
    return result


def _identity_sources(reference, state, identity_context):
    """Expand one explicit identity into declared collection-element paths.

    A bare source is shorthand for a complete element identity, not a request
    to search arbitrary fields or to repair a misspelling. Every candidate is
    retained for the operation-level material-ambiguity check below.
    """
    if (not isinstance(reference, dict) or reference.get('kind') != 'components'
            or len(reference.get('parts', [])) != 1 or reference.get('display_root')):
        return []
    wanted = reference['parts'][0]
    typed = reference.get('typed_parts', [False])[0]
    found = []

    def walk(value, template, parts):
        if isinstance(value, dict):
            for name, child in value.items():
                walk(child, template + (name,), parts + [name])
        elif isinstance(value, list):
            field = identity_context.field(value, template)
            for element in value:
                identifier = element[field] if field is not None else element
                same = equal(identifier, wanted) if typed else scalar_text(identifier) == scalar_text(wanted)
                selected = parts + [identifier]
                if same:
                    found.append({'kind': 'components', 'parts': selected,
                                  'typed_parts': [True] * len(selected),
                                  'explicit_parts': [True] * len(selected)})
                    if len(found) > 128:
                        raise IntentError('Abbreviated source exceeds the interpretation limit')
                walk(element, template + (None,), selected)

    walk(state, (), [])
    return found


def _source_candidates(operation, state, identity_context):
    """Keep the supplied reading and all declared-ID source interpretations."""
    found = [operation]
    if operation.get('op') not in ('move', 'copy'):
        return found
    roles = []
    if set(operation) == {'op', 'from', 'to'}:
        roles.append((operation['from'], operation['to']))
    elif set(operation) == {'op', 'unlabeledPaths'}:
        paths = operation['unlabeledPaths']
        if isinstance(paths, list) and len(paths) == 2:
            roles.extend((paths, paths[::-1]))
    for source, destination in roles:
        for resolved in _identity_sources(source, state, identity_context):
            candidate = {'op': operation['op'], 'from': resolved, 'to': destination}
            if candidate not in found:
                found.append(candidate)
    return found


def _lower_operation_paths(operation, state):
    # Only references have this interpretation. A value payload may itself
    # contain arbitrary keys named kind, parts or display_root and stays data.
    result = copy.deepcopy(operation)
    for name in ('path', 'from', 'to'):
        if name in result:
            result[name] = _lower_reference(result[name], state)
    if 'unlabeledPaths' in result:
        result['unlabeledPaths'] = [_lower_reference(item, state) for item in result['unlabeledPaths']]
    if 'unlabeledPathValue' in result:
        result['unlabeledPathValue'] = [
            {**item, 'path': _lower_reference(item['path'], state)}
            for item in result['unlabeledPathValue']]
    return result


def _resolve_operation(state, operation, identity_context, *, allow_relaxed=False):
    """Resolve grammar alternatives using current data, never an expected state."""
    if 'alternatives' not in operation:
        alternatives = _source_candidates(operation, state, identity_context)
        if len(alternatives) == 1:
            return _choose(state, _lower_operation_paths(operation, state), identity_context)
    else:
        if set(operation) != {'alternatives'}:
            raise IntentError('An alternative operation cannot carry competing fields')
        alternatives = operation['alternatives']
        if not isinstance(alternatives, list):
            raise IntentError('Grammar alternatives must be a list')
        expanded = []
        for candidate in alternatives:
            if not isinstance(candidate, dict) or 'alternatives' in candidate:
                raise IntentError('Grammar alternatives must be complete nonnested operations')
            expanded.extend(_source_candidates(candidate, state, identity_context))
        alternatives = expanded
    if not isinstance(alternatives, list) or not 1 <= len(alternatives) <= 128:
        raise IntentError('An operation requires 1 to 128 complete grammar alternatives')
    valid = []
    admissible = []
    errors = []
    for candidate in alternatives:
        if not isinstance(candidate, dict) or 'alternatives' in candidate:
            raise IntentError('Grammar alternatives must be complete nonnested operations')
        try:
            outcome = _choose(state, _lower_operation_paths(candidate, state), identity_context)
        except (ValueError, KeyError, TypeError, IndexError) as error:
            errors.append(str(error))
            # Role ambiguity must not disappear just because one reading needs
            # the already-approved relaxed application policy. Each candidate
            # still prefers strict identity resolution before this fallback.
            if allow_relaxed and not identity_context.relax_edit_rules:
                declarations = [{'path': list(path), 'id_field': field}
                                for path, field in identity_context.fields.items()]
                try:
                    fallback = _choose(state, _lower_operation_paths(candidate, state),
                                       IdentityMap(declarations, relax_edit_rules=True))
                    if not any(equal(fallback[0], previous[0]) for previous in admissible):
                        admissible.append(fallback)
                except (ValueError, KeyError, TypeError, IndexError):
                    pass
            continue
        if not any(equal(outcome[0], previous[0]) for previous in valid):
            valid.append(outcome)
        if not any(equal(outcome[0], previous[0]) for previous in admissible):
            admissible.append(outcome)
    if len(admissible) > 1:
        raise IntentError('Ambiguous operation: current state permits multiple materially different edits')
    if not valid:
        raise IntentError('No grammar interpretation applies to the current state: '
                          + '; '.join(dict.fromkeys(errors))[:800])
    return valid[0]


def apply_operations(initial_state, operations, array_identities, *, relax_edit_rules=True):
    """Return a normalized patch and actual state, or reject atomically.

The baseline's reviewed application policy is retained: try the strict
collection/field rules first; if necessary, retry the entire sequence using
its explicitly approved whole-record/list and positional fallback policy.
No successful strict interpretation is replaced by a relaxed one.

Path boundaries are already determined by the grammar. A single-component
transfer source can identify an element in any declared collection, provided
the complete operation has one material interpretation. We do not join
unquoted delimiter-separated components, search expected data, invent values,
or use a requested answer to choose between possible role assignments.
"""
    if not isinstance(operations, list):
        raise IntentError('The parser must return an operation sequence')
    if len(operations) > 10000:
        raise IntentError('Operation count exceeds the application limit')
    context = (array_identities if isinstance(array_identities, IdentityMap)
               else IdentityMap(array_identities))
    validate_data(initial_state, context)
    declarations = [{'path': list(path), 'id_field': field}
                    for path, field in context.fields.items()]

    def attempt(identity_context):
        state = copy.deepcopy(initial_state)
        normalized = []
        for operation in operations:
            if not isinstance(operation, dict):
                raise IntentError('An operation must be an object')
            actual, state = _resolve_operation(state, copy.deepcopy(operation), identity_context,
                                               allow_relaxed=relax_edit_rules)
            normalized.append(actual)
        return {'normalized_patch': normalized, 'final_state': state,
                'application_policy': ('reviewed_relaxed' if identity_context.relax_edit_rules
                                       else 'strict')}

    try:
        return attempt(IdentityMap(declarations))
    except (ValueError, KeyError, TypeError, IndexError):
        if not relax_edit_rules:
            raise
        return attempt(IdentityMap(declarations, relax_edit_rules=True))
