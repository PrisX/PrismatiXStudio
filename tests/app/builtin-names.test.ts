// The built-in names the Studio writes or looks up (Player actions in the
// screen flow, the engine's own input actions) are the engine's: checked
// against the snapshot's Authoring SDK (PRISMATIX_ENGINE_ROOT), which exports
// playerActions and keeps its built-in input actions in project.js.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {buildGameFlow, stockButtons} from "../../src/lib/gameflow/model.ts";
import {builtinInputActions} from "../../src/lib/project-settings/game.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const dist = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src") : "";
const skip = dist && existsSync(path.join(dist, "index.js")) ? false : "the engine's Authoring SDK is not built here";

test("every Player action the screen flow writes is one the engine's Player has", {skip}, async () => {
  const {playerActions} = await import(pathToFileURL(path.join(dist, "index.js")).href) as {playerActions: Record<string, unknown>};
  const source = readFileSync(new URL("../../src/lib/gameflow/model.ts", import.meta.url), "utf8");
  const written = [...new Set([...source.matchAll(/"([a-z]+\.[a-z][a-zA-Z.-]*)"/gu)].map((match) => match[1]!))]
    .filter((name) => !name.startsWith("player."));
  for (const name of [...written, ...Object.values(stockButtons).flat().map((button) => button.action)])
    assert.ok(Object.hasOwn(playerActions, name), `${name} is not a Player action`);
});

test("the Studio's built-in input actions are the engine's", {skip}, () => {
  const project = readFileSync(path.join(dist, "project.js"), "utf8");
  const set = /const builtInInputActions = new Set\(\[([^\]]+)\]\)/u.exec(project)?.[1];
  assert.ok(set, "project.js lists its built-in input actions");
  const engine = [...set.matchAll(/"([^"]+)"/gu)].map((match) => match[1]!).sort();
  assert.deepEqual([...builtinInputActions].sort(), engine);
});

test("the save screen's key comes from the save.open input action", () => {
  const flow = buildGameFlow({
    uiEntryPoints: {title: "UI/title.tsx", hud: "UI/hud.tsx", save: "UI/save.tsx"}, entryScene: "main", settings: {}, screens: new Map(),
    inputActions: [{id: "save.open", context: "game", keys: ["F5"]}],
  });
  const story = flow.nodes.find((node) => node.kind === "story") as {keys: {id: string; keys: string[]}[]} | undefined;
  assert.deepEqual(story?.keys.find((key) => key.id === "save")?.keys, ["F5"]);
});
