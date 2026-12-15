# Observation task evidence

The observation tests asked models to infer what changed from successive narrative messages and then express an update. These are separate from both the explicit-edit benchmark and the executable-Python follow-on.

- **custom-frozen/** preserves the 42,175 available custom-format trials and all 9,016 matching semantic failure judgments from the paper's scored snapshot. It reports 33,159 exact resulting states. Missing replies are not scored as wrong; the original planned denominator was 44,928. The historical gap ledger records what was known at the earlier retry checkpoint.
- **custom-follow-up/** reconciles that frozen gap roster against later archived scores and receipts still present on the original workstation. It adds 1,739 available outcomes, 1,077 exact, without changing any of the original rows. The only additional manual judgment is for the completed targeted rerun; it is stored separately from the frozen audit. Do not apply the original semantic-audit counts or hypothetical recovery percentage to the combined data.
- **rfc-json-patch-frozen/** is a separate scored baseline: 9,984 slots, 9,677 available, 4,541 exact. It is not pooled with the custom formats.

The December 14 follow-up initially found 1,015 custom slots with no score: 700 without a usable final result, 245 recorded watchdog interruptions, and 70 documented runaways. A watchdog stop alone does not prove a runaway.

Exactly five literal-line cases with self-review off were rerun. One Qwen3-VL 8B case produced a complete reply with the wrong edit; the other three Qwen3-VL 8B cases and the Qwen3.5 4B case stopped at the watchdog again. The completed reply and its manual judgment are included in the follow-up. Of the 1,010 cases with self-review on, 70 were documented runaways and 940 are treated as runaways by assumption only. None were rerun or assigned a score. Original dispositions are retained in the ledger. The frozen and RFC JSON Patch cohorts are unchanged.

Run `python verify_follow_up.py` in this directory to verify that follow-up cases are unique and exactly match the original frozen gap roster. This check does not make provider calls or regrade replies.
