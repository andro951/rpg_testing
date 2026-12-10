# Rejected change requests on no-op tasks

This follow-up reviews the explicit-edit DAIL replay at commit
`f0da83f0ebb16571426aef8b8ec3fe533618a7fc`. **`noop_wrong`** means
the expected state is unchanged, the completed reply clearly requests or
endorses a state change, and the DAIL recognizer rejects the reply.
For example, a reply proposes setting `status` to `blue serif` after
being told how the documentation looks.

## Coverage

The eligible set contained 690 completed replies where the expected and
starting states were equal and the recognizer recorded `parsed: false`.
Replies identical on the same task and starting state were reviewed together
and annotated by individual result ID. The review used 613 reply groups,
with full replies consulted for possible edits, conflicting prose, or unclear
output. Headings, explanations that conclude no change is needed, examples
the reply explicitly rejects, and clear restatements of existing values do
not qualify as requests to change the state.

- **84 trials** in 80 groups receive `noop_wrong`.
- **606 eligible trials** retain their published judgment. Five previously
  labeled `wrong_noop` fall in this group because the text repeats existing
  values or leaves the requested effect unclear.
- The replay separately records 458 completed replies on no-op tasks where
  recognition succeeded and application failed.

| Model | Marked trials |
| --- | ---: |
| 4B | 58 |
| 2B | 25 |
| 9B medium | 1 |
| **Total** | **84** |

## Using the annotations

Join [annotations.jsonl](annotations.jsonl) to the [published judgment file](../all-current-judgments.jsonl)
by `result_id`. Where a match exists, use the follow-up `primary_label`
for this analysis. Each row preserves its prior label and points to the
corresponding reply in the published corpus. The overlay leaves the saved
replies, replay scores, and published judgment file intact.
