// What follows the Story's end (engine 0.1.0-rc.2 on: afterStoryEnd defaults
// to `title`, ui-reference.md "Game flow"): the game flow draws the Player's
// default as a link from the ending to the title, the picker marks the title
// as the default, `stay` (the last line on screen) is a choice written to
// prismatix.json, and going back to the default removes the setting.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {afterStoryEndOf, buildGameFlow, withNavigation, type ScreenInfo} from "../../src/lib/gameflow/model.ts";
import {targetOptions} from "../../src/workspaces/gameflow/connect.ts";

const screens = new Map<string, ScreenInfo>([
  ["title", {route: "title", status: "studio", buttons: []}],
  ["hud", {route: "hud", status: "studio", buttons: []}],
] as [string, ScreenInfo][]);
const flowWith = (navigation?: Record<string, string>) => buildGameFlow({uiEntryPoints: {title: "UI/title.tsx", hud: "UI/hud.tsx"}, entryScene: "main",
  settings: navigation ? {"player.navigation": navigation} : {}, screens});

test("unset, the Story's end returns to the title, drawn as the Player's default", () => {
  assert.deepEqual(afterStoryEndOf(undefined), {value: {kind: "title"}, authored: false});
  const after = flowWith().edges.find((edge) => edge.id === "after");
  assert.ok(after, "the ending links to the title");
  assert.equal(after.target, "screen:title");
  assert.equal(after.origin, "default");
  // Written out: the same link, as the author's setting.
  assert.equal(flowWith({afterStoryEnd: "title"}).edges.find((edge) => edge.id === "after")?.origin, "setting");
});

test("staying on the last line is a choice; it draws no link", () => {
  assert.deepEqual(afterStoryEndOf({afterStoryEnd: "stay"}), {value: {kind: "stay"}, authored: true});
  assert.equal(flowWith({afterStoryEnd: "stay"}).edges.some((edge) => edge.id === "after"), false);
  assert.deepEqual(afterStoryEndOf({afterStoryEnd: "credits"}).value, {kind: "screen", route: "credits"});
});

test("the title is the default in the picker and in prismatix.json", () => {
  const options = targetOptions({kind: "after", current: "title"}, []);
  assert.equal(options[0]?.key, "title");
  assert.match(options[0]!.label, /\(/u, "marked as the default");
  assert.ok(options.some((option) => option.key === "stay"));
  assert.equal(withNavigation({afterStoryEnd: "stay"}, "afterStoryEnd", "title"), undefined);
  assert.deepEqual(withNavigation(undefined, "afterStoryEnd", "stay"), {afterStoryEnd: "stay"});
  assert.deepEqual(withNavigation({gameRightClick: "menu"}, "afterStoryEnd", "title"), {gameRightClick: "menu"});
});
