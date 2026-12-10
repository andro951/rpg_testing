# Recovery continuation — December 10, 2026

## Checkpoint 1: recovered implementation and evidence

The interrupted follow-up left its implementation, full replay, and reviewed
outcomes in the previous working directory, but did not publish them. This
checkpoint preserves that work on top of GitHub branch head
`54dcf47276a05dd2c49c9fdf815102f7b30b1f7c`, including all existing manual no-op
scoring decisions.

The recovered report records 115 additional exact parser results, 114 additional
credited passes, and zero new regressions. These are the previous run's recorded
measurements. Independent source review, validation, and a fresh replay are in
progress; their findings will be saved in a subsequent checkpoint.

The missing `checks/recovery-validation.json` is being reconstructed from real
test runs. No synthetic receipt, prior replay, or historical judgment has been
rewritten to fill that gap.

Continuation scope: complete and verify the interrupted follow-up, publish all
its evidence, preserve the exclusions for manually credited no-op answers, and
leave broader recovery conventions for a separately measured change.
