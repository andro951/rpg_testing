# Single-rule candidates for the 617 correct but unparsed replies

The [trial index](unparsed-rule-candidates.jsonl) assigns each `correct_unparsed` result ID from this snapshot to one candidate rule or to leftovers. Each candidate was tested independently on the saved reply and starting state. The resulting state had to equal the saved expected state. **556 trials** met that check under one candidate rule. **61** are leftovers. The [later literal-path fix](literal-path-replay.jsonl) accepted all 88 replies in the Unicode group.

| Rule | Trials | Rejection and proposed handling |
| --- | ---: | --- |
| `unicode_selector` | 88 | Unquoted Unicode in bracketed paths, such as `[values,café]`. Read the literal character as part of the selector. |
| `mixed_path_separators` | 81 | A slash path has a dotted component, such as `/profile.tags/"quiet"`. Try dot boundaries if the literal component fails and only one path resolves. |
| `root_prefix` | 80 | A path begins with the display marker `root` or `<root>`. Remove the marker when it does not name a real field. |
| `missing_set` | 59 | The reply gives a bracketed path and explicit JSON value, such as `[settings, enabled]: true`. Treat this assignment form as `set`. |
| `quoted_scalar` | 41 | A path quotes a primitive ID, such as `"5"` for numeric 5. Use the uniquely matching scalar when the quoted string itself has no match. |
| `percent_in_path` | 34 | A path still contains percent escapes inside a segment, sometimes inside quotes. Decode once within the segment if the literal identity has no match. |
| `unique_short_transfer_source` | 31 | Copy or move names only the source element, as in `copy u2 -> archive`. Resolve it only when exactly one array member has that identity. |
| `spaces_in_bare_dot_selector` | 30 | An unquoted multiword selector in a dot-path command was split. Read its text within the operation's existing path boundary. |
| `spaces_in_grouped_selector` | 28 | A bracketed component such as `A length of spare twine` was split at spaces. Keep the text inside each comma boundary together. |
| `explicit_json_under_typed_label` | 18 | A recognized typed header has a mismatched but explicit JSON value, such as `object: "cloth"` or `null: null`. Parse the complete JSON value using its actual type. |
| `json_string_value` | 18 | A literal-line command uses `json:` with a complete JSON string. Decode the string without changing the value. |
| `remove_with_selector_after_colon` | 10 | A remove command writes the collection before the colon and the selected member after it, such as `remove [reserve]: "town-b"`. Use the value as the member selector. |
| `inline_field_assignment` | 7 | A set command writes the selected record, field name, and value as separate colon-delimited pieces. Treat the field as the final path component. |
| `cumulative_path` | 5 | Successive components repeat the path already supplied, such as `[teams, teams.red, members, b]`. Strip only the exact prefix already provided. |
| `final_dot_in_escaped_selector` | 4 | A partially encoded selector ends with a visible period. Preserve that written period in the selector when the resulting identity resolves. |
| `missing_outer_path_quote` | 4 | A JSON path's inner selector closes with an escaped quote, and the enclosing JSON string lacks its final quote. Restore the outer delimiter at the next field boundary. |
| `bracket_index` | 3 | A dot path uses a numeric bracket index, such as `known_facts[0]`. Read it as a list position. |
| `explicit_final_block` | 3 | A review reply has a single, explicitly labeled final or corrected command. Read the complete command after that heading. |
| `missing_json_open_brace` | 2 | The first operation in a JSON array lacks its opening brace. Restore it only when the array begins directly with an operation field and the resulting patch parses. |
| `stray_opening_path_quote` | 2 | A slash path has a stray inner quote immediately before a simple identifier. Read the identifier as a bare segment. |
| `stray_slash_selector_quote` | 2 | A complete quoted slash-path selector has one extra closing quote. Drop the duplicate delimiter at the end of that path. |
| `unescaped_inner_path_quotes` | 2 | Balanced, quoted path selectors are embedded without JSON escaping. Escape the inner selector quotes so the outer JSON string can parse. |
| `leading_verdict` | 1 | A standalone review verdict precedes a complete command. Remove the verdict line when the rest is a complete patch. |
| `repeated_append_value` | 1 | An append contains the same quoted value twice, divided by a colon. Use one value when the two decoded values are identical. |
| `trailing_period` | 1 | A period appears outside a complete quoted value. Remove the external punctuation. |
| `typed_value_same_line` | 1 | A typed value follows the path on the same line. Accept the value header at that boundary. |

The 61 leftovers include review prose without a clearly labeled command, competing patches, and replies that combine multiple syntax or path problems. The index preserves their IDs for a separate review.
