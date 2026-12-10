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

The recovered report records 115 additional exact parser results, 114 additional
credited passes, and zero new regressions. These are the previous run's recorded
measurements. Independent source and evidence reviews found no material defect.
A fresh replay reproduced the entire compressed 64,800-row outcome file
byte-for-byte in 81.57 seconds: 64,018 completed replies, 782 explicitly
unavailable replies, and zero parser-worker failures. The integrity and
reproduction records are under `checks/recovery-integrity.json` and
`checks/recovery-reproduction.json`.

The missing `checks/recovery-validation.json` is being reconstructed from real
test runs. The 23 grammar tests, 41 focused Python tests, eight review tests,
and 1,200 reference fixtures have passed. The required broad repository suite
is still running. No synthetic receipt, prior replay, or historical judgment
has been rewritten to fill that gap.

The report's reproduction commands now include the manual-score overlay step.
`EVIDENCE.md` now points to the committed corpus before showing the historical
external-checkout references, avoiding the stale missing-corpus handoff.

Continuation scope: complete and verify the interrupted follow-up, publish all
its evidence, preserve the exclusions for manually credited no-op answers, and
leave broader recovery conventions for a separately measured change.
