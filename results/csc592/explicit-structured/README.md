# Explicit edits: structured output

This directory contains the five-format Intent parser corpus from revision
`a188d10da82c64b953cf9d35904649dad24a01f7`. The coverage denominator is 64,800
planned trial identities: nine model configurations, five output formats,
three input presentations, two self-review conditions, and 240 cases.
The primary analysis splits 200 direct edits from 40 no-op controls.

- `corpus/cases.json.gz`: case fixtures, including starting and reference states.
- `corpus/known-roster.jsonl.gz` and `corpus/replies.jsonl.gz`: canonical trial identities and saved reply evidence.
- `replay/replay.jsonl.gz`: measured replay outcomes, including unavailable markers.
- `review/`: current per-trial manual labels, reviewed recoveries, and the separate no-op scoring decisions.

The original corpus contains 64,018 replayable replies. The other 782 IDs have
prior runaway judgments and no reply available for this replay. Do not treat
the no-op adjustments as a change to the raw replay, or remove the unavailable
markers from the roster denominator.
