// The Player's own data paths have names and groups in the four interface
// languages; with PRISMATIX_ENGINE_ROOT every path the engine publishes for a
// project that uses all of them has one, so a new engine path fails here until
// it is named in lib/screens/player-data-names.ts.
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {playerDataName} from "../../src/lib/screens/player-data-names.ts";

test("the Player's data reads by name and purpose, in each language", () => {
  assert.deepEqual(playerDataName("backlog.entries", "zh-TW"), {group: "gallery", groupLabel: "鑑賞與履歷", label: "對話履歷"});
  assert.equal(playerDataName("chapter.title", "ja")?.label, "章タイトル");
  assert.equal(playerDataName("settings.bgmValue", "zh-CN")?.label, "音乐音量");
  assert.equal(playerDataName("sceneUnlocked.scene07", "en")?.label, "Replay scene 7 unlocked");
  assert.equal(playerDataName("musicUnlocked.01_theme", "zh-TW")?.label, "「01_theme」已解鎖");
  assert.equal(playerDataName("settings.muted.bgm", "ja")?.label, "BGMミュート");
  assert.equal(playerDataName("options.textSpeed.is2", "en")?.label, "textSpeed is 2");
  assert.equal(playerDataName("dialog.kind.resetSettings", "ja")?.label, "確認：設定を初期化");
  assert.equal(playerDataName("dialog.kind.danger", "en")?.label, "Confirm: danger");
  assert.equal(playerDataName("vars.gold", "en"), null);
  assert.equal(playerDataName("my.own.data", "en"), null);
});

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(sdkEntry) ? "the engine is not built" : false;

test("every path the engine's Player publishes has a name", {skip}, async () => {
  const sdk = await import(pathToFileURL(sdkEntry).href) as {playerUiDataPaths(input: unknown): Iterable<string>};
  const paths = [...sdk.playerUiDataPaths({
    uiEntryPoints: {},
    settings: {
      "player.saveLayout": {pages: 3},
      "player.musicTracks": ["Assets/Music/theme.ogg"],
      "player.voiceProfiles": {ids: ["hikari"]},
      "player.options": {textSpeed: {choices: [1, 2]}},
      "player.confirmations": {quit: {kind: "danger"}, save: {}},
    },
    profileVariables: ["cleared"],
    localeStrings: ["menu.extra"],
    storyVariables: [{name: "gold", type: "number", minimum: 0, maximum: 9}, {name: "bag", type: "list"}],
  })];
  assert.ok(paths.length > 100, `${paths.length} paths`);
  const unnamed = paths.filter((item) => !item.startsWith("vars.") && (["zh-TW", "en", "ja", "zh-CN"] as const).some((locale) => !playerDataName(item, locale)));
  assert.deepEqual(unnamed, [], "name these in lib/screens/player-data-names.ts");
});
