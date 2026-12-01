// The "/ 插入指令 @ 選說話者" line above the Story editor (src/lib/story/write-hint.ts):
// it folds into toolbar buttons once each list was used a few times or the line was
// closed, and Preferences brings it back.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {afterUse, learnedAfter, showLineAgain, writeHintMode} from "../../src/lib/story/write-hint.ts";

function apply(flags: Record<string, string>, entries: Record<string, string | undefined> | null): Record<string, string> {
  const next = {...flags};
  for (const [key, value] of Object.entries(entries ?? {})) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  return next;
}

test("a new author sees the line; closing it folds it into the toolbar", () => {
  assert.equal(writeHintMode(undefined), "line");
  assert.equal(writeHintMode({}), "line");
  assert.equal(writeHintMode({writeHint: "dismissed"}), "buttons");
});

test("it folds away once each list was used a few times, not before", () => {
  let flags: Record<string, string> = {};
  for (let use = 0; use < learnedAfter + 2; use += 1) flags = apply(flags, afterUse(flags, "/"));
  assert.equal(writeHintMode(flags), "line", "only the command list used: still a line");
  for (let use = 0; use < learnedAfter - 1; use += 1) flags = apply(flags, afterUse(flags, "@"));
  assert.equal(writeHintMode(flags), "line");
  flags = apply(flags, afterUse(flags, "@"));
  assert.equal(writeHintMode(flags), "buttons");
  assert.equal(flags.writeHint, "learned");
  // Nothing more is written once it has folded.
  assert.equal(afterUse(flags, "/"), null);
});

test("Preferences brings the line back, counts cleared", () => {
  const flags = apply({writeHint: "learned", "writeHint.insert": "5", "writeHint.speaker": "4", tour: "offered"}, showLineAgain);
  assert.deepEqual(flags, {tour: "offered"});
  assert.equal(writeHintMode(flags), "line");
});
