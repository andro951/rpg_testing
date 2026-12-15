# CSC 592 result tables

Rebuilt from saved trial evidence. No model calls or changes to the published Intent verdicts.

Every accuracy uses exact matches divided by all planned trials in that cohort. Runaways, interrupted trials, and any other planned trial without a scorable reply count as failures. Setups that were never part of the tested roster are not trials. CSVs retain counts of scorable replies and unavailable evidence for provenance, not as alternate accuracy denominators.

For custom formats, Strict requires exact state plus the requested syntax. Special Case additionally permits one outer Markdown fence (untagged, json, text, or jsonpatch, including a missing closing fence). Both are syntax gates over the same saved Intent state verdicts, not independent parser executions or the older slide counts. Review-adjusted Intent applies only the separate published Phase 1 no-op decisions. RFC Patch remains a separate cohort.

## Phase 1: direct edits

| Model | Strict | Special Case | Intent | No scorable reply (in denominator) | JSON Patch baseline | Best custom setup |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5 2B | 4,513/6,000 (75.22%) | 4,513/6,000 (75.22%) | 4,705/6,000 (78.42%) | 188 | 46/200 (23.00%) | 185/200 (92.50%) |
| Qwen3.5 4B | 5,494/6,000 (91.57%) | 5,502/6,000 (91.70%) | 5,622/6,000 (93.70%) | 69 | 134/200 (67.00%) | 198/200 (99.00%) |
| Qwen3-VL 8B | 5,352/6,000 (89.20%) | 5,352/6,000 (89.20%) | 5,622/6,000 (93.70%) | 25 | 111/200 (55.50%) | 198/200 (99.00%) |
| Qwen3.5 9B Small | 5,739/6,000 (95.65%) | 5,739/6,000 (95.65%) | 5,815/6,000 (96.92%) | 13 | 184/200 (92.00%) | 198/200 (99.00%) |
| Qwen3.5 9B Medium | 5,728/6,000 (95.47%) | 5,728/6,000 (95.47%) | 5,801/6,000 (96.68%) | 21 | 196/200 (98.00%) | 199/200 (99.50%) |
| Perchance | 4,775/6,000 (79.58%) | 5,896/6,000 (98.27%) | 5,955/6,000 (99.25%) | 0 | 195/200 (97.50%) | 200/200 (100.00%) |
| GPT Luna None | 5,894/6,000 (98.23%) | 5,894/6,000 (98.23%) | 5,946/6,000 (99.10%) | 0 | 199/200 (99.50%) | 200/200 (100.00%) |
| GPT Luna Medium | 5,989/6,000 (99.82%) | 5,989/6,000 (99.82%) | 5,990/6,000 (99.83%) | 0 | 200/200 (100.00%) | 200/200 (100.00%) |
| GPT Sol Medium | 5,996/6,000 (99.93%) | 5,996/6,000 (99.93%) | 5,999/6,000 (99.98%) | 0 | 200/200 (100.00%) | 200/200 (100.00%) |

The JSON Patch baseline is ordinary JSON input, bare instructions, and self-review off. It applies standard positional JSON Patch after the Special Case fence cleanup. It uses the same initial and expected state as the custom-format benchmark in each case. The original archived verdicts are also available in the CSVs. The best custom score is a selected maximum across all tested 200-case settings. It is not an isolated parser effect. Every tied setup is in the peak CSV.

## Phase 1: no-op controls

| Model | Intent | Review-adjusted Intent | No scorable reply (in denominator) |
| --- | --- | --- | --- |
| Qwen3.5 2B | 214/1,200 (17.83%) | 271/1,200 (22.58%) | 152 |
| Qwen3.5 4B | 543/1,200 (45.25%) | 711/1,200 (59.25%) | 223 |
| Qwen3-VL 8B | 1,105/1,200 (92.08%) | 1,177/1,200 (98.08%) | 23 |
| Qwen3.5 9B Small | 985/1,200 (82.08%) | 1,184/1,200 (98.67%) | 2 |
| Qwen3.5 9B Medium | 837/1,200 (69.75%) | 951/1,200 (79.25%) | 66 |
| Perchance | 1,199/1,200 (99.92%) | 1,200/1,200 (100.00%) | 0 |
| GPT Luna None | 1,178/1,200 (98.17%) | 1,179/1,200 (98.25%) | 0 |
| GPT Luna Medium | 1,178/1,200 (98.17%) | 1,178/1,200 (98.17%) | 0 |
| GPT Sol Medium | 1,200/1,200 (100.00%) | 1,200/1,200 (100.00%) | 0 |

## Phase 2: observation-driven updates

| Model | Strict | Special Case | Intent | No scorable reply (in denominator) | Best custom setup | JSON Patch Special Case, all setups |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5 4B | 2,395/5,616 (42.65%) | 2,395/5,616 (42.65%) | 2,818/5,616 (50.18%) | 726 | 224/312 (71.79%) | 546/1,248 (43.75%) |
| Qwen3-VL 8B | 2,978/5,616 (53.03%) | 2,978/5,616 (53.03%) | 3,536/5,616 (62.96%) | 83 | 234/312 (75.00%) | 593/1,248 (47.52%) |
| Qwen3.5 9B Small | 2,978/5,616 (53.03%) | 2,978/5,616 (53.03%) | 3,632/5,616 (64.67%) | 70 | 227/312 (72.76%) | 897/1,248 (71.88%) |
| Qwen3.5 9B Medium | 2,861/5,616 (50.94%) | 2,861/5,616 (50.94%) | 3,428/5,616 (61.04%) | 135 | 219/312 (70.19%) | 835/1,248 (66.91%) |
| Perchance | 3,491/5,616 (62.16%) | 4,381/5,616 (78.01%) | 5,021/5,616 (89.41%) | 0 | 298/312 (95.51%) | 1,173/1,248 (93.99%) |
| GPT Luna None | 4,930/5,616 (87.78%) | 4,930/5,616 (87.78%) | 5,177/5,616 (92.18%) | 0 | 304/312 (97.44%) | 1,155/1,248 (92.55%) |
| GPT Luna Medium | 5,350/5,616 (95.26%) | 5,350/5,616 (95.26%) | 5,387/5,616 (95.92%) | 0 | 307/312 (98.40%) | 1,211/1,248 (97.04%) |
| GPT Sol Medium | 5,233/5,616 (93.18%) | 5,233/5,616 (93.18%) | 5,237/5,616 (93.25%) | 0 | 297/312 (95.19%) | 1,174/1,248 (94.07%) |

The RFC baseline uses positional [JSON Pointer](https://datatracker.ietf.org/doc/html/rfc6901) and [JSON Patch](https://datatracker.ietf.org/doc/html/rfc6902) against the original saved state. See the [replay audit](../observation/rfc-json-patch-corrected/) for the change from the original scores. Custom observation totals combine the frozen data and the post-freeze follow-up. No-op observations remain part of Phase 2. The chosen setup matrix is not factorial; setting averages are descriptive, not controlled effects.

## Phase 2: potential recovery in the frozen manual audit

| Model | Measured | Correct edit rejected | Correct with supported extra | Hypothetical ceiling |
| --- | --- | --- | --- | --- |
| Qwen3.5 4B | 1,748/5,616 (31.13%) | 202 | 0 | 1,950/5,616 (34.72%) |
| Qwen3.5 9B Medium | 3,428/5,616 (61.04%) | 274 | 0 | 3,702/5,616 (65.92%) |
| Qwen3.5 9B Small | 3,632/5,616 (64.67%) | 183 | 1 | 3,816/5,616 (67.95%) |
| GPT Luna Medium | 5,387/5,616 (95.92%) | 134 | 17 | 5,538/5,616 (98.61%) |
| GPT Luna None | 5,177/5,616 (92.18%) | 205 | 2 | 5,384/5,616 (95.87%) |
| GPT Sol Medium | 5,237/5,616 (93.25%) | 116 | 203 | 5,556/5,616 (98.93%) |
| Qwen3-VL 8B | 3,529/5,616 (62.84%) | 107 | 0 | 3,636/5,616 (64.74%) |
| Perchance | 5,021/5,616 (89.41%) | 188 | 2 | 5,211/5,616 (92.79%) |
| All models | 33,159/44,928 (73.80%) | 1409 | 225 | 34,793/44,928 (77.44%) |

The hypothetical column credits only those two manual categories, assumes no regressions, and is not a measured parser score. Both percentages use the full 44,928-trial roster. The numerators are frozen: of the 42,175 replies scored in that snapshot, 9,016 received manual failure judgments. The 2,753 trials without a scored reply at the freeze contribute no passes here; the current results above include later recovered replies.

## Python: explicit edits

| Model | Helper, direct edits (corrected) | No helper, direct edits | Helper, no-op | No helper, no-op |
| --- | --- | --- | --- | --- |
| Qwen3.5-2B Q8_0 | 79/200 | 4/200 | 0/40 | 35/40 |
| Qwen3.5-4B Q8_0 | 97/200 | 178/200 | 33/40 | 40/40 |
| Qwen3-VL-8B-Instruct Q4_K_M | 165/200 | 167/200 | 40/40 | 40/40 |
| Qwen3.5-9B Small Q4_K_S | 140/200 | 182/200 | 40/40 | 40/40 |
| Qwen3.5-9B Medium Q4_K_M | 132/200 | 159/200 | 40/40 | 40/40 |
| Perchance | 195/200 | 198/200 | 40/40 | 40/40 |
| GPT Luna None | 165/200 | 196/200 | 40/40 | 40/40 |
| GPT Luna Medium | 195/200 | 200/200 | 40/40 | 40/40 |
| GPT Sol Medium | 200/200 | 200/200 | 40/40 | 40/40 |

### Compatibility replay: same JSON literal aliases in both arms

This separate replay uses the saved responses and preserves the earlier comparison above. Helpers also accept explicit equivalent path spellings. No-op controls are separate. See the [replay and per-trial checks](../explicit-python/#shared-compatibility-replay).

| Model | Helper, direct edits | No helper, direct edits | Helper, no-op | No helper, no-op |
| --- | --- | --- | --- | --- |
| Qwen3.5-2B Q8_0 | 98/200 | 4/200 | 0/40 | 35/40 |
| Qwen3.5-4B Q8_0 | 123/200 | 178/200 | 33/40 | 40/40 |
| Qwen3-VL-8B-Instruct Q4_K_M | 183/200 | 171/200 | 40/40 | 40/40 |
| Qwen3.5-9B Small Q4_K_S | 171/200 | 183/200 | 40/40 | 40/40 |
| Qwen3.5-9B Medium Q4_K_M | 162/200 | 160/200 | 40/40 | 40/40 |
| Perchance | 198/200 | 199/200 | 40/40 | 40/40 |
| GPT Luna None | 183/200 | 196/200 | 40/40 | 40/40 |
| GPT Luna Medium | 200/200 | 200/200 | 40/40 | 40/40 |
| GPT Sol Medium | 200/200 | 200/200 | 40/40 | 40/40 |

## Direct-edit and observation results by setting

These are pooled summaries of the tested setups. For per-model rows, use the setting CSVs below. The RFC rows are a separate test arm.

| Cohort | Setting | Value | Strict | Special Case | Intent |
| --- | --- | --- | --- | --- | --- |
| Phase 1 custom | operation | append | 9,802/10,800 (90.76%) | 10,052/10,800 (93.07%) | 10,111/10,800 (93.62%) |
| Phase 1 custom | operation | copy | 9,955/10,800 (92.18%) | 10,205/10,800 (94.49%) | 10,393/10,800 (96.23%) |
| Phase 1 custom | operation | move | 9,849/10,800 (91.19%) | 10,081/10,800 (93.34%) | 10,298/10,800 (95.35%) |
| Phase 1 custom | operation | remove | 10,121/10,800 (93.71%) | 10,312/10,800 (95.48%) | 10,557/10,800 (97.75%) |
| Phase 1 custom | operation | update | 9,753/10,800 (90.31%) | 9,959/10,800 (92.21%) | 10,096/10,800 (93.48%) |
| Phase 1 custom | input | full_paths | 16,633/18,000 (92.41%) | 17,023/18,000 (94.57%) | 17,208/18,000 (95.60%) |
| Phase 1 custom | input | id_keyed_arrays | 16,111/18,000 (89.51%) | 16,561/18,000 (92.01%) | 16,981/18,000 (94.34%) |
| Phase 1 custom | input | normal_json | 16,736/18,000 (92.98%) | 17,025/18,000 (94.58%) | 17,266/18,000 (95.92%) |
| Phase 1 custom | format | json_dot | 9,571/10,800 (88.62%) | 10,432/10,800 (96.59%) | 10,550/10,800 (97.69%) |
| Phase 1 custom | format | json_slash | 10,187/10,800 (94.32%) | 10,455/10,800 (96.81%) | 10,459/10,800 (96.84%) |
| Phase 1 custom | format | literal_line | 10,073/10,800 (93.27%) | 10,073/10,800 (93.27%) | 10,293/10,800 (95.31%) |
| Phase 1 custom | format | path_list | 9,981/10,800 (92.42%) | 9,981/10,800 (92.42%) | 10,466/10,800 (96.91%) |
| Phase 1 custom | format | typed_lines | 9,668/10,800 (89.52%) | 9,668/10,800 (89.52%) | 9,687/10,800 (89.69%) |
| Phase 1 custom | review | off | 24,772/27,000 (91.75%) | 25,323/27,000 (93.79%) | 25,754/27,000 (95.39%) |
| Phase 1 custom | review | on | 24,708/27,000 (91.51%) | 25,286/27,000 (93.65%) | 25,701/27,000 (95.19%) |
| Phase 1 custom | guidance | custom | 49,480/54,000 (91.63%) | 50,609/54,000 (93.72%) | 51,455/54,000 (95.29%) |
| Phase 1 RFC | operation | append | 1,035/1,440 (71.88%) | 1,195/1,440 (82.99%) | n/a |
| Phase 1 RFC | operation | copy | 1,014/1,440 (70.42%) | 1,173/1,440 (81.46%) | n/a |
| Phase 1 RFC | operation | move | 984/1,440 (68.33%) | 1,136/1,440 (78.89%) | n/a |
| Phase 1 RFC | operation | remove | 1,224/1,440 (85.00%) | 1,385/1,440 (96.18%) | n/a |
| Phase 1 RFC | operation | update | 1,173/1,440 (81.46%) | 1,331/1,440 (92.43%) | n/a |
| Phase 1 RFC | input | normal_json | 5,430/7,200 (75.42%) | 6,220/7,200 (86.39%) | n/a |
| Phase 1 RFC | format | json_patch | 5,430/7,200 (75.42%) | 6,220/7,200 (86.39%) | n/a |
| Phase 1 RFC | review | off | 2,708/3,600 (75.22%) | 3,099/3,600 (86.08%) | n/a |
| Phase 1 RFC | review | on | 2,722/3,600 (75.61%) | 3,121/3,600 (86.69%) | n/a |
| Phase 1 RFC | guidance | bare | 2,541/3,600 (70.58%) | 2,938/3,600 (81.61%) | n/a |
| Phase 1 RFC | guidance | explained | 2,889/3,600 (80.25%) | 3,282/3,600 (91.17%) | n/a |
| Phase 2 custom | operation | append | 4,908/6,912 (71.01%) | 5,117/6,912 (74.03%) | 5,937/6,912 (85.89%) |
| Phase 2 custom | operation | copy | 3,854/6,912 (55.76%) | 4,048/6,912 (58.56%) | 4,581/6,912 (66.28%) |
| Phase 2 custom | operation | move | 4,642/6,912 (67.16%) | 4,790/6,912 (69.30%) | 5,539/6,912 (80.14%) |
| Phase 2 custom | operation | no_op | 5,486/8,640 (63.50%) | 5,574/8,640 (64.51%) | 5,740/8,640 (66.44%) |
| Phase 2 custom | operation | remove | 5,189/6,912 (75.07%) | 5,270/6,912 (76.24%) | 6,059/6,912 (87.66%) |
| Phase 2 custom | operation | update | 6,137/8,640 (71.03%) | 6,307/8,640 (73.00%) | 6,380/8,640 (73.84%) |
| Phase 2 custom | input | full_paths | 12,655/17,472 (72.43%) | 13,054/17,472 (74.71%) | 13,226/17,472 (75.70%) |
| Phase 2 custom | input | id_keyed_arrays | 4,760/7,488 (63.57%) | 5,000/7,488 (66.77%) | 5,888/7,488 (78.63%) |
| Phase 2 custom | input | normal_json | 12,801/19,968 (64.11%) | 13,052/19,968 (65.36%) | 15,122/19,968 (75.73%) |
| Phase 2 custom | format | json_dot | 9,443/14,976 (63.05%) | 10,033/14,976 (66.99%) | 11,752/14,976 (78.47%) |
| Phase 2 custom | format | json_slash | 7,768/9,984 (77.80%) | 8,068/9,984 (80.81%) | 8,069/9,984 (80.82%) |
| Phase 2 custom | format | literal_line | 4,880/7,488 (65.17%) | 4,880/7,488 (65.17%) | 5,512/7,488 (73.61%) |
| Phase 2 custom | format | path_list | 2,918/4,992 (58.45%) | 2,918/4,992 (58.45%) | 3,663/4,992 (73.38%) |
| Phase 2 custom | format | typed_lines | 5,207/7,488 (69.54%) | 5,207/7,488 (69.54%) | 5,240/7,488 (69.98%) |
| Phase 2 custom | review | off | 16,747/24,960 (67.10%) | 17,255/24,960 (69.13%) | 19,043/24,960 (76.29%) |
| Phase 2 custom | review | on | 13,469/19,968 (67.45%) | 13,851/19,968 (69.37%) | 15,193/19,968 (76.09%) |
| Phase 2 custom | guidance | short | 26,725/39,312 (67.98%) | 26,725/39,312 (67.98%) | 29,215/39,312 (74.32%) |
| Phase 2 custom | guidance | short_typed | 3,491/5,616 (62.16%) | 4,381/5,616 (78.01%) | 5,021/5,616 (89.41%) |
| Phase 2 RFC | operation | append | 1,023/1,536 (66.60%) | 1,214/1,536 (79.04%) | n/a |
| Phase 2 RFC | operation | copy | 775/1,536 (50.46%) | 942/1,536 (61.33%) | n/a |
| Phase 2 RFC | operation | move | 926/1,536 (60.29%) | 1,109/1,536 (72.20%) | n/a |
| Phase 2 RFC | operation | no_op | 1,513/1,920 (78.80%) | 1,549/1,920 (80.68%) | n/a |
| Phase 2 RFC | operation | remove | 1,019/1,536 (66.34%) | 1,203/1,536 (78.32%) | n/a |
| Phase 2 RFC | operation | update | 1,358/1,920 (70.73%) | 1,567/1,920 (81.61%) | n/a |
| Phase 2 RFC | input | normal_json | 6,614/9,984 (66.25%) | 7,584/9,984 (75.96%) | n/a |
| Phase 2 RFC | format | json_patch | 6,614/9,984 (66.25%) | 7,584/9,984 (75.96%) | n/a |
| Phase 2 RFC | review | off | 3,254/4,992 (65.18%) | 3,737/4,992 (74.86%) | n/a |
| Phase 2 RFC | review | on | 3,360/4,992 (67.31%) | 3,847/4,992 (77.06%) | n/a |
| Phase 2 RFC | guidance | bare | 3,250/4,992 (65.10%) | 3,730/4,992 (74.72%) | n/a |
| Phase 2 RFC | guidance | explained | 3,364/4,992 (67.39%) | 3,854/4,992 (77.20%) | n/a |

## Detailed CSVs

Phase 1 RFC evidence contains normalized trial identities, archived verdicts, the two RFC replay verdicts, and the hashes of the saved receipts. All 110 interrupted trials count as failures. The 109 self-review-on interruptions were not individually classified. The one self-review-off trial was a confirmed Qwen3.5 2B runaway with bare instructions: on s30_duplicate_display_names__no_op the expected response was an empty patch, but the archived receipt contains 19,263 characters of unrelated edits from the only patch call before the 120-second watchdog stopped it. The source is the December 8 baseline archives and the later verified saved receipts. The Python comparison retains original scores and adds the verified single-component helper-path recoveries. The direct Python arm is unchanged.

- phase1-custom: [By setting](phase1-custom-settings.csv), [every setup](phase1-custom-setups.csv), [all tied best setups](phase1-custom-peaks.csv).
- phase1-rfc: [By setting](phase1-rfc-settings.csv), [every setup](phase1-rfc-setups.csv), [all tied best setups](phase1-rfc-peaks.csv).
- phase2-custom: [By setting](phase2-custom-settings.csv), [every setup](phase2-custom-setups.csv), [all tied best setups](phase2-custom-peaks.csv).
- phase2-rfc: [By setting](phase2-rfc-settings.csv), [every setup](phase2-rfc-setups.csv), [all tied best setups](phase2-rfc-peaks.csv).
- [Cross-phase model comparison](model-comparison.csv), [fixed-input custom format/parser comparison](phase1-fixed-format-parser.csv), [semantic audit](phase2-semantic-audit.csv), and [Python comparison](python-comparison.csv).
- Rebuild from the repository root with: python results/csc592/build_tables.py. Use --check to verify that every generated file is current.
