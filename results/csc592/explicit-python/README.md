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
