"use strict";
// Node convenience entry: reuse an existing RF instance, or load the exact
// installed dependency. The GF bundle checks its required version either way.
if (!globalThis.ReactionForge) require("./vendor/reaction-forge/reactionForge.js");
module.exports = require("./dist/grammarForge.js");
