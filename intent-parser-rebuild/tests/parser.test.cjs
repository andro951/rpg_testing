'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { parseReply, grammar } = require('../parser.cjs');
const GF = require('../vendor/grammar-forge/index.cjs');

function parse(reply, options = {}) {
  const result = parseReply(reply, undefined, undefined, options);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return result.operations;
}

test('real GrammarForge compiler handles token tags, groups, optional terms and transforms', () => {
  const tiny = new GF.Grammar(String.raw`
root : (INT (PLUS INT)*) SEMI?
INT : /[0-9]+/ (int)
PLUS : /\+/
SEMI : /;/
`);
  const ast = tiny.parse('1+2+3;');
  assert.deepEqual(tiny.transform(ast), [1, [2, 3]]);
  assert.throws(() => tiny.parse('1++2'));
  assert.equal(grammar.constructor, GF.Grammar);
});

test('all six labeled write-role orders preserve a nested typed value', () => {
  const op = 'op:UPDATE', target = 'path:[profile,settings]';
  const val = 'value:{"op":"remove","x":[null,[1,2],{"k":"copy"}]}';
  const permutations = [[op,target,val],[op,val,target],[target,op,val],
    [target,val,op],[val,op,target],[val,target,op]];
  for (const parts of permutations) {
    const result = parse(parts.join(' '));
    assert.equal(result.length, 1);
    assert.equal(result[0].op, 'update');
    assert.deepEqual(result[0].path.parts, ['profile','settings']);
    assert.deepEqual(JSON.parse(JSON.stringify(result[0].value)), {op:'remove',x:[null,[1,2],{k:'copy'}]});
  }
});

test('numeric delta and assignment remain different typed operations', () => {
  assert.equal(parse('change: /score\nnumber: +2')[0].semantic, 'numeric_delta');
  assert.equal(parse('set: /score\nnumber: +2')[0].semantic, undefined);
  assert.equal(parse('change: /score\nnumber: +2')[0].value, 2);
});

test('complete generic signatures enumerate ambiguity without expected data', () => {
  const alternatives = parse('"update" "update" "add"')[0].alternatives;
  assert.equal(alternatives.length, 3);
  assert.equal(parse('op:"update" "update" value:"add"')[0].alternatives, undefined);
  assert.equal(parse('append ["a"] ["b"]')[0].alternatives.length, 2);
  assert.equal(parse('copy [items,a] [archive]')[0].alternatives.length, 2);
});

test('transport-confirmed blank is distinct from absent or punctuation-only edits', () => {
  for (const raw of ['', ' \n\t', '\u200b\x00']) {
    const completed = parseReply(raw, null, null, {reply_completed:true});
    assert.equal(completed.ok, true);
    assert.equal(completed.diagnostics.parser, 'completed_blank_reply');
    assert.deepEqual(completed.operations, []);
  }
  for (const raw of ['', ';', '.', '***']) assert.equal(parseReply(raw).ok, false);
  assert.equal(parseReply(';', null, null, {reply_completed:true}).ok, false);
});

test('presentation examples allow neutral outer punctuation but retain value structure', () => {
  const omitted = '[{"op":"update","path":"/items/coins/count","value":2}';
  assert.equal(parse(omitted)[0].value, 2);
  assert.equal(parse('[ { \'update\' /items/coins.count", 2 } ]')[0].value, 2);
  assert.deepEqual(parse('2 update /items/coins.count items/inventory/dagger remove').map(x=>x.op),
    ['update','remove']);
  for (const raw of ['set x: {"a":}', 'set x: [1 2]', 'set x: "unterminated'])
    assert.equal(parseReply(raw).ok, false, raw);
});

test('text labels inside field names cannot consume the path or payload', () => {
  assert.equal(parse('set active.e2.text: text:')[0].value, '');
  assert.equal(parse('set active.w2.text: text:  exact spacing\\s\\s')[0].value,
    '  exact spacing  ');
  assert.equal(parse('set: /note\ntext: remove: /items/x { ] "')[0].value,
    'remove: /items/x { ] "');
  assert.equal(parse('set active.path: json:2')[0].value, 2);
});

test('requested output presentation cannot change recognition or value decoding', () => {
  const raw = 'set note: text:one\\ntwo';
  const baseline = parse(raw, {output_format:'literal_line'});
  for (const form of ['typed_lines','json_dot','json_slash','path_list'])
    assert.deepEqual(parse(raw,{output_format:form}), baseline);
});

test('quoted components keep punctuation and Unicode literal; all bare separators agree', () => {
  const operation = parse('set ["réserve.a","x/y,z"]: "café 雪"')[0];
  assert.deepEqual(operation.path.parts, ['réserve.a','x/y,z']);
  assert.deepEqual(operation.path.typed_parts, [true,true]);
  assert.equal(operation.value, 'café 雪');
  const a = parse('remove ids.42')[0].path;
  const b = parse('remove ids/42')[0].path;
  assert.deepEqual(a.parts, b.parts);
  assert.deepEqual(a.parts, ['ids','42']);
  assert.deepEqual(a.typed_parts, b.typed_parts);
  assert.equal(parse('remove ids/"42"')[0].path.typed_parts[1], false);
  assert.equal(parse('remove /ids/"42"')[0].path.typed_parts[1], true);
});

test('only unquoted explicit root display markers receive root metadata', () => {
  assert.equal(parse('set root.status: "done"')[0].path.display_root, 'root');
  assert.equal(parse('set <root>/status: "done"')[0].path.display_root, '<root>');
  assert.equal(parse('set ["root","status"]: "done"')[0].path.display_root, undefined);
});

test('multiword path components, assignment and collection selection are grammar forms', () => {
  assert.deepEqual(parse('remove [player,inventory,A length of spare twine]')[0].path.parts,
    ['player','inventory','A length of spare twine']);
  assert.equal(parse('[profile.hair]: "black"')[0].op, 'update');
  assert.deepEqual(parse('remove [profile,tags]: "quiet"')[0].path.parts,
    ['profile','tags','quiet']);
});

test('quoted escapes decode once and reject malformed numeric/string values', () => {
  assert.equal(parse("set note: 'caf\\u00e9'")[0].value, 'café');
  assert.equal(parse('set note: "\\\\n"')[0].value, '\\n');
  for (const raw of ["set note: 'bad\\q'",'set n: 1e-1000','set n: 1e1000',
    'set n: 9007199254740993']) assert.equal(parseReply(raw).ok, false, raw);
});


test('explicit no-change phrases are complete statements, never extracted from prose', () => {
  for (const raw of ['no-change','no change','no_change','No changes',
      'No change is needed.','No changes are needed.','No changes required'])
    assert.deepEqual(parse(raw), []);
  for (const raw of ['No','No change is','No changes because the result is already correct',
      'No change. set score: 9','Return exactly none'])
    assert.equal(parseReply(raw).ok, false, raw);
});


test('typed null permits the empty or explicit matching literal payload', () => {
  assert.equal(parse('append: /values\nnull:')[0].value, null);
  assert.equal(parse('append: /values\nnull: null')[0].value, null);
  assert.equal(parseReply('append: /values\nnull: false').ok, false);
});


test('inline text decodes the established escaped quote mapping exactly once', () => {
  assert.equal(parse(String.raw`set note: text:a \"quote\" and \\slash`)[0].value,
    'a "quote" and \\slash');
  assert.equal(parseReply(String.raw`set note: text:bad\q`).ok, false);
  assert.equal(parse(String.raw`set: /note
text: a \"quote\" and \\slash`)[0].value, String.raw`a \"quote\" and \\slash`);
});
