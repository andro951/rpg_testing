#!/usr/bin/env python3
"""Write the final human report from the checked replay and manual rosters."""
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
import hashlib
import json

HERE = Path(__file__).resolve().parent


def main():
    def read(name):
        return json.loads((HERE / name).read_text())

    replay = read('results/final/summary.json')
    review = read('results/final/review/judgment-coverage.json')
    coverage = read('corpus/coverage.json')
    counts = replay['counts']
    assert replay['cohort_coverage_complete']
    assert replay['eligible_reply_replay_complete']
    assert not replay['source_changed_during_replay']
    assert review['failure_roster_exact'] and review['combined_roster_exact']
    assert review['all_available_changed_outcomes_reviewed']
    assert review['reviewed_recovered_passes'] == counts['gains']
    assert counts['replayed'] + counts['inaccessible_reply'] == 64800
    assert counts['exact'] + counts['failed'] == counts['replayed']
    assert counts['exact'] == 58941 + counts['gains'] - counts['regressions']
    for name, expected in replay['parser_source_sha256'].items():
        assert hashlib.sha256((HERE / name).read_bytes()).hexdigest() == expected, name

    exact = counts['exact']
    remaining = review['current_judgments_including_unavailable']
    net = counts['gains'] - counts['regressions']
    now = datetime.now(ZoneInfo('America/New_York')).strftime('%Y-%m-%d %I:%M:%S %p %Z')
    lines = [
        '# DAIL grammar-first rebuild: final report', '',
        f'Report generated {now}. All implementation, evidence, and tooling are under `intent-parser-rebuild/` on `work/dail-parser-rebuild`.', '',
        '## Outcome', '',
        f'The new GrammarForge parser produces **{exact:,} confirmed exact outcomes**, compared with the published baseline of **58,941**: **{counts["gains"]:,} recovered failures**, **{counts["regressions"]:,} old-pass regressions**, and a net gain of **{net:,}**. All **64,800 original result IDs** have a recorded status. The **64,018 completed saved replies** were replayed through the final parser, application layer, and scorer. The other **782** records explicitly lack a completed reply; their existing runaway-reply judgments are retained with provenance, without claiming a new parser measurement.', '',
        'The exact outcomes below use the benchmark\'s final-state comparison: database arrays are compared without ordering, while scalar types and every field/value remain significant. Operation sequence order is preserved. These are offline saved-response measurements; no model inference was performed.', '',
        '| Measurement | Result |', '| --- | ---: |',
        '| Cohort result IDs accounted for | 64,800 |',
        f'| Completed replies replayed | {counts["replayed"]:,} |',
        f'| Original unavailable replies | {counts["inaccessible_reply"]:,} |',
        f'| New exact outcomes | {exact:,} |',
        f'| Measured failures | {counts["failed"]:,} |',
        f'| Remaining records, including unavailable replies | {remaining:,} |',
        f'| Recovered baseline failures | {counts["gains"]:,} |',
        f'| Old-pass regressions | {counts["regressions"]:,} |',
        f'| Wrong edits newly applied | {counts["newly_applied_wrong"]:,} |',
        f'| Previously applied wrong effects changed | {counts.get("changed_wrong_effect", 0):,} |', '',
        'Sources: [final replay summary](results/final/summary.json), [corpus coverage](corpus/coverage.json), and [judgment reconciliation](results/final/review/judgment-coverage.json). The replay has one row per cohort ID; the unavailable rows have `new_exact: null`, not a fabricated pass or failure.', '',
        '## Implementation and semantic decisions', '',
        'The recognizer was authored from a new grammar and implementation. It compiles `dail.grammar` with the actual GrammarForge runtime, pinned to upstream commit `45f3081fbd6e0bd6b5ca26a1acc25d2820527243`. The runtime and its exact ReactionForge dependency are vendored with hashes. The old recognizer is used only by the replay runner for independent baseline comparison; it is not called by the new parser.', '',
        'The grammar defines operation names, optional labels, all complete role orders, recursive groups, paths, typed values, assignments, collection removals, and bounded complete no-op statements. Recognition returns typed operations or complete alternative interpretations. The separate application adapter resolves ambiguous roles against the current starting state and rejects materially different valid edits. Only after applying the sequence does the scorer consult the expected JSON.', '',
        'The parser input allowlist contains the reply, starting state, array identity declarations, and transport completion status. Task instructions, expected state, requested output format, model identity, previous score, and manual labels are excluded. The existing application policy is retained: strict identity/edit rules first, then the previously reviewed whole-record/list and positional fallback rules for the complete sequence.', '',
        'Compatibility checks caught and corrected three potential changes in meaning: a bare numeric selector in a typed path must not become a numeric-looking string ID; quoted components in a textual path preserve the textual selector codec; and inline text escapes must decode exactly as the existing codec specifies. Header text remains literal. An apparent 49-trial improvement from the wrong numeric-selector interpretation was explicitly rejected and retained in the audit trail.', '',
        'Textual scalar paths share dot/slash boundaries, including mixed paths. Quoting and percent escapes protect literal punctuation. Explicit grouped components retain their component boundaries, and prefixed typed scalar selectors retain numeric literal syntax. This context distinction preserves the benchmark\'s established numeric selector semantics. See [grammar and codec rules](GRAMMAR.md), [source provenance](vendor/grammar-forge/provenance.json), and the [rejected selector-change evidence](checks/superseded-selector-interpretation.json).', '',
        '## Regressions and conservative boundaries', '',
        f'The final **{counts["regressions"]} regressions** are explicitly reviewed. The terminal-period copy replies name the existing sentence `Rowan carries messages between Bramble village and nearby farms.` through an unquoted path component. The old parser joined the final dot into the identity. The new textual delimiter rule treats it as a separator and rejects. A quoted component or percent escape expresses the identity unambiguously, but the saved receipt is not rewritten. These remain labeled `correct_unparsed`, and the regression count is not hidden.', '',
        'A grammar-readable reply can still ask for the wrong operation, target, or value. All newly applied wrong edits remain failed outcomes and have current manual judgments. Unusual prose, competing commands, unresolved ambiguity, malformed values, and replies requiring a case-specific repair remain outside recovery. Existing completed-blank handling is preserved as a separate transport-confirmed policy, not inferred from missing output.', '',
        '## Manual judgment coverage', '',
        f'There is exactly one current manual judgment for each of the **{counts["failed"]:,} measured failures**, plus **782** separately identified retained judgments for unavailable replies. The combined roster contains exactly **{remaining:,} unique IDs**. All **{counts["gains"]:,} recovered passes** have separate reviewed records, and every available changed failure or new regression has an evidence-bound review. There are **zero pending reviews of available changed outcomes**.', '',
        f'Of the measured failures, **{review["fresh_failure_reviews"]:,}** have fresh current-evidence reviews and **{review["retained_existing_judgments"]:,}** retain still-supported case-specific judgments. Retention is labeled explicitly. Each fresh review is bound to the saved reply hash and attempted effect hash. Repeated identical reply/state/effect combinations share a manually inspected interpretation, with a distinct record for every result ID.', '',
        'The complete rosters are [measured failures](results/final/review/manual-judgments.jsonl), [all current judgments including unavailable records](results/final/review/all-current-judgments.jsonl), [reviewed recovered passes](results/final/review/reviewed-passes.jsonl), and [unavailable prior judgments](results/final/review/unreplayed-existing-judgments.jsonl). The [review method](reviews/README.md) describes provenance and integrity gates.', '',
    ]
    for heading, labels in [('Failed, leave alone', review['failed_leave_alone']),
                            ('Remaining labels', review['remaining_labels'])]:
        lines += [f'### {heading}', '', '| Label | Measured failures | Unavailable prior judgment | Combined |', '| --- | ---: | ---: | ---: |']
        for label in labels:
            measured = labels[label]
            unavailable = review['unavailable_prior_labels'].get(label, 0)
            if measured or unavailable or heading == 'Failed, leave alone':
                lines.append(f'| `{label}` | {measured:,} | {unavailable:,} | {measured + unavailable:,} |')
        lines.append('')
    lines += ['## Results by configuration', '',
              '| Configuration | Replayed | Exact | Gains | Regressions | Newly applied wrong |',
              '| --- | ---: | ---: | ---: | ---: | ---: |']
    for model, row in sorted(replay['by_model'].items()):
        lines.append(f'| `{model}` | {row.get("replayed", 0):,} | {row.get("exact", 0):,} | {row.get("gains", 0):,} | {row.get("regressions", 0):,} | {row.get("newly_applied_wrong", 0):,} |')
    lines += ['', '## Verification and reproducibility', '',
              '- **15 Node grammar tests passed.**',
              '- **33 Python application, contract, selector, and receipt tests passed.**',
              '- **1,200 canonical reference fixtures passed**: 240 tasks across five presentations. These generated fixtures are not included in the saved-trial totals.',
              '- The review integrity suite and exact roster gates passed; duplicate IDs, stale reviews, missing current judgments, and unreviewed changed outcomes are rejected.',
              '- The pre-existing repository suite ran **1,264 tests**: **1,261 passed**, **one skipped**, **one failure**, and **one error**. The two unsuccessful checks concern a stale evaluator fingerprint and a stale build-evaluator pin in unchanged baseline code. They are recorded rather than suppressed by changing frozen benchmark pins.', '',
              'Evidence: [focused verification](checks/verification.json), [canonical fixtures](checks/reference-formats.json), [pre-existing suite results and unchanged-source proof](checks/baseline-tests.json), and [final replay provenance](results/final/summary.json). Source and corpus hashes bind the final outcomes to this implementation. The independently replayed old implementation differs from the published baseline on 21 previously reviewed percent-escape cases; their published baseline scores are retained and the differences are listed separately.', '',
              'From the repository root:', '', '```sh',
              'node --test intent-parser-rebuild/tests/parser.test.cjs',
              "python -m unittest discover -s intent-parser-rebuild/tests -p 'test_*.py' -v",
              'python intent-parser-rebuild/review.test.py',
              'python intent-parser-rebuild/tests/reference_formats.py',
              'python intent-parser-rebuild/replay.py --output /tmp/dail-full-replay',
              'python intent-parser-rebuild/review.py --replay /tmp/dail-full-replay/replay.jsonl.gz \\',
              '  --overrides intent-parser-rebuild/reviews/overrides.jsonl \\',
              '  --output /tmp/dail-full-replay/review --require-available-complete',
              '```', '',
              'The normalized full corpus is committed and directly reusable. [CORPUS.md](CORPUS.md) documents rebuilding it from the supplied packet and original archives. The full upload SHA-256 is `283d5ae6ec8f913e622b4729e7b08547269bf27c5dc42cce7652cbbcf95f8257`. All 28,056 previously accessible records matched that packet exactly. Historical receipts, prior source implementations, expected states, and frozen benchmark pins were left unchanged.', '',
              '## Outstanding evidence limitation', '',
              'No cohort IDs or completed replies remain unprocessed. The 782 unavailable records cannot be freshly parsed or newly adjudicated from a saved reply because the supplied evidence contains no completed reply for them. Their prior `runaway_reply` judgments remain explicitly marked as retained evidence. Accordingly, the strict all-replies-available flag remains false; full cohort accounting, replay of every eligible reply, and review of every available changed outcome are complete.', '']
    (HERE / 'REPORT.md').write_text('\n'.join(lines))
    print(f'Wrote REPORT.md: {exact:,} exact; {counts["gains"]:,} gains; {counts["regressions"]} regressions; {remaining:,} current judgments')


if __name__ == '__main__':
    main()
