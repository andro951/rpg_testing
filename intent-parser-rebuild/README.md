# DAIL parser rebuild

## Latest recovery follow-up

See [RECOVERY_REPORT.md](RECOVERY_REPORT.md) for the December 10 follow-up:
115 additional exact parser results, 114 additional credited passes, no new
regressions, and 87 of the 225 actionable unparsed edits recovered. Existing
manual no-op scoring is preserved without duplicate credit.

The interrupted work has been checkpointed to GitHub. See
[CONTINUATION.md](CONTINUATION.md) for publication and independent verification,
including a fresh replay that reproduced the saved outcomes byte-for-byte.

## Implementation and replay deliverables

See the [final report](REPORT.md), [grammar and codec rules](GRAMMAR.md),
[corpus and replay instructions](CORPUS.md), and [manual review method](reviews/README.md).
The original task specification and baseline evidence below are preserved.

## Original rebuild brief

Build a fresh Database AI Intent Language parser in this folder. Start with an empty grammar and a new implementation. Isaac wants the behavior to come from grammar patterns and reusable token rules. The current parser is a reference for benchmark inputs, output contracts, and lessons from the failures. Put the new grammar, parser, tests, replay runner, judgments, and results in this folder on branch `work/dail-parser-rebuild`.

**Time limit: one hour of wall-clock time for implementation, full replay, verification, and handoff.** Establish access to the replay data and an executable grammar harness early. Run the largest general rules against saved replies as soon as they work, and reserve time for the full replay and updated judgments before the deadline. This task uses saved replies and offline fixtures.

## What to build

Recognize the operations this project uses: add or append, remove, move, copy, and update or set. Preserve the meanings of syntax already used by the benchmark, such as a numeric delta versus assignment. Support an explicit empty patch or no-op. Produce a typed operation sequence that the caller can apply to the starting JSON. Keep application and final-state comparison separate from recognition.

- Define character behavior once and compose it into grammar rules. `.` and `/` are the same path delimiter outside quoted text, including in the same path. `,` separates components where the grammar expects a separator. Brackets, parentheses, and braces can create groups where the grammar allows them. Quoted and escaped content stays literal. Field names, IDs, and values can contain accented letters and other Unicode text.
- Use broad, reusable patterns for operation names, optional labels, role order, paths, typed values, and recursive groups. Treat neutral punctuation and formatting as whitespace wherever it carries no structural meaning. Preserve characters that delimit operations, separate roles, or form the contents of a value. Apply the same patterns across output presentations.
- Keep special cases to a minimum. Accept a form when the rules identify one complete edit sequence. If syntax leaves multiple possibilities, use the starting JSON only at that point to resolve roles. For example, a move or copy source selects an element and its destination selects a collection. If the starting state leaves more than one materially different edit possible, reject the reply.
- Leave unusual prose, competing commands, and replies that would require a one-off exception or conflict with a more important rule outside recovery. Some failures that communicated the right information may remain. Ground each recovery rule in the reply and the starting state. Consult the expected final JSON only after applying the parsed edit.

## Use GrammarForge / SignalForge

Use GrammarForge / SignalForge to author the grammar and inspect how the actual tooling works before designing the parser. Start by exercising the real grammar compiler with a tiny grammar. Inspect token definitions and tags, optional terms, groups, repetitions, alternatives, and grammar-level transformations. Put token handling, structural recognition, and supported transformations directly in the grammar wherever the tool can express them. Keep external functions focused on operations that require the starting state and on applying the parsed result.

The verified upstream repository is [andro951/GrammarForge](https://github.com/andro951/GrammarForge). Its current README calls the sibling scripting runtime **ScriptForge** and names **ReactionForge** as its foundation. Use the actual grammar tooling in that project and verify the local tool names before selecting a dependency. Read the [grammar authoring guide](https://github.com/andro951/GrammarForge/blob/main/docs/grammars.md). The benchmark also has a [vendored GrammarForge runtime](../intent-parser-js/GrammarForge/) and an [export example](../intent-parser-js/build-grammar-spec.cjs).

## References

- [CSC592 Research Solution Proposal, DAIL introduction](https://docs.google.com/presentation/d/1SdepC1Fph192CF1RIaHCJib7jj24-AJSaR-KiAF8U-E/edit#slide=id.dail_13). Read slides 14–21, including the [accepted and rejected examples](https://docs.google.com/presentation/d/1SdepC1Fph192CF1RIaHCJib7jj24-AJSaR-KiAF8U-E/edit#slide=id.dail_14), the [ambiguity example](https://docs.google.com/presentation/d/1SdepC1Fph192CF1RIaHCJib7jj24-AJSaR-KiAF8U-E/edit#slide=id.dail_17), and the [token definitions](https://docs.google.com/presentation/d/1SdepC1Fph192CF1RIaHCJib7jj24-AJSaR-KiAF8U-E/edit#slide=id.dail_grammar_3). The deck includes a mixed-separator update, operations with flexible labels and order, and a deliberately ambiguous use of operation words.
- Current grammar [intent-parser-js/intent.grammar](../intent-parser-js/intent.grammar), [JavaScript parser](../intent-parser-js/), [Python parser](../intent_parser/parse.py), [benchmark path adapter](../evaluation/output_formats.py), and [state resolution and application](../evaluation/array_identities_intent.py) at baseline commit `46c9e484`. Read the existing code to understand the interfaces, then author the replacement independently.
- [Saved results and replay instructions](EVIDENCE.md), including how to find each trial and its previous manual judgment.

## Finish and verify

Run the new parser over **all 64,800 trials** in the retained explicit-edit cohort, with a recorded outcome for every trial ID. Score applied edits against the expected final JSON. Include positive and negative checks for the presentation examples, cases with mixed separators and literal punctuation, and genuinely ambiguous replies. Check the old passes for regressions. Check the old failures for newly recovered correct edits and newly applied wrong edits. A reply may contain a clear command that the grammar can read and still produce the wrong state. Count that as a failed trial.

For every remaining failure, publish exactly one current manual judgment keyed by result ID. Use the existing [taxonomy](../docs/failure-review/taxonomy.json) and the earlier manual evidence. Review every changed outcome and new failure against the saved reply, the starting state, and the attempted edit. Retain an existing manual judgment where that evidence still supports it. Parser error strings are diagnostics for the reviewer. Keep a separate reviewed record for outcomes that now pass. Verify the failure roster covers the new replay exactly once per failed trial.

Summarize gains, regressions, wrong edits newly applied, and justified leftovers. Put `wrong_edit`, `wrong_noop`, `runaway_reply`, `correct_ambiguous`, `no_edit_specified`, and `ambiguous_no_correct_reading` under **Failed, leave alone**, with the remaining labels in a second section. Commit the implementation and evidence on this handoff branch. If the one-hour limit is reached with work outstanding, save the completed results and mark the outstanding scope explicitly.
