// Engine 0.1.0-rc.6: a bare time in [camera 300ms zoom=1.2] (no named move or
// value) is the camera's duration, and the Inspector reads it as such.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {readParam} from "../../src/lib/story/edit.ts";
import type {CommandBlock} from "../../src/lib/story/model.ts";

test("rc.6: a bare time in [camera 300ms zoom=1.2] is the duration", () => {
  const block = (line: string) => parseStoryText(`*a\n${line}\n`).blocks.find((item) => item.kind === "command") as CommandBlock;
  const read = (line: string) => ({duration: readParam(block(line), "duration"), value: readParam(block(line), "value"), move: readParam(block(line), "move")});
  assert.deepEqual(read("[camera 300ms zoom=1.2]"), {duration: "300ms", value: undefined, move: undefined});
  assert.deepEqual(read("[camera push-in 1s]"), {duration: "1s", value: undefined, move: "push-in"});
  assert.equal(read("[camera reset 600ms]").duration, "600ms");
  assert.equal(read("[camera zoom=1.2 duration=300ms]").duration, "300ms");
});
