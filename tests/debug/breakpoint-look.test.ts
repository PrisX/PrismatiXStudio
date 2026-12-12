// How a breakpoint shows in the Story editor's gutters (components/debug/
// breakpoints.tsx): waiting for the story (pending, engine 768d773c),
// placed, moved to the next line that runs, or not placeable with why in the
// author's words.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import "../support/project-env.ts";
import {bindReason, breakpointLook, type DebugKey} from "../../src/components/debug/breakpoints.tsx";
import {translate} from "../../src/lib/i18n/index.ts";
import {debug} from "../../src/lib/i18n/messages/debug.ts";

test("the breakpoint look: waiting, placed, moved, or not placeable with a worded reason", () => {
  const t = (key: DebugKey, values?: Record<string, string | number>) => translate(debug, "zh-TW", key, values);
  const point = {file: "Story/main.pxstory", line: 9};
  assert.equal(breakpointLook(point, 9, {id: 1, verified: false, pending: true}, t).kind, "pending");
  assert.equal(breakpointLook(point, 9, undefined, t).kind, "set");
  assert.match(breakpointLook(point, 9, {id: 1, verified: true, line: 10}, t).title, /10/u);
  const refused = breakpointLook(point, 9, {id: 1, verified: false, message: "No line after 9 in this file runs"}, t);
  assert.equal(refused.kind, "unverified");
  assert.ok(!/[A-Za-z]{4}/u.test(refused.title), refused.title);
  assert.equal(bindReason("The story has no source map, so its lines are unknown"), "bp.reason.noMap");
  assert.equal(bindReason("Condition: gold is not a variable"), "bp.reason.condition");
  assert.equal(bindReason("something new"), null);
});

