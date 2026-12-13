// Official extension packs and what an installed one brings: the words the
// Studio shows for a pack (its own files only), the manifest fields the
// engine added (ui.routes, labels, descriptions), the screens a pack brings,
// and its commands in the Story editor's languages.

import assert from "node:assert/strict";
import test from "node:test";
import {packSummary, packTitle, type OfficialPack} from "../../src/lib/extensions/official-words.ts";
import {validateManifest} from "../../src/lib/extensions/manifest.ts";
import {packScreens} from "../../src/lib/screens/pack-screens.ts";
import {extensionCommandSpec} from "../../src/lib/story/catalog.ts";

const mapSelect: OfficialPack = {
  name: "map-select", id: "prisx/map-select", version: "1.0.0", displayName: "Map select",
  description: "A choice shown as places on a picture map.",
  commands: [
    {id: "map.open", displayName: "Show the next choice on a map", labels: {"zh-TW": "地圖選擇", "zh-CN": "地图选择", ja: "マップ選択", en: "Map select"},
      descriptions: {"zh-TW": "接下來的選項會顯示成地圖上的地點。", ja: "次の選択肢を地図上の場所として表示します。"}},
    {id: "map.close", labels: {"zh-TW": "關閉地圖", en: "Close map"}},
  ],
  routes: ["map"], capabilities: ["runtime", "ui"], preview: null, guide: null, file: null,
};

test("a pack is named in the interface language by its own words, else by the command it is named after", () => {
  assert.equal(packTitle(mapSelect, "zh-TW"), "地圖選擇");
  assert.equal(packTitle(mapSelect, "ja"), "マップ選択");
  assert.equal(packTitle(mapSelect, "en"), "Map select");
  assert.equal(packTitle({...mapSelect, labels: {"zh-TW": "地圖"}}, "zh-TW"), "地圖");
  assert.equal(packTitle({...mapSelect, commands: []}, "zh-TW"), "Map select");
  assert.equal(packSummary(mapSelect, "en"), "A choice shown as places on a picture map.");
  assert.equal(packSummary(mapSelect, "zh-TW"), "接下來的選項會顯示成地圖上的地點。");
  assert.equal(packSummary(mapSelect, "zh-CN"), "A choice shown as places on a picture map.", "no words in that language: the pack's own line");
});

const manifest = (extra: Record<string, unknown> = {}) => ({
  format: "PrismatiXExtension", schemaRevision: 1, language: "typescript", id: "map-select", version: "1.0.0", requiredEngineVersion: ">=0.1.0 <0.2.0",
  entry: "main.ts", capabilities: ["runtime", "ui"], safety: {previewSafe: true, deterministic: true, seekSafe: true, rollbackSafe: true},
  commands: [{id: "map.open", labels: {"zh-TW": "地圖選擇", en: "Map select"}, descriptions: {en: "Shows the next choice on a map"},
    parameters: [{name: "map", type: "resource", required: true, labels: {"zh-TW": "地圖"}, descriptions: {"zh-TW": "地圖檔"}}]}],
  actions: [], ...extra,
});

test("a manifest may bring screens and word its commands in four languages", () => {
  assert.deepEqual(validateManifest(manifest({ui: {routes: {map: "ui/Map.tsx"}}})).filter((issue) => issue.level === "error"), []);
  const codes = (value: unknown) => validateManifest(value).map((issue) => issue.code);
  assert.ok(codes(manifest({ui: {routes: {hud: "ui/Hud.tsx"}}})).includes("uiPlayerRoute"), "the Player's own routes are not an extension's (PXSDKSEM1142)");
  assert.ok(codes(manifest({ui: {routes: {map: "ui/Map.png"}}})).includes("uiScreen"));
  assert.ok(codes(manifest({ui: {routes: {}}})).includes("uiRoutes"));
  const badWords = manifest();
  (badWords.commands[0] as Record<string, unknown>).labels = {fr: "Carte"};
  assert.ok(codes(badWords).includes("localized"));
});

test("an installed extension's screens: its routes and their files, from its manifest", () => {
  const extensions = [{rel: "Extensions/prisx/map-select/map-select.pxextension", registered: true,
    manifest: {id: "map-select", ui: {routes: {map: "ui/map.pxui"}}}}];
  const packs = packScreens(extensions);
  assert.deepEqual(packs, [{route: "map", source: "Extensions/prisx/map-select/ui/map.pxui", id: "map-select", manifest: "Extensions/prisx/map-select/map-select.pxextension"}]);
  assert.deepEqual(packScreens([{...extensions[0]!, registered: false}]), [], "an extension not registered brings nothing");
});

test("an extension command carries its words per language into the Story editor's catalogue", () => {
  const command = manifest().commands[0]!;
  const spec = extensionCommandSpec(command.id, command.parameters, {label: "Show the next choice on a map", extension: "x.pxextension",
    labels: command.labels, descriptions: command.descriptions});
  assert.deepEqual(spec.labels, {"zh-TW": "地圖選擇", en: "Map select"});
  assert.deepEqual(spec.descriptions, {en: "Shows the next choice on a map"});
  assert.deepEqual(spec.params[0]!.labels, {"zh-TW": "地圖"});
  assert.deepEqual(spec.params[0]!.descriptions, {"zh-TW": "地圖檔"});
});
