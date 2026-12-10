# Intent recovery follow-up — December 10, 2026

## Result

The follow-up implements general extensions for complete, unambiguous edits to a
JSON document. Against the published grammar rebuild at `f0da83f0`, it adds
**115 exact parser/application results with zero new regressions**. The current
manual-score overlay makes that **114 additional credited passes**.

Of the raw 230 `correct_unparsed` trials, five already had manual no-op credits.
The actionable set was therefore 225. This follow-up adds **87 credited
recoveries from those 225**, leaving **138 actionable candidates**. In raw
parser measurements, 88 of the 230 become executable and exact, leaving 142;
one is an already-credited idempotent assignment that becomes executable
incidentally through the general bracket-selector rule. It receives no second
credit. The additional 27 raw recoveries were previously labeled
`correct_ambiguous` (12) or `wrong_edit` (15), and each was freshly reviewed
under the explicit new language rules.

The branch was fast-forwarded to `54dcf472` before integration, preserving the
three later manual no-op review/scoring commits. No recovery rule was added for
the excluded no-op replies; their parser outcomes and existing manual credits
are preserved.
All six existing `"op":"no-change"` replies retain their parser outcomes and
existing manual scoring decisions. Those six are separate from the five
already-credited no-op cases inside the raw `correct_unparsed` roster. Neither
set was targeted with no-op recovery rules. The exclusion manifest distinguishes
both sets rather than assuming they contain the same trial IDs.

| Metric | Published rebuild | Follow-up | Change |
| --- | ---: | ---: | ---: |
| Exact parser/application outcomes | 59,894 | 60,009 | +115 |
| Measured parser/application failures | 4,124 | 4,009 | -115 |
| Passes including existing manual no-op scoring | 60,506 | 60,620 | +114 |
| Measured failures after those manual decisions | 3,512 | 3,398 | -114 |
| Raw `correct_unparsed` trials | 230 | 142 | -88 |
| Actionable `correct_unparsed`, excluding prior manual credits | 225 | 138 | -87 |
| Unavailable saved replies | 782 | 782 | 0 |

One newly executable, state-preserving assignment was already a manual pass, so
it is not counted twice in the adjusted score. All 612 prior manual passes are
preserved: one is now a parser pass and 611 remain additional manual credits.

The entire **64,800-ID roster** is accounted for. Every one of the **64,018
available completed replies** was parsed and applied/scored; 782 unavailable
replies remain explicit and retain their previous evidence. The final replay
took **93.99 seconds**, with no worker failures and unchanged implementation
hashes throughout the run. The legacy comparison fields were reused from the
previous immutable replay only after exact corpus/metadata validation. Every
available reply still ran through the new parser and application.

Primary evidence: [incremental comparison](results/recovery/delta.json),
[full replay summary](results/recovery/summary.json),
[coverage and scoring verification](results/recovery/verification.json), and
[manual judgment coverage](results/recovery/review/judgment-coverage.json).
The summary retains the original pre-rebuild comparison; `delta.json` is the
comparison against the immediately preceding published grammar rebuild.

The continuation independently replayed all 64,018 completed replies again in
**81.57 seconds**. The compressed 64,800-row outcome file is byte-for-byte
identical to the recovered replay, with zero worker failures. The exact commands,
hashes, and fresh verification are in
[recovery-reproduction.json](checks/recovery-reproduction.json). A separate
[integrity audit](checks/recovery-integrity.json) verifies every changed review,
the raw and adjusted judgment rosters, source provenance, and all 14 members of
the supplied full-replay archive.

## Implemented rules

| General rule | Recovered from the audited 230 |
| --- | ---: |
| Unique abbreviated move/copy source identity | 31 |
| Optional documented `dot` notation prefix | 6 |
| Mixed grouped paths use textual selectors | 37 |
| Scoped `record_path: field: value` assignments | 7 |
| Bracket selectors attached to scalar paths | 3 |
| Grouped assignment followed by another command | 2 |
| Bare string value after an explicit command header | 1 |
| Standalone `Yes` followed by a complete command | 1 |
| **Total** | **88** |

### State resolution

A source such as `move q2 -> archive` can identify a unique element in a declared
collection without repeating the collection path. The resolver enumerates
eligible declared identities, including nested collections, and checks the
complete transfer. It retains competing direct-path readings and rejects
materially different valid edits. Arbitrary string fields and foreign keys are
not identities. A partial multi-component path is not globally repaired.

An unquoted `dot` marker uses the same explicit display-root mechanism as the
existing `root` markers. A real root property named `dot` retains its meaning;
a quoted component is always literal.

### Grammar and value handling

`set [patients, patient-031]: follow_up: "scheduled"` names every role required
for a field assignment. Reserved value labels retain their meaning. Bracket
suffixes such as `player.known_facts[0]` preserve typed selectors and the
application's existing strict/approved-relaxed identity/index rules.

A mixed grouped path such as `[values, "5"]` is textual. A JSON-like component
list such as `["values", "5"]` or `["values", 5]` remains typed. If numeric 5 and
string "5" both match a textual selector, the resolver rejects the ambiguity.
Payload values are never converted by this path rule.

Multiple commands are executed in order, including an initial grouped
assignment. A bare value line is allowed only after an explicit write header.
A standalone `Yes` can precede a complete command sequence; it does not enable
extracting snippets from explanations. The lexer shares the acknowledgment
token with literal contexts so a value or field named `yes` keeps working.

Full definitions are in [GRAMMAR.md](GRAMMAR.md). GrammarForge remains the
recognizer; no expected state, task, output-format preference, or prior label is
available to the parser/resolver.

## Newly executable wrong answers

The broader grammar makes **14 previously rejected model answers executable**.
All remain failed trials. Every changed interpretation was manually reviewed:

- Eleven replies explicitly supply `text:true`, which is the string "true",
  where the task required boolean true. The supplied type is preserved.
- One supplies an ASCII apostrophe where the requested literal contains a curly
  apostrophe. The supplied string is preserved.
- Two contain complete commands that change data although their tasks required
  no change. The commands are not extracted from commentary.

These are faithful readings of incorrect supplied edits, not new correct
answers or manual pass overrides. A parser given only a JSON document and an
explicit command cannot know that the model should have supplied a different
value. The benchmark scorer detects that error from the independently held
expected state. Rejecting or coercing values based on the expected answer would
invalidate both the production boundary and the evaluation.

No previously applied wrong effect changed, and no previously exact parser
result regressed. The 15 regressions from the original rebuild remain visible
in its historical comparison; this follow-up adds none.

## Deliberately retained boundaries

The remaining 142 raw audited cases (138 after prior manual credits) need conventions or repairs beyond this
follow-up: cumulative breadcrumb paths, undeclared object-child identity
aliases, an identity-predicate syntax, malformed quotes/collection displays,
fully typed selector conversion, literal delimiter reinterpretation, decoding
percent escapes inside quoted literals, missing punctuation, contradictory
type labels, or prose/draft interpretation.

The parser does not guess missing identity characters, discard an explicit
value type, choose a command from competing prose, or use a benchmark answer
to resolve ambiguity. Those choices keep recovery tied to an actual complete
answer. The original no-op implementation and the newer manual scoring overlay
are preserved separately.

## Review and verification

All **129 changed trials** (115 gains and 14 newly applied wrong edits), grouped
into 59 distinct reply/state/effect combinations, received fresh interpretations
bound to their reply hashes and attempted-effect signatures. The final replay
matches those reviewed effects.

The current measured failure roster contains exactly **4,009 judgments**.
Including the unavailable replies, the raw failure/evidence roster contains
**4,791 judgments**. There are **zero pending available-outcome reviews**.
The prior review's valid unchanged judgments are retained with their provenance.
Manual no-op scoring is applied as a separate overlay, avoiding double counting
and preserving the raw parser measurement.

Validation completed:

- 23 Node grammar tests passed, including acknowledgment/literal interactions,
  complete-command boundaries, typed selector preservation, and no-op exclusions.
- 41 focused Python tests passed, including eight new identity-resolution and
  malformed-operation checks.
- Eight review-integrity tests passed.
- All 1,200 generated reference fixtures passed; they are separate from saved
  model trials and are not added to the cohort count.
- Replay coverage, expected-state hashes, input hashes, implementation snapshots,
  and dependency hashes passed verification.

The fresh broad repository suite ran all **1,264 tests**: **1,261 passed**, one
was skipped, one failed, and one errored. The two unsuccessful checks are exactly
the previously recorded evaluator-pin checks in `test_coverage_unity_protocol`
and `test_justified_review`. All 23 relevant baseline source hashes are unchanged,
and there are no new failure identifiers. The complete commands, logs, source
comparison, and counts are recorded in
[recovery-validation.json](checks/recovery-validation.json). No historical
evaluator pins or receipts were modified to conceal those issues.

## Reproduce

```sh
python intent-parser-rebuild/replay.py \
  --baseline-replay intent-parser-rebuild/results/final/replay.jsonl.gz \
  --output intent-parser-rebuild/results/recovery
python intent-parser-rebuild/checks/compare_recovery.py
python intent-parser-rebuild/checks/reconcile_recovery.py
python intent-parser-rebuild/checks/score_recovery_overlay.py
python intent-parser-rebuild/checks/verify_replay.py \
  --results intent-parser-rebuild/results/recovery
python intent-parser-rebuild/checks/recovery-integrity.py
```

The saved `results/final` replay and its manual no-op follow-up remain intact.
The frozen implementation and complete new replay are under `results/recovery`.
