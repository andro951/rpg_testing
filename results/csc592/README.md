# Structured Data Modification benchmark results

These datasets accompany the study *Optimizing Language Model Interfaces for Structured Data Modification*. A **trial** is one saved outcome for one case, model configuration, and test setup. A measured pass requires the resulting state to match the reference. Manual failure labels explain what happened, but are not measured passes.

| Experiment | Data | Scope |
| --- | --- | --- |
| Explicit state edits (Phase 1) | [Corpus, replay and review](explicit-structured/) | 200 direct edits and 40 no-op controls, analyzed separately. |
| Observation-driven edits (Phase 2) | [Frozen results, labels and coverage follow-up](observation/) | Changes inferred from narrative context. The custom formats and RFC JSON Patch baseline are scored and reported separately. |
| Explicit edits using Python | [Scores, receipts, and labels](explicit-python/) | Two Python interfaces on the same 240 cases per model: using documented helpers or mutating a supplied state directly. |

Browse the [rebuilt results tables](tables/), including per-model summaries, all setup scores, and tied best settings. Published accuracy is exact matches out of the full planned roster; trials without a scorable reply count as failures, including documented and assumed runaways. Historical score files retain their original verdicts and evidence status. Run python results/csc592/build_tables.py from the repository root to regenerate them. The [optional Phase 1 RFC importer](import_phase1_rfc.py) rebuilds the baseline evidence CSV when the original archives and saved follow-up directory are available.

Open [browse.html](browse.html) in Chrome or Edge from a cloned or downloaded copy. Select the `csc592` folder to inspect scores and available source replies, or select a historical result directory containing `model-id/case-id.json` records. The viewer runs offline. The Phase 2 [source receipts](observation/source-receipts/) are stored beside the separate score and label datasets.

Open [setup-coverage.csv](setup-coverage.csv) for the counts by model and setup. `python verify_study.py` checks the canonical trial keys and coverage without running a model. Run python verify_source_receipts.py in this folder to verify that every available Phase 2 score has a matching saved source reply.

## Evidence boundaries

- The Phase 1 replay lists all 64,800 planned identities. The 782 unavailable source replies have prior reviewed runaway labels; they are not newly replayed scores. The original replay and the separate reviewed no-op adjustments are versioned separately.
- The Phase 2 paper-era custom replay and its semantic audit are a frozen snapshot. The later coverage reconciliation does not rewrite the historical verdicts or audit counts. The rebuilt tables use the full roster for both the frozen audit view and the current results.
- Historical source artifacts retain their own scoring, input assumptions, and model names. Do not combine them with current results or count retried infrastructure failures twice.
- Model outputs are data. Do not execute saved Python directly. The verification scripts read manifests and results without making provider requests.

For the prompt-builder smoke check, run `python -m prompt_builder --list`. To compile fixtures without inference, run `python -m prompt_builder --output build/prompt-suite`. Run the repository regression suite with `python -m unittest discover -s tests -v`.
