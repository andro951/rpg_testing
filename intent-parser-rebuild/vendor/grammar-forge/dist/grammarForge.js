// GrammarForge version: 1.0.0
// ReactionForge dependency: 0.4.0
// ReactionForge SHA-256: 324062b80500a022d2ef601ca96d31f07aaee85dc3dc6768feb8ae6884e33cf7
(()=>{"use strict";
const RF=globalThis.ReactionForge;if(!RF?.Equation||!RF?.SnapshotCodec)throw Error("Load the pinned ReactionForge build before GrammarForge.");
if(RF.version!=="0.4.0")throw Error("GrammarForge requires ReactionForge 0.4.0.");
if(globalThis.GrammarForge)throw Error("GrammarForge is already loaded.");const GF={};
// src/grammar/errors.js
/** A grammar or input failure with stable, zero-based source offsets. */
let GrammarError = class GrammarError extends SyntaxError {
  constructor(message, source = '', start = 0, end = start, details = {}) {
    const offset = Math.max(0, Math.min(start, source.length));
    let line = 1, lineStart = 0;
    for (let i = 0; i < offset; i++) {
      const c=source.charCodeAt(i);
      if(c===13){line++;lineStart=i+1;}
      else if(c===10){if(i===0||source.charCodeAt(i-1)!==13)line++;lineStart=i+1;}
    }
    const column = offset - lineStart + 1;
    super(`${message} (${line}:${column})`);
    this.name = 'GrammarError';
    this.sourceStart = this.start = offset;
    this.sourceEnd = this.end = Math.max(offset, end);
    this.line = line;
    this.column = column;
    Object.assign(this, details);
  }
};
GF.GrammarError = GrammarError;

// src/grammar/lexer.js
let TokenDefinition = class TokenDefinition {
  constructor(type, regex, tag = null) {
    if (typeof type !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(type)) throw new TypeError('Token type must be an uppercase identifier.');
    if (Object.prototype.toString.call(regex) !== '[object RegExp]') throw new TypeError(`Token ${type} needs a regular expression.`);
    if (tag !== null && typeof tag !== 'string') throw new TypeError('Token tag must be a string or null.');
    this.type = type; this.regex = regex; this.tag = tag;
    Object.freeze(this);
  }
};

// These patterns inspect text before the cursor. Legacy token rules ran on the
// remaining substring, so retain that context for these uncommon patterns only.
function gfRegexNeedsSlice(source){
  let bracket=false;
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(c==='\\'){if(!bracket&&(source[i+1]==='b'||source[i+1]==='B'))return true;i++;continue;}
    if(c==='['){bracket=true;continue;}
    if(c===']'){bracket=false;continue;}
    if(!bracket&&(c==='^'||source.startsWith('(?<=',i)||source.startsWith('(?<!',i)))return true;
  }
  return false;
}
function gfCaptureCount(source){
  let count=0,bracket=false;
  for(let i=0;i<source.length;i++){
    if(source[i]==='\\'){i++;continue;}
    if(source[i]==='['){bracket=true;continue;}
    if(source[i]===']'){bracket=false;continue;}
    if(!bracket&&source[i]==='('&&source[i+1]!=='?')count++;
  }
  return count;
}
const gfTokenNode=class{
  constructor(definition,value,raw,start,end){this.definition=definition;this.value=value;this.raw=raw;this.start=start;this.end=end;}
  get kind(){return 'token';}get type(){return this.definition.type;}get id(){return this.definition.id;}get tag(){return this.definition.tag;}
  toJSON(){return{kind:'token',type:this.type,id:this.id,tag:this.tag,value:this.value,raw:this.raw,start:this.start,end:this.end};}
};

let Lexer = class Lexer {
  constructor(definitions = [], options = {}) {
    if (!Array.isArray(definitions)) throw new TypeError('Token definitions must be an array.');
    this.parseTokenFunctions = new Map(options.parseTokens || []);
    const all = definitions.map(d => d instanceof TokenDefinition ? d : new TokenDefinition(d.type, d.regex, d.tag ?? null));
    const names = new Set();
    for (const definition of all) {
      if (names.has(definition.type)) throw new Error(`Duplicate token type: ${definition.type}`);
      names.add(definition.type);
    }
    if (options.defaults !== false) {
      for (const definition of [new TokenDefinition('COMMA', /,/), new TokenDefinition('WHITESPACE', /\s+/, 'IGNORE'), new TokenDefinition('SYMBOL', /[^a-zA-Z0-9_\s:|()*+?'"`;]/)]) {
        if (!names.has(definition.type)) { all.push(definition); names.add(definition.type); }
      }
    }
    this.tokenDefinitions = Object.freeze(all);
    const entries = all.map((definition, id) => {
      const flags = definition.regex.flags.replace(/[gy]/g, '');
      const sliced = gfRegexNeedsSlice(definition.regex.source);
      return { definition, id, nodeDefinition:Object.freeze({type:definition.type,id,tag:definition.tag}), sliced, flags, regex: new RegExp(definition.regex.source, flags + (sliced ? '' : 'y')) };
    });
    this.nodeDefinitions=Object.freeze(entries.map(entry=>entry.nodeDefinition));
    this.entries=[];
    for(let i=0;i<entries.length;){
      const entry=entries[i++], block=[entry];
      const mergeable=e=>!e.sliced&&!e.flags.includes('v')&&!/\\[1-9]|\\k<|\(\?<[^=!]/.test(e.definition.regex.source);
      if(mergeable(entry))while(i<entries.length&&entries[i].flags===entry.flags&&mergeable(entries[i]))block.push(entries[i++]);
      if(block.length===1){this.entries.push(entry);continue;}
      let capture=1;
      const captures=block.map(e=>{const at=capture;capture+=1+gfCaptureCount(e.definition.regex.source);return at;});
      this.entries.push({regex:new RegExp(block.map(e=>'('+e.definition.regex.source+')').join('|'),entry.flags+'y'),sliced:false,block,captures});
    }
    this.tokenIds = new Map(all.map((d, i) => [d.type, i]));
    this.numeric = options.numeric || 'number';
    if(typeof this.numeric!=='function'&&!['number','fraction','bigNumber'].includes(this.numeric))throw new TypeError('Numeric token domain must be number, fraction, bigNumber, or a converter.');
  }

  setParseTokenFunction(type, fn) {
    if (!this.tokenIds.has(type)) throw new Error(`Unknown token type: ${type}`);
    if (typeof fn !== 'function') throw new TypeError('Token parser must be a function.');
    this.parseTokenFunctions.set(type, fn);
    return this;
  }

  tokenize(source) {
    if (typeof source !== 'string') throw new TypeError('Source must be a string.');
    const tokens = [], entries = this.entries;
    let offset = 0;
    while (offset < source.length) {
      let found = false, tail;
      for (let i = 0; i < entries.length; i++) {
        let entry = entries[i];
        let match;
        if (entry.sliced) {
          if (tail === undefined) tail = source.slice(offset);
          match = entry.regex.exec(tail);
          if (match && match.index !== 0) match = null;
        } else {
          entry.regex.lastIndex = offset;
          match = entry.regex.exec(source);
        }
        if (match === null) continue;
        if(entry.block){let selected=0;while(match[entry.captures[selected]]===undefined)selected++;entry=entry.block[selected];}
        const raw = match[0], start = offset;
        if (!raw.length) throw new GrammarError(`Token ${entry.definition.type} matched empty input`, source, offset, offset, { token: entry.definition.type });
        offset += raw.length;
        found = true;
        if (entry.definition.tag !== 'IGNORE') {
          tokens.push(new gfTokenNode(entry.nodeDefinition,raw,raw,start,offset));
        }
        break;
      }
      if (!found) throw new GrammarError(`Unexpected character ${JSON.stringify(source[offset])}`, source, offset, offset + 1);
    }
    return tokens;
  }

  convert(token, source, numeric=this.numeric) {
    const custom = this.parseTokenFunctions.get(token.type);
    if (custom) return new gfTokenNode(token.definition,custom(token),token.raw,token.start,token.end);
    let value = token.raw;
    switch (token.tag) {
      case 'int':
      case 'float':
        if (typeof numeric === 'function') value = numeric(token.raw, token.tag);
        else if (numeric === 'fraction'||numeric==='bigNumber') value = RF.Expressions.literal(token.raw,numeric);
        else {
          value = Number(token.raw);
          if (!Number.isFinite(value) || token.tag === 'int' && !Number.isSafeInteger(value)) throw new GrammarError(`Numeric token ${token.raw} is outside the supported ${token.tag} range`, source, token.start, token.end);
        }
        break;
      case 'bool': value = token.raw === 'true'; break;
      case 'string': value = token.raw.slice(1, -1); break;
    }
    return value === token.value ? token : new gfTokenNode(token.definition,value,token.raw,token.start,token.end);
  }
};
GF.TokenDefinition = TokenDefinition;
GF.Lexer = Lexer;

// src/grammar/compiler.js
// The grammar language is parsed once into small records. All rule/token
// references become numeric indices; runtime parsing never resolves a name.
function gfScanGrammar(source) {
  const result = [];
  let i = 0;
  const push = (kind, value, start) => result.push({ kind, value, start, end: i });
  while (i < source.length) {
    const c = source[i], start = i;
    if (/\s/.test(c)) { i++; continue; }
    if (c === '#' || source.startsWith('//', i)) {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (source.startsWith('/*', i)) {
      const end = source.indexOf('*/', i + 2);
      if (end < 0) throw new GrammarError('Unclosed grammar comment', source, start, source.length);
      i = end + 2; continue;
    }
    if (c === '/' && result[result.length - 1]?.kind === 'define') {
      i++; let bracket = false, escaped = false, closed = false;
      while (i < source.length) {
        const current = source[i++];
        if (escaped) { escaped = false; continue; }
        if (current === '\\') { escaped = true; continue; }
        if (current === '[') bracket = true;
        else if (current === ']') bracket = false;
        else if (current === '/' && !bracket) { closed = true; break; }
      }
      if (!closed) throw new GrammarError('Unclosed regular expression', source, start, i);
      while (i < source.length && /[a-z]/i.test(source[i])) i++;
      push('regex', source.slice(start, i), start); continue;
    }
    if (c === '"' || c === "'") {
      i++; let value = '', closed = false;
      while (i < source.length) {
        const current = source[i++];
        if (current === c) { closed = true; break; }
        if (current === '\\') {
          if (i === source.length) break;
          const escape = source[i++]; value += ({n:'\n',r:'\r',t:'\t'})[escape] ?? escape;
        } else value += current;
      }
      if (!closed) throw new GrammarError('Unclosed literal', source, start, i);
      push('literal', value, start); continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      i++; while (i < source.length && /[A-Za-z0-9_]/.test(source[i])) i++;
      push('name', source.slice(start, i), start); continue;
    }
    if (c === ':') {
      if(source.startsWith('::=',i))i+=3;else if(source.startsWith(':=',i))i+=2;else i++;
      push('define', source.slice(start, i), start); continue;
    }
    if (source.startsWith('...', i)) { i += 3; push('...', '...', start); continue; }
    const pair = source.slice(i, i + 2);
    if (['||','&&','==','!=','<=','>=','-#','+#'].includes(pair)) { i += 2; push('symbol', pair, start); continue; }
    i++; push(c, c, start);
  }
  result.push({ kind: 'eof', value: '', start: source.length, end: source.length });
  return result;
}

function gfCompileGrammar(source, options = {}) {
  if (typeof source !== 'string') throw new TypeError('Grammar must be a string.');
  const tokens = gfScanGrammar(source), rules = [], definitions = [], expressions = [];
  let cursor = 0;
  const current = () => tokens[cursor];
  const fail = message => { throw new GrammarError(message, source, current().start, current().end); };
  const match = kind => current().kind === kind ? tokens[cursor++] : null;
  const require = kind => match(kind) || fail(`Expected ${kind}, found ${current().value || 'end of grammar'}`);
  const isDefinition = () => {
    if (current().kind !== 'name') return false;
    let index = cursor + 1;
    if (tokens[index]?.kind === '{') { while (tokens[index] && tokens[index].kind !== '}' && tokens[index].kind !== 'eof') index++; index++; }
    return tokens[index]?.kind === 'define';
  };
  const metadata = () => {
    const values = [];
    require('{');
    while (current().kind !== '}') { if (current().kind === 'eof') fail('Unclosed metadata'); values.push(tokens[cursor++].value); }
    require('}');
    if (!values.length) fail('Metadata must contain a tag');
    return values;
  };
  const stringify = word => {
    if (word.kind === 'group') return '(' + word.alternatives.map(x => x.expression).join(' | ') + ')';
    if (word.kind === 'repeat') return stringify(word.word) + word.quantifier + (word.delimiterExplicit ? '<' + stringify(word.delimiter) + '>' : '');
    return word.kind === 'literal' && word.quoted ? JSON.stringify(word.name) : word.name;
  };
  const atom = () => {
    const start = current().start;
    if (match('(')) {
      const alternatives = readAlternatives(true);
      require(')');
      return { kind: 'group', alternatives, start };
    }
    const token = tokens[cursor++];
    if (token.kind === 'name') return { kind: /^[A-Z][A-Z0-9_]*$/.test(token.value) ? 'token' : 'rule', name: token.value, start };
    if (token.kind === 'literal') return { kind:'literal', name:token.value, quoted:true, start };
    if (['eof','define','{','}','|',')','*','+','?','...','<','>'].includes(token.kind)) fail(`Expected grammar term, found ${token.value || 'end of grammar'}`);
    return { kind:'literal', name:token.value, quoted:false, start };
  };
  const readWord = () => {
    let word = atom();
    while (['?','*','+','...'].includes(current().kind)) {
      const quantifier = tokens[cursor++].kind;
      let delimiter = quantifier === '...' ? {kind:'token',name:'COMMA',start:word.start} : null, delimiterExplicit = false;
      if (match('<')) {
        if (quantifier !== '...') fail('A delimiter is allowed only after ...');
        delimiter = atom(); require('>'); delimiterExplicit = true;
      }
      word = { kind:'repeat', quantifier, word, delimiter, delimiterExplicit, start:word.start };
    }
    return word;
  };
  function readAlternatives(group = false) {
    const alternatives = [];
    do {
      const start = current().start, words = [];
      while (!['|',')','{','eof'].includes(current().kind) && !(isDefinition() && !group)) words.push(readWord());
      if (!words.length) fail('An alternative must contain at least one term (use an optional term for an empty match)');
      const meta = current().kind === '{' ? metadata() : [];
      const expression = words.map(stringify).join(' ');
      const record = { id:expressions.length, words, tag:meta[0] ?? null, metadata:meta, expression, start, alternative:alternatives.length, first:new Set(), nullable:false };
      expressions.push(record); alternatives.push(record);
    } while (match('|'));
    return alternatives;
  }
  while (current().kind !== 'eof') {
    const name = require('name'), meta = current().kind === '{' ? metadata() : [];
    require('define');
    if (/^[A-Z][A-Z0-9_]*$/.test(name.value)) {
      if (meta.length) fail('Token tags belong after the regular expression');
      const literal = require('regex'), lastSlash = literal.value.lastIndexOf('/');
      let regex;
      try { regex = new RegExp(literal.value.slice(1,lastSlash),literal.value.slice(lastSlash+1)); }
      catch (error) { throw new GrammarError(`Invalid token expression: ${error.message}`,source,literal.start,literal.end); }
      let tag = null;
      if (match('(')) { tag = require('name').value; require(')'); }
      else if (current().kind === 'name' && !isDefinition()) tag = tokens[cursor++].value;
      definitions.push(new TokenDefinition(name.value, regex, tag));
    } else {
      if (meta.length > 1) fail('Rule metadata must contain one tag');
      rules.push({ id:rules.length, name:name.value, tag:meta[0] ?? null, alternatives:readAlternatives(), first:new Set(), nullable:false, start:name.start });
    }
  }
  if (!rules.length) fail('Grammar must define at least one rule');
  if (definitions.length && options.tokens?.length) throw new Error('Provide token definitions in the grammar or options, not both.');
  const roleTags=new Set(['stmt','sl','block','exp','stmt_exp','var']);
  for(const rule of rules){
    const role=rule.alternatives.find(exp=>roleTags.has(exp.tag));
    if(role){
      if(rule.tag||rule.alternatives.some(exp=>exp.tag!==role.tag||exp.metadata.length!==1))throw new GrammarError(`Move role tag ${role.tag} to rule ${rule.name}`,source,role.start);
      rule.tag=role.tag;for(const exp of rule.alternatives){exp.tag=null;exp.metadata=[];}
    }
  }
  const tokenDefinitions=definitions.length?definitions.slice():(options.tokens||[]).slice();
  const literalNames=new Set(tokenDefinitions.map(x=>x.type)),literalValues=new Set();
  const addLiteral=word=>{
    if(word.kind==='repeat'){addLiteral(word.word);if(word.delimiter)addLiteral(word.delimiter);return;}
    if(word.kind!=='literal'||!word.quoted)return;
    if(!word.name.length)throw new GrammarError('A quoted literal cannot be empty',source,word.start);
    if(literalValues.has(word.name))return;literalValues.add(word.name);
    let id=literalNames.size,name='GF_LITERAL_'+id;
    while(literalNames.has(name))name='GF_LITERAL_'+(++id);
    literalNames.add(name);tokenDefinitions.push(new TokenDefinition(name,new RegExp(word.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))));
  };
  for(const exp of expressions)for(const word of exp.words)addLiteral(word);
  const lexer = new Lexer(tokenDefinitions, options);
  const byName = new Map();
  for (const rule of rules) {
    if (byName.has(rule.name)) throw new GrammarError(`Duplicate rule name: ${rule.name}`,source,rule.start);
    byName.set(rule.name,rule);
  }
  const visitWords = (words, fn) => { for (const word of words) { fn(word); if (word.kind === 'group') for (const exp of word.alternatives) visitWords(exp.words,fn); else if (word.kind === 'repeat') visitWords([word.word,...(word.delimiter ? [word.delimiter] : [])],fn); } };
  for (const rule of rules) for (const exp of rule.alternatives) visitWords(exp.words, word => {
    if (word.kind === 'rule') {
      const target = byName.get(word.name);
      if (!target) throw new GrammarError(`Unknown rule: ${word.name}`,source,word.start);
      word.ref = target.id;
    } else if (word.kind === 'token') {
      const id = lexer.tokenIds.get(word.name);
      if (id === undefined) throw new GrammarError(`Unknown token: ${word.name}`,source,word.start);
      word.ref = id;
      word.keep = lexer.tokenDefinitions[id].tag !== null && lexer.tokenDefinitions[id].tag !== 'IGNORE' || lexer.parseTokenFunctions.has(word.name);
    }
    word.first = new Set(); word.nullable = false;
  });
  const union = (target, values) => { let changed=false;for (const x of values) if (!target.has(x)) {target.add(x);changed=true;}return changed; };
  const updateWord = word => {
    let changed = false, nullable = false;
    switch (word.kind) {
      case 'token': changed = union(word.first,['t:'+word.ref]); break;
      case 'literal': changed = union(word.first,['v:'+word.name]); break;
      case 'rule': changed = union(word.first,rules[word.ref].first); nullable = rules[word.ref].nullable; break;
      case 'group':
        for(const exp of word.alternatives){ changed=updateExpression(exp)||changed; changed=union(word.first,exp.first)||changed; nullable ||= exp.nullable; }
        break;
      case 'repeat':
        changed=updateWord(word.word)||changed;changed=union(word.first,word.word.first)||changed;
        if(word.delimiter)changed=updateWord(word.delimiter)||changed;
        nullable=word.quantifier!=='+'||word.word.nullable;break;
    }
    if(nullable&&!word.nullable){word.nullable=true;changed=true;}
    return changed;
  };
  function updateExpression(exp) {
    let changed=false, nullable=true;
    for(const word of exp.words){changed=updateWord(word)||changed;if(nullable)changed=union(exp.first,word.first)||changed;nullable&&=word.nullable;}
    if(nullable&&!exp.nullable){exp.nullable=true;changed=true;}
    return changed;
  }
  let changed;
  do { changed=false;for(const rule of rules)for(const exp of rule.alternatives){changed=updateExpression(exp)||changed;changed=union(rule.first,exp.first)||changed;if(exp.nullable&&!rule.nullable){rule.nullable=true;changed=true;}} } while(changed);
  const leadingRules = word => {
    if(word.kind==='rule')return [word.ref];
    if(word.kind==='repeat')return leadingRules(word.word);
    if(word.kind==='group')return word.alternatives.flatMap(exp=>leadingSequence(exp.words));
    return [];
  };
  const leadingSequence = words => {const ids=[];for(const word of words){ids.push(...leadingRules(word));if(!word.nullable)break;}return ids;};
  const edges=rules.map(rule=>rule.alternatives.flatMap(exp=>leadingSequence(exp.words))), marks=new Uint8Array(rules.length), path=[];
  const checkRecursion = id => {
    if(marks[id]===2)return;
    if(marks[id]===1)throw new GrammarError(`Left recursion: ${[...path.slice(path.indexOf(id)),id].map(x=>rules[x].name).join(' -> ')}`,source,rules[id].start);
    marks[id]=1;path.push(id);for(const child of edges[id])checkRecursion(child);path.pop();marks[id]=2;
  };
  for(const rule of rules)checkRecursion(rule.id);
  for(const rule of rules)for(const exp of rule.alternatives)visitWords(exp.words,word=>{
    if(word.kind==='repeat'&&word.quantifier!=='?'&&word.word.nullable)throw new GrammarError('Repeated term can match empty input',source,word.start);
    if(word.kind==='repeat'&&word.delimiter?.nullable)throw new GrammarError('List delimiter can match empty input',source,word.start);
  });
  for(const rule of rules){
    rule.memoize=false;
    for(let i=0;i<rule.alternatives.length;i++)for(let j=i+1;j<rule.alternatives.length;j++){
      const left=rule.alternatives[i],right=rule.alternatives[j];
      if(left.nullable||right.nullable||Array.from(left.first).some(key=>right.first.has(key))||Array.from(left.first).some(key=>key.startsWith('v:'))||Array.from(right.first).some(key=>key.startsWith('v:')))rule.memoize=true;
    }
  }
  for(const exp of expressions){
    exp.expected=Array.from(exp.first,key=>key.startsWith('t:')?lexer.tokenDefinitions[Number(key.slice(2))].type:JSON.stringify(key.slice(2)));
    exp.firstTokenIds=new Set(Array.from(exp.first).filter(x=>x.startsWith('t:')).map(x=>Number(x.slice(2))));
    exp.firstValues=new Set(Array.from(exp.first).filter(x=>x.startsWith('v:')).map(x=>x.slice(2)));
  }
  const refreshCaptures=()=>{
    const transforms=options.transforms;
    const hasTransform=key=>Object.prototype.toString.call(transforms)==='[object Map]'?transforms.has(key):transforms&&Object.prototype.hasOwnProperty.call(transforms,key);
    for(const rule of rules){
      rule.significant=!!rule.tag;
      for(const exp of rule.alternatives){
        exp.owner=rule;
        exp.preserve=!!options.functions?.some(fn=>fn.ruleName===rule.name&&fn.expressionString===exp.expression)||hasTransform(rule.name)||hasTransform(rule.name+':'+exp.expression)||hasTransform('tag:'+exp.tag);
        rule.significant||=!!exp.tag||!!exp.preserve;
      }
    }
    const hasCapture=word=>{
      if(word.kind==='token'){const tag=lexer.tokenDefinitions[word.ref].tag;return tag!==null&&tag!=='IGNORE'||lexer.parseTokenFunctions.has(word.name)||hasTransform('token:'+word.name);}
      if(word.kind==='literal')return options.keepLiterals===true;
      if(word.kind==='rule')return rules[word.ref].significant;
      if(word.kind==='repeat')return hasCapture(word.word);
      return word.alternatives.some(exp=>exp.words.some(hasCapture));
    };
    let progress;
    do{progress=false;for(const rule of rules)if(!rule.significant&&rule.alternatives.some(exp=>exp.words.some(hasCapture))){rule.significant=true;progress=true;}}while(progress);
    for(const rule of rules)for(const exp of rule.alternatives)visitWords(exp.words,word=>{word.keep=hasCapture(word);});
    for(const exp of expressions){
      exp.captureCount=exp.words.reduce((total,word)=>total+(word.keep?1:0),0);
      exp.fallbackCapture=!exp.captureCount&&!exp.tag&&!gfExecutionTags.has(exp.owner?.tag);
      exp.outputCount=exp.captureCount||(exp.fallbackCapture?exp.words.length:0);
    }
    const inferredRoles=new Map();
    const roleOfRule=(id,seen)=>{
      const rule=rules[id];
      if(roleTags.has(rule.tag))return rule.tag;
      if(inferredRoles.has(id))return inferredRoles.get(id);
      if(seen.has(id))return null;
      seen=new Set(seen);seen.add(id);
      const alternatives=rule.alternatives.map(exp=>rolesOfExpression(exp,seen));
      const first=alternatives[0];
      const role=typeof first==='string'&&alternatives.every(x=>x===first)?first:null;
      inferredRoles.set(id,role);return role;
    };
    const rolesOfExpression=(exp,seen)=>{
      const roles=exp.words.filter(word=>word.keep||exp.fallbackCapture).map(word=>roleOfWord(word,seen));
      return roles.length===1?roles[0]:roles;
    };
    const roleOfWord=(word,seen=new Set())=>{
      if(word.kind==='rule')return roleOfRule(word.ref,seen);
      if(word.kind==='repeat')return Object.freeze({[word.quantifier==='?'?'optional':'repeat']:roleOfWord(word.word,seen)});
      if(word.kind==='group'){
        const alternatives=word.alternatives.map(exp=>rolesOfExpression(exp,seen));
        return alternatives.every(x=>JSON.stringify(x)===JSON.stringify(alternatives[0]))?alternatives[0]:null;
      }
      return null;
    };
    const freezeRole=role=>{if(Array.isArray(role)){role.forEach(freezeRole);Object.freeze(role);}else if(role&&typeof role==='object')Object.values(role).forEach(freezeRole);return role;};
    for(const rule of rules)for(const exp of rule.alternatives){
      const roles=Object.freeze(exp.words.filter(word=>word.keep||exp.fallbackCapture).map(word=>freezeRole(roleOfWord(word))));
      const tag=exp.tag??(gfExecutionTags.has(rule.tag)?rule.tag:null);
      exp.nodeDefinition=Object.freeze({rule:rule.name,ruleTag:rule.tag,tag,metadata:Object.freeze(exp.metadata),alternative:exp.alternative,expression:exp.expression,roles});
    }
  };
  refreshCaptures();
  return { source, rules, byName, expressions, lexer, refreshCaptures };
}

// src/grammar/parser.js
const gfParseFailure = Symbol('GrammarForge.parseFailure');
const gfEmptyChildren=Object.freeze([]);
const gfExecutionTags = new Set(['declare','assign','get','while','foreach','for','if','ternary','par','break','continue','return','func_declare','func_call','print','post_inc','post_dec','pre_inc','pre_dec','+','-','*','/','%','==','!=','<','<=','>','>=','&&','||','!','^','-#','+#']);
const gfRuleNode = class {
  constructor(definition,children,start,end){this.definition=definition;this.children=children;this.start=start;this.end=end;}
  get kind(){return 'rule';}get rule(){return this.definition.rule;}get ruleTag(){return this.definition.ruleTag;}
  get tag(){return this.definition.tag;}get metadata(){return this.definition.metadata;}get alternative(){return this.definition.alternative;}get expression(){return this.definition.expression;}
  get roles(){return this.definition.roles;}
  toJSON(){return {kind:'rule',rule:this.rule,ruleTag:this.ruleTag,tag:this.tag,metadata:this.metadata,alternative:this.alternative,expression:this.expression,roles:this.roles,children:this.children,start:this.start,end:this.end};}
};

function gfParse(compiled, source, options = {}) {
  const tokens = options.tokens || compiled.lexer.tokenize(source), rules = compiled.rules;
  const startRule = options.startRule === undefined ? rules[0] : compiled.byName.get(options.startRule);
  if (!startRule) throw new Error(`Unknown start rule: ${options.startRule}`);
  const memoMode = options.memoize ?? 'selective';
  const memo = memoMode === false ? null : rules.map(rule => memoMode === true || rule.memoize ? new Map() : null);
  const converted = new Array(tokens.length);
  const metrics = options.metrics;
  if (metrics) Object.assign(metrics,{tokens:tokens.length,ruleCalls:0,memoHits:0,memoEntries:0,alternatives:0,nodes:0,maxDepth:0});
  let cursor = 0, depth = 0, farthest = -1;
  const expected = new Set(), maxDepth = options.maxDepth ?? 512;
  const position = () => tokens[cursor]?.start ?? source.length;
  const recordFailure = (at, wanted) => {
    if (at > farthest) { farthest=at;expected.clear(); }
    if (at === farthest) for(const value of wanted)expected.add(value);
  };
  const canStart = expression => {
    if (expression.nullable) return true;
    const token=tokens[cursor];
    return !!token && (expression.firstTokenIds.has(token.id)||expression.firstValues.has(token.raw));
  };
  const expression = exp => {
    if(metrics)metrics.alternatives++;
    const begin=cursor, children=exp.outputCount?new Array(exp.outputCount):gfEmptyChildren;
    let captured=0;
    for(const word of exp.words) {
      const child=readWord(word);
      if(child===gfParseFailure){cursor=begin;return gfParseFailure;}
      if(word.keep||exp.fallbackCapture)children[captured++]=child;
    }
    return children;
  };
  function readRule(id) {
    if(metrics)metrics.ruleCalls++;
    const begin=cursor, table=memo?.[id], existing=table?.get(begin);
    if(existing!==undefined){if(metrics)metrics.memoHits++;if(existing.end<0)return gfParseFailure;cursor=existing.end;return existing.node;}
    const rule=rules[id];
    depth++;if(metrics&&depth>metrics.maxDepth)metrics.maxDepth=depth;
    if(depth>maxDepth)throw new GrammarError(`Maximum parse depth ${maxDepth} exceeded in ${rule.name}`,source,position(),position(),{rule:rule.name});
    let result=gfParseFailure;
    for(const exp of rule.alternatives) {
      if(rule.alternatives.length>1&&!canStart(exp)){recordFailure(cursor,exp.expected);continue;}
      const children=expression(exp);
      if(children===gfParseFailure)continue;
      const transparent=!rule.tag&&!exp.tag||(rule.tag==='exp'||rule.tag==='var')&&!exp.tag||exp.tag==='ternary'&&children.length===2&&children[1]===null;
      if(options.compact!==false&&id!==startRule.id&&transparent&&!exp.preserve){
        let meaningful=null,count=0;
        for(const child of children)if(child!==null&&(!Array.isArray(child)||child.length)){meaningful=child;count++;}
        if(count===1&&!Array.isArray(meaningful))result=meaningful;
      }
      if(result===gfParseFailure){
        result=new gfRuleNode(exp.nodeDefinition,children,tokens[begin]?.start??source.length,cursor>begin?tokens[cursor-1].end:tokens[begin]?.start??source.length);
        if(metrics)metrics.nodes++;
      }
      break;
    }
    depth--;
    if(table){table.set(begin,{end:result===gfParseFailure?-1:cursor,node:result});if(metrics)metrics.memoEntries++;}
    return result;
  }
  function readWord(word) {
    switch(word.kind) {
      case 'rule':return readRule(word.ref);
      case 'token': {
        const token=tokens[cursor];
        if(!token||token.id!==word.ref){recordFailure(cursor,[word.name]);return gfParseFailure;}
        const index=cursor++;
        if(!word.keep)return token;
        return converted[index]||(converted[index]=compiled.lexer.convert(token,source,options.numeric??options.numericType??compiled.lexer.numeric));
      }
      case 'literal': {
        const token=tokens[cursor];
        if(!token||token.raw!==word.name){recordFailure(cursor,[JSON.stringify(word.name)]);return gfParseFailure;}
        cursor++;return token;
      }
      case 'group': {
        for(const exp of word.alternatives){if(!canStart(exp))continue;const children=expression(exp);if(children!==gfParseFailure)return children.length===1?children[0]:children;}
        for(const exp of word.alternatives)recordFailure(cursor,exp.expected||Array.from(exp.first));
        return gfParseFailure;
      }
      case 'repeat': {
        const begin=cursor;
        if(word.quantifier==='?') {
          const child=readWord(word.word);
          if(child===gfParseFailure){cursor=begin;return null;}
          return child;
        }
        const children=[];
        while(true) {
          const at=cursor;
          if(children.length&&word.delimiter) {
            if(readWord(word.delimiter)===gfParseFailure){cursor=at;break;}
          }
          const child=readWord(word.word);
          if(child===gfParseFailure){cursor=at;break;}
          if(cursor===at)throw new GrammarError('Repeated term did not advance the input',source,position());
          children.push(child);
        }
        if(word.quantifier==='+'&&!children.length){cursor=begin;return gfParseFailure;}
        return children;
      }
    }
    throw new Error(`Unknown compiled grammar term: ${word.kind}`);
  }
  const ast=readRule(startRule.id);
  if(ast===gfParseFailure||cursor!==tokens.length) {
    if(ast!==gfParseFailure&&cursor>=farthest)recordFailure(cursor,['end of input']);
    const token=tokens[Math.max(0,farthest)], at=token?.start??source.length, end=token?.end??at;
    const wants=Array.from(expected).sort();
    throw new GrammarError(`Expected ${wants.join(' or ')||startRule.name}, found ${token?JSON.stringify(token.raw):'end of input'}`,source,at,end,{expected:wants,found:token?.type??null});
  }
  return ast;
}

// src/grammar/grammar.js
let RuleFunctionDefinition = class RuleFunctionDefinition {
  constructor(ruleName, expressionString, func) {
    if(typeof ruleName!=='string'||typeof expressionString!=='string'||typeof func!=='function')throw new TypeError('A rule function needs a rule name, expression, and function.');
    this.ruleName=ruleName;this.expressionString=expressionString;this.func=func;
    Object.freeze(this);
  }
};

let Grammar = class Grammar {
  constructor(source, options = {}, tokens) {
    if(Array.isArray(options))options={functions:options,tokens:tokens||undefined};
    if(options===null)options={tokens:tokens||undefined};
    this.source=this.grammar=source;
    this.options={...options};
    this.compiled=gfCompileGrammar(source,options);
    this.rules=this.compiled.rules;
    this.expressions=this.compiled.expressions;
    this.lexer=this.compiled.lexer;
    this.functions=options.functions||[];
    for(const fn of this.functions){
      const rule=this.compiled.byName.get(fn.ruleName);
      if(!rule)throw new Error(`Rule function references unknown rule ${fn.ruleName}`);
      if(!rule.alternatives.some(exp=>exp.expression===fn.expressionString))throw new Error(`Rule function references unknown alternative ${fn.ruleName}: ${fn.expressionString}`);
    }
    this.allowFunctionRecursion=options.allowFunctionRecursion!==false;
  }
  tokenize(source){return this.lexer.tokenize(source);}
  parse(source,options={}){return gfParse(this.compiled,source,{...this.options,...options});}
  parseTokens(tokens,source='',options={}){
    if(!Array.isArray(tokens))throw new TypeError('Tokens must be an array.');
    const normalized=tokens.map(token=>{
      const id=this.lexer.tokenIds.get(token?.type);
      if(id===undefined)throw new TypeError(`Unknown token type: ${token?.type}`);
      if(typeof token.raw!=='string'||!Number.isSafeInteger(token.start)||!Number.isSafeInteger(token.end)||token.start<0||token.end<token.start)throw new TypeError('Tokens require raw source text and valid source offsets.');
      const definition=this.lexer.nodeDefinitions[id];
      return token.definition===definition?token:new gfTokenNode(definition,token.raw,token.raw,token.start,token.end);
    });
    return gfParse(this.compiled,source,{...this.options,...options,tokens:normalized});
  }
  setParseTokenFunction(type,fn){
    this.lexer.setParseTokenFunction(type,fn);
    // Recompute the small static projection, including references to previously
    // punctuation-only alias rules. Existing AST definitions remain immutable.
    this.compiled.refreshCaptures();
    return this;
  }
  transform(ast,handlers=this.options.transforms||{},context) {
    const lookup=key=>Object.prototype.toString.call(handlers)==='[object Map]'?handlers.get(key):Object.prototype.hasOwnProperty.call(handlers,key)?handlers[key]:undefined;
    const visit=node=>{
      if(node===null)return null;
      if(Array.isArray(node))return node.map(visit);
      if(node.kind==='token'){const handler=lookup('token:'+node.type);return handler?handler(node.value,node,context):node.value;}
      const children=node.children.map(visit);
      const handler=lookup(node.rule+':'+node.expression)||lookup('tag:'+node.tag)||lookup(node.rule);
      return handler?handler(children,node,context):children.length===1?children[0]:children;
    };
    return visit(ast);
  }
  disableRecursion(){this.allowFunctionRecursion=false;return this;}
};
GF.Grammar=Grammar;
GF.RuleFunctionDefinition=RuleFunctionDefinition;
GF.compileGrammar=(source,options)=>new Grammar(source,options);

// src/script/common.js
// ScriptForge compiles once; a run owns only lexical slots, operand stacks and PCs.
const sfUninitialized = Object.freeze({ kind: 'ScriptForge.uninitialized' });
const sfLocalName = /^[a-z][A-Za-z0-9_$]*$/;
const sfGlobalName = /^[A-Z][A-Za-z0-9_$]*$/;
const sfName = /^[A-Za-z][A-Za-z0-9_$]*$/;
const sfEmptyNode = Object.freeze({ empty: true, exec: () => undefined });
const sfOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const sfArray = (value, label = 'Array') => {
  if (!Array.isArray(value) || Reflect.ownKeys(value).length !== value.length + 1)
    throw new TypeError(`${label} must be a dense array without extra properties.`);
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor || !sfOwn(descriptor, 'value') || !descriptor.enumerable)
      throw new TypeError(`${label} must contain enumerable data elements.`);
  }
  return value;
};
const sfFields = (value, fields, label = 'Compiled script checkpoint') => {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      Reflect.ownKeys(value).length !== fields.length || fields.some(key => {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        return !descriptor || !descriptor.enumerable || !sfOwn(descriptor, 'value');
      })) throw new TypeError(`Invalid ${label} fields.`);
  return value;
};
const sfInteger = (value, low = 0, high = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= low && value <= high;
const sfEntries = (value, label = 'Bindings') => {
  if (value instanceof Map) return [...value];
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be a Map or a named record.`);
  return Reflect.ownKeys(value).map(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !descriptor.enumerable || !sfOwn(descriptor, 'value'))
      throw new TypeError(`${label} require enumerable string data fields.`);
    return [key, descriptor.value];
  });
};
const sfClock = () => globalThis.performance?.now() ?? Date.now();

let ScriptError = class ScriptError extends Error {
  constructor(message, source = '', position = 0, scriptName = 'Script', cause) {
    const before = source.slice(0, position);
    const lines = before.split(/\r\n|\r|\n/);
    const line = lines.length, column = lines.at(-1).length + 1;
    super(`${scriptName}, line ${line}, column ${column}: ${message}`, { cause });
    this.name = 'ScriptError'; this.source = source; this.position = this.sourceStart = position;
    this.line = line; this.column = column; this.scriptName = scriptName;
    this.scriptLocation = Object.freeze({ line, column });
  }
};

let PlayerDecision = class PlayerDecision {
  constructor(player, prompt, choices) {
    sfArray(choices, 'Decision choices');
    if (typeof player !== 'string' || !player || typeof prompt !== 'string' || !prompt ||
        !choices.length || choices.some(choice => typeof choice !== 'string' || !choice) || new Set(choices).size !== choices.length)
      throw new TypeError('A decision requires a player, a prompt, and distinct choice IDs.');
    this.player = player; this.prompt = prompt; this.choices = Object.freeze([...choices]); Object.freeze(this);
  }
};

const sfOps = Object.freeze({ CONST: 0, LOAD: 1, GLOBAL: 2, FUNCTION: 3, INIT: 4, STORE: 5, SETGLOBAL: 6,
  POP: 7, DUP: 8, UNARY: 9, BINARY: 10, JUMP: 11, FALSE: 12, TRUE: 13, ENTER: 14, LEAVE: 15,
  CLOSURE: 16, CALL: 17, RETURN: 18, PRINT: 19, ARRAY: 20, OBJECT: 21, MEMBER: 22, METHOD: 23,
  ACTION: 24, AVAILABLE: 25, DECIDE: 26, YIELD: 27, ITER_INIT: 28, ITER_NEXT: 29, ITER_CLOSE: 30,
  CUSTOM: 31, UPDATE: 32, CALLNAME: 33, NOTNULL: 34, OPERATOR: 35 });

const sfDeepFreeze = value => {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) sfDeepFreeze(child);
  return Object.freeze(value);
};

// src/script/tagged.js
// Every grammar dialect lowers to the same small statement IR and RF expression AST.
const sfOperatorTags = new Set(['+', '-', '*', '/', '%', '^', '**', '==', '!=', '<', '<=', '>', '>=', '&&', '||', '!', '-#', '+#']);
const sfNodeName = node => {
  if (Array.isArray(node) && node.length === 1) return sfNodeName(node[0]);
  if (node?.kind === 'token' && typeof node.value === 'string') return node.value;
  if (node?.children?.length === 1) return sfNodeName(node.children[0]);
  throw new TypeError('Expected a variable name.');
};
const sfFlat = values => values.flat(Infinity).filter(value => value !== null && value !== undefined);
const sfNodePosition = node => node?.start ?? node?.position ?? 0;

// Roles are compiled from grammar tags before aliases are compacted. They keep
// statement meaning independent of a dialect's textual argument order.
const sfRoleArguments = node => {
  if(!Array.isArray(node?.roles))return null;
  const result=new Map();
  const add=(role,value,repeat,optional)=>{if(!result.has(role))result.set(role,[]);result.get(role).push({value,repeat,optional});};
  const names=descriptor=>typeof descriptor==='string'?[descriptor]:Array.isArray(descriptor)?descriptor.flatMap(names):descriptor&&typeof descriptor==='object'?names(descriptor.optional??descriptor.repeat):[];
  const visit=(descriptor,value,optional=false)=>{
    if(typeof descriptor==='string'){add(descriptor,value,false,optional);return;}
    if(Array.isArray(descriptor)){descriptor.forEach((child,index)=>visit(child,Array.isArray(value)?value[index]:null,optional));return;}
    if(!descriptor)return;
    if(sfOwn(descriptor,'optional')){
      if(value===null){for(const role of names(descriptor.optional))add(role,null,false,true);}
      else visit(descriptor.optional,value,true);
      return;
    }
    if(sfOwn(descriptor,'repeat')){
      const roles=new Set(names(descriptor.repeat));
      if(typeof descriptor.repeat==='string'){add(descriptor.repeat,value??[],true,optional);return;}
      for(const role of roles){
        const values=[];
        const collect=(desc,item)=>{if(desc===role)values.push(item);else if(Array.isArray(desc))desc.forEach((child,index)=>collect(child,item?.[index]));else if(desc?.optional)collect(desc.optional,item);};
        for(const item of value??[])collect(descriptor.repeat,item);add(role,values,true,optional);
      }
    }
  };
  node.roles.forEach((descriptor,index)=>visit(descriptor,node.children[index]));return result;
};
const sfTaggedChildren = node => {
  const children=node.children,roles=sfRoleArguments(node);if(!roles)return children;
  const scalar=(role,fallback,index=0)=>roles.get(role)?.filter(entry=>!entry.repeat)[index]?.value??children[fallback];
  const list=(role,fallback)=>roles.get(role)?.find(entry=>entry.repeat)?.value??children[fallback];
  const statement=(fallback,index=0)=>{
    const entries=roles.get('stmt')?.filter(entry=>!entry.repeat)??roles.get('block')?.filter(entry=>!entry.repeat);
    return entries&&index<entries.length?entries[index].value:children[fallback];
  };
  switch(node.tag){
    case 'get':case 'pre_inc':case 'pre_dec':case 'post_inc':case 'post_dec':return [scalar('var',0)];
    case 'declare':case 'assign':return [scalar('var',0),scalar('exp',1)];
    case 'print':case 'return':return [scalar('exp',0)];
    case 'while':return [scalar('exp',0),statement(1)];
    case 'foreach':return [scalar('var',0),scalar('exp',1),statement(2)];
    case 'if':return [scalar('exp',0),statement(1),statement(2,1)];
    case 'func_declare':return [scalar('var',0),list('var',1),scalar('block',2)??statement(2)];
    case 'func_call':return [scalar('var',0),list('exp',1)];
    default:return children;
  }
};

class ScriptLowerer {
  constructor(grammar, source = '', options = {}) {
    this.grammar = grammar; this.source = source; this.options = options;
    this.functions = new Map((grammar?.functions ?? []).map(definition => [`${definition.ruleName}\0${definition.expressionString}`, definition.func]));
    this.expressionCache = new WeakMap();
  }
  error(message, node) { throw new ScriptError(message, this.source, sfNodePosition(node), this.options.name); }
  callback(node) { return node?.kind === 'rule' ? this.functions.get(`${node.rule}\0${node.expression}`) : undefined; }
  operator(node,args,unary=false,position=sfNodePosition(node)) {
    if(this.callback(node))return {kind:'operator',operator:this.expression(node),args,unary,position};
    return unary?{kind:'unary',operation:node.tag.replace('#',''),child:args[0],position}
      :{kind:'binary',operation:node.tag,left:args[0],right:args[1],position};
  }
  expression(node) {
    if (node === null || node === undefined) return { kind: 'literal', value: undefined, position: 0 };
    if (Array.isArray(node)) {
      if (node.length === 1) return this.expression(node[0]);
      return { kind: 'array', elements: node.map(child => this.expression(child)), position: 0 };
    }
    if (this.expressionCache.has(node)) return this.expressionCache.get(node);
    const position = sfNodePosition(node), callback = this.callback(node);
    let result;
    if (callback) result = { kind: 'custom', node, callback, lowerer: this, position };
    else if (node.kind === 'token') {
      const value = node.tag === 'int' || node.tag === 'float'
        ? RF.Expressions.literal(node.raw, this.options.numericType ?? 'number') : node.value;
      result = { kind: 'literal', value, position };
    } else if (node.kind !== 'rule') {
      // Public RF AST is accepted directly by compileIR; grammar nodes are separate.
      result = node;
    } else {
      const children = sfTaggedChildren(node), tag = node.tag;
      if (node.ruleTag === 'var') result = { kind: 'literal', value: sfNodeName(node), position };
      else if (tag === 'get') result = { kind: 'reference', name: sfNodeName(children[0]), position };
      else if (tag === 'par') result = this.expression(children[0]);
      else if (tag === 'func_call') result = { kind: 'call', callee: { kind: 'reference', name: sfNodeName(children[0]), position }, args: sfFlat(children[1] ?? []).map(child => this.expression(child)), position };
      else if (['post_inc','post_dec','pre_inc','pre_dec'].includes(tag)) result = { kind: 'update', name: sfNodeName(children[0]), operation: tag.endsWith('inc') ? '+' : '-', prefix: tag.startsWith('pre'), position };
      else if (tag === 'ternary') {
        const optional = children[1];
        result = optional === null || optional?.length === 0 ? this.expression(children[0]) : {
          kind: 'conditional', condition: this.expression(children[0]), whenTrue: this.expression(optional[0]), whenFalse: this.expression(optional[1]), position
        };
      } else if (tag === 'array') result = { kind: 'array', elements: sfFlat(children).map(child => this.expression(child)), position };
      else if (tag === 'object') result = {kind:'object',entries:sfFlat(children).map(pair=>({key:sfNodeName(pair.children[0]),value:this.expression(pair.children[1])})),position};
      else if (tag === 'postfix') {
        result=this.expression(children[0]);
        for(const suffix of children[1]??[]){
          if(suffix.tag==='call_suffix')result={kind:'call',callee:result,args:sfFlat(suffix.children[0]??[]).map(child=>this.expression(child)),position:sfNodePosition(suffix)};
          else if(suffix.tag==='index_suffix')result={kind:'member',object:result,property:this.expression(suffix.children[0]),computed:true,position:sfNodePosition(suffix)};
          else if(suffix.tag==='member_suffix')result={kind:'member',object:result,property:sfNodeName(suffix.children[0]),computed:false,position:sfNodePosition(suffix)};
          else this.error('Unknown postfix expression suffix.',suffix);
        }
      }
      else if (tag === 'action' || tag === 'available' || node.rule === 'action' || node.rule === 'act_avail') result = {
        kind: 'action', name: sfNodeName(children[0]), args: sfFlat(children[1] ?? []).map(child => this.expression(child)), available: tag === 'available' || node.rule === 'act_avail', position: sfNodePosition(children[0])
      };
      else if (tag === 'yield') result = { kind: 'yield', value: this.expression(children[0]), position };
      else if (tag === 'index') result = { kind: 'member', object: this.expression(children[0]), property: this.expression(children[1]), computed: true, position };
      else if (tag === 'member') result = { kind: 'member', object: this.expression(children[0]), property: sfNodeName(children[1]), computed: false, position };
      else if (tag === 'null') result = { kind: 'literal', value: null, position };
      else if (children.length === 0) this.error(`Rule ${node.rule} has no expression meaning. Supply a rule function or execution tag.`, node);
      else if (children.length === 1) result = this.expression(children[0]);
      else if (children[0]?.kind === 'rule' && sfOperatorTags.has(children[0].tag)) result = this.operator(children[0],[this.expression(children[1])],true,position);
      else if (children.length === 2 && (children[1] === null || Array.isArray(children[1]))) {
        result = this.expression(children[0]);
        const rest = children[1];
        if (rest !== null && rest.length) {
          const pairs = Array.isArray(rest[0]) ? rest : [rest];
          for (const pair of pairs) {
            if (!Array.isArray(pair) || pair.length !== 2 || !sfOperatorTags.has(pair[0]?.tag)) this.error(`Cannot infer expression operators for rule ${node.rule}.`, node);
            result = this.operator(pair[0],[result,this.expression(pair[1])]);
          }
        }
      } else if (children.length === 3 && sfOperatorTags.has(children[1]?.tag)) result = this.operator(children[1],[this.expression(children[0]),this.expression(children[2])],false,position);
      else this.error(`Cannot infer expression behavior for rule ${node.rule}. Supply a rule function or execution tag.`, node);
    }
    this.expressionCache.set(node, result); return result;
  }
  statement(node) {
    if (node === null || node === undefined) return { kind: 'list', statements: [], position: 0 };
    if (Array.isArray(node)) return { kind: 'list', statements: sfFlat(node).map(child => this.statement(child)), position: sfNodePosition(node[0]) };
    const position = sfNodePosition(node), tag = node.tag, children = node.children?sfTaggedChildren(node):[], callback = this.callback(node);
    if (callback) return { kind: 'expression', value: this.expression(node), position };
    if (node.ruleTag === 'block' || tag === 'block') return { kind: 'block', body: this.statement(children[0]), position };
    if (tag === 'declare') return { kind: 'declare', name: sfNodeName(children[0]), value: children[1] ? this.expression(children[1]) : { kind:'literal',value:null,position }, position };
    if (tag === 'assign') return { kind: 'assign', name: sfNodeName(children[0]), value: this.expression(children[1]), declare: node.metadata.includes('no_declare'), position };
    if (tag === 'print') return { kind: 'print', value: children[0] ? this.expression(children[0]) : { kind:'literal',value:'',position }, position };
    if (tag === 'return') return { kind: 'return', value: this.expression(children[0]), position };
    if (tag === 'if') return { kind: 'if', condition: this.expression(children[0]), then: this.statement(children[1]), otherwise: children[2] ? this.statement(children[2]) : null, position };
    if (tag === 'while') return { kind: 'while', condition: this.expression(children[0]), body: this.statement(children[1]), position };
    if (tag === 'foreach') return { kind: 'foreach', name: sfNodeName(children[0]), iterable: this.expression(children[1]), body: this.statement(children[2]), position };
    if (tag === 'break' || tag === 'continue') return { kind: tag, position };
    if (tag === 'func_declare') return { kind: 'function', name: sfNodeName(children[0]), parameters: sfFlat(children[1] ?? []).map(sfNodeName), body: this.statement(children[2]), position };
    if (tag || node.ruleTag === 'exp' || node.ruleTag === 'stmt_exp') return { kind: 'expression', value: this.expression(node), position };
    if (children.length === 1) return this.statement(children[0]);
    // Statement-list dialects can put ignored delimiters around nested groups.
    const flat = sfFlat(children);
    if (!flat.length) return { kind:'list',statements:[],position };
    if (flat.every(child => child.kind === 'rule' && (child.ruleTag === 'stmt' || child.ruleTag === 'block'))) return { kind:'list',statements:flat.map(child=>this.statement(child)),position };
    return { kind: 'expression', value: this.expression(node), position };
  }
}

// src/script/compiler.js
class ScriptCompiler {
  constructor(source, options = {}) {
    this.source = source; this.options = options; this.functions = []; this.layouts = []; this.fragments = [];
    this.hasEffects = false; this.hasCustom = false;this.scriptCalls=[];
  }
  error(message, node) { throw new ScriptError(message, this.source, node?.position ?? 0, this.options.name); }
  layout(parent = null, kind = 'block') {
    const layout = { id: this.layouts.length, parent: parent?.id ?? null, kind, names: [], bindings: new Map(), iterator: null, functionSlots:new Set(), writtenSlots:new Set() };
    this.layouts.push(layout); return layout;
  }
  declare(scope, name, node, { existing = false, hidden = false } = {}) {
    if (!hidden && !sfLocalName.test(name)) this.error(`Local variable '${name}' must begin with a lowercase letter. Uppercase identifiers are registered RF globals.`, node);
    if (scope.bindings.has(name)) {
      if (existing) return scope.bindings.get(name);
      this.error(`Local variable '${name}' is already declared.`, node);
    }
    // Default preserves GrammarForge's explicit no-shadowing rule.
    if (!hidden && !this.options.allowShadowing) {
      for (let parent = scope.parent === null ? null : this.layouts[scope.parent]; parent; parent = parent.parent === null ? null : this.layouts[parent.parent])
        if (parent.bindings.has(name)) this.error(`Variable shadowing is disabled: '${name}'.`, node);
    }
    const slot = scope.names.length; scope.names.push(name); scope.bindings.set(name, slot); return slot;
  }
  resolve(scope, name) {
    let depth = 0;
    for (let current = scope; current; current = current.parent === null ? null : this.layouts[current.parent], depth++)
      if (current.bindings.has(name)) return { depth, slot: current.bindings.get(name) };
    return null;
  }
  bindingScope(scope,address){for(let depth=address.depth;depth;depth--)scope=this.layouts[scope.parent];return scope;}
  markWrite(scope,address){this.bindingScope(scope,address).writtenSlots.add(address.slot);}
  elideEmptyScopes() {
    // Empty statement blocks have no bindings or iterator lifetime to own.
    // Resolve their parent relationships once instead of allocating an empty
    // environment on every loop iteration or function entry.
    const parents=this.layouts.map(layout=>layout.parent);
    const retained=this.layouts.map(layout=>layout.kind!=='block'||layout.names.length!==0);
    const nearest=id=>{while(id!==null&&!retained[id])id=parents[id];return id;};
    const nextParents=parents.map(parent=>nearest(parent));
    const walk=(id,count)=>{while(count--)id=parents[id];return id;};
    const depth=(from,to)=>{let count=0;while(from!==to){from=nextParents[from];count++;}return count;};
    for(const fn of [...this.functions,...this.fragments]){
      const old=fn.code,code=[],positions=new Array(old.length+1);fn.root=nearest(fn.root);
      for(let index=0;index<old.length;index++){
        const instruction=old[index],layout=instruction.layout,nextLayout=nearest(layout);positions[index]=code.length;
        instruction.layout=nextLayout;
        if(instruction.op===sfOps.ENTER){if(!retained[instruction.targetLayout])continue;}
        else if(instruction.op===sfOps.LEAVE){instruction.count=depth(nextLayout,nearest(walk(layout,instruction.count)));if(!instruction.count)continue;}
        else if(instruction.op===sfOps.LOAD||instruction.op===sfOps.STORE)instruction.depth=depth(nextLayout,nearest(walk(layout,instruction.depth)));
        else if(instruction.op===sfOps.UPDATE&&instruction.address)instruction.address.depth=depth(nextLayout,nearest(walk(layout,instruction.address.depth)));
        code.push(instruction);
      }
      positions[old.length]=code.length;
      for(const instruction of code)if(instruction.target!==undefined)instruction.target=positions[instruction.target];
      fn.code=code;
    }
    for(const layout of this.layouts)layout.parent=nextParents[layout.id];
  }
  compile(body, parameters = []) {
    const root = this.layout(null, 'function');
    for (const name of parameters) this.declare(root, name, body);
    const main = { id: 0, name: this.options.name ?? 'Script', parameters: [...parameters], root: root.id, code: [] };
    this.functions.push(main);
    const builder = new ScriptBuilder(this, main, root);
    builder.statement(body); builder.emit(sfOps.CONST, { value: undefined }, 1); builder.emit(sfOps.RETURN, {}, -1);
    for(const {scope,slot} of this.scriptCalls)if(!scope.functionSlots.has(slot)||scope.writtenSlots.has(slot))this.hasEffects=true;
    this.elideEmptyScopes();
    // Public descriptors contain arrays and integers, never mutable lookup Maps.
    for (const layout of this.layouts) {
      delete layout.bindings;delete layout.functionSlots;delete layout.writtenSlots; Object.freeze(layout.names); Object.freeze(layout);
    }
    for (const fn of [...this.functions, ...this.fragments]) {
      Object.freeze(fn.parameters); fn.code.forEach(instruction=>{if(instruction.address)Object.freeze(instruction.address);Object.freeze(instruction);}); Object.freeze(fn.code); Object.freeze(fn);
    }
    return { functions: Object.freeze(this.functions), layouts: Object.freeze(this.layouts), fragments: Object.freeze(this.fragments), hasEffects: this.hasEffects, hasCustom: this.hasCustom };
  }
}

class ScriptBuilder {
  constructor(compiler, fn, scope) { this.compiler = compiler; this.fn = fn; this.scope = scope; this.depth = 0; this.loops = []; }
  emit(op, fields = {}, delta = 0, node) {
    const instruction = { op, ...fields, position: node?.position ?? 0, stack: this.depth, layout: this.scope.id };
    this.fn.code.push(instruction); this.depth += delta;
    if (this.depth < 0) throw new Error('Compiler operand stack underflow.');
    return this.fn.code.length - 1;
  }
  patch(index, target = this.fn.code.length) { this.fn.code[index].target = target; }
  enter(layout, node) { this.emit(sfOps.ENTER, { targetLayout: layout.id }, 0, node); this.scope = layout; }
  leave(count = 1, node) {
    this.emit(sfOps.LEAVE, { count }, 0, node);
    for (let i = 0; i < count; i++) this.scope = this.compiler.layouts[this.scope.parent];
  }
  predeclare(statements) {
    for (const statement of statements) {
      if (statement.kind === 'function') this.scope.functionSlots.add(this.compiler.declare(this.scope, statement.name, statement, { existing: true }));
      else if (statement.kind === 'list') this.predeclare(statement.statements);
    }
  }
  statement(node) {
    const c = this.compiler;
    if (node.kind === 'list') { this.predeclare(node.statements); for (const statement of node.statements) this.statement(statement); return; }
    if (node.kind === 'block') {
      const scope = c.layout(this.scope); this.enter(scope, node); this.statement(node.body); this.leave(1, node); return;
    }
    if (node.kind === 'declare') {
      const slot = c.declare(this.scope, node.name, node); this.expression(node.value); this.emit(sfOps.INIT, { slot }, -1, node); return;
    }
    if (node.kind === 'assign') {
      if (sfGlobalName.test(node.name)) { this.expression(node.value); this.emit(sfOps.SETGLOBAL, { name: node.name }, -1, node); c.hasEffects = true; return; }
      let address = c.resolve(this.scope, node.name);
      if (!address) {
        if (!node.declare) c.error(`Unresolved local variable '${node.name}'.`, node);
        address = { depth: 0, slot: c.declare(this.scope, node.name, node) };
      }
      c.markWrite(this.scope,address);this.expression(node.value); this.emit(sfOps.STORE, { ...address, initialize: !!node.declare }, -1, node); return;
    }
    if (node.kind === 'expression') { this.expression(node.value,true); this.emit(sfOps.POP, {}, -1, node); return; }
    if (node.kind === 'print') { this.expression(node.value); this.emit(sfOps.PRINT, {}, -1, node); return; }
    if (node.kind === 'return') { this.expression(node.value); this.emit(sfOps.RETURN, {}, -1, node); return; }
    if (node.kind === 'if') {
      this.expression(node.condition); const otherwise = this.emit(sfOps.FALSE, { target: 0 }, -1, node);
      this.statement(node.then);
      if (node.otherwise) { const end = this.emit(sfOps.JUMP, { target: 0 }, 0, node); this.patch(otherwise); this.statement(node.otherwise); this.patch(end); }
      else this.patch(otherwise);
      return;
    }
    if (node.kind === 'while') {
      const condition = this.fn.code.length;
      this.expression(node.condition); const exit = this.emit(sfOps.FALSE, { target: 0 }, -1, node);
      const loop = { scope: this.scope, continueTarget: condition, breaks: [] }; this.loops.push(loop);
      this.statement(node.body); this.emit(sfOps.JUMP, { target: condition }, 0, node);
      this.patch(exit); for (const jump of loop.breaks) this.patch(jump); this.loops.pop(); return;
    }
    if (node.kind === 'foreach') {
      if(c.options.portable===false)c.hasEffects=true;
      this.expression(node.iterable);
      const loopScope = c.layout(this.scope, 'loop');
      const variable = c.declare(loopScope, node.name, node);
      const iterator = c.declare(loopScope, `$iterator${loopScope.id}`, node, { hidden: true }); loopScope.iterator = iterator;
      this.enter(loopScope, node); this.emit(sfOps.ITER_INIT, { slot: iterator }, -1, node);
      const condition = this.fn.code.length;
      const exit = this.emit(sfOps.ITER_NEXT, { slot: iterator, variable, target: 0 }, 0, node);
      const loop = { scope: this.scope, continueTarget: condition, breaks: [] }; this.loops.push(loop);
      this.statement(node.body); this.emit(sfOps.JUMP, { target: condition }, 0, node);
      this.patch(exit); for (const jump of loop.breaks) this.patch(jump);
      this.emit(sfOps.ITER_CLOSE, { slot: iterator }, 0, node); this.leave(1, node); this.loops.pop(); return;
    }
    if (node.kind === 'break' || node.kind === 'continue') {
      const loop = this.loops.at(-1); if (!loop) c.error(`${node.kind} requires an enclosing loop.`, node);
      let count = 0, scope = this.scope;
      while (scope !== loop.scope) { scope = c.layouts[scope.parent]; count++; }
      if (count) this.emit(sfOps.LEAVE, { count }, 0, node);
      const jump = this.emit(sfOps.JUMP, { target: node.kind === 'continue' ? loop.continueTarget : 0 }, 0, node);
      if (node.kind === 'break') loop.breaks.push(jump); return;
    }
    if (node.kind === 'function') {
      const slot = c.declare(this.scope, node.name, node, { existing: true });
      this.scope.functionSlots.add(slot);
      const root = c.layout(this.scope, 'function');
      for (const name of node.parameters) c.declare(root, name, node);
      const fn = { id: c.functions.length, name: node.name, parameters: [...node.parameters], root: root.id, code: [] };
      c.functions.push(fn);
      const builder = new ScriptBuilder(c, fn, root); builder.statement(node.body);
      builder.emit(sfOps.CONST, { value: undefined }, 1, node); builder.emit(sfOps.RETURN, {}, -1, node);
      this.emit(sfOps.CLOSURE, { functionId: fn.id }, 1, node); this.emit(sfOps.STORE, { depth: 0, slot, initialize: true }, -1, node); return;
    }
    c.error(`Unsupported statement kind '${node.kind}'.`, node);
  }
  reference(node, callable = false) {
    const c = this.compiler, address = c.resolve(this.scope, node.name);
    if (sfGlobalName.test(node.name)) { this.emit(sfOps.GLOBAL, { name: node.name }, 1, node);c.hasEffects=true; return; }
    if (address) { this.emit(sfOps.LOAD, { ...address, name: node.name }, 1, node); return; }
    if (callable && sfLocalName.test(node.name)) { this.emit(sfOps.FUNCTION, { name: node.name }, 1, node); return; }
    c.error(`Unresolved local variable '${node.name}'.`, node);
  }
  expression(node,discard=false) {
    const c = this.compiler;
    if (node.kind === 'literal') { if(node.value!==null&&['object','function'].includes(typeof node.value))c.hasEffects=true;this.emit(sfOps.CONST, { value: node.value }, 1, node); return; }
    if (node.kind === 'reference') { this.reference(node); return; }
    if (node.kind === 'unary') { const callback=c.options.operators?.get(node.operation==='-'||node.operation==='+'?node.operation+'#':node.operation);this.expression(node.child); this.emit(sfOps.UNARY, { operation: node.operation,callback }, 0, node);if(callback)c.hasEffects=true;return; }
    if(node.kind==='operator'){
      // The reference evaluates a custom unary selector before its operand,
      // and a binary selector after both operands. Keep that observable order.
      if(node.unary)this.expression(node.operator);
      for(const argument of node.args)this.expression(argument);
      if(!node.unary)this.expression(node.operator);
      const operators=c.options.operators;
      this.emit(sfOps.OPERATOR,{unary:node.unary,lookup:operators?tag=>operators.get(tag):null},-node.args.length,node);c.hasEffects=true;return;
    }
    if (node.kind === 'binary') {
      const callback=c.options.operators?.get(node.operation);
      this.expression(node.left);
      if (!callback&&['&&','||','??'].includes(node.operation)) {
        this.emit(sfOps.DUP, {}, 1, node);
        const end = this.emit(node.operation === '&&' ? sfOps.FALSE : node.operation==='||'?sfOps.TRUE:sfOps.NOTNULL, { target: 0 }, -1, node);
        this.emit(sfOps.POP, {}, -1, node); this.expression(node.right); this.patch(end);
      } else { this.expression(node.right); this.emit(sfOps.BINARY, { operation: node.operation,callback }, -1, node);if(callback)c.hasEffects=true; }
      return;
    }
    if (node.kind === 'conditional') {
      this.expression(node.condition); const otherwise = this.emit(sfOps.FALSE, { target: 0 }, -1, node);
      const before = this.depth; this.expression(node.whenTrue); const end = this.emit(sfOps.JUMP, { target: 0 }, 0, node);
      this.patch(otherwise); this.depth = before; this.expression(node.whenFalse); this.patch(end); return;
    }
    if (node.kind === 'array') { for (const element of node.elements) this.expression(element); this.emit(sfOps.ARRAY, { count: node.elements.length }, 1-node.elements.length, node); return; }
    if (node.kind === 'object') { for (const entry of node.entries) this.expression(entry.value); this.emit(sfOps.OBJECT, { keys: Object.freeze(node.entries.map(entry=>entry.key)) }, 1-node.entries.length, node); return; }
    if (node.kind === 'member') {
      this.expression(node.object); if (node.computed) this.expression(node.property); else this.emit(sfOps.CONST, { value: node.property }, 1, node);
      this.emit(sfOps.MEMBER, {}, -1, node); c.hasEffects=true;return;
    }
    if (node.kind === 'call') {
      const callee = node.callee ?? { kind:'reference',name:node.name,position:node.position };
      const address=callee.kind==='reference'&&!sfGlobalName.test(callee.name)?c.resolve(this.scope,callee.name):null;
      // Only a lexically declared, never reassigned script-function binding is
      // provably local. Parameter/dynamic/native calls remain transactional.
      if(address)c.scriptCalls.push({scope:c.bindingScope(this.scope,address),slot:address.slot});else c.hasEffects=true;
      if(callee.kind==='reference'&&!sfGlobalName.test(callee.name)&&!c.resolve(this.scope,callee.name)){
        if(!sfLocalName.test(callee.name))c.error(`Invalid local function name '${callee.name}'.`,node);
        for(const argument of node.args)this.expression(argument);
        this.emit(sfOps.CALLNAME,{name:callee.name,count:node.args.length},1-node.args.length,node);
        // Host code may replace a builtin before any later execution.
        c.hasEffects=true;
        return;
      }
      if (callee.kind === 'reference') {this.reference(callee, true);if(sfGlobalName.test(callee.name))c.hasEffects=true;}
      else if (callee.kind === 'member') {
        this.expression(callee.object); if (callee.computed) this.expression(callee.property); else this.emit(sfOps.CONST, {value:callee.property},1,node);
        this.emit(sfOps.METHOD, {}, -1, node);
        c.hasEffects=true;
      } else {this.expression(callee);c.hasEffects=true;}
      for (const argument of node.args) this.expression(argument);
      this.emit(sfOps.CALL, { count: node.args.length }, -node.args.length, node); return;
    }
    if (node.kind === 'action') {
      if (!sfName.test(node.name)) c.error(`Invalid action name '${node.name}'.`, node);
      if(node.name!=='Decide'){
        const action=c.options.actions?.get(node.name);
        if(!action)c.error(`Unknown script action '${node.name}'.`,node);
        if(!node.available&&!discard&&!action.returnsValue)c.error(`Script action '${node.name}' does not return a value. Use a getter to read state.`,node);
        if(action.parameters!==null){const minimum=action.parameters.filter(parameter=>!parameter.optional).length;if(node.args.length<minimum||node.args.length>action.parameters.length)c.error(`Invalid number of arguments for '${node.name}'.`,node);}
      }
      for (const argument of node.args) this.expression(argument);
      const op = node.available ? sfOps.AVAILABLE : node.name === 'Decide' ? sfOps.DECIDE : sfOps.ACTION;
      if (op === sfOps.DECIDE && node.args.length !== 3) c.error('Decide requires a player, prompt, and choices.', node);
      this.emit(op, { name: node.name, count: node.args.length }, 1-node.args.length, node);
      if (op === sfOps.ACTION) c.hasEffects = true;
      return;
    }
    if (node.kind === 'yield') { this.expression(node.value); this.emit(sfOps.YIELD, {}, 0, node); return; }
    if (node.kind === 'update') {
      if (!sfGlobalName.test(node.name) && !c.resolve(this.scope, node.name)) c.error(`Unresolved local variable '${node.name}'.`, node);
      const address=c.resolve(this.scope,node.name);if(address)c.markWrite(this.scope,address);
      this.emit(sfOps.UPDATE, { name:node.name, address, operation:node.operation, prefix:node.prefix, unit:RF.Expressions.literal('1',c.options.numericType) }, 1, node);
      if (sfGlobalName.test(node.name)) c.hasEffects = true;
      return;
    }
    if (node.kind === 'custom') {
      c.hasCustom = true; c.hasEffects = true;
      const fragments = new Map();
      const prepare = child => {
        if (child === null) return;
        if (Array.isArray(child)) { child.forEach(prepare); return; }
        if (fragments.has(child)) return;
        const fragment = { id:c.fragments.length, name:'grammar callback', root:this.scope.id, parameters:[], code:[] };
        c.fragments.push(fragment); fragments.set(child, fragment.id);
        const builder = new ScriptBuilder(c, fragment, this.scope);
        if (child.ruleTag === 'stmt' || child.ruleTag === 'block') {
          builder.statement(node.lowerer.statement(child)); builder.emit(sfOps.CONST,{value:undefined},1,node);
        } else builder.expression(node.lowerer.expression(child));
        builder.emit(sfOps.RETURN,{},-1,node);
      };
      node.node.children.forEach(prepare);
      this.emit(sfOps.CUSTOM, { node:node.node, callback:node.callback, fragments }, 1, node); return;
    }
    c.error(`Unsupported expression kind '${node.kind}'.`, node);
  }
}

// src/script/execution.js
const sfClosures = new WeakSet();
const sfClosureOwners = new WeakMap();
const sfEnvironments = new WeakSet();
const sfEnvironment = (program, layout, parent, uninitialized) => {
  const environment = { layout, parent, values: new Array(program.layouts[layout].names.length).fill(uninitialized) };
  sfEnvironments.add(environment); return environment;
};
const sfClosure = (program, functionId, environment) => {
  const closure = Object.freeze({ functionId, environment }); sfClosures.add(closure);sfClosureOwners.set(closure,program); return closure;
};
const sfAddress = (environment, depth) => { while (depth--) environment = environment.parent; return environment; };
const sfReadyState = () => ({ status:'ready',frames:[],output:[],result:undefined,steps:0,decisionCount:0,pause:null,uninitialized:sfUninitialized });

let ScriptExecution = class ScriptExecution {
  constructor(program, { forge = program.forge, context = forge?.context, instructionLimit = forge?.instructionLimit ?? 100000,
      maxCallDepth = forge?.maxCallDepth ?? 256, maxExecutionTime=program.metadata.maxExecutionTime??Infinity, now = sfClock, trigger = null, borrowInputs = false } = {}) {
    if (!program || !forge || forge!==program.forge&&forge.hostVersion !== program.hostVersion)
      throw new Error('Execution requires a ScriptForge environment with the same host version as its program.');
    if (!sfInteger(instructionLimit,1) || !sfInteger(maxCallDepth,1) || !(maxExecutionTime>0) || typeof now !== 'function') throw new TypeError('Invalid script execution limits or clock.');
    this.program=program; this.forge=forge; this.context=context; this.instructionLimit=instructionLimit; this.maxCallDepth=maxCallDepth;
    this.trigger=trigger; this.borrowInputs=borrowInputs; this.maxExecutionTime=maxExecutionTime;this._now=now; this._state=sfReadyState(); this._busy=false; this._disposed=false;
    this._snapshotRevision=null; this._snapshotHelper=null; this._lastError=null;this._workTime=0;
  }
  get status(){return this._disposed?'disposed':this._state.status;}
  get result(){return this._state.result;}
  get output(){return this._state.output.slice();}
  get instructionsExecuted(){return this._state.steps;}
  get workTime(){return this._workTime;}
  get error(){return this._lastError;}
  _assertUsable(){if(this._disposed)throw new Error('Script execution is disposed.');if(this._busy)throw new Error('A script execution cannot reenter itself.');this.forge._assertUsable();}
  _failure(message, instruction, cause){return new ScriptError(message,this.program.source,instruction?.position??0,this.program.name,cause);}
  start(bindings={}) {
    this._assertUsable();if(this.status!=='ready')throw new Error('This script execution has already started.');
    const parameters=this.program.parameters;let values;
    if(bindings instanceof Map){
      if(bindings.size!==parameters.length||parameters.some(name=>!bindings.has(name)))throw new TypeError('Script arguments must match the declared lowercase parameters.');
      values=parameters.map(name=>bindings.get(name));
    }else{
      if(!bindings||typeof bindings!=='object'||Array.isArray(bindings)||Reflect.ownKeys(bindings).length!==parameters.length)throw new TypeError('Script arguments must match the declared lowercase parameters.');
      values=parameters.map(name=>{
        const descriptor=Object.getOwnPropertyDescriptor(bindings,name);
        if(!descriptor||!descriptor.enumerable||!sfOwn(descriptor,'value'))throw new TypeError('Script arguments require enumerable string data fields matching the declared parameters.');
        return descriptor.value;
      });
    }
    if(!this.borrowInputs&&values.some(value=>value!==null&&typeof value==='object'||this.program.portable&&(typeof value==='function'||typeof value==='symbol'||typeof value==='number'&&!Number.isFinite(value))))values=RF.SnapshotCodec.cloneGraph(values);
    const state=sfReadyState();state.status='running';
    const fn=this.program.functions[0],environment=sfEnvironment(this.program,fn.root,null,state.uninitialized);
    for(let index=0;index<parameters.length;index++)environment.values[index]=values[index];
    state.frames.push({functionId:0,pc:0,env:environment,stack:[],returnSlot:-1});
    this._advance(state);return this;
  }
  getDecision(player) {
    const pause=this._state.pause;
    if(this.status!=='waiting'||pause?.kind!=='decision'||pause.request.player!==player)return null;
    return {id:pause.id,prompt:pause.request.prompt,choices:[...pause.request.choices]};
  }
  get yielded(){return this.status==='yielded'?this._state.pause.value:undefined;}
  answer(player,id,choice) {
    this._assertUsable();const pause=this._state.pause;
    if(this.status!=='waiting'||pause?.kind!=='decision'||pause.id!==id||pause.request.player!==player)throw new Error('This player decision is no longer available.');
    if(!pause.request.choices.includes(choice))throw new Error('The answer is not one of the available choices.');
    return this._resume(choice);
  }
  resume(value) {
    this._assertUsable();if(this.status!=='yielded')throw new Error('Generic resume requires a yielded script; use answer for player decisions.');
    return this._resume(value);
  }
  _resume(value) {
    // A staged continuation lets a failed action roll back both RF state and PC.
    const payload=RF.SnapshotCodec.cloneGraph(this._statePayload(this._state));
    const state=payload.state;this._brandState(payload);
    const frame=state.frames.at(-1),pause=state.pause;
    frame.stack[pause.slot]=RF.SnapshotCodec.cloneGraph(value);
    state.pause=null;state.status='running';this._advance(state);return this;
  }
  _advance(state) {
    const previous=this._state,started=this._now();this._busy=true;this._lastError=null;this._segmentFirstStep=state.steps;let elapsed=null;
    const run=()=>{
      this._drive(state,this.instructionLimit);
      elapsed=this._now()-started;
      if(!Number.isFinite(elapsed)||elapsed<0)throw new Error('The script clock moved backwards or returned a nonfinite value.');
      if(elapsed>this.maxExecutionTime)throw new Error(`Script exceeded its ${this.maxExecutionTime} millisecond execution budget.`);
      this._replaceState(state,previous);
    };
    try {
      if(!this.program.hasEffects&&!this.borrowInputs&&!this._snapshotRevision&&!RF.Extensions.inTransaction())run();
      else RF.transaction(run,{record:false});
    } catch(error){this._lastError=error;error.execution??=this;throw error;}
    finally{if(elapsed===null){try{elapsed=this._now()-started;}catch{elapsed=0;}}if(Number.isFinite(elapsed)&&elapsed>=0)this._workTime+=elapsed;this._busy=false;}
  }
  _replaceState(next,previous=this._state) {
    if(RF.Extensions.inTransaction())RF.changeState(this,{apply:()=>{this._state=next;},revert:()=>{this._state=previous;},detail:{kind:'script-continuation',program:this.program.id??this.program.name}});
    else this._state=next;
    if(this._snapshotRevision)this._snapshotRevision.value=this._snapshotRevision.value===Number.MAX_SAFE_INTEGER?0:this._snapshotRevision.value+1;
  }
  _definition(frame){return frame.functionId<0?this.program.fragments[-frame.functionId-1]:this.program.functions[frame.functionId];}
  _closeEnvironment(environment) {
    const slot=this.program.layouts[environment.layout].iterator;
    if(slot===null)return;
    const iterator=environment.values[slot];
    if(iterator&&iterator!==this._state.uninitialized&&iterator.kind==='iterator'&&!iterator.closed){iterator.closed=true;iterator.iterator.return?.();}
  }
  _closeFrame(frame) {
    if(frame.functionId<0)return;
    const root=this._definition(frame).root;
    for(let environment=frame.env;environment;environment=environment.parent){this._closeEnvironment(environment);if(environment.layout===root)break;}
  }
  _drive(state,limit,fragment=false) {
    const firstStep=state.steps,program=this.program,forge=this.forge;
    let currentInstruction=null;
    try {
      while(state.frames.length&&state.pause===null){
        if(state.steps-firstStep>=limit)throw this._failure('The script exceeded its instruction limit without pausing.',currentInstruction);
        const frame=state.frames.at(-1),fn=this._definition(frame),instruction=fn.code[frame.pc++],stack=frame.stack;
        if(!instruction)throw this._failure('Invalid instruction pointer.',currentInstruction);
        currentInstruction=instruction;state.steps++;
        switch(instruction.op){
          case sfOps.CONST:stack.push(instruction.value);break;
          case sfOps.LOAD:{const value=sfAddress(frame.env,instruction.depth).values[instruction.slot];if(value===state.uninitialized)throw new Error(`Local variable '${instruction.name}' is not initialized.`);stack.push(value);break;}
          case sfOps.GLOBAL:stack.push(forge.globals.read(instruction.name));break;
          case sfOps.FUNCTION:{const fn=forge.functions.get(instruction.name)??RF.Expressions.getFunction(instruction.name);if(typeof fn!=='function')throw new Error(`Unresolved function '${instruction.name}'.`);stack.push(fn);break;}
          case sfOps.INIT:if(frame.env.values[instruction.slot]!==state.uninitialized)throw new Error(`Local variable '${program.layouts[frame.env.layout].names[instruction.slot]}' is already initialized.`);else frame.env.values[instruction.slot]=stack.pop();break;
          case sfOps.STORE:{const environment=sfAddress(frame.env,instruction.depth);if(!instruction.initialize&&environment.values[instruction.slot]===state.uninitialized)throw new Error(`Local variable '${program.layouts[environment.layout].names[instruction.slot]}' is not initialized.`);environment.values[instruction.slot]=stack.pop();break;}
          case sfOps.SETGLOBAL:forge.globals.write(instruction.name,stack.pop());break;
          case sfOps.POP:stack.pop();break;
          case sfOps.DUP:stack.push(stack.at(-1));break;
          case sfOps.UNARY:{const value=stack.pop(),result=instruction.callback?instruction.callback(value):RF.Expressions.unary(instruction.operation,value);if(result&&typeof result.then==='function')throw new TypeError('Operator callbacks must complete synchronously.');stack.push(result);break;}
          case sfOps.BINARY:{const right=stack.pop(),left=stack.pop(),result=instruction.callback?instruction.callback(left,right):RF.Expressions.binary(instruction.operation,left,right);if(result&&typeof result.then==='function')throw new TypeError('Operator callbacks must complete synchronously.');stack.push(result);break;}
          case sfOps.OPERATOR:{
            let tag,left,right;
            if(instruction.unary){left=stack.pop();tag=stack.pop();}else{tag=stack.pop();right=stack.pop();left=stack.pop();}
            if(typeof tag!=='string')throw new TypeError('An operator rule callback must return an operator tag.');
            const callback=instruction.lookup?.(instruction.unary&&(tag==='+'||tag==='-')?tag+'#':tag),result=callback?(instruction.unary?callback(left):callback(left,right))
              :instruction.unary?RF.Expressions.unary(tag.replace('#',''),left):RF.Expressions.binary(tag,left,right);
            if(result&&typeof result.then==='function')throw new TypeError('Operator callbacks must complete synchronously.');stack.push(result);break;
          }
          case sfOps.JUMP:frame.pc=instruction.target;break;
          case sfOps.FALSE:if(!RF.Expressions.truthy(stack.pop()))frame.pc=instruction.target;break;
          case sfOps.TRUE:if(RF.Expressions.truthy(stack.pop()))frame.pc=instruction.target;break;
          case sfOps.NOTNULL:if(stack.pop()!=null)frame.pc=instruction.target;break;
          case sfOps.ENTER:frame.env=sfEnvironment(program,instruction.targetLayout,frame.env,state.uninitialized);break;
          case sfOps.LEAVE:for(let index=0;index<instruction.count;index++){this._closeEnvironment(frame.env);frame.env=frame.env.parent;}break;
          case sfOps.CLOSURE:stack.push(sfClosure(program,instruction.functionId,frame.env));break;
          case sfOps.CALL:{
            const args=stack.splice(stack.length-instruction.count,instruction.count),reference=stack.pop();
            const callee=reference&&typeof reference==='object'&&reference.sfMethod===true&&sfClosures.has(reference.callable)?reference.callable:reference;
            if(sfClosures.has(callee)){
              if(sfClosureOwners.get(callee)!==program)throw new Error('A script closure belongs to a different compiled program.');
              const called=program.functions[callee.functionId];
              if(args.length!==called.parameters.length)throw new Error(`Function '${called.name}' requires ${called.parameters.length} arguments, received ${args.length}.`);
              if(state.frames.length>=this.maxCallDepth)throw new Error(`Script call depth exceeded ${this.maxCallDepth}.`);
              if(!program.allowRecursion&&state.frames.some(active=>active.functionId===callee.functionId))throw new Error(`Recursion detected in function '${called.name}'.`);
              const environment=sfEnvironment(program,called.root,callee.environment,state.uninitialized);
              for(let i=0;i<args.length;i++)environment.values[i]=args[i];
              const returnSlot=stack.length;stack.push(null);state.frames.push({functionId:called.id,pc:0,env:environment,stack:[],returnSlot});
            }else{
              const method=callee&&typeof callee==='object'&&callee.sfMethod===true;
              const callable=method?callee.callable:callee;
              if(typeof callable!=='function')throw new TypeError('Attempted to call a nonfunction value.');
              const value=Reflect.apply(callable,method?callee.receiver:undefined,args);
              if(value&&typeof value.then==='function')throw new TypeError('Native script functions must complete synchronously; suspend with yield or @Decide.');
              stack.push(value);
            }break;
          }
          case sfOps.CALLNAME:{
            const args=stack.splice(stack.length-instruction.count,instruction.count),callable=forge.functions.get(instruction.name)??RF.Expressions.getFunction(instruction.name);
            if(typeof callable!=='function')throw new Error(`Unresolved function '${instruction.name}'.`);
            const value=callable(...args);if(value&&typeof value.then==='function')throw new TypeError('Native script functions must complete synchronously; suspend with yield or @Decide.');stack.push(value);break;
          }
          case sfOps.RETURN:{const value=stack.pop();this._closeFrame(frame);state.frames.pop();if(state.frames.length)state.frames.at(-1).stack[frame.returnSlot]=value;else{state.result=value;state.status='finished';}break;}
          case sfOps.PRINT:state.output.push(stack.pop());break;
          case sfOps.ARRAY:stack.push(stack.splice(stack.length-instruction.count,instruction.count));break;
          case sfOps.OBJECT:{const values=stack.splice(stack.length-instruction.keys.length,instruction.keys.length),record={};instruction.keys.forEach((key,index)=>Object.defineProperty(record,key,{value:values[index],enumerable:true,writable:true,configurable:true}));stack.push(record);break;}
          case sfOps.MEMBER:{const property=stack.pop(),object=stack.pop();if(object===null||object===undefined)throw new TypeError('Cannot read a member of null or undefined.');stack.push(object[property]);break;}
          case sfOps.METHOD:{const property=stack.pop(),object=stack.pop();if(object===null||object===undefined)throw new TypeError('Cannot read a method of null or undefined.');stack.push({sfMethod:true,callable:object[property],receiver:object});break;}
          case sfOps.UPDATE:{
            const environment=instruction.address?sfAddress(frame.env,instruction.address.depth):null;
            const before=environment?environment.values[instruction.address.slot]:forge.globals.read(instruction.name);
            if(before===state.uninitialized)throw new Error(`Local variable '${instruction.name}' is not initialized.`);
            const after=RF.Expressions.binary(instruction.operation,before,instruction.unit);
            if(environment)environment.values[instruction.address.slot]=after;else forge.globals.write(instruction.name,after);
            stack.push(instruction.prefix?after:before);break;
          }
          case sfOps.ACTION:case sfOps.AVAILABLE:{
            const args=stack.splice(stack.length-instruction.count,instruction.count);
            stack.push(instruction.op===sfOps.AVAILABLE?forge.actionAvailable(instruction.name,args,this):forge.runAction(instruction.name,args,this));break;
          }
          case sfOps.DECIDE:{
            if(fragment)throw new Error('A JavaScript grammar callback cannot suspend its native stack. Use tagged script functions for resumable calls.');
            const args=stack.splice(stack.length-instruction.count,instruction.count),request=new PlayerDecision(...args),slot=stack.length;
            stack.push(null);state.pause={kind:'decision',id:++state.decisionCount,slot,request:{player:request.player,prompt:request.prompt,choices:[...request.choices]}};state.status='waiting';break;
          }
          case sfOps.YIELD:{
            if(fragment)throw new Error('A JavaScript grammar callback cannot suspend its native stack.');
            const value=stack.pop(),slot=stack.length;stack.push(null);state.pause={kind:'yield',slot,value};state.status='yielded';break;
          }
          case sfOps.ITER_INIT:{
            const iterable=stack.pop();
            if(Array.isArray(iterable))frame.env.values[instruction.slot]={kind:'array',items:iterable,index:0,closed:false};
            else if(!program.portable&&iterable&&typeof iterable[Symbol.iterator]==='function')frame.env.values[instruction.slot]={kind:'iterator',iterator:iterable[Symbol.iterator](),closed:false};
            else throw new TypeError(program.portable?'A resumable foreach requires an array.':'Foreach requires an iterable.');break;
          }
          case sfOps.ITER_NEXT:{
            const iterator=frame.env.values[instruction.slot];
            if(iterator.kind==='array'){
              if(iterator.index>=iterator.items.length){iterator.closed=true;frame.pc=instruction.target;}
              else frame.env.values[instruction.variable]=iterator.items[iterator.index++];
            }else{const item=iterator.iterator.next();if(item.done){iterator.closed=true;frame.pc=instruction.target;}else frame.env.values[instruction.variable]=item.value;}break;
          }
          case sfOps.ITER_CLOSE:this._closeEnvironment(frame.env);break;
          case sfOps.CUSTOM:{
            const wrap=node=>{
              if(node===null)return sfEmptyNode;
              if(Array.isArray(node))return node.map(wrap);
              const handle={...node,kind:node.kind,type:node.type,value:node.value,raw:node.raw,rule:node.rule,tag:node.tag,ruleTag:node.ruleTag,metadata:node.metadata,start:node.start,end:node.end,empty:false};
              if(node.children){const children=node.children.map(wrap);handle.nodes=children.length===1?children[0]:children;handle.expression={tag:node.tag,rule:{name:node.rule}};}
              handle.exec=()=>this._fragment(instruction.fragments.get(node),frame.env,state);
              return handle;
            };
            const children=instruction.node.children.map(wrap),value=instruction.callback(children.length===1?children[0]:children);
            if(value&&typeof value.then==='function')throw new TypeError('Grammar callbacks must complete synchronously.');
            stack.push(value);break;
          }
          default:throw new Error(`Unknown script opcode ${instruction.op}.`);
        }
      }
    }catch(error){
      for(const frame of state.frames){try{this._closeFrame(frame);}catch{/* Preserve the original failure. */}}
      if(error instanceof ScriptError)throw error;throw this._failure(error?.message??String(error),currentInstruction,error);
    }
  }
  _fragment(fragmentId,environment,parent) {
    if(!sfInteger(fragmentId,0,this.program.fragments.length-1))throw new Error('This callback child has no compiled expression.');
    const state={...sfReadyState(),status:'running',uninitialized:parent.uninitialized,steps:parent.steps,output:parent.output,frames:[{functionId:-fragmentId-1,pc:0,env:environment,stack:[],returnSlot:-1}]};
    try{this._drive(state,Math.max(1,this.instructionLimit-(parent.steps-this._segmentFirstStep)),true);return state.result;}finally{parent.steps=state.steps;}
  }
  _statePayload(state) {
    const environments=[],closures=[],seen=new Set();
    const visit=value=>{
      if(value===null||typeof value!=='object'||seen.has(value))return;
      seen.add(value);if(sfEnvironments.has(value))environments.push(value);if(sfClosures.has(value))closures.push(value);
      if(!Array.isArray(value)&&![Object.prototype,null].includes(Object.getPrototypeOf(value)))return;
      for(const key of Reflect.ownKeys(value)){const descriptor=Object.getOwnPropertyDescriptor(value,key);if(sfOwn(descriptor,'value'))visit(descriptor.value);}
    };
    visit(state);return {state,environments,closures};
  }
  _encodeState(state){return RF.SnapshotCodec.encodeGraph(this._statePayload(state));}
  _brandState(payload){payload.environments.forEach(value=>sfEnvironments.add(value));payload.closures.forEach(value=>{sfClosures.add(value);sfClosureOwners.set(value,this.program);});}
  _decodeState(encoded) {
    const payload=RF.SnapshotCodec.decodeGraph(encoded);sfFields(payload,['state','environments','closures']);
    const state=payload.state;sfFields(state,['status','frames','output','result','steps','decisionCount','pause','uninitialized']);
    if(!['ready','waiting','yielded','finished'].includes(state.status)||!sfInteger(state.steps)||!sfInteger(state.decisionCount)||state.decisionCount>state.steps)throw new TypeError('Invalid compiled script checkpoint state.');
    sfFields(state.uninitialized,['kind']);if(state.uninitialized.kind!=='ScriptForge.uninitialized')throw new TypeError('Invalid compiled script checkpoint local sentinel.');
    const environments=sfArray(payload.environments),closures=sfArray(payload.closures),frames=sfArray(state.frames);sfArray(state.output);
    if(frames.length>this.maxCallDepth)throw new TypeError('Invalid compiled script checkpoint: call stack exceeds the configured maximum depth.');
    if(new Set(environments).size!==environments.length||new Set(closures).size!==closures.length)throw new TypeError('Invalid duplicate checkpoint references.');
    const environmentSet=new Set(environments),closureSet=new Set(closures);
    for(const environment of environments){
      sfFields(environment,['layout','parent','values']);const layout=this.program.layouts[environment.layout];
      if(!sfInteger(environment.layout,0,this.program.layouts.length-1)||!layout||sfArray(environment.values).length!==layout.names.length||
          (layout.parent===null?environment.parent!==null:!environmentSet.has(environment.parent)||environment.parent.layout!==layout.parent))throw new TypeError('Invalid compiled script checkpoint lexical environment.');
      if(layout.iterator!==null){const iterator=environment.values[layout.iterator];if(iterator!==state.uninitialized){sfFields(iterator,['kind','items','index','closed']);if(iterator.kind!=='array'||!Array.isArray(iterator.items)||!sfInteger(iterator.index,0,iterator.items.length)||typeof iterator.closed!=='boolean')throw new TypeError('Invalid compiled script checkpoint foreach state.');}}
    }
    for(const closure of closures){
      sfFields(closure,['functionId','environment']);const fn=this.program.functions[closure.functionId];
      if(!sfInteger(closure.functionId,1,this.program.functions.length-1)||!environmentSet.has(closure.environment)||this.program.layouts[fn.root].parent!==closure.environment.layout)throw new TypeError('Invalid compiled script checkpoint closure.');
    }
    for(let index=0;index<frames.length;index++){
      const frame=frames[index];sfFields(frame,['functionId','pc','env','stack','returnSlot']);const fn=this.program.functions[frame.functionId];
      if(!sfInteger(frame.functionId,0,this.program.functions.length-1)||!fn||!sfInteger(frame.pc,1,fn.code.length-1)||!environmentSet.has(frame.env))throw new TypeError('Invalid compiled script checkpoint frame.');
      const next=fn.code[frame.pc],previous=fn.code[frame.pc-1];
      if(next.layout!==frame.env.layout||sfArray(frame.stack).length!==next.stack)throw new TypeError('Invalid compiled script checkpoint stack or scope.');
      let root=frame.env;while(root&&root.layout!==fn.root)root=root.parent;if(!root)throw new TypeError('Invalid compiled script checkpoint function scope.');
      if(index===0){if(frame.functionId!==0||frame.returnSlot!==-1)throw new TypeError('Invalid compiled script checkpoint entry frame.');}
      else{const parent=frames[index-1];if(frame.returnSlot!==parent.stack.length-1||parent.stack[frame.returnSlot]!==null)throw new TypeError('Invalid compiled script checkpoint return slot.');}
      if(index<frames.length-1&&previous.op!==sfOps.CALL)throw new TypeError('Invalid compiled script checkpoint call continuation.');
    }
    if(state.status==='waiting'||state.status==='yielded'){
      if(!frames.length||state.steps<1)throw new TypeError('Invalid compiled script checkpoint suspended stack.');
      const pause=state.pause,frame=frames.at(-1),instruction=this.program.functions[frame.functionId].code[frame.pc-1];
      if(state.status==='waiting'){
        sfFields(pause,['kind','id','slot','request']);sfFields(pause.request,['player','prompt','choices']);new PlayerDecision(pause.request.player,pause.request.prompt,pause.request.choices);
        if(pause.kind!=='decision'||pause.id!==state.decisionCount||!sfInteger(pause.id,1,state.steps)||instruction.op!==sfOps.DECIDE)throw new TypeError('Invalid compiled script checkpoint decision.');
      }else{sfFields(pause,['kind','slot','value']);if(pause.kind!=='yield'||instruction.op!==sfOps.YIELD)throw new TypeError('Invalid compiled script checkpoint yield.');}
      if(pause.slot!==frame.stack.length-1||frame.stack[pause.slot]!==null)throw new TypeError('Invalid compiled script checkpoint suspension slot.');
    }else if(frames.length||state.pause!==null||state.status==='ready'&&(state.steps!==0||state.output.length!==0||state.result!==undefined||state.decisionCount!==0||environments.length||closures.length)||state.status==='finished'&&state.steps===0)throw new TypeError('Invalid compiled script checkpoint lifecycle.');
    // No supplied object becomes an executable closure until validation finishes.
    this._brandState(payload);
    return state;
  }
  checkpoint() {
    this._assertUsable();if(!this.program.id)throw new Error('Await program.prepare() before creating portable checkpoints.');
    if(!this.program.portable||this.borrowInputs)throw new Error('This transient execution does not support portable checkpoints.');
    return {version:1,program:this.program.id,state:this._encodeState(this._state)};
  }
  save(){return JSON.stringify(this.checkpoint());}
  _prepareCheckpoint(checkpoint){
    const data=typeof checkpoint==='string'?JSON.parse(checkpoint):checkpoint;sfFields(data,['version','program','state']);
    if(data.version!==1||!this.program.id||data.program!==this.program.id)throw new Error('The checkpoint requires the same compiled script and host version.');
    return this._decodeState(data.state);
  }
  restore(checkpoint){this._assertUsable();const state=this._prepareCheckpoint(checkpoint);if(this._snapshotRevision||RF.Extensions.inTransaction())RF.transaction(()=>this._replaceState(state),{record:false});else this._replaceState(state);return this;}
  get snapshotSources(){if(!this._snapshotRevision)this._snapshotRevision=new RF.IntegerVariable(`${this.program.name}.continuation`,0);return [this._snapshotRevision];}
  createSnapshotHelper(id){
    this.snapshotSources;
    return new RF.SnapshotHelper(id,{get:()=>this.checkpoint(),prepare:value=>this._prepareCheckpoint(value),set:state=>{this._replaceState(state);},reversible:true});
  }
  dispose(){if(this._disposed)return;RF.Extensions.assertOutsideStateTransaction('Script execution disposal');this._snapshotRevision?.dispose?.();this._disposed=true;this._state=sfReadyState();}
};

// src/script/language.js
// The default statement dialect is generic. Applications can provide any tagged Grammar.
const scriptLanguageSource=String.raw`
program : stmt*
stmt {stmt} : FUNCTION var LPAREN var... RPAREN block {func_declare}
 | var LPAREN var... RPAREN block {func_declare}
 | LET var EQUALS exp SEMI? {declare}
 | LET var SEMI? {declare no_value}
 | var EQUALS exp SEMI? {assign no_declare}
 | PRINT LPAREN exp? RPAREN SEMI? {print}
 | PRINT exp SEMI? {print}
 | IF LPAREN exp RPAREN THEN? stmt (ELSE stmt)? {if}
 | IF exp THEN? stmt (ELSE stmt)? {if}
 | WHILE LPAREN exp RPAREN stmt {while}
 | WHILE exp stmt {while}
 | FOREACH LPAREN LET? var (IN | COLON) exp RPAREN stmt {foreach}
 | FOREACH LET? var (IN | COLON) exp stmt {foreach}
 | RETURN exp? SEMI? {return}
 | BREAK SEMI? {break}
 | CONTINUE SEMI? {continue}
 | block
 | exp SEMI?
block {block} : LBRACE stmt* RBRACE
 | BEGIN stmt* END
exp {exp} : exp_or (QUESTION exp COLON exp)? {ternary}
exp_or : exp_and (op_or exp_and)*
exp_and : exp_cmp (op_and exp_cmp)*
exp_cmp : exp_add (op_cmp exp_add)*
exp_add : exp_mul (op_add exp_mul)*
exp_mul : exp_unary (op_mul exp_unary)*
exp_unary : op_unary exp_unary | exp_pow
exp_pow : postfix (op_pow exp_pow)?
postfix : atom suffix* {postfix}
suffix : LPAREN exp... RPAREN {call_suffix}
 | LBRACKET exp RBRACKET {index_suffix}
 | DOT NAME {member_suffix}
atom : num | STRING | BOOL | NIL {null}
 | LPAREN exp RPAREN {par}
 | LBRACKET exp... RBRACKET {array}
 | LBRACE pair... RBRACE {object}
 | available | action
 | YIELD LPAREN exp? RPAREN {yield}
 | INC var {pre_inc} | DEC var {pre_dec}
 | var INC {post_inc} | var DEC {post_dec}
 | var {get}
pair : (NAME | STRING) COLON exp
action : ATSYM NAME (LPAREN exp... RPAREN)? {action}
available : ATSYM NAME (AVAILABLE | QUESTION) (LPAREN exp... RPAREN)? {available}
op_or : OR {||}
op_and : AND {&&}
op_cmp : EQ {==} | NE {!=} | LTE {<=} | GTE {>=} | LT {<} | GT {>}
op_add : ADD {+} | SUB {-}
op_mul : MUL {*} | DIV {/} | MOD {%}
op_unary : NOT {!} | SUB {-#} | ADD {+#}
op_pow : POW {^}
num : FLOAT | INT
var {var} : NAME
COMMENT_H : /#.*$/m (IGNORE)
COMMENT_S : /\/\/.*$/m (IGNORE)
COMMENT_B : /\/\*[\s\S]*?\*\// (IGNORE)
FUNCTION : /(?:function|fn)(?![A-Za-z0-9_$])/
LET : /(?:let|const|var)(?![A-Za-z0-9_$])/
PRINT : /print(?![A-Za-z0-9_$])/
IF : /if(?![A-Za-z0-9_$])/
THEN : /then(?![A-Za-z0-9_$])/
ELSE : /else(?![A-Za-z0-9_$])/
WHILE : /while(?![A-Za-z0-9_$])/
FOREACH : /(?:foreach|for)(?![A-Za-z0-9_$])/
IN : /(?:in|of)(?![A-Za-z0-9_$])/
RETURN : /return(?![A-Za-z0-9_$])/
BREAK : /break(?![A-Za-z0-9_$])/
CONTINUE : /continue(?![A-Za-z0-9_$])/
BEGIN : /(?:begin|do)(?![A-Za-z0-9_$])/
END : /end(?![A-Za-z0-9_$])/
YIELD : /yield(?![A-Za-z0-9_$])/
AVAILABLE : /available(?![A-Za-z0-9_$])/
BOOL : /(?:true|false)(?![A-Za-z0-9_$])/ (bool)
NIL : /null(?![A-Za-z0-9_$])/
LPAREN : /\(/
RPAREN : /\)/
LBRACE : /\{/
RBRACE : /\}/
LBRACKET : /\[/
RBRACKET : /\]/
SEMI : /;/
COLON : /:/
COMMA : /,/
DOT : /\./
ATSYM : /@/
QUESTION : /\?/
OR : /\|\|/
AND : /&&/
EQ : /==/
NE : /!=/
LTE : /<=/
GTE : />=/
LT : /</
GT : />/
EQUALS : /=/
INC : /\+\+/
DEC : /--/
ADD : /\+/
SUB : /-/
POW : /(?:\*\*|\^)/
MUL : /\*/
DIV : /\//
MOD : /%/
NOT : /!/
FLOAT : /(?:\d+\.\d*|\.\d+)(?:[eE][+-]?\d+)?/ (float)
INT : /(?:0[bB][01]+|0[oO][0-7]+|0[xX][0-9A-Fa-f]+|\d+(?:[eE][+-]?\d+)?)/ (int)
STRING : /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/ (string)
NAME : /[A-Za-z_$][A-Za-z0-9_$]*/ (KEEP)
`;
const scriptGrammars=new Map();
const sfScriptGrammar=numericType=>{
  if(!scriptGrammars.has(numericType))scriptGrammars.set(numericType,new Grammar(scriptLanguageSource,{numeric:numericType==='fraction'?'fraction':'number'}));
  return scriptGrammars.get(numericType);
};
const sfScriptMetadata=source=>{
  const marker=/^\s*-{3,}\s*(?:\r\n|\r|\n|$)/m.exec(source);
  if(!marker)return {source,offset:0,metadata:{triggers:['Manual']}};
  const header=source.slice(0,marker.index),metadata={},labels=new Set(['title','description','author','version','triggers','maxexecutiontime']);
  const matches=[...header.matchAll(/^([A-Za-z]+)\s*:\s*/gm)];
  if(!matches.length||header.slice(0,matches[0].index).trim())throw new ScriptError('Invalid script metadata header.',source,0);
  for(let index=0;index<matches.length;index++){const match=matches[index],label=match[1].toLowerCase();if(!labels.has(label))throw new ScriptError(`Unknown metadata label '${match[1]}'.`,source,match.index);if(sfOwn(metadata,label))throw new ScriptError(`Duplicate metadata label '${match[1]}'.`,source,match.index);metadata[label]=header.slice(match.index+match[0].length,matches[index+1]?.index??header.length).trim();}
  if(!metadata.triggers)throw new ScriptError('Script metadata requires Triggers.',source,0);
  metadata.triggers=metadata.triggers.split(/[,\s]+/).filter(Boolean);
  if(metadata.triggers.includes('Manual')&&metadata.triggers.length!==1)throw new ScriptError('Manual scripts cannot use additional triggers.',source,0);
  if(metadata.maxexecutiontime!==undefined){const time=Number(metadata.maxexecutiontime);if(!Number.isFinite(time)||time<=0||time>10000)throw new ScriptError('MaxExecutionTime must be positive and at most 10000 milliseconds.',source,0);metadata.maxExecutionTime=time;}
  const offset=marker.index+marker[0].length;return {source:source.slice(offset),offset,metadata};
};
const sfOffsetAst=(node,offset)=>{
  if(node===null)return null;if(Array.isArray(node))return node.map(child=>sfOffsetAst(child,offset));
  const result=Object.assign(Object.create(Object.getPrototypeOf(node)),node,{start:node.start+offset,end:node.end+offset});if(node.children)result.children=node.children.map(child=>sfOffsetAst(child,offset));return result;
};

// src/script/forge.js
const sfProgramIdentities=new WeakMap();
let ScriptProgram = class ScriptProgram {
  constructor(forge,name,source,body,{parameters=[],numericType='number',hostVersion=forge.hostVersion,grammar=null,metadata={},portable=true,allowRecursion=true,allowShadowing=false,identity=null,operators=grammar?.operatorOverrides??grammar?.options.operators}={}) {
    if(typeof name!=='string'||!name.trim()||typeof source!=='string'||typeof hostVersion!=='string')throw new TypeError('A script requires a name, source text, and host version.');
    sfArray(parameters,'Script parameters');if(new Set(parameters).size!==parameters.length||parameters.some(name=>!sfLocalName.test(name)))throw new TypeError('Script parameters must be distinct lowercase identifiers.');
    if(!['number','fraction','bigNumber'].includes(numericType))throw new TypeError('Unknown script numeric domain.');
    const operatorMap=operators?new Map(sfEntries(operators,'Operator overrides')):null;
    if(operatorMap)for(const [tag,callback] of operatorMap)if(!sfOperatorTags.has(tag)||typeof callback!=='function')throw new TypeError(`Invalid operator override '${tag}'.`);
    const plan=new ScriptCompiler(source,{name,numericType,allowShadowing,portable,operators:operatorMap,actions:forge.actions}).compile(body,parameters);
    this.forge=forge;this.name=this.key=name;this.source=source;this.parameters=Object.freeze([...parameters]);this.numericType=numericType;
    this.hostVersion=hostVersion;this.portable=portable;this.allowRecursion=allowRecursion;this.metadata=sfDeepFreeze({...metadata});
    this.functions=plan.functions;this.layouts=plan.layouts;this.fragments=plan.fragments;this.hasEffects=plan.hasEffects;this.hasCustom=plan.hasCustom;
    this._identity=JSON.stringify([1,name,source,grammar?.source??identity??'',parameters,numericType,hostVersion,portable,allowRecursion,allowShadowing]);
    sfProgramIdentities.set(this,{id:null,promise:null});Object.freeze(this);
  }
  get id(){return sfProgramIdentities.get(this).id;}
  prepare() {
    const identity=sfProgramIdentities.get(this);
    if(!identity.promise)identity.promise=(async()=>{
      if(!globalThis.crypto?.subtle)throw new Error('Portable script identity requires Web Crypto SHA-256.');
      const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(this._identity));
      identity.id=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');return this;
    })();
    return identity.promise;
  }
  createExecution(options={}){return new ScriptExecution(this,options);}
  start(bindings={},options={}){return this.createExecution(options).start(bindings);}
  restore(checkpoint,options={}){return this.createExecution(options).restore(checkpoint);}
  load(checkpoint,options={}){return this.restore(checkpoint,options);}
};

let ScriptForge = class ScriptForge {
  constructor(options={},legacyOptions={}) {
    if(options instanceof Grammar)options={...legacyOptions,grammar:options};
    const {globals=RF.Globals,functions={},hostVersion='',context=null,instructionLimit=100000,maxCallDepth=256,grammar=null}=options;
    if(!(globals instanceof RF.GlobalVariableRegistry)||typeof hostVersion!=='string'||!sfInteger(instructionLimit,1)||!sfInteger(maxCallDepth,1))throw new TypeError('Invalid ScriptForge environment.');
    this.globals=globals;this.functions=new Map(sfEntries(functions,'Native functions'));this.hostVersion=hostVersion;this.context=context;this.instructionLimit=instructionLimit;this.maxCallDepth=maxCallDepth;this.grammar=grammar;
    for(const [name,fn] of this.functions)if(!sfLocalName.test(name)||typeof fn!=='function')throw new TypeError('Native functions require lowercase names and callbacks.');
    this.actions=new Map();this.scripts=new Map();this.triggers=new Map();this._ownedGetters=[];this._triggerStack=[];this._disposed=false;
  }
  _assertUsable(){if(this._disposed)throw new Error('ScriptForge is disposed.');}
  defineFunction(name,callback){this._assertUsable();if(!sfLocalName.test(name)||typeof callback!=='function'||this.functions.has(name))throw new Error(`Invalid or duplicate native function '${name}'.`);this.functions.set(name,callback);return ()=>this.functions.get(name)===callback&&this.functions.delete(name);}
  defineAction(name,definition) {
    this._assertUsable();if(!sfName.test(name)||name==='Decide'||this.actions.has(name))throw new Error(`Invalid or duplicate script action '${name}'.`);
    let command,metadata;
    if(definition instanceof RF.Command){command=definition;metadata={command,parameters:null,returnsValue:true};}
    else{
      if(typeof definition==='function')definition={execute:definition};
      if(!definition||typeof definition.execute!=='function'||definition.available!==undefined&&typeof definition.available!=='function')throw new TypeError('An action requires an RF Command or synchronous execute callback.');
      const parameters=definition.parameters??null;
      if(parameters!==null){sfArray(parameters,'Action parameters');let optional=false;for(const parameter of parameters){if(!parameter||typeof parameter.name!=='string'||optional&&!parameter.optional)throw new TypeError('Required action parameters must precede optional parameters.');optional||=!!parameter.optional;}}
      const minimum=parameters?.filter(parameter=>!parameter.optional).length??0,maximum=parameters?.length??Infinity;
      command=new RF.Command(`script.${name}`,{
        validate:(context,args)=>{
          if(!Array.isArray(args)||args.length<minimum||args.length>maximum)throw new TypeError(`Action '${name}' requires ${minimum===maximum?minimum:`${minimum} to ${maximum}`} arguments.`);
          return definition.available?.(args,context)===false?`Action '${name}' is unavailable.`:true;
        },
        execute:(plan,context,args)=>definition.execute(args,context)
      });
      metadata={command,parameters,returnsValue:definition.returnsValue===true};
    }
    this.actions.set(name,metadata);return command;
  }
  defineScriptAction(name,action,available=()=>true,description='',parameters=null){return this.defineAction(name,{execute:action,available,description,parameters});}
  _actionContext(execution){return {host:execution?.context??this.context,execution:execution??null,program:execution?.program??null,forge:this};}
  _checkAction(name,execution){
    const action=this.actions.get(name);if(!action)throw new ReferenceError(`Unknown script action '${name}'.`);
    const triggers=new Set(this._triggerStack);if(execution?.trigger)triggers.add(execution.trigger);
    for(const trigger of triggers)if(this.triggers.get(trigger)?.disallowedActions.has(name))throw new Error(`Attempted to call ${name} during trigger '${trigger}'.`);
    return action;
  }
  actionAvailable(name,args=[],execution=null){this._assertUsable();const action=this._checkAction(name,execution);return action.command.inspect(this._actionContext(execution),args).allowed;}
  scriptActionAvailable(name,args=[]){return this.actionAvailable(name,args);}
  runAction(name,args=[],execution=null){
    this._assertUsable();const action=this._checkAction(name,execution),receipt=action.command.execute(this._actionContext(execution),args);
    return receipt.result.allowed&&action.returnsValue?receipt.result.result:undefined;
  }
  runScriptAction(name,args=[]){return this.runAction(name,args);}
  defineGetter(name,getter,{type=RF.VariableType.NUMBER}={}){
    this._assertUsable();if(typeof getter!=='function')throw new TypeError('A global getter requires a calculation callback.');
    const variable=new RF.DependentVariable(name,getter,{type}),remove=this.globals.register(name,variable);
    this._ownedGetters.push({remove,variable});return variable;
  }
  compile(name,source,options={}){
    this._assertUsable();if(typeof source!=='string')throw new TypeError('Script source must be a string.');
    const numericType=options.numericType??'number',parts=sfScriptMetadata(source),grammar=options.grammar??this.grammar??sfScriptGrammar(numericType);
    let ast;
    try{ast=grammar.parse(parts.source,{numeric:numericType});if(parts.offset)ast=sfOffsetAst(ast,parts.offset);}
    catch(error){if(parts.offset&&Number.isInteger(error.start??error.position))throw new ScriptError(error.message,source,(error.start??error.position)+parts.offset,name,error);throw error;}
    const lowerer=new ScriptLowerer(grammar,source,{name,numericType});
    return new ScriptProgram(this,name,source,lowerer.statement(ast),{...options,numericType,grammar,metadata:parts.metadata});
  }
  compileIR(name,body,options={}){
    if(!options.identity&&!options.source)throw new TypeError('Authored instruction IR requires stable source text or an explicit identity.');
    return new ScriptProgram(this,name,options.source??'',body,options);
  }
  compileTagged(name,ast,{grammar=this.grammar,source='',...options}={}){
    if(!(grammar instanceof Grammar))throw new TypeError('Tagged compilation requires its Grammar.');
    const lowerer=new ScriptLowerer(grammar,source,{name,numericType:options.numericType??'number'});
    return new ScriptProgram(this,name,source||JSON.stringify(ast),lowerer.statement(ast),{...options,grammar});
  }
  register(program,{triggers=program.metadata.triggers??['Manual']}={}){
    this._assertUsable();if(!(program instanceof ScriptProgram)||this.scripts.has(program.name))throw new Error('Expected an unregistered ScriptProgram.');
    for(const name of triggers)if(name!=='Manual'&&!this.triggers.has(name))throw new Error(`Unknown script trigger '${name}'.`);
    this.scripts.set(program.name,program);for(const name of triggers)if(name!=='Manual')this.triggers.get(name).scripts.set(program.name,program);return program;
  }
  unregister(name){const program=this.scripts.get(name);if(!program)return false;for(const trigger of this.triggers.values())trigger.scripts.delete(name);this.scripts.delete(name);return true;}
  defineTrigger(name,{event=null,parameters=[],disallowedActions=[]}={}){
    this._assertUsable();if(!sfName.test(name)||name==='Manual'||this.triggers.has(name))throw new Error(`Invalid or duplicate trigger '${name}'.`);
    if(!Array.isArray(parameters)||parameters.some(name=>!sfLocalName.test(name)))throw new TypeError('Trigger parameter names must begin lowercase.');
    const own=event===null;event??=new RF.Actions.Event(`script.${name}`);
    if(typeof event.subscribe!=='function'||typeof event.call!=='function')throw new TypeError('Triggers require an RF Action event.');
    const trigger={name,event,parameters:Object.freeze([...parameters]),disallowedActions:new Set(disallowedActions),scripts:new Map(),fire:bindings=>event.call(bindings)};
    trigger.dispose=event.subscribe(bindings=>{
      this._assertUsable();const entries=sfEntries(bindings??{});
      if(entries.length!==parameters.length||entries.some(([key])=>!parameters.includes(key)))throw new TypeError(`Trigger '${name}' arguments do not match its parameters.`);
      this._triggerStack.push(name);
      try{RF.transaction(()=>{for(const program of trigger.scripts.values()){const run=program.start(bindings??{},{forge:this,trigger:name});if(run.status!=='finished')throw new Error('Automatic trigger scripts must complete synchronously. Start resumable programs explicitly and own their execution.');}},{record:false});}
      finally{this._triggerStack.pop();}
    });trigger.owned=own;this.triggers.set(name,trigger);return trigger;
  }
  dispose(){
    if(this._disposed)return;RF.Extensions.assertOutsideStateTransaction('ScriptForge disposal');
    for(const trigger of this.triggers.values()){trigger.dispose();if(trigger.owned)trigger.event.dispose();}
    for(const getter of this._ownedGetters)getter.remove();
    this.triggers.clear();this.actions.clear();this.scripts.clear();this.functions.clear();this._ownedGetters.length=0;this._disposed=true;
  }
};

// Generic grammar execution uses precisely the same compiler and VM as scripts.
Grammar.prototype.compile=function(sourceOrAst,options={}){
  const source=typeof sourceOrAst==='string'?sourceOrAst:options.source??'',ast=typeof sourceOrAst==='string'?this.parse(sourceOrAst,{numeric:options.numericType??'number'}):sourceOrAst;
  const forge=options.forge??new ScriptForge({globals:options.globals??RF.Globals,functions:options.functions??{},hostVersion:options.hostVersion??'',grammar:this});
  return forge.compileTagged(options.name??'Grammar program',ast,{...options,source,grammar:this,allowRecursion:options.allowRecursion??this.allowFunctionRecursion,portable:options.portable??false});
};
Grammar.prototype.exec=function(sourceOrAst,bindings={},options={}){
  const entries=sfEntries(bindings??{}),parameters=entries.map(([name])=>name);
  const program=this.compile(sourceOrAst,{...options,parameters});
  const run=program.start(Object.fromEntries(entries),{context:options.context,borrowInputs:true});
  if(run.status!=='finished')throw new Error('Synchronous grammar execution cannot suspend. Compile a portable program to resume it.');
  this.lastExecution=run;return run.result;
};
Grammar.prototype.replaceOpFunction=function(tag,callback){
  if(!sfOperatorTags.has(tag)||typeof callback!=='function')throw new TypeError(`Invalid operator override '${tag}'.`);
  this.operatorOverrides??=new Map(sfEntries(this.options.operators??{},'Operator overrides'));this.operatorOverrides.set(tag,callback);return this;
};
GF.ScriptForge=ScriptForge;GF.ScriptProgram=ScriptProgram;GF.ScriptExecution=ScriptExecution;GF.ScriptError=ScriptError;GF.PlayerDecision=PlayerDecision;
GF.compileScript=(source,options={})=>{const forge=options.forge??new ScriptForge(options);return forge.compile(options.name??'Script',source,options);};
GF.compileTaggedAst=(ast,options={})=>{const forge=options.forge??new ScriptForge(options);return forge.compileTagged(options.name??'Grammar program',ast,options);};

Object.defineProperties(GF,{GrammarError:{enumerable:true,get:()=>GrammarError,set:value=>{GrammarError=value;}},TokenDefinition:{enumerable:true,get:()=>TokenDefinition,set:value=>{TokenDefinition=value;}},Lexer:{enumerable:true,get:()=>Lexer,set:value=>{Lexer=value;}},RuleFunctionDefinition:{enumerable:true,get:()=>RuleFunctionDefinition,set:value=>{RuleFunctionDefinition=value;}},Grammar:{enumerable:true,get:()=>Grammar,set:value=>{Grammar=value;}},ScriptError:{enumerable:true,get:()=>ScriptError,set:value=>{ScriptError=value;}},PlayerDecision:{enumerable:true,get:()=>PlayerDecision,set:value=>{PlayerDecision=value;}},ScriptForge:{enumerable:true,get:()=>ScriptForge,set:value=>{ScriptForge=value;}},ScriptProgram:{enumerable:true,get:()=>ScriptProgram,set:value=>{ScriptProgram=value;}},ScriptExecution:{enumerable:true,get:()=>ScriptExecution,set:value=>{ScriptExecution=value;}}});
Object.defineProperties(GF,{version:{value:"1.0.0",enumerable:true},reactionForgeVersion:{value:"0.4.0",enumerable:true},reactionForgeSha256:{value:"324062b80500a022d2ef601ca96d31f07aaee85dc3dc6768feb8ae6884e33cf7",enumerable:true},reactionForge:{value:RF,enumerable:true},Globals:{enumerable:true,get:()=>RF.Globals},Equation:{enumerable:true,get:()=>RF.Equation},Fraction:{enumerable:true,get:()=>RF.Fraction}});
globalThis.GrammarForge=GF;if(typeof module!=="undefined"&&module.exports)module.exports=GF;})();
