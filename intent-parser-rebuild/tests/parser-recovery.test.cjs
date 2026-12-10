'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {parseReply} = require('../parser.cjs');
function parse(source) {
  const result = parseReply(source);
  assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
  return result.operations;
}

test('scoped field assignments preserve complete path and explicit payload', () => {
  const operation = parse('set [patients, patient-031]: follow_up: "scheduled"')[0];
  assert.deepEqual(operation.path.parts, ['patients','patient-031','follow_up']);
  assert.equal(operation.value, 'scheduled');
  assert.equal(parse('set dispatch_queue.shipment-026: priority: standard')[0].value, 'standard');
  assert.equal(parse('set patients.patient-031: follow_up: scheduled')[0].value, 'scheduled');
  // Existing type labels cannot turn into field suffixes.
  assert.deepEqual(parse('set profile: json: {"text":"literal"}')[0].path.parts, ['profile']);
  assert.equal(parse('set note: text:one\\ntwo')[0].value, 'one\ntwo');
  assert.equal(parseReply('set [patients, patient-031]: follow_up:').ok, false);
});

test('grouped assignment composes with following transfer without dropping an operation', () => {
  const operations = parse('[locations]: []\nmove [reserve, town-b] -> [locations]');
  assert.deepEqual(operations.map(x=>x.op), ['update','move']);
  assert.deepEqual(operations[0].value, []);
  assert.deepEqual(operations[1].from.parts, ['reserve','town-b']);
});

test('bracket suffixes retain explicit typed selectors and nested trailing fields', () => {
  const transfer = parse('copy player.known_facts[0] -> story_memory.world_notes')[0];
  assert.deepEqual(transfer.from.parts, ['player','known_facts',0]);
  assert.deepEqual(transfer.from.typed_parts, [false,false,true]);
  const update = parse('[{"op":"replace","path":"realm.items[0].id","value":"deep1"}]')[0];
  assert.deepEqual(update.path.parts, ['realm','items',0,'id']);
  assert.deepEqual(parse('remove records["a.b"]')[0].path.parts, ['records','a.b']);
  for (const raw of ['remove records[0,1]','remove records[foo]','remove records[0'])
    assert.equal(parseReply(raw).ok, false, raw);
});

test('bare value lines are values only after an explicit command header', () => {
  assert.equal(parse('append: /values\nmañana')[0].value, 'mañana');
  const operations = parse('append: /values\nmañana\nremove /old');
  assert.equal(operations.length, 2);
  assert.equal(operations[0].value, 'mañana');
  assert.equal(parseReply('mañana').ok, false);
  for (const raw of ['append: /values\nobject: null','append: /values\nlist: null',
      'append: /values\nobject: 4.125'])
    assert.equal(parseReply(raw).ok, false, raw);
});

test('acknowledgment wrapper requires a complete command and cannot select prose snippets', () => {
  assert.equal(parse('Yes\ncopy [profile, tags, quiet] -> [profile, archived_tags]')[0].op, 'copy');
  for (const raw of ['Yes','Yes\n','Yes\nThe answer is correct.','Yes\nnone',
      'Yes\ncopy [profile,tags,quiet] -> [profile,archived_tags]\nThis is correct'])
    assert.equal(parseReply(raw).ok, false, raw);
  const unsupportedNoop = parseReply('{"op":"no-change"}');
  assert.ok(!unsupportedNoop.ok || unsupportedNoop.operations.length > 0, 'unsupported object must not become empty patch');
});

test('mixed lists are textual while JSON-like typed lists preserve scalar types', () => {
  assert.deepEqual(parse('remove [values,"5"]')[0].path.typed_parts, [false,false]);
  assert.deepEqual(parse('remove ["values","5"]')[0].path.typed_parts, [true,true]);
  assert.deepEqual(parse('remove ["values",5]')[0].path.typed_parts, [true,true]);
  assert.deepEqual(parse('remove [values,5]')[0].path.typed_parts, [false,false]);
  assert.deepEqual(parse('remove ["values",true]')[0].path.parts, ['values',true]);
  assert.deepEqual(parse('remove [values,"a.b/c"]')[0].path.parts, ['values','a.b/c']);
  assert.deepEqual(parse('remove ["values","caf%C3%A9"]')[0].path.parts, ['values','caf%C3%A9']);
});

test('optional dot notation receives explicit provenance; quoted dot remains literal', () => {
  assert.equal(parse('set dot.profile.name: "Mira"')[0].path.display_root, 'dot');
  assert.equal(parse('set ["dot","profile","name"]: "Mira"')[0].path.display_root, undefined);
  assert.deepEqual(parse('remove [values,"a.b"]')[0].path.quoted_parts, [false,true]);
});


test('acknowledgment token remains literal in text values and paths', () => {
  assert.equal(parse('set: /note\ntext: yes\n')[0].value, 'yes');
  assert.equal(parse('append: /values\nyes\n')[0].value, 'yes');
  assert.deepEqual(parse('remove profile.yes\n')[0].path.parts, ['profile','yes']);
  assert.equal(parse('set note: text:yes\n')[0].value, 'yes');
});
