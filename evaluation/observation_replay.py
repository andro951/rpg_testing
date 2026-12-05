"""Conservative equivalences for observation-run replay, outside historic scoring."""
import json
import re

from . import nullable_append

VERSION = 'observation-replay-v2'
_JSON_STRING = re.compile(r'(?P<prefix>[ \t]*(?:set|update|replace|append|add|insert)\b[^\n]*?:[ \t]*)json:[ \t]*(?P<value>"(?:[^"\\]|\\.)*")[ \t]*', re.I)
_ESCAPED = {'\\':'\\\\', '"':'\\"', ' ':'\\s', '\n':'\\n', '\r':'\\r', '\t':'\\t'}


def normalize_response(raw, state, output_format, identities):
    """Accept an explicit JSON string in the literal-line value; never guess values."""
    try:
        return nullable_append.normalize_response(raw, state, output_format, identities)
    except ValueError as exc:
        if output_format != 'literal_line' or 'json: does not accept a string value' not in str(exc):
            raise
        lines = raw.split('\n')
        changed = False
        for i, line in enumerate(lines):
            tail = '\r' if line.endswith('\r') else ''
            match = _JSON_STRING.fullmatch(line.removesuffix(tail) if tail else line)
            if match is None:
                continue
            val = json.loads(match['value'])
            if any(c in val for c in ('\u2028','\u2029')):
                raise exc
            lines[i] = match['prefix'] + 'text:' + ''.join(_ESCAPED.get(c,c) for c in val) + tail
            changed = True
        if not changed:
            raise
        result = nullable_append.normalize_response('\n'.join(lines), state, output_format, identities)
        return {**result, 'version': VERSION, 'normalizations': ['explicit-json-string-value']}

