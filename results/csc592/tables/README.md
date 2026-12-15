# CSC 592 result tables

Rebuilt from saved trial evidence. No model calls or changes to the published Intent verdicts.

All display percentages use scored replies. CSVs also show how much of the planned roster passed. Unavailable replies are never scored failures or silently pooled with answered trials.

For custom formats, Strict requires exact state plus the requested syntax. Special Case additionally permits one outer Markdown fence (untagged, json, text, or jsonpatch, including a missing closing fence). Both are syntax gates over the same saved Intent state verdicts, not independent parser executions or the older slide counts. Review-adjusted Intent applies only the separate published Phase 1 no-op decisions. RFC Patch remains a separate cohort.

## Phase 1: direct edits

| Model | Strict | Special Case | Intent | Unavailable | JSON Patch baseline | Best custom setup |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5 2B | 4,513/5,812 (77.65%) | 4,513/5,812 (77.65%) | 4,705/5,812 (80.95%) | 188 | 46/200 (23.00%) | 185/200 (92.50%) |
| Qwen3.5 4B | 5,494/5,931 (92.63%) | 5,502/5,931 (92.77%) | 5,622/5,931 (94.79%) | 69 | 134/200 (67.00%) | 198/200 (99.00%) |
| Qwen3-VL 8B | 5,352/5,975 (89.57%) | 5,352/5,975 (89.57%) | 5,622/5,975 (94.09%) | 25 | 111/200 (55.50%) | 198/200 (99.00%) |
| Qwen3.5 9B Small | 5,739/5,987 (95.86%) | 5,739/5,987 (95.86%) | 5,815/5,987 (97.13%) | 13 | 184/200 (92.00%) | 198/200 (99.00%) |
| Qwen3.5 9B Medium | 5,728/5,979 (95.80%) | 5,728/5,979 (95.80%) | 5,801/5,979 (97.02%) | 21 | 196/200 (98.00%) | 199/200 (99.50%) |
| Perchance | 4,775/6,000 (79.58%) | 5,896/6,000 (98.27%) | 5,955/6,000 (99.25%) | 0 | 195/200 (97.50%) | 200/200 (100.00%) |
| GPT Luna None | 5,894/6,000 (98.23%) | 5,894/6,000 (98.23%) | 5,946/6,000 (99.10%) | 0 | 199/200 (99.50%) | 200/200 (100.00%) |
| GPT Luna Medium | 5,989/6,000 (99.82%) | 5,989/6,000 (99.82%) | 5,990/6,000 (99.83%) | 0 | 200/200 (100.00%) | 200/200 (100.00%) |
| GPT Sol Medium | 5,996/6,000 (99.93%) | 5,996/6,000 (99.93%) | 5,999/6,000 (99.98%) | 0 | 200/200 (100.00%) | 200/200 (100.00%) |

The JSON Patch baseline is ordinary JSON input, bare instructions, and self-review off. It applies standard positional JSON Patch after the Special Case fence cleanup. It uses the same initial and expected state as the custom-format benchmark in each case. The original archived verdicts are also available in the CSVs. The best custom score is a selected maximum across fully scored 200-case settings. It is not an isolated parser effect. Every tied setup is in the peak CSV.

## Phase 1: no-op controls

| Model | Intent | Review-adjusted Intent | Unavailable |
| --- | --- | --- | --- |
| Qwen3.5 2B | 214/1,048 (20.42%) | 271/1,048 (25.86%) | 152 |
| Qwen3.5 4B | 543/977 (55.58%) | 711/977 (72.77%) | 223 |
| Qwen3-VL 8B | 1,105/1,177 (93.88%) | 1,177/1,177 (100.00%) | 23 |
| Qwen3.5 9B Small | 985/1,198 (82.22%) | 1,184/1,198 (98.83%) | 2 |
| Qwen3.5 9B Medium | 837/1,134 (73.81%) | 951/1,134 (83.86%) | 66 |
| Perchance | 1,199/1,200 (99.92%) | 1,200/1,200 (100.00%) | 0 |
| GPT Luna None | 1,178/1,200 (98.17%) | 1,179/1,200 (98.25%) | 0 |
| GPT Luna Medium | 1,178/1,200 (98.17%) | 1,178/1,200 (98.17%) | 0 |
| GPT Sol Medium | 1,200/1,200 (100.00%) | 1,200/1,200 (100.00%) | 0 |

## Phase 2: observation-driven updates

| Model | Strict | Special Case | Intent | Unavailable | Best complete custom setup | JSON Patch, all setups |
| --- | --- | --- | --- | --- | --- | --- |
| Qwen3.5 4B | 2,395/4,890 (48.98%) | 2,395/4,890 (48.98%) | 2,818/4,890 (57.63%) | 726 | 224/312 (71.79%) | 437/1,114 (39.23%) |
| Qwen3-VL 8B | 2,978/5,533 (53.82%) | 2,978/5,533 (53.82%) | 3,536/5,533 (63.91%) | 83 | 231/312 (74.04%) | 661/1,217 (54.31%) |
| Qwen3.5 9B Small | 2,978/5,546 (53.70%) | 2,978/5,546 (53.70%) | 3,632/5,546 (65.49%) | 70 | 227/312 (72.76%) | 506/1,209 (41.85%) |
| Qwen3.5 9B Medium | 2,861/5,481 (52.20%) | 2,861/5,481 (52.20%) | 3,428/5,481 (62.54%) | 135 | 218/312 (69.87%) | 455/1,145 (39.74%) |
| Perchance | 3,491/5,616 (62.16%) | 4,381/5,616 (78.01%) | 5,021/5,616 (89.41%) | 0 | 298/312 (95.51%) | 633/1,248 (50.72%) |
| GPT Luna None | 4,930/5,616 (87.78%) | 4,930/5,616 (87.78%) | 5,177/5,616 (92.18%) | 0 | 304/312 (97.44%) | 624/1,248 (50.00%) |
| GPT Luna Medium | 5,350/5,616 (95.26%) | 5,350/5,616 (95.26%) | 5,387/5,616 (95.92%) | 0 | 307/312 (98.40%) | 630/1,248 (50.48%) |
| GPT Sol Medium | 5,233/5,616 (93.18%) | 5,233/5,616 (93.18%) | 5,237/5,616 (93.25%) | 0 | 297/312 (95.19%) | 595/1,248 (47.68%) |

Custom observation totals combine the frozen data and the post-freeze follow-up. No-op observations remain part of Phase 2. The chosen setup matrix is not factorial; setting averages are descriptive, not controlled effects.

## Phase 2: potential recovery in the frozen manual audit

| Model | Measured | Correct edit rejected | Correct with supported extra | Hypothetical ceiling |
| --- | --- | --- | --- | --- |
| Qwen3.5 4B | 1,748/3,159 (55.33%) | 202 | 0 | 1,950/3,159 (61.73%) |
| Qwen3.5 9B Medium | 3,428/5,481 (62.54%) | 274 | 0 | 3,702/5,481 (67.54%) |
| Qwen3.5 9B Small | 3,632/5,546 (65.49%) | 183 | 1 | 3,816/5,546 (68.81%) |
| GPT Luna Medium | 5,387/5,616 (95.92%) | 134 | 17 | 5,538/5,616 (98.61%) |
| GPT Luna None | 5,177/5,616 (92.18%) | 205 | 2 | 5,384/5,616 (95.87%) |
| GPT Sol Medium | 5,237/5,616 (93.25%) | 116 | 203 | 5,556/5,616 (98.93%) |
| Qwen3-VL 8B | 3,529/5,525 (63.87%) | 107 | 0 | 3,636/5,525 (65.81%) |
| Perchance | 5,021/5,616 (89.41%) | 188 | 2 | 5,211/5,616 (92.79%) |
| All models | 33,159/42,175 (78.62%) | 1409 | 225 | 34,793/42,175 (82.50%) |

The hypothetical column credits only those two manual categories, assumes no regressions, and is not a measured parser score. The audit denominator is the frozen 42,175 replies, not the combined observation roster.

## Python: explicit edits

| Model | Helper, direct edits | No helper, direct edits | Helper, no-op | No helper, no-op |
| --- | --- | --- | --- | --- |
| Qwen3.5-2B Q8_0 | 24/200 | 4/200 | 0/40 | 35/40 |
| Qwen3.5-4B Q8_0 | 63/200 | 178/200 | 33/40 | 40/40 |
| Qwen3-VL-8B-Instruct Q4_K_M | 117/200 | 167/200 | 40/40 | 40/40 |
| Qwen3.5-9B Small Q4_K_S | 86/200 | 182/200 | 40/40 | 40/40 |
| Qwen3.5-9B Medium Q4_K_M | 67/200 | 159/200 | 40/40 | 40/40 |
| Perchance | 169/200 | 198/200 | 40/40 | 40/40 |
| GPT Luna None | 165/200 | 196/200 | 40/40 | 40/40 |
| GPT Luna Medium | 195/200 | 200/200 | 40/40 | 40/40 |
| GPT Sol Medium | 200/200 | 200/200 | 40/40 | 40/40 |

## Direct-edit and observation results by setting

These are pooled summaries of the tested setups. For per-model rows, use the setting CSVs below. The RFC rows are a separate test arm.

| Cohort | Setting | Value | Strict | Special Case | Intent |
| --- | --- | --- | --- | --- | --- |
| Phase 1 custom | operation | append | 9,802/10,743 (91.24%) | 10,052/10,743 (93.57%) | 10,111/10,743 (94.12%) |
| Phase 1 custom | operation | copy | 9,955/10,759 (92.53%) | 10,205/10,759 (94.85%) | 10,393/10,759 (96.60%) |
| Phase 1 custom | operation | move | 9,849/10,624 (92.71%) | 10,081/10,624 (94.89%) | 10,298/10,624 (96.93%) |
| Phase 1 custom | operation | remove | 10,121/10,774 (93.94%) | 10,312/10,774 (95.71%) | 10,557/10,774 (97.99%) |
| Phase 1 custom | operation | update | 9,753/10,784 (90.44%) | 9,959/10,784 (92.35%) | 10,096/10,784 (93.62%) |
| Phase 1 custom | input | full_paths | 16,633/17,880 (93.03%) | 17,023/17,880 (95.21%) | 17,208/17,880 (96.24%) |
| Phase 1 custom | input | id_keyed_arrays | 16,111/17,876 (90.13%) | 16,561/17,876 (92.64%) | 16,981/17,876 (94.99%) |
| Phase 1 custom | input | normal_json | 16,736/17,928 (93.35%) | 17,025/17,928 (94.96%) | 17,266/17,928 (96.31%) |
| Phase 1 custom | format | json_dot | 9,571/10,783 (88.76%) | 10,432/10,783 (96.74%) | 10,550/10,783 (97.84%) |
| Phase 1 custom | format | json_slash | 10,187/10,780 (94.50%) | 10,455/10,780 (96.99%) | 10,459/10,780 (97.02%) |
| Phase 1 custom | format | literal_line | 10,073/10,776 (93.48%) | 10,073/10,776 (93.48%) | 10,293/10,776 (95.52%) |
| Phase 1 custom | format | path_list | 9,981/10,782 (92.57%) | 9,981/10,782 (92.57%) | 10,466/10,782 (97.07%) |
| Phase 1 custom | format | typed_lines | 9,668/10,563 (91.53%) | 9,668/10,563 (91.53%) | 9,687/10,563 (91.71%) |
| Phase 1 custom | review | off | 24,772/26,914 (92.04%) | 25,323/26,914 (94.09%) | 25,754/26,914 (95.69%) |
| Phase 1 custom | review | on | 24,708/26,770 (92.30%) | 25,286/26,770 (94.46%) | 25,701/26,770 (96.01%) |
| Phase 1 custom | guidance | custom | 49,480/53,684 (92.17%) | 50,609/53,684 (94.27%) | 51,455/53,684 (95.85%) |
| Phase 1 RFC | operation | append | 1,035/1,434 (72.18%) | 1,195/1,434 (83.33%) | n/a |
| Phase 1 RFC | operation | copy | 1,014/1,416 (71.61%) | 1,173/1,416 (82.84%) | n/a |
| Phase 1 RFC | operation | move | 984/1,412 (69.69%) | 1,136/1,412 (80.45%) | n/a |
| Phase 1 RFC | operation | remove | 1,224/1,439 (85.06%) | 1,385/1,439 (96.25%) | n/a |
| Phase 1 RFC | operation | update | 1,173/1,439 (81.51%) | 1,331/1,439 (92.49%) | n/a |
| Phase 1 RFC | input | normal_json | 5,430/7,140 (76.05%) | 6,220/7,140 (87.11%) | n/a |
| Phase 1 RFC | format | json_patch | 5,430/7,140 (76.05%) | 6,220/7,140 (87.11%) | n/a |
| Phase 1 RFC | review | off | 2,708/3,600 (75.22%) | 3,099/3,600 (86.08%) | n/a |
| Phase 1 RFC | review | on | 2,722/3,540 (76.89%) | 3,121/3,540 (88.16%) | n/a |
| Phase 1 RFC | guidance | bare | 2,541/3,545 (71.68%) | 2,938/3,545 (82.88%) | n/a |
| Phase 1 RFC | guidance | explained | 2,889/3,595 (80.36%) | 3,282/3,595 (91.29%) | n/a |
| Phase 2 custom | operation | append | 4,908/6,766 (72.54%) | 5,117/6,766 (75.63%) | 5,937/6,766 (87.75%) |
| Phase 2 custom | operation | copy | 3,854/6,708 (57.45%) | 4,048/6,708 (60.35%) | 4,581/6,708 (68.29%) |
| Phase 2 custom | operation | move | 4,642/6,792 (68.35%) | 4,790/6,792 (70.52%) | 5,539/6,792 (81.55%) |
| Phase 2 custom | operation | no_op | 5,486/8,381 (65.46%) | 5,574/8,381 (66.51%) | 5,740/8,381 (68.49%) |
| Phase 2 custom | operation | remove | 5,189/6,825 (76.03%) | 5,270/6,825 (77.22%) | 6,059/6,825 (88.78%) |
| Phase 2 custom | operation | update | 6,137/8,442 (72.70%) | 6,307/8,442 (74.71%) | 6,380/8,442 (75.57%) |
| Phase 2 custom | input | full_paths | 12,655/17,071 (74.13%) | 13,054/17,071 (76.47%) | 13,226/17,071 (77.48%) |
| Phase 2 custom | input | id_keyed_arrays | 4,760/7,391 (64.40%) | 5,000/7,391 (67.65%) | 5,888/7,391 (79.66%) |
| Phase 2 custom | input | normal_json | 12,801/19,452 (65.81%) | 13,052/19,452 (67.10%) | 15,122/19,452 (77.74%) |
| Phase 2 custom | format | json_dot | 9,443/14,671 (64.37%) | 10,033/14,671 (68.39%) | 11,752/14,671 (80.10%) |
| Phase 2 custom | format | json_slash | 7,768/9,884 (78.59%) | 8,068/9,884 (81.63%) | 8,069/9,884 (81.64%) |
| Phase 2 custom | format | literal_line | 4,880/7,365 (66.26%) | 4,880/7,365 (66.26%) | 5,512/7,365 (74.84%) |
| Phase 2 custom | format | path_list | 2,918/4,841 (60.28%) | 2,918/4,841 (60.28%) | 3,663/4,841 (75.67%) |
| Phase 2 custom | format | typed_lines | 5,207/7,153 (72.79%) | 5,207/7,153 (72.79%) | 5,240/7,153 (73.26%) |
| Phase 2 custom | review | off | 16,747/24,956 (67.11%) | 17,255/24,956 (69.14%) | 19,043/24,956 (76.31%) |
| Phase 2 custom | review | on | 13,469/18,958 (71.05%) | 13,851/18,958 (73.06%) | 15,193/18,958 (80.14%) |
| Phase 2 custom | guidance | short | 26,725/38,298 (69.78%) | 26,725/38,298 (69.78%) | 29,215/38,298 (76.28%) |
| Phase 2 custom | guidance | short_typed | 3,491/5,616 (62.16%) | 4,381/5,616 (78.01%) | 5,021/5,616 (89.41%) |
| Phase 2 RFC | operation | append | n/a | n/a | 205/1,514 (13.54%) |
| Phase 2 RFC | operation | copy | n/a | n/a | 58/1,418 (4.09%) |
| Phase 2 RFC | operation | move | n/a | n/a | 106/1,489 (7.12%) |
| Phase 2 RFC | operation | no_op | n/a | n/a | 1,547/1,852 (83.53%) |
| Phase 2 RFC | operation | remove | n/a | n/a | 1,075/1,493 (72.00%) |
| Phase 2 RFC | operation | update | n/a | n/a | 1,550/1,911 (81.11%) |
| Phase 2 RFC | input | normal_json | n/a | n/a | 4,541/9,677 (46.93%) |
| Phase 2 RFC | format | json_patch | n/a | n/a | 4,541/9,677 (46.93%) |
| Phase 2 RFC | review | off | n/a | n/a | 2,256/4,991 (45.20%) |
| Phase 2 RFC | review | on | n/a | n/a | 2,285/4,686 (48.76%) |
| Phase 2 RFC | guidance | bare | n/a | n/a | 2,273/4,824 (47.12%) |
| Phase 2 RFC | guidance | explained | n/a | n/a | 2,268/4,853 (46.73%) |

## Detailed CSVs

Phase 1 RFC evidence contains normalized trial identities, archived verdicts, the two RFC replay verdicts, and the hashes of the saved receipts. An interrupted trial has no score. The source is the December 8 baseline archives and the later verified saved receipts. The Python comparison uses the saved execution scores, not an output-format gate.

- phase1-custom: [By setting](phase1-custom-settings.csv), [every setup](phase1-custom-setups.csv), [all tied best complete setups](phase1-custom-peaks.csv).
- phase1-rfc: [By setting](phase1-rfc-settings.csv), [every setup](phase1-rfc-setups.csv), [all tied best complete setups](phase1-rfc-peaks.csv).
- phase2-custom: [By setting](phase2-custom-settings.csv), [every setup](phase2-custom-setups.csv), [all tied best complete setups](phase2-custom-peaks.csv).
- phase2-rfc: [By setting](phase2-rfc-settings.csv), [every setup](phase2-rfc-setups.csv), [all tied best complete setups](phase2-rfc-peaks.csv).
- [Cross-phase model comparison](model-comparison.csv), [fixed-input custom format/parser comparison](phase1-fixed-format-parser.csv), [semantic audit](phase2-semantic-audit.csv), and [Python comparison](python-comparison.csv).
- Rebuild from the repository root with: python results/csc592/build_tables.py. Use --check to verify that every generated file is current.
