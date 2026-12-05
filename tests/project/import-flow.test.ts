// Home → Import a Ren'Py / KiriKiri project (src/lib/project/import-flow.ts):
// the importer a folder needs, the command, and the report as a readable,
// grouped list whose items lead to their place in the converted Story.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {findImported, importArgs, importFormatOf, readImportReport} from "../../src/lib/project/import-flow.ts";

const report = {
  importer: "renpy", importedScenes: 1, characters: [{alias: "e"}, {alias: "eileen"}],
  converted: {dialogue: 3, choice: 2},
  approximated: {"with dissolve": {count: 2, at: ["script.rpy:7", "script.rpy:9"]}},
  untranslated: {total: 2, blocks: [
    {kind: "python", at: "script.rpy:10", lines: 1, preview: "$ renpy.notify(\"hi\")"},
    {kind: "python", at: "script.rpy:16", lines: 3, preview: "python:"},
  ]},
  unsupported: {},
  missingAssets: {"bg room": {count: 1, note: "no such file", at: ["script.rpy:5"]}},
};

test("a folder's scripts say which importer it needs", () => {
  assert.equal(importFormatOf([{path: "G:/x/game/script.rpy", kind: "file"}]), "renpy");
  assert.equal(importFormatOf([{path: "G:/x/data/scenario/first.ks", kind: "file"}]), "kag");
  assert.equal(importFormatOf([{path: "G:/x/readme.txt", kind: "file"}]), null);
  assert.deepEqual(importArgs("renpy", "G:/x/game", "H:/p/新專案"), ["import", "renpy", "G:/x/game", "H:/p/新專案", "--json"]);
});

test("the report reads as groups of items, one per place", () => {
  const read = readImportReport(report);
  assert.deepEqual(read.totals, {scenes: 1, dialogue: 3, choices: 2, characters: 2});
  assert.deepEqual(read.items.map((item) => [item.group, item.what, item.source]), [
    ["untranslated", "python", "script.rpy:10"],
    ["untranslated", "python", "script.rpy:16"],
    ["approximated", "with dissolve", "script.rpy:7"],
    ["approximated", "with dissolve", "script.rpy:9"],
    ["missingAssets", "bg room", "script.rpy:5"],
  ]);
});

test("each item finds its line in the converted Story", () => {
  const stories = new Map([["H:/p/Story/en/script.pxstory", [
    "; @prismatix-ids",
    "*start",
    "; RENPY scene bg room — the image cannot be shown (game/script.rpy:5)",
    "@e Hello.",
    "; RENPY UNTRANSLATED python (game/script.rpy:10-10) — Python not a simple assignment; never run:",
  ].join("\n")]]);
  assert.deepEqual(findImported("script.rpy:10", stories), {path: "H:/p/Story/en/script.pxstory", line: 5});
  assert.deepEqual(findImported("script.rpy:5", stories), {path: "H:/p/Story/en/script.pxstory", line: 3});
  assert.equal(findImported("script.rpy:1", stories), null);
});

test("a line converted in a close way, which carries no source comment, opens the scene made from its file", () => {
  const stories = new Map([
    ["H:/p/Story/ja/flow.pxstory", "; @prismatix-ids\n; Imported from scenario/flow.ks by prismatix import kag; untranslated parts stay in comments.\n*start\n"],
    ["H:/p/Story/en/script.pxstory", "; @prismatix-ids\n; Imported from game/script.rpy by prismatix import renpy; untranslated parts stay in comments.\n"],
  ]);
  assert.deepEqual(findImported("scenario/flow.ks:14", stories), {path: "H:/p/Story/ja/flow.pxstory", line: 1, sceneOnly: true});
  assert.deepEqual(findImported("script.rpy:16", stories), {path: "H:/p/Story/en/script.pxstory", line: 1, sceneOnly: true});
  assert.equal(findImported("other.rpy:3", stories), null);
});

