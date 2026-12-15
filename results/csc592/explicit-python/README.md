# Explicit-edit executable Python comparison

This follow-on measures whether a model produces Python that performs one specified data mutation. It does not measure inference from story observations. The two arms are `python` (documented helper functions) and `python-direct` (direct mutation of an in-memory Python dictionary/list state). Nine model configurations share the same 240 cases per arm and configuration: 200 explicit edits and 40 no-op controls. Report those groups separately.

## File layout

- `hosted/` and `local/`: one active receipt and measured outcome per arm, model and case; per-model exact-state score tables; manually reviewed failure labels.
- `LABELS.md`: human judgment definitions. These do not change measured accuracy.
- The measured result requires execution followed by exact comparison with the reference state under the versioned identity and array-order rules. The candidate process receives its starting state and, for the helper arm, its runtime helper bindings. The expected state stays outside execution.
- Code is extracted as saved or from a single outer Python fence (including a missing closing fence where there are no additional fences). Prose extraction and syntax repairs used for review are not measured executions.
- Infrastructure-only retries are recorded in provenance without double-counting attempts. A genuinely wrong or incomplete answer is not retried just because it failed. Runaway generation under the prescribed context is a model outcome if documented as such, not a transport failure.
- Raw model text is research data, not a command to run on a developer machine. Use the isolated scorer to replay completed Python replies.

## Local model keys

| Key | Exact checkpoint configuration |
|---|---|
| vl8b | Qwen3-VL-8B-Instruct-Q4_K_M |
| 9b-s | Qwen3.5-9B-Q4_K_S |
| 9b-m | Qwen3.5-9B-Q4_K_M |
| 4b | Qwen3.5-4B-Q8_0 |
| 2b | Qwen3.5-2B-Q8_0 |

Fixed evaluator reference: `7dcb797271edabf69e35c7679bbcddfc18674e74`. Perchance is evaluated as a hosted service; the checkpoint does not identify its underlying model. Report measured latency or cost only if supported by audited receipts.

## Results and verification

`comparison.csv` compares both arms for all nine configurations. The measured corpus covers all 4,320 planned trials, with 3,238 exact resulting states and 1,082 individually labeled failures. The 13 documented local context-exhaustion runaways are model failures, not infrastructure failures. One verified Perchance infrastructure retry replaced its interrupted receipt in the canonical set. The per-trial records retain the provenance of that replacement.

Run `python verify_coverage.py .` from this directory to verify unique coverage, receipt digests and the one-to-one match between measured failures and audited labels. This command reads records but does not run model-generated code.

## Single-component helper paths

The [corrected comparison](comparison-single-path.csv) adds 282 verified helper-arm recoveries. A bare typed scalar is a path with one component, so `copy(["reserve", "item-83"], "items")` is equivalent to the same call with `["items"]` as its destination. Lists and tuples still carry multiple components; dots and slashes inside a bare field are not separators. Stable IDs are still required for array element selection.

The [audit](helper-path-audit.csv) accounts for all 1,082 original failures and retains their existing case-by-case manual labels. It replays supported literal helper programs with a bounded interpreter, not arbitrary Python. It recovered all 175 single-component destination cases and 107 of 111 string-path cases. The other four encoded multiple components in one dotted or slash string, which the one-component correction does not interpret. The direct Python arm is unchanged. Of the 761 original helper failures, 119 were outside the literal interpreter's scope and 12 did not have complete replies; those did not receive a new execution verdict. The original measured scores and manual review files are preserved above. Corrected overall score: 3,520/4,320 (81.48%); this is verified recovery, not a new full execution of either arm.


## Shared compatibility replay

This separately versioned replay checks all 4,320 saved trials without making model calls. The original execution judgments and the previous single-component helper score remain available and are not rewritten. In both arms, the bounded interpreter exposes the names true, false and null as Python values. It does not alter strings, keys, comments, or response extraction. An ordinary local name can still be bound explicitly. In the helper arm, stable IDs may also be expressed as one-key objects naming the declared ID field or as a declared field/ID pair. If a literal key does not resolve, dot/slash spellings must resolve to one existing path. A separate collection and selector is accepted for Remove, Copy and Move. Collection-only selections, positional guesses, ambiguous paths, partial selectors and incorrect final states still fail. The normalization functions never see the expected state.

| Arm | Prior direct edits | Compatibility direct edits | No-op controls (unchanged) |
| --- | ---: | ---: | ---: |
| Helper Python | 1,368 / 1,800 (76.00%) | 1,518 / 1,800 (84.33%) | 313 / 360 |
| Direct Python | 1,484 / 1,800 (82.44%) | 1,491 / 1,800 (82.83%) | 355 / 360 |

The helper gained 88 explicit path/argument recoveries and 62 literal-alias recoveries; direct Python gained seven literal-alias recoveries. All previously exact helper programs were checked without changing their resulting state. No previously successful direct response referenced any of the new names; introducing the aliases therefore preserves all those scores. The direct arm evaluates every reply for alias references, replays policy-sensitive replies in the bounded interpreter, and retains original evidence for cases unaffected by the alias change, missing replies, and unsupported programs. Six direct programs now execute but leave the supplied state unchanged; their edits were made to detached data and remain failures. Neither arm gained a passing no-op control or a newly applied wrong mutation.

The [compatibility comparison](comparison-compatibility.csv) and [case audit](compatibility-audit.csv) retain the original and prior verdicts and the replay disposition. This measures robustness on the saved generations after an interface change; it is not a fresh experiment using updated prompts or evidence of a general reliability guarantee. Verify from the repo root with python results/csc592/explicit-python/replay_compatibility.py --check.
