# Manual judgment reconciliation

Counts apply only to the named replay file; they do not establish full 64,800-trial coverage.

## Failed, leave alone

| Label | Measured failures | Unavailable, prior judgment retained | Combined current judgments |
| --- | ---: | ---: | ---: |
| `ambiguous_no_correct_reading` | 5 | 0 | 5 |
| `correct_ambiguous` | 35 | 0 | 35 |
| `no_edit_specified` | 16 | 0 | 16 |
| `runaway_reply` | 0 | 782 | 782 |
| `wrong_edit` | 1966 | 0 | 1966 |
| `wrong_noop` | 1287 | 0 | 1287 |

## Remaining labels

| Label | Measured failures | Unavailable, prior judgment retained | Combined current judgments |
| --- | ---: | ---: | ---: |
| `correct_noop` | 110 | 0 | 110 |
| `correct_prose_noop` | 475 | 0 | 475 |
| `correct_unparsed` | 230 | 0 | 230 |

## Coverage

- Failed trials: 4124; current manual judgments: 4124.
- Existing judgments retained with provenance: 3991; freshly reviewed failures: 133.
- Recovered passes: 968; explicitly reviewed recovered passes: 968.
- Pending reviews of available changed outcomes: 0.
- Unavailable replay records: 782; those with a prior current failure judgment preserved separately: 782.
- Combined current judgments: 4906 for 4906 known nonpassing or unavailable trial slots; exact ID coverage: True.

Unavailable replies are not newly measured parser failures. Their saved case-specific judgments remain in `unreplayed-existing-judgments.jsonl` and are excluded from the actual failed-replay roster. `all-current-judgments.jsonl` combines both rosters with explicit `new_exact: null`, `actual_outcome_measured: false`, and prior-retention status on unavailable entries.

A pending row is not a fresh manual judgment. Parser diagnostics are retained in replay evidence and never converted to taxonomy labels.
