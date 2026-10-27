// Which change Ctrl+Z points to when the current workspace has nothing to
// undo (src/lib/project/undo-elsewhere.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {pickEditElsewhere, recentMs, type RecentEdit} from "../../src/lib/project/undo-elsewhere.ts";

const now = 1_000_000_000;
const edit = (scope: string, secondsAgo: number, label = scope): RecentEdit => ({scope, label, at: now - secondsAgo * 1000});

test("the newest change in another workspace is the one pointed to", () => {
  const picked = pickEditElsewhere([edit("assets", 120, "Rename"), edit("flow", 20, "Connect"), edit("cast", 300)], "story", now);
  assert.equal(picked?.scope, "flow");
  assert.equal(picked?.label, "Connect");
});

test("a change made in the workspace itself is not 'elsewhere'", () => {
  assert.equal(pickEditElsewhere([edit("assets", 5)], "assets", now), null);
  assert.equal(pickEditElsewhere([edit("assets", 5), edit("cast", 50)], "assets", now)?.scope, "cast");
});

test("an old change, or none, points nowhere", () => {
  assert.equal(pickEditElsewhere([], "story", now), null);
  assert.equal(pickEditElsewhere([edit("cast", recentMs / 1000 + 1)], "story", now), null);
  assert.equal(pickEditElsewhere([edit("cast", recentMs / 1000 - 1)], "story", now)?.scope, "cast");
  assert.equal(pickEditElsewhere([edit("cast", 5)], "story", now, 1000), null, "a shorter window");
  assert.equal(pickEditElsewhere([{scope: "cast", label: "x", at: 0}], "story", now, Infinity), null, "never recorded");
});

test("a Story's text change carries its file", () => {
  const picked = pickEditElsewhere([{scope: "story", label: "main.pxstory", at: now - 1000, path: "/p/Story/main.pxstory"}], "cast", now);
  assert.equal(picked?.path, "/p/Story/main.pxstory");
});
