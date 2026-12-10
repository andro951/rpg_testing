# Manual review evidence

`overrides.jsonl` contains explicit reviews of changed outcomes. Each entry is
keyed by the original result ID and bound to both the saved reply's SHA-256 and
the attempted effect's SHA-256. The effect includes the normalized patch,
application status, final-state digest, and measured exactness. A review cannot
silently survive a changed reply or a changed attempted effect.

The reviewer first reads the saved reply, starting state, and proposed edits and
writes an interpretation. The expected state is consulted afterwards. A pass
requires that the reply itself specifies the edit; matching the expected answer
does not resolve ambiguity. Repeated identical replies with identical relevant
starting states and effects share an interpretation group, with a separate
evidence-bound entry for every result ID.

`starter-interpretations.jsonl` preserves the first readings of all 617 starter
rows, grouped into 234 distinct reply/state combinations. These initial readings
are interpretation notes, not final judgments. A current override explains any
interpretation refined after a general grammar production became available.
`root-interpretations.json` and `root-overrides.jsonl` preserve the independent
reviewer's assigned wrong-edit groups; their current entries are also merged
into `overrides.jsonl` without duplicate IDs.

For complete explicit no-change replies, the reviewer reads every distinct
whole-input statement and checks that the parser produced an empty edit list.
The identity operation has the same meaning for every state. Per-result checks
then compare the entire actual state with its starting and expected states;
they do not infer a no-op from arbitrary prose or from the expected answer.
The accepted bounded statements are distinct from explanations containing a
no-change claim, which are still rejected unless the whole reply is recognized.

`numeric-selector-boundary.jsonl` records a rejected semantic change discovered
during review. A provisional application policy recovered 49 replies by reading
the leading-delimiter numeric component in `/values/1` as string identity `"1"`.
The original benchmark treats that component as a numeric selector, with a
positional fallback if no matching numeric identity exists. In the supplied
collection `["001", "01", "1", "10"]`, index 1 is `"01"`, so those replies remain
wrong edits. Their provisional pass reviews are preserved separately in
`superseded-numeric-selector-reviews.jsonl` and excluded from current overrides.
This audit trail records why an apparent gain was rejected.

`superseded-effect-reviews.jsonl` preserves an earlier wrong applied value for a
reply whose final inline text decoder instead rejects an unsupported escape.
The current review was re-read and rebound to the final rejected outcome; the
underlying `wrong_edit` label is unchanged. This case is excluded from the final
count of newly applied wrong edits.

## Reconciliation

Run the review gate against the exact saved replay snapshot:

```sh
python intent-parser-rebuild/review.py \
  --replay intent-parser-rebuild/results/final/replay.jsonl.gz \
  --overrides intent-parser-rebuild/reviews/overrides.jsonl \
  --output intent-parser-rebuild/results/final/review \
  --require-available-complete
```

The command writes:

- `manual-judgments.jsonl`: exactly one current judgment per measured failure.
- `reviewed-passes.jsonl`: explicitly reviewed recovered passes, kept outside the
  failure roster.
- `unreplayed-existing-judgments.jsonl`: prior case-specific judgments for known
  records whose replies are unavailable. These are clearly marked as retained
  evidence, not fresh readings or new replay outcomes.
- `all-current-judgments.jsonl`: the union of those two failure rosters, with one
  current label for each remaining known trial. Unavailable entries retain
  `new_exact: null`, `actual_outcome_measured: false`, and their explicit prior
  judgment status. They are never silently counted as newly measured failures.
- `pending-review.jsonl`: unavailable records and any still-unreviewed changes.
- `judgment-coverage.json`: exact ID reconciliation, separate available and
  unavailable review counts, measured/prior/combined label totals, and a digest
  of the replay file. Both the measured roster and combined roster must match
  their respective replay ID sets exactly, with no duplicates.
- `MANUAL-REVIEW.md`: the required **Failed, leave alone** and remaining-label
  sections.

An unchanged failure can retain its prior case-specific manual judgment and
source batch. That is explicitly marked as retention rather than a fresh
reading. Every regression, newly applied wrong edit, changed wrong effect, and
recovered pass requires a current evidence-bound review. Parser diagnostics
never determine a taxonomy label.

`--require-available-complete` checks the measured failure roster and all
available changed outcomes while leaving missing replies explicit.
`--require-complete` additionally refuses any unavailable replay record. Neither
gate establishes coverage of missing cohort slots: use the corpus coverage
manifest to assess the requested 64,800-trial scope.

The integrity checks in `review.test.py` exercise duplicate-ID rejection,
complete follow-up provenance, stale review detection, newly applied and changed
wrong edits, harmless numeric serialization differences, and the distinction
between unavailable evidence and measured failures.
