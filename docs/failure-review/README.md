# CSC 592 manual failure review

This review covers the completed replay of `json_dot`, `json_slash`, `literal_line`, `path_list`, and `typed_lines`, replay identifier `4a712c0f1e35f64e112b13ead22bb42f16d4931f26a670bc7bfbd1d96a92198e` (`array-identities-intent-v3`). Retired end-marked lines and other experiments are outside this replay. The [21 newly correct `%20` replies](recovered-passes.jsonl) are passes.

## Progress

| Replay summary | Count |
| --- | ---: |
| Trials | 64,800 |
| Exact | 58,132 |
| Non-passes | 6,668 |
| Non-passes without a usable reply under the replay's selection rule | 1,364 |
| Manually reviewed | 6,668 |
| Remaining | 0 |

The [identity rosters](roster/) reconcile all 6,668 non-passes across nine configurations. The [scope totals](scope.json) include counts by model and output format. The replay's usable-reply flag describes which records were parsed. It carries no manual verdict.

The archive copy of Luna's `s17_large_integers__copy__path_list` trial (`full_paths`, result `1042c8b292370c4a8c14a12a6d9ec7b0fd5bb8a112e00627e6a12ecc06b17a37`) records an error with no reply. The canonical receipt under the same result ID is complete and exact. It counts once as a pass.

The [hosted refusal follow-up](follow-ups/luna-none-refusal.json) returned the exact edit on a new attempt. A [second attempt](follow-ups/luna-none-refusal-confirmation.json) confirmed it. Follow-ups are separate observations from the frozen replay.

The [Qwen 9B timeout follow-up](follow-ups/9b-m-follow-up.json) completed under the original limits. It clearly said to leave the state unchanged, and the intent parser rejected the prose.

The [Qwen 4B follow-up](follow-ups/4b-follow-up.json) hit the original context limit again. A separate diagnostic run with 20,480 context tokens and a 240-second budget completed. Its reply asked to change the story guidance on a task that required leaving the state unchanged.

The three follow-ups now occupy the normal result slots for their trial IDs. The frozen review still points to separately preserved originals. The Qwen 4B replacement is marked as a diagnostic result and is excluded from comparisons under the original setup.

| Model configuration | Exact | Non-passes | No usable reply |
| --- | ---: | ---: | ---: |
| `2b` · Qwen 2B Q8 | 4,717 | 2,483 | 340 |
| `4b` · Qwen 4B Q8 | 6,123 | 1,077 | 293 |
| `9b-s` · Qwen 9B Q4_K_S | 6,453 | 747 | 15 |
| `9b-m` · Qwen 9B Q4_K_M | 6,196 | 1,004 | 111 |
| `vl8b` · Qwen VL 8B Q4_K_M | 6,048 | 1,152 | 604 |
| `perchance` · Perchance Text Generator | 7,136 | 64 | 0 |
| `sol` · GPT Sol | 7,196 | 4 | 0 |
| `luna-medium` · GPT Luna, reasoning medium | 7,167 | 33 | 0 |
| `luna-none` · GPT Luna, reasoning off | 7,096 | 104 | 1 |

## Completed blank replies

The new intent evaluator configuration reads an empty or invisible-only text reply as an empty patch when the answer call completed normally. A blank reply leaves the starting state as-is and passes intent scoring only when that state is the expected final state. Strict formatting still rejects blank replies. Applying this rule to the frozen replay adds 580 exact results, for 58,712 of 64,800 (90.60%). The gains are 556 for Qwen VL 8B, 23 for Qwen 9B Q4_K_M, and one for Luna with reasoning off. Compile new definitions with the current evaluator configuration to enable the rule. The prior pinned definitions still use their original scoring, as do the table above and the review annotations.

## Find a case

Use `result_id` to find the saved receipt. The `model_config`, `case_id`, and `variant_id` fields distinguish the model, explicit-edit task and requested output format, and input presentation and self-review setting. The `original_status` is copied from the saved receipt. `replay_id` identifies the offline replay. The review files contain annotations, with the raw task, starting state, replies, and benchmark scores in the saved evidence.

From the repository root, use [the query script](query.py) to look up an annotation or count judgments by model and format. The script reads the saved manual annotations.

```sh
python docs/failure-review/query.py --result 83dcda50e417
python docs/failure-review/query.py --label correct_unparsed --group model_config --group output_format
python docs/failure-review/query.py --current
python docs/failure-review/query.py --current --label correct_unparsed --group repair_group
```

## Replies on tasks that expected no change

| Primary label | Frozen failures | Example |
| --- | ---: | --- |
| `correct_prose_noop` | 760 | “No change is needed. The task describes a documentation style …” |
| `correct_noop` | 476 | A response consisting of `no-change`, or a separately presented `[]` following a final-answer heading. These replies are candidates for parser recovery. |
| `wrong_noop` | 1,287 | The reply tries to append the documentation observation to the story guidance. |

The three labels apply only to tasks whose expected state equals the starting state. The 19 rejected replies that explicitly wrote existing values back to the same fields remain `correct_unparsed`. The 65 disallowed writes that would preserve the same state remain `state_equivalent_disallowed_edit`. The 580 completed blanks have their own label and pass under the later blank-reply rule. The counts refer to the frozen replay. The Qwen 9B and Qwen 4B follow-ups are recorded separately.

## Replaying whole-record and list edits

The revised intent evaluator tries the existing rules first. If an edit is rejected, it can now replace an existing array or array element and use an in-range numeric position when the path has no matching identity. Both readings use the saved starting state and the same final-state comparison. Existing valid edits use their original interpretation. This replay uses the frozen five-format parser with the new application rules.

The [replay transitions](follow-ups/relaxed-edit-replay.jsonl) record a result ID, its previous judgment, and the current judgment or pass. They include all 171 trials in the former disallowed-edit group and any other trial whose parser or exact-match outcome changed. The current query applies these transitions, the completed-blank rule, and the three saved replacement runs.

Of the 171, 139 pass and 32 move to correct but unparsed. There are 27 with text the parser still cannot read as a complete patch and five with paths it cannot resolve. One additional no-op reply passes because its numeric change is zero. The validator now applies 63 other wrong edits and 157 other wrong no-op edits, and the resulting states still fail. Another 165 retain their failures with a different rejection reason. This replay brought the tally to 58,853 exact and 5,947 failures across 64,800 trials.

The [single-rule candidate review](follow-ups/unparsed-rule-candidates.md) groups the 617 replies that were correct but unparsed before the literal path fix. Use the current query to see which groups still have failures.

The intent path reader now keeps the literal text of a component once the grammar has found its boundaries. Previously valid percent escapes still decode, and strict format scoring retains its original rules. The [literal-path replay](follow-ups/literal-path-replay.jsonl) adds 88 passes, bringing the tally to 58,941 exact and 5,859 failures. There are 529 correct but unparsed replies.

## Review rules

Use one [primary label](taxonomy.json) and optional tags per trial. Read the task, starting state, reply, and relevant run evidence, and write down what the reply specifies before opening the expected result. Preserve ambiguity even if one interpretation matches the expected result. Compare the described state change using the case's unordered-array convention.

- Two unlabeled paths with two plausible source and destination assignments are `correct_ambiguous` if one assignment is right. If neither is right, use `ambiguous_no_correct_reading`.
- An exact quoted replacement value followed by stray punctuation can be `correct_unparsed`. A complete, clear edit in plain English can also qualify.
- An explicit no-op when a change was required is `wrong_edit` with `missing_edit`. A claim like “I updated the inventory” is `no_edit_specified`.
- Use generation evidence to distinguish a completed blank, a cutoff, uncontrolled output, and an execution failure. A missing bracket alone gives no evidence of truncation. In a reviewed retry chain, only the canonical trial receives an annotation.

Checkpoint counts include only trials with a case-specific manual judgment. Leave unreviewed trials out of the annotations.

## Resume a review batch

The workspace packet reader uses the local `five-format-review-index` built during reconciliation. Receipt paths stay in the local index. The committed roster and annotation files identify everything by result ID.

1. Use `failure-review-batch.py list` to find pending cases. Filter by `--model` and `--case` as needed.
2. Use `failure-review-batch.py blind --case PREFIX --limit 24`. Read each reply with its task, initial state, and run evidence. Use `reply --trial N` to inspect an entire partial call where the packet shows excerpts.
3. After recording your interpretation, use `failure-review-batch.py expected` to compare it with the saved expected-state change. Keep the same packet open until recording the batch.
4. Write the packet position, taxonomy label, comma-delimited tags, and explanation separated by pipes. You can list multiple individually inspected positions separated by commas when the same judgment and case-specific explanation apply. Use `failure-review-batch.py record --submitted FILE --batch N` to save the explicit judgments by trial ID.
5. Run `validate-five-format-review.py` against the committed roster and all batch files. Refresh this summary and push the batch. Add `--require-complete` to verify final coverage.

## Manual checkpoints

- [Batch 001](batch-001.jsonl) covers the four Sol trials. Three were `correct_unparsed` and one was `wrong_edit`. The batch covers two literal-line trials, one path-list trial, and one typed-lines trial.
- [Batch 002](batch-002.jsonl) covers all 33 GPT Luna trials with medium reasoning. Two were `correct_unparsed` and 31 were `wrong_edit`.
- [Batch 003](batch-003.jsonl) covers eight Perchance trials. Two were `correct_unparsed` and six were `wrong_edit`.
- [Batch 004](batch-004.jsonl) covers 13 Qwen 2B trials. Seven were `wrong_edit` and six were `runaway_reply`.
- [Batch 005](batch-005.jsonl) covers seven Qwen 2B trials and one GPT Luna trial with reasoning off. Four were `wrong_edit`, three were `state_equivalent_disallowed_edit`, and one was `blank_reply`. The new label distinguishes an unsupported operation that would preserve the expected state from a recoverable, permitted edit.
- [Batch 006](batch-006.jsonl) covers 22 Qwen 2B trials. Review packets group shared tasks and starting states and display every reply and its run evidence before revealing expected state changes.
- [Batch 007](batch-007.jsonl) covers 3 trials (`2b`).
- [Batch 008](batch-008.jsonl) covers 34 trials (`2b`).
- [Batch 009](batch-009.jsonl) covers 7 trials (`2b`).
- [Batch 010](batch-010.jsonl) covers 21 trials (`2b`).
- [Batch 011](batch-011.jsonl) covers 20 trials (`2b`).
- [Batch 012](batch-012.jsonl) covers 7 trials (`2b`).
- [Batch 013](batch-013.jsonl) covers 18 trials (`2b`).
- [Batch 014](batch-014.jsonl) covers 20 trials (`2b`).
- [Batch 015](batch-015.jsonl) covers 17 trials (`2b`).
- [Batch 016](batch-016.jsonl) covers 18 trials (`2b`).
- [Batch 017](batch-017.jsonl) covers 23 trials (`2b`).
- [Batch 018](batch-018.jsonl) covers 20 trials (`2b`).
- [Batch 019](batch-019.jsonl) covers 19 trials (`2b`).
- [Batch 020](batch-020.jsonl) covers 7 trials (`2b`).
- [Batch 021](batch-021.jsonl) covers 19 trials (`2b`).
- [Batch 022](batch-022.jsonl) covers 25 trials (`2b`).
- [Batch 023](batch-023.jsonl) covers 19 trials (`2b`).
- [Batch 024](batch-024.jsonl) covers 9 trials (`2b`).
- [Batch 025](batch-025.jsonl) covers 27 trials (`2b`).
- [Batch 026](batch-026.jsonl) covers 12 trials (`2b`).
- [Batch 027](batch-027.jsonl) covers 24 trials (`2b`).
- [Batch 028](batch-028.jsonl) covers 10 trials (`2b`).
- [Batch 029](batch-029.jsonl) covers 24 trials (`2b`).
- [Batch 030](batch-030.jsonl) covers 13 trials (`2b`).
- [Batch 031](batch-031.jsonl) covers 33 trials (`2b`).
- [Batch 032](batch-032.jsonl) covers 29 trials (`2b`).
- [Batch 033](batch-033.jsonl) covers 23 trials (`2b`).
- [Batch 034](batch-034.jsonl) covers 24 trials (`2b`).
- [Batch 035](batch-035.jsonl) covers 19 trials (`2b`).
- [Batch 036](batch-036.jsonl) covers 22 trials (`2b`).
- [Batch 037](batch-037.jsonl) covers 13 trials (`2b`).
- [Batch 038](batch-038.jsonl) covers 23 trials (`2b`).
- [Batch 039](batch-039.jsonl) covers 26 trials (`2b`).
- [Batch 040](batch-040.jsonl) covers 26 trials (`2b`).
- [Batch 041](batch-041.jsonl) covers 24 trials (`2b`).
- [Batch 042](batch-042.jsonl) covers 8 trials (`2b`).
- [Batch 043](batch-043.jsonl) covers 24 trials (`2b`).
- [Batch 044](batch-044.jsonl) covers 21 trials (`2b`).
- [Batch 045](batch-045.jsonl) covers 7 trials (`2b`).
- [Batch 046](batch-046.jsonl) covers 23 trials (`2b`).
- [Batch 047](batch-047.jsonl) covers 21 trials (`2b`).
- [Batch 048](batch-048.jsonl) covers 6 trials (`2b`).
- [Batch 049](batch-049.jsonl) covers 24 trials (`2b`).
- [Batch 050](batch-050.jsonl) covers 19 trials (`2b`).
- [Batch 051](batch-051.jsonl) covers 25 trials (`2b`).
- [Batch 052](batch-052.jsonl) covers 15 trials (`2b`).
- [Batch 053](batch-053.jsonl) covers 26 trials (`2b`).
- [Batch 054](batch-054.jsonl) covers 19 trials (`2b`).
- [Batch 055](batch-055.jsonl) covers 22 trials (`4b`, `9b-m`, `9b-s`).
- [Batch 056](batch-056.jsonl) covers 15 trials (`9b-m`).
- [Batch 057](batch-057.jsonl) covers 17 trials (`9b-m`, `9b-s`, `luna-none`, `vl8b`).
- [Batch 058](batch-058.jsonl) covers 18 trials (`2b`, `vl8b`).
- [Batch 059](batch-059.jsonl) covers 13 trials (`2b`, `4b`, `luna-none`).
- [Batch 060](batch-060.jsonl) covers 14 trials (`luna-none`, `vl8b`).
- [Batch 061](batch-061.jsonl) covers 23 trials (`2b`).
- [Batch 062](batch-062.jsonl) covers 22 trials (`2b`).
- [Batch 063](batch-063.jsonl) covers 27 trials (`2b`).
- [Batch 064](batch-064.jsonl) covers 8 trials (`2b`).
- [Batch 065](batch-065.jsonl) covers 20 trials (`2b`).
- [Batch 066](batch-066.jsonl) covers 22 trials (`2b`).
- [Batch 067](batch-067.jsonl) covers 3 trials (`2b`).
- [Batch 068](batch-068.jsonl) covers 22 trials (`2b`).
- [Batch 069](batch-069.jsonl) covers 25 trials (`2b`).
- [Batch 070](batch-070.jsonl) covers 24 trials (`2b`).
- [Batch 071](batch-071.jsonl) covers 28 trials (`2b`).
- [Batch 072](batch-072.jsonl) covers 16 trials (`2b`).
- [Batch 073](batch-073.jsonl) covers 23 trials (`2b`).
- [Batch 074](batch-074.jsonl) covers 15 trials (`2b`).
- [Batch 075](batch-075.jsonl) covers 22 trials (`2b`).
- [Batch 076](batch-076.jsonl) covers 21 trials (`2b`).
- [Batch 077](batch-077.jsonl) covers 7 trials (`2b`).
- [Batch 078](batch-078.jsonl) covers 21 trials (`2b`).
- [Batch 079](batch-079.jsonl) covers 19 trials (`2b`).
- [Batch 080](batch-080.jsonl) covers 16 trials (`vl8b`).
- [Batch 081](batch-081.jsonl) covers 32 trials (`vl8b`).
- [Batch 082](batch-082.jsonl) covers 49 trials (`vl8b`).
- [Batch 083](batch-083.jsonl) covers 40 trials (`vl8b`).
- [Batch 084](batch-084.jsonl) covers 25 trials (`vl8b`).
- [Batch 085](batch-085.jsonl) covers 36 trials (`vl8b`).
- [Batch 086](batch-086.jsonl) covers 37 trials (`vl8b`).
- [Batch 087](batch-087.jsonl) covers 37 trials (`vl8b`).
- [Batch 088](batch-088.jsonl) covers 45 trials (`vl8b`).
- [Batch 089](batch-089.jsonl) covers 37 trials (`vl8b`).
- [Batch 090](batch-090.jsonl) covers 36 trials (`vl8b`).
- [Batch 091](batch-091.jsonl) covers 37 trials (`vl8b`).
- [Batch 092](batch-092.jsonl) covers 14 trials (`vl8b`).
- [Batch 093](batch-093.jsonl) covers 54 trials (`vl8b`).
- [Batch 094](batch-094.jsonl) covers 39 trials (`vl8b`).
- [Batch 095](batch-095.jsonl) covers 41 trials (`vl8b`).
- [Batch 096](batch-096.jsonl) covers 18 trials (`vl8b`).
- [Batch 097](batch-097.jsonl) covers 18 trials (`vl8b`).
- [Batch 098](batch-098.jsonl) covers 16 trials (`vl8b`).
- [Batch 099](batch-099.jsonl) covers 18 trials (`vl8b`).
- [Batch 100](batch-100.jsonl) covers 6 trials (`vl8b`).
- [Batch 101](batch-101.jsonl) covers 18 trials (`vl8b`).
- [Batch 102](batch-102.jsonl) covers 18 trials (`vl8b`).
- [Batch 103](batch-103.jsonl) covers 29 trials (`vl8b`).
- [Batch 104](batch-104.jsonl) covers 13 trials (`vl8b`).
- [Batch 105](batch-105.jsonl) covers 30 trials (`vl8b`).
- [Batch 106](batch-106.jsonl) covers 12 trials (`9b-s`).
- [Batch 107](batch-107.jsonl) covers 44 trials (`9b-s`).
- [Batch 108](batch-108.jsonl) covers 40 trials (`9b-s`).
- [Batch 109](batch-109.jsonl) covers 12 trials (`9b-s`).
- [Batch 110](batch-110.jsonl) covers 42 trials (`9b-s`).
- [Batch 111](batch-111.jsonl) covers 32 trials (`9b-s`).
- [Batch 112](batch-112.jsonl) covers 26 trials (`9b-s`).
- [Batch 113](batch-113.jsonl) covers 18 trials (`4b`, `9b-m`).
- [Batch 114](batch-114.jsonl) covers 13 trials (`4b`, `9b-m`).
- [Batch 115](batch-115.jsonl) covers 8 trials (`9b-s`).
- [Batch 116](batch-116.jsonl) covers 28 trials (`9b-s`).
- [Batch 117](batch-117.jsonl) covers 35 trials (`9b-s`).
- [Batch 118](batch-118.jsonl) covers 30 trials (`9b-s`).
- [Batch 119](batch-119.jsonl) covers 27 trials (`9b-s`).
- [Batch 120](batch-120.jsonl) covers 24 trials (`9b-s`).
- [Batch 121](batch-121.jsonl) covers 12 trials (`9b-s`).
- [Batch 122](batch-122.jsonl) covers 12 trials (`9b-s`).
- [Batch 123](batch-123.jsonl) covers 12 trials (`9b-s`).
- [Batch 124](batch-124.jsonl) covers 12 trials (`9b-s`).
- [Batch 125](batch-125.jsonl) covers 12 trials (`9b-s`).
- [Batch 126](batch-126.jsonl) covers 12 trials (`9b-s`).
- [Batch 127](batch-127.jsonl) covers 11 trials (`9b-s`).
- [Batch 128](batch-128.jsonl) covers 18 trials (`9b-s`).
- [Batch 129](batch-129.jsonl) covers 12 trials (`9b-s`).
- [Batch 130](batch-130.jsonl) covers 16 trials (`9b-m`).
- [Batch 131](batch-131.jsonl) covers 12 trials (`9b-m`).
- [Batch 132](batch-132.jsonl) covers 30 trials (`9b-m`).
- [Batch 133](batch-133.jsonl) covers 26 trials (`9b-m`).
- [Batch 134](batch-134.jsonl) covers 31 trials (`9b-m`).
- [Batch 135](batch-135.jsonl) covers 23 trials (`9b-m`).
- [Batch 136](batch-136.jsonl) covers 28 trials (`9b-m`).
- [Batch 137](batch-137.jsonl) covers 24 trials (`9b-m`).
- [Batch 138](batch-138.jsonl) covers 28 trials (`9b-m`).
- [Batch 139](batch-139.jsonl) covers 21 trials (`9b-m`).
- [Batch 140](batch-140.jsonl) covers 24 trials (`9b-m`).
- [Batch 141](batch-141.jsonl) covers 23 trials (`9b-m`).
- [Batch 142](batch-142.jsonl) covers 23 trials (`9b-m`).
- [Batch 143](batch-143.jsonl) covers 21 trials (`9b-m`).
- [Batch 144](batch-144.jsonl) covers 22 trials (`perchance`).
- [Batch 145](batch-145.jsonl) covers 19 trials (`perchance`).
- [Batch 146](batch-146.jsonl) covers 15 trials (`perchance`).
- [Batch 147](batch-147.jsonl) covers 23 trials (`luna-none`).
- [Batch 148](batch-148.jsonl) covers 23 trials (`luna-none`).
- [Batch 149](batch-149.jsonl) covers 27 trials (`luna-none`).
- [Batch 150](batch-150.jsonl) covers 15 trials (`luna-none`).
- [Batch 151](batch-151.jsonl) covers 26 trials (`2b`).
- [Batch 152](batch-152.jsonl) covers 22 trials (`2b`).
- [Batch 153](batch-153.jsonl) covers 25 trials (`2b`).
- [Batch 154](batch-154.jsonl) covers 26 trials (`2b`).
- [Batch 155](batch-155.jsonl) covers 28 trials (`2b`).
- [Batch 156](batch-156.jsonl) covers 26 trials (`2b`).
- [Batch 157](batch-157.jsonl) covers 25 trials (`2b`).
- [Batch 158](batch-158.jsonl) covers 28 trials (`2b`).
- [Batch 159](batch-159.jsonl) covers 28 trials (`2b`).
- [Batch 160](batch-160.jsonl) covers 27 trials (`2b`).
- [Batch 161](batch-161.jsonl) covers 25 trials (`2b`).
- [Batch 162](batch-162.jsonl) covers 27 trials (`2b`).
- [Batch 163](batch-163.jsonl) covers 29 trials (`2b`).
- [Batch 164](batch-164.jsonl) covers 15 trials (`2b`).
- [Batch 165](batch-165.jsonl) covers 10 trials (`2b`).
- [Batch 166](batch-166.jsonl) covers 16 trials (`2b`).
- [Batch 167](batch-167.jsonl) covers 10 trials (`2b`).
- [Batch 168](batch-168.jsonl) covers 4 trials (`2b`).
- [Batch 169](batch-169.jsonl) covers 26 trials (`9b-s`).
- [Batch 170](batch-170.jsonl) covers 11 trials (`9b-s`).
- [Batch 171](batch-171.jsonl) covers 24 trials (`9b-s`).
- [Batch 172](batch-172.jsonl) covers 17 trials (`9b-s`).
- [Batch 173](batch-173.jsonl) covers 26 trials (`9b-s`).
- [Batch 174](batch-174.jsonl) covers 9 trials (`9b-s`).
- [Batch 175](batch-175.jsonl) covers 21 trials (`9b-s`).
- [Batch 176](batch-176.jsonl) covers 22 trials (`9b-s`).
- [Batch 177](batch-177.jsonl) covers 8 trials (`9b-s`).
- [Batch 178](batch-178.jsonl) covers 27 trials (`9b-s`).
- [Batch 179](batch-179.jsonl) covers 26 trials (`9b-s`).
- [Batch 180](batch-180.jsonl) covers 27 trials (`9b-s`).
- [Batch 181](batch-181.jsonl) covers 17 trials (`9b-s`).
- [Batch 182](batch-182.jsonl) covers 25 trials (`vl8b`).
- [Batch 183](batch-183.jsonl) covers 22 trials (`vl8b`).
- [Batch 184](batch-184.jsonl) covers 22 trials (`vl8b`).
- [Batch 185](batch-185.jsonl) covers 24 trials (`vl8b`).
- [Batch 186](batch-186.jsonl) covers 28 trials (`vl8b`).
- [Batch 187](batch-187.jsonl) covers 26 trials (`vl8b`).
- [Batch 188](batch-188.jsonl) covers 30 trials (`vl8b`).
- [Batch 189](batch-189.jsonl) covers 29 trials (`vl8b`).
- [Batch 190](batch-190.jsonl) covers 31 trials (`vl8b`).
- [Batch 191](batch-191.jsonl) covers 30 trials (`vl8b`).
- [Batch 192](batch-192.jsonl) covers 28 trials (`vl8b`).
- [Batch 193](batch-193.jsonl) covers 30 trials (`vl8b`).
- [Batch 194](batch-194.jsonl) covers 29 trials (`vl8b`).
- [Batch 195](batch-195.jsonl) covers 11 trials (`vl8b`).
- [Batch 196](batch-196.jsonl) covers 29 trials (`9b-m`).
- [Batch 197](batch-197.jsonl) covers 31 trials (`9b-m`).
- [Batch 198](batch-198.jsonl) covers 30 trials (`9b-m`).
- [Batch 199](batch-199.jsonl) covers 31 trials (`9b-m`).
- [Batch 200](batch-200.jsonl) covers 21 trials (`9b-m`).
- [Batch 201](batch-201.jsonl) covers 26 trials (`9b-m`).
- [Batch 202](batch-202.jsonl) covers 28 trials (`9b-m`).
- [Batch 203](batch-203.jsonl) covers 29 trials (`9b-m`).
- [Batch 204](batch-204.jsonl) covers 25 trials (`9b-m`).
- [Batch 205](batch-205.jsonl) covers 28 trials (`9b-m`).
- [Batch 206](batch-206.jsonl) covers 28 trials (`9b-m`).
- [Batch 207](batch-207.jsonl) covers 31 trials (`9b-m`).
- [Batch 208](batch-208.jsonl) covers 32 trials (`9b-m`).
- [Batch 209](batch-209.jsonl) covers 25 trials (`9b-m`).
- [Batch 210](batch-210.jsonl) covers 22 trials (`9b-m`).
- [Batch 211](batch-211.jsonl) covers 42 trials (`9b-m`).
- [Batch 212](batch-212.jsonl) covers 37 trials (`9b-m`).
- [Batch 213](batch-213.jsonl) covers 5 trials (`9b-m`).
- [Batch 214](batch-214.jsonl) covers 25 trials (`9b-m`).
- [Batch 215](batch-215.jsonl) covers 17 trials (`9b-m`).
- [Batch 216](batch-216.jsonl) covers 13 trials (`9b-m`).
- [Batch 217](batch-217.jsonl) covers 36 trials (`9b-m`).
- [Batch 218](batch-218.jsonl) covers 38 trials (`9b-m`).
- [Batch 219](batch-219.jsonl) covers 19 trials (`9b-m`).
- [Batch 220](batch-220.jsonl) covers 35 trials (`4b`).
- [Batch 221](batch-221.jsonl) covers 26 trials (`4b`).
- [Batch 222](batch-222.jsonl) covers 30 trials (`4b`).
- [Batch 223](batch-223.jsonl) covers 38 trials (`2b`).
- [Batch 224](batch-224.jsonl) covers 33 trials (`2b`).
- [Batch 225](batch-225.jsonl) covers 40 trials (`2b`).
- [Batch 226](batch-226.jsonl) covers 37 trials (`2b`).
- [Batch 227](batch-227.jsonl) covers 40 trials (`2b`).
- [Batch 228](batch-228.jsonl) covers 28 trials (`2b`).
- [Batch 229](batch-229.jsonl) covers 35 trials (`2b`).
- [Batch 230](batch-230.jsonl) covers 38 trials (`2b`).
- [Batch 231](batch-231.jsonl) covers 42 trials (`2b`).
- [Batch 232](batch-232.jsonl) covers 42 trials (`2b`).
- [Batch 233](batch-233.jsonl) covers 46 trials (`2b`).
- [Batch 234](batch-234.jsonl) covers 43 trials (`2b`).
- [Batch 235](batch-235.jsonl) covers 45 trials (`2b`).
- [Batch 236](batch-236.jsonl) covers 42 trials (`2b`).
- [Batch 237](batch-237.jsonl) covers 48 trials (`2b`).
- [Batch 238](batch-238.jsonl) covers 49 trials (`2b`).
- [Batch 239](batch-239.jsonl) covers 45 trials (`2b`).
- [Batch 240](batch-240.jsonl) covers 44 trials (`2b`).
- [Batch 241](batch-241.jsonl) covers 21 trials (`2b`).
- [Batch 242](batch-242.jsonl) covers 30 trials (`4b`).
- [Batch 243](batch-243.jsonl) covers 25 trials (`4b`).
- [Batch 244](batch-244.jsonl) covers 30 trials (`4b`).
- [Batch 245](batch-245.jsonl) covers 32 trials (`4b`).
- [Batch 246](batch-246.jsonl) covers 19 trials (`4b`).
- [Batch 247](batch-247.jsonl) covers 28 trials (`4b`).
- [Batch 248](batch-248.jsonl) covers 26 trials (`4b`).
- [Batch 249](batch-249.jsonl) covers 11 trials (`4b`).
- [Batch 250](batch-250.jsonl) covers 29 trials (`4b`).
- [Batch 251](batch-251.jsonl) covers 24 trials (`4b`).
- [Batch 252](batch-252.jsonl) covers 26 trials (`4b`).
- [Batch 253](batch-253.jsonl) covers 26 trials (`4b`).
- [Batch 254](batch-254.jsonl) covers 25 trials (`4b`).
- [Batch 255](batch-255.jsonl) covers 27 trials (`4b`).
- [Batch 256](batch-256.jsonl) covers 42 trials (`4b`).
- [Batch 257](batch-257.jsonl) covers 43 trials (`4b`).
- [Batch 258](batch-258.jsonl) covers 42 trials (`4b`).
- [Batch 259](batch-259.jsonl) covers 38 trials (`4b`).
- [Batch 260](batch-260.jsonl) covers 43 trials (`4b`).
- [Batch 261](batch-261.jsonl) covers 46 trials (`4b`).
- [Batch 262](batch-262.jsonl) covers 44 trials (`4b`).
- [Batch 263](batch-263.jsonl) covers 48 trials (`4b`).
- [Batch 264](batch-264.jsonl) covers 28 trials (`4b`).
- [Batch 265](batch-265.jsonl) covers 27 trials (`4b`).
- [Batch 266](batch-266.jsonl) covers 28 trials (`4b`).
- [Batch 267](batch-267.jsonl) covers 25 trials (`4b`).
- [Batch 268](batch-268.jsonl) covers 29 trials (`4b`).
- [Batch 269](batch-269.jsonl) covers 30 trials (`4b`).
- [Batch 270](batch-270.jsonl) covers 29 trials (`4b`).
- [Batch 271](batch-271.jsonl) covers 23 trials (`4b`).
- [Batch 272](batch-272.jsonl) covers 19 trials (`4b`).

### Totals for the reviewed trials

| Grouping | Counts |
| --- | --- |
| Primary label | `wrong_edit` 3,253, `correct_unparsed` 1,821, `runaway_reply` 782, `blank_reply` 580, `state_equivalent_disallowed_edit` 171, `correct_ambiguous` 35, `no_edit_specified` 18, `ambiguous_no_correct_reading` 5, `refusal` 1, `run_error` 1, `truncated_reply` 1. |
| Model configuration | `2b` 2,483, `vl8b` 1,152, `4b` 1,077, `9b-m` 1,004, `9b-s` 747, `luna-none` 104, `perchance` 64, `luna-medium` 33, `sol` 4. |
| Output format | `typed_lines` 2,083, `literal_line` 1,672, `path_list` 1,567, `json_slash` 765, `json_dot` 581. |
