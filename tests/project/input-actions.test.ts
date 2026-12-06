// One way to bind keys: a game catalog's inputBindings (key -> command pairs,
// which the engine is removing) become named input actions, in one step that
// keeps everything else of the catalog. The result is checked with the
// engine's own validator when its Authoring SDK is built here.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
// game.ts is written for the app's build ("@/" imports): loaded at run time, outside the tests' type check.
const gameModule = "../../src/lib/project-settings/game.ts";
const {inputBindingsAsActions} = await import(gameModule) as {inputBindingsAsActions(catalog: object): Record<string, unknown> | null};

const catalog = {
  format: "PrismatiXGame", schemaRevision: 1, variables: [{name: "gold", type: "integer", scope: "session", default: 0}], gallery: [], unlockables: [],
  inputActions: [{id: "quick-save", context: "game", keys: ["F8"]}, {id: "screen.open.gallery", context: "game", keys: ["G"], route: "gallery"}],
  inputBindings: [
    {key: "Escape", command: "screen.open", argument: "settings"},
    {key: "H", command: "screen.open", argument: "gallery"},
    {key: "Enter", command: "settings.page2"},
    {key: "F3", command: "mode.auto", argument: "on"},
  ],
};

test("inputBindings become input actions; the rest of the catalog is kept", () => {
  const next = inputBindingsAsActions(catalog)!;
  assert.ok(next);
  assert.equal("inputBindings" in next, false);
  assert.deepEqual(next.variables, catalog.variables);
  assert.deepEqual(next.inputActions, [
    {id: "quick-save", context: "game", keys: ["F8"]},
    // A route that already has an action takes the key there.
    {id: "screen.open.gallery", context: "game", keys: ["G", "H"], route: "gallery"},
    // screen.open is the action the Player registered for it.
    {id: "screen.open.settings", context: "game", keys: ["Escape"], route: "settings"},
    // Any other command runs as a UI command; Enter is SDL's Return.
    {id: "settings.page2", context: "game", keys: ["Return"], uiAction: {command: "settings.page2"}},
    {id: "mode.auto.on", context: "game", keys: ["F3"], uiAction: {command: "mode.auto", argument: "on"}},
  ]);
  // The catalog passed in is not changed.
  assert.equal(catalog.inputBindings.length, 4);
  assert.equal(inputBindingsAsActions({...catalog, inputBindings: undefined, inputActions: []}) === null, false);
  const {inputBindings: _, ...without} = catalog;
  assert.equal(inputBindingsAsActions(without), null);
  // Empty bindings go, and an empty action list is left out.
  assert.deepEqual(inputBindingsAsActions({format: "PrismatiXGame", schemaRevision: 1, variables: [], gallery: [], unlockables: [], inputBindings: []}),
    {format: "PrismatiXGame", schemaRevision: 1, variables: [], gallery: [], unlockables: []});
});

const roots = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine")].filter(Boolean) as string[];
const sdkRoot = roots.map((root) => path.join(root, "packages", "authoring-sdk")).find((root) => existsSync(path.join(root, "dist", "src", "index.js")));

test("the converted catalog is valid for the engine", {skip: sdkRoot ? false : "the engine's Authoring SDK is not built here"}, async () => {
  const sdk = await import(pathToFileURL(path.join(sdkRoot!, "dist", "src", "index.js")).href) as {
    validateDocument(kind: string, value: unknown): {valid: boolean; diagnostics: unknown[]};
  };
  const result = sdk.validateDocument("game", inputBindingsAsActions(catalog));
  assert.ok(result.valid, JSON.stringify(result.diagnostics));
});
