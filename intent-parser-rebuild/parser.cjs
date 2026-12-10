'use strict';
const fs = require('node:fs'), path = require('node:path');
const runtime = process.env.DAIL_GRAMMARFORGE || path.join(__dirname, 'vendor', 'grammar-forge', 'index.cjs');
const GF = require(runtime);
const source = fs.readFileSync(path.join(__dirname, 'dail.grammar'), 'utf8');
const grammar = new GF.Grammar(source);
// Reuse every token rule for textual scalar paths, disabling only NUMBER's
// decimal atom. Explicit typed paths/lists still use the normal number token.
const textPathLexer = new GF.Lexer(grammar.lexer.tokenDefinitions.filter(definition => definition.type !== 'NUMBER'), { defaults: false });
function flatten(xs) { return xs.flat(Infinity).filter(x => x !== null && x !== undefined); }
function textToken(t) { return { kind: 'lexeme', type: t.type, raw: t.raw, start: t.start, end: t.end }; }
// Strings are decoded only after their complete quoted token was recognized.
function quoted(raw) {
    if (raw[0] === '"')
        return JSON.parse(raw);
    if (raw[0] !== "'")
        return raw;
    let json = '"';
    for (let i = 1; i < raw.length - 1; i++) {
        const c = raw[i];
        if (c === '\\') {
            const next = raw[++i];
            if (next === "'")
                json += "'";
            else
                json += '\\' + next;
        }
        else
            json += c === '"' ? '\\"' : c;
    }
    return JSON.parse(json + '"');
}
function number(raw) { const n = Number(raw); if (!Number.isFinite(n))
    throw Error('Non-finite number'); if (n === 0 && /[1-9]/.test(raw.split(/[eE]/)[0]))
    throw Error('Numeric underflow'); if (Number.isInteger(n) && !Number.isSafeInteger(n))
    throw Error('Unsafe integer'); return n; }
function lexicalValue(t) { if (!t || t.kind !== 'lexeme')
    return t; if (t.type === 'NUMBER')
    return number(t.raw); if (t.type === 'BOOL')
    return t.raw.toLowerCase() === 'true'; if (t.type === 'NULL')
    return null; if (t.type === 'STRING' || /^["']/.test(t.raw))
    return quoted(t.raw); throw Error('A value must have an explicit type or quoted string'); }
function decodePercent(s) { if (s === '%_')
    return ''; if (/%(?![0-9a-f]{2})/i.test(s))
    throw Error('Malformed path percent escape'); return s.includes('%') ? decodeURIComponent(s) : s; }
function piece(t) { if (!t || t.kind !== 'lexeme')
    throw Error('Invalid path component'); const q = /^["']/.test(t.raw); const v = q ? quoted(t.raw) : t.type === 'NUMBER' ? number(t.raw) : t.type === 'BOOL' ? t.raw.toLowerCase() === 'true' : t.type === 'NULL' ? null : decodePercent(t.raw); return { value: v, raw: t.raw, quoted: q, typed: q || ['NUMBER', 'BOOL', 'NULL'].includes(t.type), explicit: q || t.raw.includes('%') }; }
function pathRef(pieces, grouped = false, separators = [], typedScalars = false) {
    const typedList = grouped && pieces.some(piece => piece.quoted) && pieces.every(piece => piece.typed);
    // A group containing a bare name uses textual selectors throughout; a
    // JSON-like list composed only of quoted/scalar atoms retains their types.
    const typedParts = pieces.map(piece => typedList || piece.bracketSelector || (typedScalars && piece.typed));
    const root = pieces[0] && !pieces[0].quoted && ['root', '<root>', 'dot'].includes(pieces[0].raw)
        ? { display_root: pieces[0].raw } : {};
    return {
        ...root,
        kind: 'components',
        // Text paths select the exact lexical spelling. Number/boolean token
        // conversion is used only when the grammar selected the typed codec.
        parts: pieces.map((piece, index) => (piece.quoted || typedParts[index]) ? piece.value : decodePercent(piece.raw)),
        typed_parts: typedParts,
        explicit_parts: pieces.map(piece => Boolean(piece.explicit || grouped || piece.bracketSelector)),
        quoted_parts: pieces.map(piece => piece.quoted),
        separators,
        grouped,
    };
}
function scalarPath(children, ctx, node) {
    const vals = flatten(children);
    const seps = vals.filter(value => value?.kind === 'lexeme' && value.type === 'SEP').map(value => value.raw);
    const parts = vals.filter(value => value?.kind === 'piece');
    const leading = vals[0]?.kind === 'lexeme' && vals[0].type === 'SEP';
    if (parts.length === 1 && parts[0].quoted && !ctx?.pathString && !seps.length)
        return { kind: 'path', reference: parseQuotedPath(parts[0].value), lexical: parts };
    if (!leading && !ctx.textualPath && parts.some(piece => !piece.quoted && piece.raw.includes('.'))) {
        const raw = ctx.source.slice(node.start, node.end);
        const ast = grammar.parseTokens(textPathLexer.tokenize(raw), raw, { startRule: 'broad_path_source', compact: false });
        return grammar.transform(ast, handlers, { ...ctx, source: raw, textualPath: true });
    }
    return { kind: 'path', reference: pathRef(parts, false, seps, leading), lexical: parts };
}
function parseQuotedPath(s) { if (typeof s !== 'string')
    throw Error('Path must be text'); if (s === '')
    return pathRef([], false, []); const tree = grammar.parse(s, { startRule: 'broad_path_source', compact: false }); const result = grammar.transform(tree, handlers, { source: s, pathString: true, options: {} }); return result.reference; }
function role(kind, value, labeled = false) { return { kind: 'role', role: kind, value, labeled }; }
function operationName(t) { const name = quoted(t.raw).toLowerCase(); return { kind: 'verb', name }; }
function valFrom(children) { const v = flatten(children).filter(x => !(x?.kind === 'lexeme' && ['VALUE', 'NUMBER_TYPE', 'BOOLEAN_TYPE', 'OBJECT_TYPE', 'LIST_TYPE', 'JSON_TYPE', 'NULL_TYPE'].includes(x.type))); return v.length === 1 ? asValue(v[0]) : v; }
function asValue(v) { if (v?.kind === 'value')
    return v.value; return lexicalValue(v); }
function wrapValue(v) { return { kind: 'value', value: v }; }
function chooseFields(children, kind) {
    const flat = flatten(children), verbs = flat.filter(x => x?.kind === 'verb' || x?.kind === 'role' && x.role === 'op');
    if (verbs.length !== 1)
        throw Error('An operation requires one verb');
    const verb = verbs[0].kind === 'role' ? verbs[0].value : verbs[0], roles = flat.filter(x => x?.kind === 'role' && x.role !== 'op'), paths = flat.filter(x => x?.kind === 'path');
    const out = { op: verb.name };
    if (kind === 'transfer') {
        const src = roles.find(x => x.role === 'from'), dst = roles.find(x => x.role === 'to');
        if (src && dst)
            return { op: verb.name, from: src.value.reference, to: dst.value.reference };
        if (paths.length === 2)
            return { op: verb.name, unlabeledPaths: paths.map(x => x.reference) };
        throw Error('Transfer needs two paths');
    }
    const target = roles.find(x => x.role === 'path')?.value || paths[0];
    if (!target)
        throw Error('Missing target path');
    out.path = target.reference;
    if (kind === 'remove') {
        out.op = 'remove';
        return out;
    }
    const value = roles.find(x => x.role === 'value')?.value || flat.find(x => x?.kind === 'value');
    if (!value)
        throw Error('Missing operation value');
    out.value = value.textCodecPending ? decodeInlineText(value.value) : asValue(value);
    if (verb.name === 'change') {
        out.op = 'update';
        out.semantic = 'numeric_delta';
    }
    else if (verb.name === 'add') {
        out.op = 'append';
        out.semantic = 'literal_add';
    }
    else
        out.op = ['append', 'insert'].includes(verb.name) ? 'append' : 'update';
    return out;
}
const handlers = {};
for (const token of ['ACK', 'STRING', 'NUMBER', 'BOOL', 'NULL', 'WRITE', 'REMOVE', 'TRANSFER', 'NONE', 'NO_CHANGE', 'AUX', 'NOOP_QUALIFIER', 'ROOT', 'WORD', 'SEP', 'OP_LABEL', 'PATH', 'FROM', 'TO', 'VALUE', 'NUMBER_TYPE', 'BOOLEAN_TYPE', 'OBJECT_TYPE', 'LIST_TYPE', 'JSON_TYPE', 'NULL_TYPE', 'TEXT_TYPE'])
    handlers['token:' + token] = (v, t) => textToken(t);
handlers.label_piece = handlers.path_piece = cs => ({ ...piece(flatten(cs)[0]), kind: 'piece' });
handlers.field_piece = cs => ({ ...piece(flatten(cs)[0]), kind: 'piece' });
handlers.bare_line_value = (cs, n, ctx) => wrapValue(ctx.source.slice(n.start, n.end));
handlers.bracket_selector = cs => { const value = flatten(cs).find(x => x?.kind === 'value').value; return {kind:'piece', value, raw:JSON.stringify(value), typed:true, quoted:typeof value === 'string', explicit:true, bracketSelector:true}; };
handlers.broad_path_piece = cs => flatten(cs)[0];
handlers.broad_piece = (cs, node, ctx) => { const ps = flatten(cs); if (ps.length === 1)
    return ps[0]; if (ps.some(p => p.quoted))
    throw Error('Quoted path components cannot be joined by whitespace'); return { kind: 'piece', value: decodePercent(ctx.source.slice(node.start, node.end)), raw: ctx.source.slice(node.start, node.end), quoted: false, typed: false, explicit: ps.some(p => p.explicit) }; };
handlers.scalar_path = handlers.broad_scalar_path = (cs, n, ctx) => scalarPath(cs, ctx, n);
handlers.path_items = cs => flatten(cs).filter(x => x?.kind === 'piece');
handlers.grouped_path = cs => { const ps = flatten(cs).filter(x => x?.kind === 'piece'); return { kind: 'path', reference: pathRef(ps, true), lexical: ps }; };
handlers.path = handlers.broad_path = handlers.path_source = handlers.broad_path_source = cs => flatten(cs).find(x => x?.kind === 'path');
handlers.write_name = handlers.remove_name = handlers.transfer_name = cs => operationName(flatten(cs)[0]);
handlers.write_part = handlers.remove_part = handlers.transfer_part = cs => { const xs = flatten(cs); return role('op', xs.find(x => x?.kind === 'verb'), xs.some(x => x?.type === 'OP_LABEL')); };
handlers.target_part = cs => { const xs = flatten(cs); return role('path', xs.find(x => x?.kind === 'path'), xs.some(x => x?.type === 'PATH')); };
handlers.source_part = cs => role('from', flatten(cs).find(x => x?.kind === 'path'), true);
handlers.destination_part = cs => role('to', flatten(cs).find(x => x?.kind === 'path'), true);
handlers.value_part = cs => { const xs = flatten(cs); return role('value', xs.find(x => x?.kind === 'value'), xs.some(x => x?.type === 'VALUE')); };
handlers.key = cs => { const t = flatten(cs)[0]; return quoted(t.raw); };
handlers.member = cs => { const xs = flatten(cs); return { kind: 'member', key: xs[0], value: asValue(xs[1]) }; };
handlers.members = cs => flatten(cs);
handlers.object = cs => { const out = Object.create(null); for (const m of flatten(cs).filter(x => x?.kind === 'member')) {
    if (Object.hasOwn(out, m.key))
        throw Error('Duplicate value key');
    out[m.key] = m.value;
} return wrapValue(out); };
handlers.elements = cs => flatten(cs).map(asValue);
handlers.array = cs => { const xs = cs.find(Array.isArray) || []; return wrapValue(xs); };
handlers.value = cs => { const x = flatten(cs)[0]; return x?.kind === 'value' ? x : wrapValue(lexicalValue(x)); };
handlers.text_value = (cs, n, ctx) => { const tail = ctx.source.slice(n.start); const eol = tail.search(/[\r\n\u2028\u2029]/); const raw = eol < 0 ? tail : tail.slice(0, eol); return { ...wrapValue(raw.slice(raw.indexOf(':') + 1)), textCodecPending: true }; };
handlers.line_value = (cs, n, ctx) => { const xs = flatten(cs), tag = xs.find(x => x?.kind === 'lexeme'); if (xs.length === 1 && xs[0]?.textCodecPending)
    return xs[0]; if (tag?.type === 'NULL_TYPE')
    return wrapValue(null); if (tag?.type === 'OBJECT_TYPE' && !xs.some(x => x?.kind === 'value'))
    return wrapValue({}); if (tag?.type === 'LIST_TYPE' && !xs.some(x => x?.kind === 'value'))
    return wrapValue([]); return wrapValue(valFrom(xs)); };
function enumerateOrders(kind, count, children, node, ctx) {
    if (ctx.enumerating)
        return flatten(children)[0];
    const raw = ctx.source.slice(node.start, node.end), found = [];
    for (let i = 0; i < count; i++) {
        try {
            const ast = grammar.parse(raw, { startRule: kind + '_order_' + i, compact: false });
            const result = grammar.transform(ast, handlers, { ...ctx, source: raw, enumerating: true });
            if (result && !found.some(x => JSON.stringify(x) === JSON.stringify(result)))
                found.push(result);
        }
        catch (e) { }
    }
    if (!found.length)
        throw Error('No complete operation signature');
    return found.length === 1 ? found[0] : { alternatives: found };
}
for (const [kind, count] of [['write', 6], ['transfer', 6], ['remove', 2]]) {
    for (let i = 0; i < count; i++)
        handlers[kind + '_order_' + i] = cs => chooseFields(cs, kind);
    handlers['generic_' + kind] = (cs, n, ctx) => enumerateOrders(kind, count, cs, n, ctx);
}
function decodeInlineText(raw) {
    const escapes = { '\\': '\\', n: '\n', r: '\r', t: '\t', s: ' ', '"': '"' };
    let result = '';
    for (let index = 0; index < raw.length; index++) {
        if (raw[index] !== '\\') { result += raw[index]; continue; }
        const next = raw[++index];
        if (!Object.hasOwn(escapes, next)) throw Error('Unsupported text escape');
        result += escapes[next];
    }
    return result;
}
function writeLine(cs, header) {
    const xs = flatten(cs);
    let v = xs.find(x => x?.kind === 'value');
    if (v?.textCodecPending) {
        let txt = v.value;
        if (header) {
            if (txt.startsWith(' '))
                txt = txt.slice(1);
        }
        else {
            txt = decodeInlineText(txt);
        }
        v = wrapValue(txt);
    }
    return chooseFields([xs.find(x => x?.kind === 'verb'), role('path', xs.find(x => x?.kind === 'path'), true), role('value', v, true)], 'write');
}
handlers.scoped_field_write = cs => {
    const xs = flatten(cs), target = xs.find(x => x?.kind === 'path'), field = xs.find(x => x?.kind === 'piece');
    const ref = target.reference;
    const appended = {kind:'path', reference:{...ref, parts:[...ref.parts,field.value], typed_parts:[...ref.typed_parts,false], explicit_parts:[...ref.explicit_parts,true], quoted_parts:[...(ref.quoted_parts || ref.parts.map(()=>false)),field.quoted]}};
    return chooseFields([xs.find(x=>x?.kind==='verb'),role('path',appended,true),role('value',xs.find(x=>x?.kind==='value'),true)], 'write');
};
handlers.header_write = cs => writeLine(cs, true);
handlers.inline_write = cs => writeLine(cs, false);
handlers.line_write = cs => flatten(cs)[0];
function removeLine(cs, header) { const xs = flatten(cs); const out = chooseFields([xs.find(x => x?.kind === 'verb'), role('path', xs.find(x => x?.kind === 'path'), true)], 'remove'); if (header)
    out.semantic = 'typed_remove'; return out; }
handlers.header_remove = cs => removeLine(cs, true);
handlers.inline_remove = cs => removeLine(cs, false);
handlers.line_remove = cs => flatten(cs)[0];
handlers.line_transfer = cs => { const xs = flatten(cs), paths = xs.filter(x => x?.kind === 'path'); return { op: xs.find(x => x?.kind === 'verb').name, from: paths[0].reference, to: paths[1].reference }; };
handlers.grouped_assignment = handlers.assignment = cs => { const xs = flatten(cs), p = xs.find(x => x?.kind === 'path'), v = xs.find(x => x?.kind === 'value'); return { op: 'update', path: p.reference, value: v.textCodecPending ? decodeInlineText(v.value) : asValue(v) }; };
handlers.selector = cs => wrapValue(lexicalValue(flatten(cs)[0]));
handlers.collection_remove = cs => { const xs = flatten(cs), p = xs.find(x => x?.kind === 'path'), v = xs.find(x => x?.kind === 'value'); return { op: 'remove', path: { ...p.reference, parts: [...p.reference.parts, asValue(v)], typed_parts: [...p.reference.typed_parts, true], explicit_parts: [...p.reference.explicit_parts, true] } }; };
handlers.statement = cs => flatten(cs);
handlers.acknowledged_sequence = handlers.sequence = handlers.group = handlers.open_program = handlers.fence = handlers.program = cs => flatten(cs).filter(x => x && typeof x === 'object' && (Object.hasOwn(x, 'op') || Object.hasOwn(x, 'alternatives')));
handlers.no_op = () => [];
function hasExplicitEmpty(node) { if (!node || typeof node !== 'object')
    return false; if (node.rule === 'no_op' || node.rule === 'group')
    return true; return (node.children || []).flat(Infinity).some(hasExplicitEmpty); }
function parseReply(reply, initialState, identities, options = {}) { try {
    if (typeof reply !== 'string')
        throw Error('Reply must be text');
    if (options.reply_completed === true && /^[\s\p{Cc}\p{Cf}]*$/u.test(reply))
        return { ok: true, operations: [], diagnostics: { parser: 'completed_blank_reply', grammarforge: GF.version, complete_input: true } };
    if (!reply.trim())
        throw Error('No explicit edit or empty patch');
    if (reply.length > 2000000)
        throw Error('Reply exceeds parser resource bound');
    const ast = grammar.parse(reply, { compact: false, maxDepth: 1024 });
    const operations = grammar.transform(ast, handlers, { source: reply, options });
    if (!operations.length && !hasExplicitEmpty(ast))
        throw Error('No explicit edit or empty patch');
    if (operations.length > 1024)
        throw Error('Operation count limit exceeded');
    return { ok: true, operations, diagnostics: { parser: 'dail-grammar-first-v1', grammarforge: GF.version, complete_input: true } };
}
catch (e) {
    return { ok: false, operations: [], diagnostics: { parser: 'dail-grammar-first-v1', error: e.message, line: e.line, column: e.column } };
} }
module.exports = { parseReply, grammar, handlers };
if (require.main === module) {
    const rl = require('node:readline').createInterface({ input: process.stdin, crlfDelay: Infinity });
    rl.on('line', line => { try {
        const x = JSON.parse(line);
        process.stdout.write(JSON.stringify(parseReply(x.reply, x.initial_state, x.array_identities, x.options || { reply_completed: x.reply_completed })) + '\n');
    }
    catch (e) {
        process.stdout.write(JSON.stringify({ ok: false, operations: [], diagnostics: { error: e.message } }) + '\n');
    } });
}
