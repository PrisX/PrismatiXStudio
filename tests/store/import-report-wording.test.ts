// The import report in words (review finding 14): every item says what
// happened in one line in both languages, never the importer's own key, and
// "Go there" lands on the line once the new project's scene opens.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
// Review finding 14: every report item says what happened in one line, never the importer's key.
test("every report key has a one-line explanation in both languages", async () => {
  const {reportReason} = await import("../../src/lib/project/import-flow.ts");
  const {common} = await import("../../src/lib/i18n/messages/common.ts");
  const {translate} = await import("../../src/lib/i18n/index.ts");
  const keys: [string, string][] = [
    ["approximated", "translation.ja-JP.missing"], ["approximated", "translation.en.structure"], ["approximated", "translation.language"],
    ["approximated", "jump.subroutine"], ["approximated", "text.nw"], ["approximated", "text.ruby"], ["approximated", "show.at"], ["approximated", "trans.scroll"],
    ["approximated", "say.unknownSpeaker"], ["unsupported", "dynamic.renpy"], ["unsupported", "jump.unknownLabel"], ["unsupported", "graph"],
    ["unsupported", "fgact.unmapped"], ["unsupported", "bg.unresolved"], ["unsupported", "select.condition"], ["unsupported", "something.new"],
    ["untranslated", "python"], ["missingAssets", "images/bg/park.png"],
  ];
  for (const [group, what] of keys) {
    const {reason, name} = reportReason({group: group as "approximated", what});
    for (const locale of ["zh-TW", "en"] as const) {
      const line = translate(common, locale, `import.why.${reason}`, {name: name ?? ""});
      assert.ok(line && !line.startsWith("import.why"), `${what}: ${line}`);
      assert.ok(!line.includes(what) || group === "missingAssets", `${what} is not shown as its key: ${line}`);
    }
  }
  assert.equal(reportReason({group: "approximated", what: "translation.ja-JP.missing"}).name, "ja-JP");
});

test("Go there lands on the line once the scene opens, after the project's question", async () => {
  const {revealWhenOpened, takeRevealOnOpen} = await import("../../src/lib/story/reveal-on-open.ts");
  revealWhenOpened("C:/games/new/Story/ja/main.pxstory", 42, 1000);
  assert.equal(takeRevealOnOpen("C:/games/new/Story/ja/other.pxstory", 2000), null, "another scene opening first");
  assert.equal(takeRevealOnOpen(String.raw`c:\games\new\Story\ja\main.pxstory`, 3000), 42);
  assert.equal(takeRevealOnOpen("C:/games/new/Story/ja/main.pxstory", 4000), null, "once");
  revealWhenOpened("C:/a.pxstory", 3, 0);
  assert.equal(takeRevealOnOpen("C:/a.pxstory", 120_000), null, "a stale request is dropped");
});

// Engine bfd31802: every key the snapshot's importers report has a line of its own (a new key
// without wording fails here), untranslated blocks carry the reason they stay untranslated, and
// the two places the report pointed at wrongly are fixed.
const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const importers = engineRoot ? (await import("node:path")).join(engineRoot, "packages", "cli", "src", "importers") : "";
const {existsSync, readdirSync, readFileSync} = await import("node:fs");
const skipImporters = importers && existsSync(importers) ? false : "the engine's importer sources are not here (PRISMATIX_ENGINE_ROOT)";

function importerSources(): string[] {
  const path = (folder: string, file: string) => `${importers}/${folder}/${file}`;
  return ["kag", "renpy", "foreign"].flatMap((folder) => readdirSync(`${importers}/${folder}`).filter((file) => file.endsWith(".ts"))
    .map((file) => readFileSync(path(folder, file), "utf8")));
}

test("every key and untranslated kind the snapshot's importers report has its own line in both languages", {skip: skipImporters}, async () => {
  const {reportReason, reportKeyReasons, plainUntranslatedKinds} = await import("../../src/lib/project/import-flow.ts");
  const {common} = await import("../../src/lib/i18n/messages/common.ts");
  const {translate} = await import("../../src/lib/i18n/index.ts");
  const keys = new Set<string>();
  const kinds = new Set<string>();
  for (const source of importerSources()) {
    for (const match of source.matchAll(/\.(?:approximate|unsupported)\(\s*"([^"]+)"/gu)) keys.add(match[1]!);
    // Keys made from a template: their fixed part, with a stand-in for what varies.
    for (const match of source.matchAll(/\.(?:approximate|unsupported)\(\s*`([^`]+)`/gu)) keys.add(match[1]!.replace(/\$\{[^}]+\}/gu, "x"));
    for (const match of source.matchAll(/\buntranslated?\(\s*"([^"]+)"/gu)) kinds.add(match[1]!);
  }
  assert.ok(keys.size > 40 && kinds.size > 10, `the importers' keys were found (${keys.size} keys, ${kinds.size} kinds)`);
  const generic = new Set(["approximated", "unsupported", "untranslated"]);
  const unworded = [...keys].filter((key) => generic.has(reportReason({group: "approximated", what: key}).reason));
  assert.deepEqual(unworded, [], "importer keys with no line of their own");
  const unknownKinds = [...kinds].filter((kind) => reportReason({group: "untranslated", what: kind}).reason === "untranslated" && !plainUntranslatedKinds.includes(kind));
  assert.deepEqual(unknownKinds, [], "untranslated kinds the Studio has not looked at");
  for (const key of ["return.mixed", "return.unknown", "call.missingValue", "jump.parameters", "label.dynamicParameter", "label.sameStoryName",
    "variable.sameStoryName", "s.noOptions", "cm.links", "glink", "speaker.face", "value.void", "jump.subroutine", "label.duplicate"]) {
    assert.ok(keys.has(key), `${key} is still reported`);
    assert.ok(reportKeyReasons[key], `${key} has its own line`);
  }
  for (const what of [...keys].map((key) => ({group: "approximated" as const, what: key})).concat(
    [...kinds].map((kind) => ({group: "untranslated" as "approximated", what: kind})))) {
    const {reason, name} = reportReason(what);
    for (const locale of ["zh-TW", "en"] as const) {
      const line = translate(common, locale, `import.why.${reason}`, {name: name ?? ""});
      assert.ok(line && !line.startsWith("import.why"), `${what.what}: ${line}`);
    }
  }
});

test("an untranslated block's reason is read; a translation's missing line opens that language's scene, never another item's comment", async () => {
  const {findImported, readImportReport} = await import("../../src/lib/project/import-flow.ts");
  const read = readImportReport({untranslated: {blocks: [{kind: "jump", at: "scenario/flow.ks:9", lines: 1, preview: "[jump storage=&f.next]",
    reason: "the jump goes to a label the game works out while it runs (storage=); the story stops here: replace it with [jump label] by hand"}]},
  approximated: {"translation.ja-JP.missing": {count: 1, note: "a line with no translation keeps the source text", at: ["layered.rpy:12"]}}});
  assert.match(read.items[0]!.reason ?? "", /works out while it runs/u);
  assert.equal(read.items[1]!.reason, "a line with no translation keeps the source text");
  const stories = new Map([
    ["H:/p/Story/en/layered.pxstory", "; @prismatix-ids\n; Imported from game/layered.rpy by prismatix import renpy; untranslated parts stay in comments.\n*kai_scene\n[show kai grin]\n; RENPY k happy \"Ha!\" — kai has no such layered attributes (game/layered.rpy:12)\n@kai Ha!\n"],
    ["H:/p/Story/ja-JP/layered.pxstory", "; @prismatix-ids\n; Imported from game/layered.rpy by prismatix import renpy; untranslated parts stay in comments.\n*kai_scene\n[show kai grin]\n; RENPY k happy \"Ha!\" — kai has no such layered attributes (game/layered.rpy:12)\n@kai Ha!\n"],
  ]);
  // The missing asset on that line still lands on its comment.
  assert.deepEqual(findImported("layered.rpy:12", stories, {group: "missingAssets", what: "kai grin happy"}), {path: "H:/p/Story/en/layered.pxstory", line: 5});
  assert.deepEqual(findImported("layered.rpy:12", stories, {group: "approximated", what: "translation.ja-JP.missing"}),
    {path: "H:/p/Story/ja-JP/layered.pxstory", line: 1, sceneOnly: true});
});

test("a scene an importer titled with its file path shows by its name (a KAG jump target is `ending`, not scenario/ending.ks)", async () => {
  const {sceneTitleOf} = await import("../../src/lib/project/scene-title.ts");
  assert.equal(sceneTitleOf({id: "ending", title: "scenario/ending.ks"}), "ending");
  assert.equal(sceneTitleOf({id: "flow", title: "flow.rpy"}), "flow");
  assert.equal(sceneTitleOf({id: "main", title: "main.pxstory"}), "main");
  assert.equal(sceneTitleOf({id: "ch1", title: "第一章 雨の日"}), "第一章 雨の日");
  assert.equal(sceneTitleOf({id: "ch1"}), "ch1");
});
