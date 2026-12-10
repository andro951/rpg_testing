# Grammar-first DAIL implementation

## Recognition and application are separate

`dail.grammar` is a fresh grammar compiled by the actual `GrammarForge.Grammar`
compiler. It does not import, call, or translate the previous intent recognizer.
The compiler was first exercised with a small integer-list grammar, then used
for the DAIL grammar, tagged token conversion, recursive groups, optional terms,
alternatives, repetitions, and bottom-up AST transformations. The compiler smoke
check is retained in `tests/parser.test.cjs`.

`parser.cjs` returns typed operation data. `application.py` resolves genuinely
ambiguous roles against the current state and applies operations with the
benchmark's existing identity and edit contracts. `replay.py` then compares the
result with the independently retained expected state. Neither the grammar nor
its transformations receive an expected state, task description, previous
judgment, or reference patch.

The upstream README calls its scripting layer **ScriptForge**. This parser uses
the grammar compiler and transformations; executing a ScriptForge script is not
necessary to recognize edits. The exact, unmodified upstream runtime and its
ReactionForge dependency are included under `vendor/grammar-forge`. Its
`provenance.json` records source commit
`45f3081fbd6e0bd6b5ca26a1acc25d2820527243` and file SHA-256 hashes.

## Structural rules

All presentations share the same root grammar. The requested output format does
not select a recognizer or change operation semantics.

| Construct | Grammar behavior |
| --- | --- |
| Operations | `update`, `set`, `replace`; `add`, `append`, `insert`; `remove`, `delete`; `move`, `copy`; numeric `change` |
| Labels | Optional `op`/`operation`/`type`, `path`/`target`, `value`, `from`/`source`, `to`/`destination` |
| Role order | All six complete three-role orders are grammar productions; the two-role remove orders are also supported |
| Transfer roles | A labeled source or destination is explicit. Generic path labels and unlabeled paths retain candidate role assignments |
| Paths | Dot and slash separators compose in one path; grouped component paths use brackets, parentheses, or braces |
| Multiword names | A delimited path component can contain spaces and Unicode text |
| Literal components | Quoted components and percent-escaped punctuation remain within their component |
| Values | Recursive objects and arrays, strings, finite numbers, booleans, and null |
| Line values | `text`, `number`, `boolean`, `null`, `object`, `list`, `json`, and `value` labels; `null:` and `null: null` both denote null |
| Assignment | A complete `path : value` or `path = value` is an assignment |
| Scoped field assignment | `set record_path : field : value` appends the explicitly supplied field; reserved value-type labels retain their existing meaning |
| Bracket suffix | A scalar path may contain a typed selector suffix such as `items[0].name`; existing identity and approved positional-fallback rules determine application |
| Bare value line | A bare string is allowed after an explicit write header; its complete value is supplied by the reply |
| Acknowledgment | A standalone `Yes` line may precede a complete operation sequence; explanations and partial commands remain rejected |
| Collection removal | `remove collection : scalar` appends the explicit scalar selector to the collection path |
| Groups | Operation groups recurse independently of value containers |
| Neutral wrappers | The root can recognize a missing final outer operation wrapper or extra outer closers; nested value structure is still required |
| Explicit no-op | Empty operation groups, `none`, `noop`/`no-op`, and `no-change`/`no_change`/`no change(s)` |
| No-op statements | The bounded complete phrase `no change(s) [is/are] needed/required` is also a no-op. Incomplete phrases and surrounding prose are rejected |

The grammar recognizes every role before application. Generic operation
transformations exercise each complete signature order using the same compiled
grammar, collect the distinct candidate operations, and return those candidates.
The application layer rejects an ambiguity if more than one materially different
edit is valid in the current state. Recognition does not choose an alternative
by comparing it with an expected answer.

## Meaning and literal handling

`change` produces a numeric delta. `set`, `update`, and `replace` produce an
assignment. `append` and `insert` require a collection; the historical `add`
meaning is retained as `literal_add`, allowing the state application layer to
choose append versus field assignment from the selected existing target.
A remove header (`remove: path`) retains the existing typed-remove semantics.

Typed header text and inline literal text are different grammar productions:

```text
set: /note
text: one\ntwo

set note: text:one\ntwo
```

The header form preserves the backslash literally and removes its single
optional separator space. The inline form decodes the established `\n`, `\r`,
`\t`, `\\`, `\"`, and `\s` codec. Unsupported escapes are rejected. This distinction comes from syntax, independent of
any requested output format. Leading and trailing spaces and operation words in
text values are preserved. The grammar consumes the text value's complete
physical line, and the transformation reads that exact source span instead of
reconstructing the text from tokens.

A quoted string used to encode an entire path is decoded once and parsed with the
same grammar's path entry point. Quotes inside that encoded path still delimit
literal components. A component list such as `["a.b", "c/d"]` preserves both
punctuation characters literally. A leading path separator selects the established JSON scalar selector codec:
`/values/1` and `.values/1` both name numeric `1`, while `/values/"1"` names the
string `"1"`. Nonleading paths such as `values.1` and `values/1`, and wholly
unquoted grouped paths, use the established plain-text selector codec. Textual components retain their decoded source spelling: `1e3`, `-0`, and
`TRUE` do not silently become `1000`, `0`, and `true`. For textual scalar paths,
the same GrammarForge token definitions are reused with the decimal NUMBER atom
disabled, so `values.1.0` and `values.1/0` both select three components. A literal
`1.0` must be quoted or escaped there. Explicit grouped component boundaries
remain explicit. In a prefixed typed path or typed component list, `2.25` is a
numeric scalar atom; its decimal point belongs to that value, preserving the
established numeric selector meaning. The
choice follows syntax, never the requested output format. Dot and slash remain
interchangeable at both the leading marker and every internal boundary.
Quotes inside a nonleading textual scalar path protect literal component
contents without changing its codec: `values."5"` uses the text selector `5`,
which can match a unique numeric identity by its textual spelling. A prefixed
path `/values/"5"` instead names the JSON string `"5"`. JSON-like component lists consisting entirely of quoted strings and JSON scalar
atoms retain their types, including `["values",1]` and `["values","5"]`.
A grouped path containing a bare name, such as `[values,"5"]`, instead uses
textual selectors throughout. Quotes protect the component's contents without
coercing a payload value. Wholly unquoted groups preserve their existing textual
interpretation. If both numeric `5` and string `"5"`
would match the textual selector, the application rejects the ambiguity. This preserves the
benchmark distinction between numeric selectors, numeric-looking string IDs,
and zero-prefixed string IDs.

An unquoted leading `root`, `<root>`, or `dot` has explicit `display_root` metadata. The
application layer removes that marker only when the current object does not
have that real property. A quoted component named `root` or `dot` is always literal.

Transport-confirmed blank replies are handled before grammar recognition using
the existing receipt-completion policy: only `reply_completed: true` and text
containing entirely whitespace or Unicode control/format characters produce the
separate `completed_blank_reply` result. Unconfirmed blank replies and
punctuation-only replies do not silently become no-ops.

## Conservative boundaries

The parser consumes the whole reply. It does not extract a command from an
explanation, search for an answer in prose, repair an incorrect ID from an
expected answer, or coerce a quoted payload into a different JSON type. Grammar
error text is diagnostic evidence, not a manual classification.

A single-component move/copy source can name a complete element by its declared
identity without spelling its collection path. The application layer enumerates
matching elements in declared collections, including nested collections, and
retains the supplied direct-path interpretation. It does not search arbitrary
string fields or foreign-key references. Each candidate must form a valid full
transfer, and multiple materially different valid edits are rejected. Source
resolution uses only the current sequential state and identity declarations.
Fully specified source paths retain their existing interpretation.

Unquoted path punctuation follows the new delimiter rule. An old answer that
requires a terminal unescaped dot to be part of an identity can therefore remain
rejected; quoting or percent-escaping makes that identity literal. Any such old
pass is reported as a regression rather than hidden by changing the expected
state or inventing a repair.

Malformed recursive values, duplicate object keys, unknown string escapes,
nonfinite numbers, numeric underflow, and integers outside the exact JavaScript
integer range are rejected. Resource bounds are explicit (two million reply
characters, 1,024 operations, bounded grammar recursion); a resource rejection
is retained as a failed parse, never recorded as a pass.

## Reproduction

From the repository root:

```sh
node --test intent-parser-rebuild/tests/parser.test.cjs intent-parser-rebuild/tests/parser-recovery.test.cjs
python -m unittest discover -s intent-parser-rebuild/tests -p 'test_*.py' -v
python intent-parser-rebuild/tests/reference_formats.py
python intent-parser-rebuild/replay.py --corpus intent-parser-rebuild/corpus --output intent-parser-rebuild/results/final
```

`tests/reference_formats.py` exercises 240 current reference tasks in all five
retained presentations: 1,200 generated fixtures. These checks are separate from
saved-model-trial replay and never count as additional benchmark observations.
The saved-trial replay includes a frozen implementation copy and source hashes,
so later parser edits cannot silently change the evidence associated with a run.
