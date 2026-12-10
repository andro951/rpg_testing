# Replay data

## Current committed corpus and results

The external-checkout references below describe the original handoff. The
normalized corpus is now committed under [`corpus/`](corpus/):
`replies.jsonl.gz` accounts for all 64,800 trial IDs, with 64,018 completed saved
replies and 782 explicitly unavailable replies. `cases.json.gz` supplies the
starting states, declared identities, and independently scored expected states.
The original uploaded archive hashes and selection provenance are retained in
the corpus coverage metadata. See [CORPUS.md](CORPUS.md) for reproduction.

The latest recovery replay is under [`results/recovery/`](results/recovery/),
with current raw and manually adjusted judgment rosters in its `review/`
directory. The previous rebuild remains frozen under `results/final/`.
See [RECOVERY_REPORT.md](RECOVERY_REPORT.md) for the measured comparison and
[CONTINUATION.md](CONTINUATION.md) for the interrupted-work publication record.

## Original rebuild evidence brief

Use the full saved explicit-edit cohort for the one-hour rebuild. It contains 64,800 trials across nine configurations and five retained output formats, with the three previously reviewed replacement runs in their normal slots. The baseline after the literal-path fix was 58,941 exact outcomes and 5,859 remaining failures. Retired end-marked lines and separate observation or standard JSON Patch runs belong to different cohorts.

- The [portable starter set](starter/) contains the 617 saved replies from the single-rule review, including the 88 that pass after the literal path fix. Use it for quick iteration while preparing the full replay.
- `starter/cases.json.gz` maps case IDs to starting JSON, array identity declarations, and expected final JSON. `starter/replies.jsonl.gz` contains result IDs, model and variant IDs, selected replies, requested formats, and baseline outcomes.
- The full corpus remains in the benchmark checkouts below. Use a Pro thread with access to those files to complete the full verification. The GitHub ZIPs cover a subset of these explicit-edit trials plus several separate cohorts.

Use the starting state, array identity information, and reply as parser inputs. Keep the task and expected state on the scoring and manual-review side. The output format is useful for reporting and strict-format comparisons.

## Existing judgments and diagnostics

Start with the [manual failure review](../docs/failure-review/README.md), [taxonomy](../docs/failure-review/taxonomy.json), and [rejection-rule groups](../docs/failure-review/follow-ups/unparsed-rule-candidates.md). The rule groups are diagnostic evidence for designing general grammar behavior. Their 617-trial snapshot predates the 88 literal-path passes. The current baseline has 529 trials labeled `correct_unparsed`.

From the repository root:

~~~sh
python docs/failure-review/query.py --current --rows
python docs/failure-review/query.py --current --label correct_unparsed --group repair_group
~~~

The frozen review preserves the original counts and earlier manual labels. `--current` applies the saved follow-ups and completed replays. Keep the underlying evidence linked by `result_id` when recording the next judgment.

## Full receipts and other cohorts

- The [published raw evidence archives](../results/csc592-completed-20261209/README.md) contain the December 9 snapshot. Its earlier-model ZIPs cover part of the explicit-edit group. The separate observation, JSON Patch, and bracket-path archives are useful supplementary material, with their coverage described in the [snapshot manifest](../results/csc592-completed-20261209/snapshot-manifest.json).
- On the benchmark machine, the companion `five-format-review-index/` directory in the failure-review workspace maps result IDs to full saved receipts. For the complete raw corpus, find the model directories under `results/` in the sibling checkouts `csc592-study-7a45024e` and `csc592-local-justified-20261117` for local models and Perchance. Hosted results are under `results/` and `.local/openai-study/luna-none-results/` in `csc592-revised-20261117`. Search the receipt filenames by full result ID.

Report any inaccessible or withheld reply explicitly. Keep it accounted for in the roster and preserve the evidence needed to revisit it.
