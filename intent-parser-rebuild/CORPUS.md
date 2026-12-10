# Saved replay corpus and execution

The requested cohort contains **64,800** trial slots: nine model configurations,
1,200 retained case/format definitions, and six input/self-review variants.
No model calls are performed by these tools. Raw receipts and historical scoring
are left unchanged.

## Complete canonical input packet

The final user-uploaded `csc592-pro-replay.zip` contains all **64,800 canonical
result IDs**, split into nine model shards, together with 1,200 case definitions,
the current manual judgments, and a manifest. It has 64,018 completed saved
replies and 782 original unavailable outcomes. The three previously reviewed
replacement observations occupy their original result slots. Every reply in the
earlier 28,056-record assembled corpus matches this complete packet exactly.

Current normalized coverage:

| Evidence | Count |
| --- | ---: |
| Known result IDs and recorded input outcomes | 64,800 |
| Completed replies eligible for parser replay | 64,018 |
| Known result IDs with unavailable replies | 782 |
| Missing trial slots or unknown result IDs | 0 |
| Total retained cohort slots | 64,800 |

The complete set of **5,859 current baseline failures** and **58,941 baseline
passes** is represented. Every supplied result ID receives an outcome. The
64,018 completed replies are parsed and scored; the 782 unavailable replies
retain `new_exact: null` and their original evidence status rather than being
invented, repaired, or counted as parser passes. Their existing case-specific
manual judgments remain available separately from the measured parser failures.

The exact input counts and checksums are in `corpus/coverage.json`. Compressed
input files use deterministic gzip timestamps. The complete packet SHA-256 is
`283d5ae6ec8f913e622b4729e7b08547269bf27c5dc42cce7652cbbcf95f8257`.
The earlier partial handoff hash was
`2b018b9053328744cc62258d9ce79a8a7e3a42a67d3ffa11c30eb1eaa4e08df8`.

## Selection and isolation

- The final canonical packet supplies its saved selected replies; its case,
  identity and baseline-label metadata are verified against the frozen suite.
- Full saved receipts supply their captured case and selected patch answer when
  assembling the alternative archive-based corpus.
- Call journals join the retained definitions by an **exact initial prompt**
  match. The last answer call is selected; review prose is never used as an edit.
- A provider-completed final answer captured before a local settlement error is
  usable. Partial provider responses are not promoted to completed replies. This
  preserves the documented canonical result `1042c8b2…` from its raw journal.
- The uploaded packet is accepted only where `reply_status=completed`; missing
  replies retain an explicit unavailable status.
- Existing manual baseline labels and the three reviewed followups define the
  requested comparison baseline. The current Python reference implementation is
  also replayed independently and any disagreement is reported separately. Its
  21 percent-escape disagreements are the documented historical recovered passes.
- Only `reply`, `initial_state`, `array_identities`, and `reply_completed` reach
  the grammar worker. Task, expected state, requested output format, model, prior
  labels, and prior scores are excluded.
- Application runs separately using the reviewed strict-then-relaxed benchmark
  state rules. Expected state is consulted only for final equality scoring.
  Database-array order is ignored; operation order is preserved.
- Each run snapshots the exact grammar, parser, worker and application bytes
  before execution and records both input and source hashes. Changes made during
  another run are reported rather than relabeled as the run's implementation.

## Reproduce

The committed normalized corpus is directly executable:

```sh
python intent-parser-rebuild/replay.py --output intent-parser-rebuild/results/final
```

For the 617-case quick iteration set:

```sh
python intent-parser-rebuild/replay.py --starter --output /tmp/dail-starter-replay
```

To rebuild normalized inputs from the complete canonical packet:

```sh
python intent-parser-rebuild/prepare_corpus.py \
  --replay-evidence /path/to/extracted/csc592-pro-replay \
  --handoff-archive /path/to/csc592-pro-replay.zip
```

To reconstruct the earlier partial checkpoint from public archives and its
indexed review packet:

```sh
python intent-parser-rebuild/prepare_corpus.py \
  --review-evidence /path/to/extracted/rpg_testing/intent-parser-rebuild/review-evidence \
  --handoff-archive /path/to/csc592-pro-handoff.zip
```

Add `--source /path/to/benchmark/results` once per saved receipt directory to
include additional benchmark-machine evidence. Identity conflicts stop corpus
assembly rather than selecting by score. `--max-seconds` bounds replay elapsed
time; rows beyond that limit are explicitly marked not replayed. A full replay
requires all 64,800 result IDs and explicit saved outcome statuses, not merely a
64,800-slot coverage table. The final supplied packet satisfies the ID roster;
the unavailable 782 outcomes remain distinguishable from completed replies.

Audit the final result coverage, state scoring hashes, and source provenance:

```sh
python intent-parser-rebuild/checks/verify_replay.py
```

This writes `results/final/verification.json` and `breakdown.json`, including
counts by model, output presentation, input/self-review variant, operation,
baseline manual label, evidence source, and failure stage.

## Recovery follow-up

The new `results/recovery` snapshot preserves `results/final` and the latter's
manual no-op scoring overlay. Run the current implementation with:

```sh
python intent-parser-rebuild/replay.py \
  --baseline-replay intent-parser-rebuild/results/final/replay.jsonl.gz \
  --output intent-parser-rebuild/results/recovery
```

`--baseline-replay` reuses only the prior legacy-reference fields after verifying
exact corpus hashes, result IDs, and case/model/variant/format/reply metadata.
Every available reply is still recognized, applied, and scored with the current
implementation. It is mutually exclusive with `--skip-baseline`. The immutable
cache path and checksum are recorded in the new summary.

`results/recovery/delta.json` compares against the preceding grammar rebuild;
`summary.json` retains the original historical baseline comparison. The new
manual review gate and the inherited manual-score overlay remain separately
inspectable. See [RECOVERY_REPORT.md](RECOVERY_REPORT.md).
