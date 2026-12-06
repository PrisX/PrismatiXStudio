// The save screen opens only in a game (engine ed3312ae): on the title, also
// after the story ended and returned there, save.open does nothing. The game
// flow follows: a title button is not offered the save screen, and a title
// button that opens it is a problem on the title. Buttons elsewhere, keys
// during the game and the end of the Story still go to saving.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {buildGameFlow, isSaveOnTitle, type ScreenInfo} from "../../src/lib/gameflow/model.ts";
import {targetOptions} from "../../src/workspaces/gameflow/connect.ts";

const button = (key: string, id: string, route?: string) => ({key, name: key, label: key, action: {id, arguments: {}},
  target: route ? {kind: "screen" as const, route} : {kind: "story" as const}});

test("a title button that opens saving is a problem on the title; the same button in the game is not", () => {
  const screens = new Map<string, ScreenInfo>([
    ["title", {route: "title", status: "studio", buttons: [button("Start", "game.start"), button("Save", "save.open", "save")]}],
    ["hud", {route: "hud", status: "studio", buttons: [button("QSave", "save.open", "save")]}],
  ] as [string, ScreenInfo][]);
  const flow = buildGameFlow({uiEntryPoints: {title: "UI/title.tsx", hud: "UI/hud.tsx"}, entryScene: "main", settings: {}, screens});
  assert.deepEqual(flow.problems.filter((problem) => problem.message === "saveOnTitle").map(({node, detail}) => ({node, detail})),
    [{node: "screen:title", detail: "Save"}]);
  assert.ok(isSaveOnTitle("title", {kind: "screen", route: "save"}));
  assert.ok(!isSaveOnTitle("hud", {kind: "screen", route: "save"}));
  assert.ok(!isSaveOnTitle("title", {kind: "screen", route: "load"}));
});

test("a title button is not offered the save screen; another screen's button and the end of the Story are", () => {
  const keys = (row: Parameters<typeof targetOptions>[0]) => targetOptions(row, []).map((option) => option.key);
  const row = (route: string) => ({kind: "button" as const, route, key: "b", name: "b", editable: true, current: {kind: "none" as const}});
  assert.ok(!keys(row("title")).includes("screen:save"));
  assert.ok(keys(row("title")).includes("screen:load"));
  assert.ok(keys(row("settings")).includes("screen:save"));
  assert.ok(keys({kind: "after", current: "stay"}).includes("screen:save"));
});
