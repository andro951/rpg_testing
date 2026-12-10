"""One grammar entry point for every current model-response presentation.

Output format selects literal TEXT encoding only. Operation recognition and
recursive structure always belong to the shared intent grammar, never an
independent per-format reader. This module preserves lexical path information
for state-aware resolution without reading prompts or expected answers.
"""
from __future__ import annotations

import re

from intent_parser.parse import parse_intent_with_diagnostics, _token_value, _json, unwrap_fence, WS
from intent_parser.patch import IntentError
from workbench.dot_paths import decode_part
from workbench.scoring import parse
from .live_intent import _decode_path
from .dot_separators_v2 import _resolution_parts
from workbench import value_paths


def dot_components(text):
    return [[value, value, False, not explicit, None]
            for value, explicit in _resolution_parts(text)]


def _path(nodes, options):
    """Preserve explicit types, slash spelling, and dot/group boundaries."""
    if len(nodes) == 1 and nodes[0].type == 'RAW_PATH':
        reference = {'kind': 'slash', 'text': nodes[0].text}
    elif len(nodes) == 1 and nodes[0].type == 'STRING' and _token_value(nodes[0]).startswith('/'):
        reference = {'kind': 'slash', 'text': _token_value(nodes[0])}
    elif nodes and not nodes[0].group and nodes[0].text == '/':
        reference = {'kind': 'slash', 'text': ''.join(node.text for node in nodes)}
    elif len(nodes) == 1 and nodes[0].group:
        parts, typed_parts = [], []
        atoms = [node for node in nodes[0].children if node.type not in ('SEP_COMMA', 'NEWLINE', 'PATH_SEPARATOR')]
        # A quoted component identifies explicit typed components. Entirely
        # unquoted lists are the documented textual path-list presentation.
        json_components = any(node.type == 'STRING' for node in atoms)
        for node in nodes[0].children:
            if node.type in ('SEP_COMMA', 'NEWLINE', 'PATH_SEPARATOR'):
                continue
            if node.group or node.type not in ('STRING', 'WORD', 'NUMBER'):
                raise IntentError('Grouped paths require scalar components')
            typed_parts.append(json_components or node.type == 'STRING')
            if node.type == 'STRING':
                parts.append(_token_value(node))
            elif node.type == 'NUMBER' or node.text in ('true', 'false', 'null'):
                value = _json(node.text)  # Validate even when retaining textual identity.
                parts.append(value if json_components else node.text)
            else:
                parts.append(decode_part(node.text))
        reference = {'kind': 'components', 'parts': parts, 'typed_parts': typed_parts}
    else:
        reference = _decode_path(nodes, options)
    if reference['kind'] == 'dot':
        return dot_components(reference['text'])
    if reference['kind'] == 'components':
        return [[v, v, t, False, None] for v, t in zip(reference['parts'], reference['typed_parts'])]
    parts = []
    for part in value_paths.tokens(reference['text']):
        name = value_paths.property_name(part)
        typed = part.startswith('"') or part in ('true', 'false', 'null') or re.fullmatch(r'-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?', part)
        value = _json(part) if typed else name
        fallback = name.replace('%20', ' ') if not part.startswith('"') and '%20' in name else None
        parts.append([name, value, True, False, fallback])
    return parts


def decode(raw):
    """Parse the reply without a declared input or output format."""
    if not isinstance(raw, str) or not raw.strip():
        raise IntentError('A nonempty textual response is required')
    result = parse_intent_with_diagnostics(raw, {
        'pathSyntax': 'value_patch', '_infer_line_syntax': True,
        '_host_path_decoder': _path, '_host_value_decoder': parse})
    if not result['operations']:
        unwrapped, _ = unwrap_fence(raw)
        if re.fullmatch('[' + WS + ']*(?:none|\\[[' + WS + ']*\\])[' + WS + ']*', unwrapped, re.I) is None:
            raise IntentError('No change requires explicit none or an empty array')
    result['diagnostics'] = {'reader': 'shared_intent_grammar',
                             'semantic_inference': False,
                             'parser': result['diagnostics']}
    return result
