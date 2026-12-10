# Recovery continuation — December 10, 2026

## Published checkpoints

The interrupted follow-up left its implementation, full replay, and reviewed
outcomes in the previous working directory, but did not publish them. This
continuation preserves that work on top of GitHub branch head
`54dcf47276a05dd2c49c9fdf815102f7b30b1f7c`, including all existing manual no-op
scoring decisions.

- `9cbbab9fd5ab9945eef319fc9423fe227c53ad51`: parser, state resolution,
  replay helpers, and focused tests.
- `10dd025191a70a6b72b4018677200ddee72c86c9`: complete recovered replay,
  reports, and reconciled raw and adjusted judgments.
- `dc14b7f6c61b9388ff8b63cb1f74954f47c375ab`: independent integrity audit,
  fresh identical replay, and corrected reproduction instructions.
- `4462bde9b1651c6815479f137b78e390635408ef`: completed focused validation
  results and logs while the broad suite was still running.

The recovered report records 115 additional exact parser results, 114 additional
credited passes, and zero new regressions. These are the previous run's recorded
measurements. Independent source and evidence reviews found no material defect.
A fresh replay reproduced the entire compressed 64,800-row outcome file
byte-for-byte in 81.57 seconds: 64,018 completed replies, 782 explicitly
unavailable replies, and zero parser-worker failures. The integrity and
reproduction records are under `checks/recovery-integrity.json` and
`checks/recovery-reproduction.json`.

The missing `checks/recovery-validation.json` has been reconstructed from real
test runs. The 23 grammar tests, 41 focused Python tests, eight review tests,
and 1,200 reference fixtures passed. The broad repository suite completed all
1,264 tests: 1,261 passed, one skipped, one failure, and one error. Its two
unsuccessful evaluator-pin checks match the original baseline exactly; all 23
relevant baseline source hashes remain unchanged. There are no new failure
identifiers or storage-related test errors. Parser and test source hashes also
remained unchanged throughout validation. The final validation record and full
synthetic test log accompany this completed continuation.

The report's reproduction commands now include the manual-score overlay step.
`EVIDENCE.md` now points to the committed corpus before showing the historical
external-checkout references, avoiding the stale missing-corpus handoff.

Continuation status: the interrupted follow-up is complete, independently
verified, and published with its evidence. All available changed outcomes have
current reviews. The exclusions for manually credited no-op answers are
preserved. Broader recovery conventions for the remaining 138 actionable cases
remain outside this measured change, as documented in `RECOVERY_REPORT.md`.
