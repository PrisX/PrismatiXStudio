// The built-in names the Studio writes or looks up are the engine's own: the
// Player's UI actions (playerActions), the input actions it binds without a
// game declaring them (builtInInputActions) and the routes it always has
// (builtInPlayerRoutes). The Studio keeps no copy of its own: every list is
// the SDK's export as scripts/sync-sdk-schema.mjs vendors it
// (src/lib/story/sdk/), and that copy is checked against the snapshot's
// Authoring SDK (PRISMATIX_ENGINE_ROOT) when there is one.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {buildGameFlow, stockButtons, stockScreens, targetOfAction} from "../../src/lib/gameflow/model.ts";
import {builtinInputActions} from "../../src/lib/project-settings/game.ts";
import {stockRoutes as playerMediaRoutes} from "../../src/lib/project-settings/player-media.ts";
import {ejectableStockRoutes, stockRoutes} from "../../src/lib/screens/files.ts";
import {fallbackPlayerActions} from "../../src/lib/screens/actions.ts";
import {screens} from "../../src/lib/i18n/messages/screens.ts";
import {builtInInputActions, builtInPlayerRoutes} from "../../src/lib/story/sdk/player-builtins.js";
import {playerActions} from "../../src/lib/story/sdk/player-actions.js";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const dist = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src") : "";
const skip = dist && existsSync(path.join(dist, "index.js")) ? false : "the engine's Authoring SDK is not built here";

test("the Studio's lists are the SDK's exports, not copies", () => {
  assert.equal(builtinInputActions, builtInInputActions, "input actions editor");
  assert.equal(stockRoutes, builtInPlayerRoutes, "Screens");
  assert.equal(playerMediaRoutes, builtInPlayerRoutes, "Player settings (transitions between routes)");
  assert.equal(fallbackPlayerActions, playerActions, "the action picker before the contract loads");
  // The game flow draws the Player's routes but the video and the Licenses screen.
  assert.deepEqual([...stockScreens], builtInPlayerRoutes.filter((route) => route !== "video" && route !== "licenses"));
  assert.deepEqual([...ejectableStockRoutes], builtInPlayerRoutes.filter((route) => route !== "licenses"));
  for (const id of Object.keys(playerActions)) {
    const open = /^([a-z]+)\.open$/u.exec(id)?.[1];
    if (!open || ["title", "screen", "licenses"].includes(open)) continue;
    assert.deepEqual(targetOfAction(id), {kind: "screen", route: open}, `${id} goes to its screen in the game flow`);
  }
});

test("every route the Player always has has a name in both languages", () => {
  for (const route of builtInPlayerRoutes)
    for (const table of [screens.zh, screens.en] as Record<string, string>[])
      assert.ok(table[`stock.${route}`], `stock.${route}`);
});

test("the vendored lists are the engine snapshot's", {skip}, async () => {
  const sdk = await import(pathToFileURL(path.join(dist, "index.js")).href) as {
    playerActions: Record<string, unknown>; builtInInputActions: readonly string[]; builtInPlayerRoutes: readonly string[];
  };
  assert.deepEqual([...builtInInputActions], [...sdk.builtInInputActions]);
  assert.deepEqual([...builtInPlayerRoutes], [...sdk.builtInPlayerRoutes]);
  assert.deepEqual(playerActions, sdk.playerActions);
});

test("every Player action the screen flow writes is one the engine's Player has", () => {
  const source = readFileSync(new URL("../../src/lib/gameflow/model.ts", import.meta.url), "utf8");
  const written = [...new Set([...source.matchAll(/"([a-z]+\.[a-z][a-zA-Z.-]*)"/gu)].map((match) => match[1]!))]
    .filter((name) => !name.startsWith("player.") && !name.endsWith(".js") && !name.endsWith(".ts"));
  for (const name of [...written, ...Object.values(stockButtons).flat().map((button) => button.action)])
    assert.ok(Object.hasOwn(playerActions, name), `${name} is not a Player action`);
});

test("the save screen's key comes from the save.open input action", () => {
  const flow = buildGameFlow({
    uiEntryPoints: {title: "UI/title.tsx", hud: "UI/hud.tsx", save: "UI/save.tsx"}, entryScene: "main", settings: {}, screens: new Map(),
    inputActions: [{id: "save.open", context: "game", keys: ["F5"]}],
  });
  const story = flow.nodes.find((node) => node.kind === "story") as {keys: {id: string; keys: string[]}[]} | undefined;
  assert.deepEqual(story?.keys.find((key) => key.id === "save")?.keys, ["F5"]);
});
