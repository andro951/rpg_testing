# Manual failure labels

These are review judgments, not changes to execution accuracy. Where a narrowly scoped repair reproduced the reference state, the original raw reply and measured result are retained unchanged.

- **correct_rejected_destination_shape:** The destination is explicit, but its argument is not a required path list.
- **correct_rejected_selector:** The intended stable ID can be identified, but is wrapped or placed in an invalid path shape.
- **correct_rejected_singleton_selector:** The reply names a source collection without its only member; that member and the operation uniquely specify the intended edit.
- **correct_rejected_positional_selector:** A numeric position identifies the intended item in the supplied starting array, but the helper contract forbids positional selectors.
- **correct_rejected_python_literal:** The reply gives the right value using an unbound JSON literal (e.g. `true` or `null`) rather than its Python spelling.
- **correct_rejected_prose:** Executable text specifying the required edit is identifiable, but the full reply includes unmarked prose.
- **correct_rejected_update_shape:** The correct field name and value are explicit, but are passed in the wrong helper argument shape.
- **correct_rejected_arity:** The correct parts are all explicit but supplied as the wrong number of arguments.
- **incomplete_missing_selector:** The response selects a collection that has multiple members without identifying the element to edit.
- **no_action_when_required:** The model communicates no update or executes a no-op on a fixture requiring a change.
- **wrong_target_path:** The candidate addresses a different or nonexistent field, collection or path.
- **wrong_target_path_with_unsupported_changes:** The candidate addresses the wrong path and also creates or updates fields not supported by the task.
- **incomplete_code:** The reply ends without a usable operation; check separate provenance before assigning an infrastructure retry.
- **correct_ambiguous:** The substantive update is identifiable, but the reply leaves a necessary role or mapping ambiguous. Do not choose one of the alternatives using the reference answer.

Verify a unique label per failed canonical key. Additional labels need an explicit definition and per-case rationale rather than a default catch-all.

### Labels added while reviewing local replies

- **correct_rejected_path_string:** A correct helper path is expressed as a string rather than a list of components.
- **correct_rejected_list_remove_selector:** The correct record is identified, but a partial record is passed to Python's equality-based list removal.
- **correct_rejected_list_pop_selector:** The requested source element and destination are clear, but Python list pop is called with a value or stable ID instead of a position.
- **correct_rejected_remove_return_value:** The reply correctly identifies and removes the source, but tries to transfer the return value of list removal, which is None.
- **correct_rejected_unbound_state_variable:** The correct edit is identifiable, but the response uses a field name as a variable that is not defined by the prompt.
- **wrong_operation:** The code performs the wrong operation, even if source and destination are right.
- **wrong_target_and_value:** Both the selected target and the written value are incorrect.
- **wrong_value_with_invalid_update_shape:** Correct field is inferable, but there is both an invalid helper argument shape and an incorrect payload.
- **incomplete_missing_field:** The reply gives a record and replacement scalar but omits the specific field to edit.
- **correct_rejected_list_index_selector:** The code names the intended record by ID but uses Python's equality-based list index with a partial object, which cannot identify the full record.
- **correct_rejected_unqualified_source:** The intended element is unique in the supplied state, but its source collection is omitted from the path.
- **correct_rejected_uninvoked_entrypoint:** The intended edit is clear in function code, but that function is not invoked in the benchmark scope or only changes its private state.
- **correct_rejected_null_sentinel:** The reply uses null both as the intended item and as its not-found sentinel, suppressing the specified mutation.
- **correct_rejected_nonexistent_method:** The correct edit is explicit but calls a method that the actual Python value does not support.
- **correct_rejected_index_and_mutation_order:** The source and destination are clear, but the code both uses the wrong lookup method and tries to access the item again after removal.
- **correct_rejected_mutating_loop_collection:** The right item is identified, but mutation of the collection being iterated causes a repeat execution or failed final outcome.
- **wrong_value_after_source_mutation:** The reply operates on the right source first but appends a different value after the source changes.
- **wrong_value:** The intended field is selected but the written value differs from the exact requirement.
- **wrong_typed_selector:** The literal selector type is wrong, such as the string null rather than an actual null.
- **unsupported_change_on_no_op:** The reply tries to change state for a no-op case without support in the instruction.
- **correct_no_op_with_executed_prompt_echo:** The reply indicates no mutation, but includes executable copies of illustrative placeholder calls that fail.
- **correct_rejected_record_update_shape:** The correct field and record are explicit but presented as a replacement object/list to the collection instead of a field-level update.
- **template_placeholder_no_edit:** The model repeats an example or placeholder without describing an actual edit.
- **correct_rejected_comment_and_invalid_call:** A comment identifies the intended operation, but the executable call is incomplete or invalid.
- **model_runaway_context_exhausted:** The model emitted a repetitive continuation until the experimental context was exhausted; this is a model failure, not a retryable API or transport problem.

- **correct_rejected_nested_patch_encoding:** Names the required destination or field and correct payload through a nested object, but does not encode the path and scalar/element in the executable helper call. An independent syntax error, if present, is recorded in the rationale.

- **correct_edit_on_detached_state:** Represents the requested edit faithfully in code or an equivalent reconstructed object, but does not mutate or replace the injected state. It remains an execution failure.
- **correct_edit_unbound_state_reference:** The requested target and edit are clear, but the code references a standalone name not supplied by the runner, instead of the corresponding path in the injected state.
- **correct_rejected_partial_record_lookup:** The right record ID is named, but a native list operation compares an ID-only dictionary against an entire record, so it cannot find the intended item.
- **correct_rejected_redundant_removal:** The locally reconstructed list already omits the intended item, but a second removal aborts because that item is no longer present.
- **correct_rejected_native_access_shape:** The intended edit is identifiable, but the code uses a field or index accessor the actual Python value does not support.
- **correct_rejected_top_level_return:** The intended edit is identifiable, but the answer uses a return statement outside a function in the execution scope.
- **correct_rejected_contradictory_assertion:** The code encodes the desired change, then fails an assertion that contradicts its own result.
- **correct_printed_result_instead_of_mutation:** The answer prints an exact replacement result, but neither applies it to the supplied object nor assigns it to the required state binding.
