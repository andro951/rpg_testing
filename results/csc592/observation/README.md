# Observation task evidence

The observation tests asked models to infer what changed from successive narrative messages and then express an update. These are separate from both the explicit-edit benchmark and the executable-Python follow-on.

- **custom-frozen/** preserves the 42,175 available custom-format trials and all 9,016 matching semantic failure judgments from the paper's scored snapshot. It reports 33,159 exact resulting states. Missing replies are not scored as wrong; the original planned denominator was 44,928. The historical gap ledger records what was known at the earlier retry checkpoint.
- **custom-follow-up/** reconciles that frozen gap roster against later archived scores and receipts still present on the original workstation. It adds 1,738 available outcomes, 1,077 exact, without changing any of the original rows. The new rows are additional measured outcomes, not additional manual failure labels. Do not apply the original semantic-audit counts or hypothetical recovery percentage to the combined data.
- **rfc-json-patch-frozen/** is a separate scored baseline: 9,984 slots, 9,677 available, 4,541 exact. It is not pooled with the custom formats.

The December 14 follow-up found 1,015 custom slots with no available scored reply: 700 with no matching result or attempt found in the inspected sources, 245 watchdog interruptions after long generations, and 70 with prior runaway dispositions. Watchdog timeouts alone do not establish that the model response was a runaway. The missing rows are not claims that cases were deliberately canceled or that the model answered incorrectly.

Run `python verify_follow_up.py` in this directory to verify that follow-up cases are unique and exactly match the original frozen gap roster. This check does not make provider calls or regrade replies.
