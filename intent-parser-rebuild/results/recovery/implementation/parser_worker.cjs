'use strict';

// Persistent JSONL transport. No expected state, task, requested output format,
// historical label or historical score is forwarded to the recognizer.
const readline = require('node:readline');
const { parseReply } = require('./parser.cjs');
const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', (line) => {
  let result;
  try {
    const request = JSON.parse(line);
    result = parseReply(request.reply, request.initial_state, request.array_identities,
      { reply_completed: request.reply_completed === true });
  } catch (error) {
    result = { ok: false, operations: null, error: error.message, diagnostics: { worker_exception: true } };
  }
  process.stdout.write(JSON.stringify(result) + '\n');
});
