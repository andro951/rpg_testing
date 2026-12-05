"""Opt-in patch replay supporting Append to explicitly null object fields.

Historic evaluators and their pins are unchanged. Collection ID declarations
are still required; activation adds no IDs or schema details to model prompts.
"""
from copy import deepcopy

from intent_parser.patch import IntentError
from workbench.scoring import at
from . import array_identities_intent as base
from .array_identity_map import IdentityMap
from .output_formats import decode

VERSION = 'nullable-append-v1'


def _declared_shape(value, fields, path=()):
    # Validate dormant declarations without materializing any state change.
    if value is None and path in fields:
        return []
    if isinstance(value, dict):
        return {k: _declared_shape(v, fields, path + (k,)) for k, v in value.items()}
    if isinstance(value, list):
        return [_declared_shape(v, fields, path + (None,)) for v in value]
    return value


def normalize_response(raw, initial_state, output_format, array_identities):
    """Execute a saved response atomically; explicit Append may initialize null."""
    if output_format not in base.OUTPUT_FORMATS:
        raise IntentError('Unknown output format: ' + str(output_format))
    ids = IdentityMap(array_identities)
    ids.validate(_declared_shape(initial_state, ids.fields))
    state = deepcopy(initial_state)
    parsed = decode(raw, output_format, state, identity_context=ids)
    normalized = []
    for operation in parsed['operations']:
        # Literal "add" is separately defined as setting a scalar or appending
        # to an array. Do not override that ambiguous shorthand.
        if operation.get('op') == 'append' and set(operation) == {'op', 'path', 'value'}:
            target, parts = base._reference(state, operation['path'], ids)
            parent = at(state, parts[:-1]) if parts else None
            if target is None and isinstance(parent, dict):
                parent[parts[-1]] = []
        current, state = base._choose(state, operation, ids)
        normalized.append(current)
    return {'normalized_patch': normalized, 'final_state': state,
            'diagnostics': parsed['diagnostics'], 'version': VERSION}

