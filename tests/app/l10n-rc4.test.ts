// Engine 0.1.0-rc.4: captions, notices, a locked option's reason and
// character names are translation units; a new language's fonts start as the
// source language's; PXBUILD1148 (a file an extension's data names does not
// ship) says what is wrong and what to do.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {unitKindLabel, unitsFromList} from "../../src/lib/l10n/engine.ts";
import {l10n as messages} from "../../src/lib/i18n/messages/l10n.ts";
import {emptyLocale, fontChainOf} from "../../src/lib/project-settings/locales.ts";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";

const locales = ["zh-TW", "en", "ja", "zh-CN"] as const;

test("the four new kinds are labelled in the four languages; a said line shows its speaker", () => {
  // As `l10n units --locale ja --json` lists them (engine 6a92248b).
  const units = unitsFromList([
    {id: "story-ea576bfcb160c435", kind: "caption", file: "Story/main.pxstory", line: 8, source: "三年前 · 東京", state: "missing"},
    {id: "story-a8e1dbfe18cb0b32", kind: "notice", file: "Story/main.pxstory", line: 9, source: "獲得了鑰匙", state: "missing"},
    {id: "story-708d4e896ee27f6b.reason", kind: "reason", file: "Story/main.pxstory", line: 31, group: "story-51a66e4597d643a2", source: "需要鑰匙", state: "translated", translation: "鍵が必要"},
    {id: "character.shirone", kind: "name", file: "Characters/shirone.pxcharacter", line: 0, source: "白音", state: "missing"},
    {id: "story-1", kind: "dialogue", file: "Story/main.pxstory", line: 12, speaker: "白音", source: "啊，你來了。", state: "missing"},
    {id: "story-2", kind: "narration", file: "Story/main.pxstory", line: 11, source: "午後的大街。", state: "missing"},
  ]);
  assert.deepEqual(units.map(unitKindLabel), [
    {kind: "caption"}, {kind: "notice"}, {kind: "reason"}, {kind: "name"}, {speaker: "白音"}, {kind: "narration"}]);
  assert.equal(units[2]!.target, "鍵が必要");
  for (const locale of locales) {
    const table = (messages as unknown as Record<string, Record<string, string>>)[({"zh-TW": "zh", en: "en", ja: "ja", "zh-CN": "zhCN"} as const)[locale]];
    for (const kind of ["caption", "notice", "reason", "name"]) assert.ok(table?.[`editor.kind.${kind}`], `${locale} ${kind}`);
  }
});

test("a new language's fonts start as the source language's, as `l10n add` does", () => {
  assert.deepEqual(emptyLocale("ja", ["Content/Fonts/NotoSansTC-VF.ttf"]).fontChain, ["Content/Fonts/NotoSansTC-VF.ttf"]);
  assert.equal("fontChain" in emptyLocale("ja"), false);
  assert.deepEqual(fontChainOf(JSON.stringify({format: "PrismatiXLocale", locale: "zh-TW", fontChain: ["a.ttf", 3, "b.otf"], strings: {}})), ["a.ttf", "b.otf"]);
  assert.deepEqual(fontChainOf("{"), []);
});

test("PXBUILD1148 names the file and the data by name, with what to do", () => {
  const record = {code: "PXBUILD1148",
    message: "Content/Phone/phone.json names Assets/Phone/avatar.png (/contacts/0/avatar), which does not ship with the game",
    hint: "Give that field \"resourceFilter\" (such as \"image/*\") in the data schema of Extensions/phone/extension.json, or put the file in the folder its data entry's include names"};
  const en = wordDiagnostic(record, "en");
  assert.equal(en?.message, "avatar.png, used in “phone.json”, does not ship with the game");
  assert.ok(en?.hint && !en.hint.includes("resourceFilter") && !en.hint.includes("/"), String(en?.hint));
  for (const locale of locales) {
    const worded = wordDiagnostic(record, locale);
    assert.ok(worded?.message.includes("avatar.png") && !worded.message.includes("Assets/"), `${locale}: ${worded?.message}`);
    assert.ok(worded?.hint, locale);
  }
});
