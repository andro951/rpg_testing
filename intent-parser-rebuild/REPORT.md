# DAIL grammar-first rebuild: final report

The subsequent [intent recovery follow-up](RECOVERY_REPORT.md) preserves this
snapshot and reports its additional implementation, full replay, and judgments.

Report generated 2026-12-10 02:37:51 PM EST. All implementation, evidence, and tooling are under `intent-parser-rebuild/` on `work/dail-parser-rebuild`.

## Outcome

**Manual no-op scoring follow-up.** The adjusted result is **60,506 passes out of 64,800 trials (93.37%)**. The review credits 606 rejected replies that left the state unchanged and six explicit no-op replies the parser misread as field updates. It keeps 84 rejected requests for unintended edits as failures. The figures in the replay tables below use the original parser scoring. [Manual scoring and counts](results/final/review/noop-wrong/README.md#manual-scoring-decision)

The new GrammarForge parser produces **59,894 confirmed exact outcomes**, compared with the published baseline of **58,941**: **968 recovered failures**, **15 old-pass regressions**, and a net gain of **953**. All **64,800 original result IDs** have a recorded status. The **64,018 completed saved replies** were replayed through the final parser, application layer, and scorer. The other **782** records explicitly lack a completed reply; their existing runaway-reply judgments are retained with provenance, without claiming a new parser measurement.

The exact outcomes below use the benchmark's final-state comparison: database arrays are compared without ordering, while scalar types and every field/value remain significant. Operation sequence order is preserved. These are offline saved-response measurements; no model inference was performed.

| Measurement | Result |
| --- | ---: |
| Cohort result IDs accounted for | 64,800 |
| Completed replies replayed | 64,018 |
| Original unavailable replies | 782 |
| New exact outcomes | 59,894 |
| Measured failures | 4,124 |
| Remaining records, including unavailable replies | 4,906 |
| Recovered baseline failures | 968 |
| Old-pass regressions | 15 |
| Wrong edits newly applied | 116 |
| Previously applied wrong effects changed | 0 |

Sources: [final replay summary](results/final/summary.json), [corpus coverage](corpus/coverage.json), and [judgment reconciliation](results/final/review/judgment-coverage.json). The replay has one row per cohort ID; the unavailable rows have `new_exact: null`, not a fabricated pass or failure.

## Implementation and semantic decisions

The recognizer was authored from a new grammar and implementation. It compiles `dail.grammar` with the actual GrammarForge runtime, pinned to upstream commit `45f3081fbd6e0bd6b5ca26a1acc25d2820527243`. The runtime and its exact ReactionForge dependency are vendored with hashes. The old recognizer is used only by the replay runner for independent baseline comparison; it is not called by the new parser.

The grammar defines operation names, optional labels, all complete role orders, recursive groups, paths, typed values, assignments, collection removals, and bounded complete no-op statements. Recognition returns typed operations or complete alternative interpretations. The separate application adapter resolves ambiguous roles against the current starting state and rejects materially different valid edits. Only after applying the sequence does the scorer consult the expected JSON.

The parser input allowlist contains the reply, starting state, array identity declarations, and transport completion status. Task instructions, expected state, requested output format, model identity, previous score, and manual labels are excluded. The existing application policy is retained: strict identity/edit rules first, then the previously reviewed whole-record/list and positional fallback rules for the complete sequence.

Compatibility checks caught and corrected three potential changes in meaning: a bare numeric selector in a typed path must not become a numeric-looking string ID; quoted components in a textual path preserve the textual selector codec; and inline text escapes must decode exactly as the existing codec specifies. Header text remains literal. An apparent 49-trial improvement from the wrong numeric-selector interpretation was explicitly rejected and retained in the audit trail.

Textual scalar paths share dot/slash boundaries, including mixed paths. Quoting and percent escapes protect literal punctuation. Explicit grouped components retain their component boundaries, and prefixed typed scalar selectors retain numeric literal syntax. This context distinction preserves the benchmark's established numeric selector semantics. See [grammar and codec rules](GRAMMAR.md), [source provenance](vendor/grammar-forge/provenance.json), and the [rejected selector-change evidence](checks/superseded-selector-interpretation.json).

## Regressions and conservative boundaries

The final **15 regressions** are explicitly reviewed. The terminal-period copy replies name the existing sentence `Rowan carries messages between Bramble village and nearby farms.` through an unquoted path component. The old parser joined the final dot into the identity. The new textual delimiter rule treats it as a separator and rejects. A quoted component or percent escape expresses the identity unambiguously, but the saved receipt is not rewritten. These remain labeled `correct_unparsed`, and the regression count is not hidden.

A grammar-readable reply can still ask for the wrong operation, target, or value. All newly applied wrong edits remain failed outcomes and have current manual judgments. Unusual prose, competing commands, unresolved ambiguity, malformed values, and replies requiring a case-specific repair remain outside recovery. Existing completed-blank handling is preserved as a separate transport-confirmed policy, not inferred from missing output.

## Manual judgment coverage

There is exactly one current manual judgment for each of the **4,124 measured failures**, plus **782** separately identified retained judgments for unavailable replies. The combined roster contains exactly **4,906 unique IDs**. All **968 recovered passes** have separate reviewed records, and every available changed failure or new regression has an evidence-bound review. There are **zero pending reviews of available changed outcomes**.

Of the measured failures, **133** have fresh current-evidence reviews and **3,991** retain still-supported case-specific judgments. Retention is labeled explicitly. Each fresh review is bound to the saved reply hash and attempted effect hash. Repeated identical reply/state/effect combinations share a manually inspected interpretation, with a distinct record for every result ID.

The complete rosters are [measured failures](results/final/review/manual-judgments.jsonl), [all current judgments including unavailable records](results/final/review/all-current-judgments.jsonl), [reviewed recovered passes](results/final/review/reviewed-passes.jsonl), and [unavailable prior judgments](results/final/review/unreplayed-existing-judgments.jsonl). The [review method](reviews/README.md) describes provenance and integrity gates.

### Failed, leave alone

| Label | Measured failures | Unavailable prior judgment | Combined |
| --- | ---: | ---: | ---: |
| `ambiguous_no_correct_reading` | 5 | 0 | 5 |
| `correct_ambiguous` | 35 | 0 | 35 |
| `no_edit_specified` | 16 | 0 | 16 |
| `runaway_reply` | 0 | 782 | 782 |
| `wrong_edit` | 1,966 | 0 | 1,966 |
| `wrong_noop` | 1,287 | 0 | 1,287 |

### Remaining labels

| Label | Measured failures | Unavailable prior judgment | Combined |
| --- | ---: | ---: | ---: |
| `correct_noop` | 110 | 0 | 110 |
| `correct_prose_noop` | 475 | 0 | 475 |
| `correct_unparsed` | 230 | 0 | 230 |

## Results by configuration

| Configuration | Replayed | Exact | Gains | Regressions | Newly applied wrong |
| --- | ---: | ---: | ---: | ---: | ---: |
| `2b` | 6,860 | 4,919 | 115 | 0 | 92 |
| `4b` | 6,908 | 6,165 | 30 | 4 | 12 |
| `9b-m` | 7,113 | 6,638 | 393 | 2 | 12 |
| `9b-s` | 7,185 | 6,800 | 327 | 4 | 0 |
| `luna-medium` | 7,200 | 7,168 | 1 | 0 | 0 |
| `luna-none` | 7,200 | 7,124 | 12 | 1 | 0 |
| `perchance` | 7,200 | 7,154 | 13 | 4 | 0 |
| `sol` | 7,200 | 7,199 | 3 | 0 | 0 |
| `vl8b` | 7,152 | 6,727 | 74 | 0 | 0 |

## Verification and reproducibility

- **15 Node grammar tests passed.**
- **33 Python application, contract, selector, and receipt tests passed.**
- **1,200 canonical reference fixtures passed**: 240 tasks across five presentations. These generated fixtures are not included in the saved-trial totals.
- The review integrity suite and exact roster gates passed; duplicate IDs, stale reviews, missing current judgments, and unreviewed changed outcomes are rejected.
- The pre-existing repository suite ran **1,264 tests**: **1,261 passed**, **one skipped**, **one failure**, and **one error**. The two unsuccessful checks concern a stale evaluator fingerprint and a stale build-evaluator pin in unchanged baseline code. They are recorded rather than suppressed by changing frozen benchmark pins.

Evidence: [focused verification](checks/verification.json), [canonical fixtures](checks/reference-formats.json), [pre-existing suite results and unchanged-source proof](checks/baseline-tests.json), and [final replay provenance](results/final/summary.json). Source and corpus hashes bind the final outcomes to this implementation. The independently replayed old implementation differs from the published baseline on 21 previously reviewed percent-escape cases; their published baseline scores are retained and the differences are listed separately.

From the repository root:

```sh
node --test intent-parser-rebuild/tests/parser.test.cjs
python -m unittest discover -s intent-parser-rebuild/tests -p 'test_*.py' -v
python intent-parser-rebuild/review.test.py
python intent-parser-rebuild/tests/reference_formats.py
python intent-parser-rebuild/replay.py --output /tmp/dail-full-replay
python intent-parser-rebuild/review.py --replay /tmp/dail-full-replay/replay.jsonl.gz \
  --overrides intent-parser-rebuild/reviews/overrides.jsonl \
  --output /tmp/dail-full-replay/review --require-available-complete
```

The normalized full corpus is committed and directly reusable. [CORPUS.md](CORPUS.md) documents rebuilding it from the supplied packet and original archives. The full upload SHA-256 is `283d5ae6ec8f913e622b4729e7b08547269bf27c5dc42cce7652cbbcf95f8257`. All 28,056 previously accessible records matched that packet exactly. Historical receipts, prior source implementations, expected states, and frozen benchmark pins were left unchanged.

## Outstanding evidence limitation

No cohort IDs or completed replies remain unprocessed. The 782 unavailable records cannot be freshly parsed or newly adjudicated from a saved reply because the supplied evidence contains no completed reply for them. Their prior `runaway_reply` judgments remain explicitly marked as retained evidence. Accordingly, the strict all-replies-available flag remains false; full cohort accounting, replay of every eligible reply, and review of every available changed outcome are complete.
