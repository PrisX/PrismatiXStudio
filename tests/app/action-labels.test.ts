// Every Player action and category reads as words in the Studio's four languages, never as its id.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {actionCategoryLabel, actionLabel} from "../../src/workspaces/screens/action-labels.ts";
import {playerActions} from "../../src/lib/story/sdk/player-actions.js";

const locales = ["zh-TW", "en", "ja", "zh-CN"] as const;
const table = playerActions as unknown as Record<string, {category: string}>;

test("every Player action has a label in each Studio language", () => {
  for (const locale of locales) {
    const raw = Object.keys(table).filter((id) => actionLabel(locale, id) === id);
    assert.deepEqual(raw, [], `${locale}: shown as ids`);
    const categories = [...new Set(Object.values(table).map((spec) => spec.category))];
    assert.deepEqual(categories.filter((category) => locale !== "en" && actionCategoryLabel(locale, category) === category), [], `${locale}: categories`);
  }
  assert.equal(actionLabel("zh-TW", "settings.page0"), "設定第 1 頁", "pages count from 1");
  assert.equal(actionLabel("en", "settings.page7"), "Settings page 8");
  assert.equal(actionLabel("en", "my.custom.action"), "my.custom.action", "an unknown id stays itself");
});

test("layers the Studio or a library named show in words; an author's own name stays as written", async () => {
  const {layerLabel, identifierWords} = await import("../../src/workspaces/screens/layer-label.ts");
  const node = (type: string, props: Record<string, unknown>, editor?: Record<string, unknown>) => ({id: "n", type, props, children: [], ...(editor ? {editor} : {})}) as never;
  assert.deepEqual(layerLabel(node("Text", {name: "StatText1", template: "學力　{學力}"}), "zh-TW"), {label: "學力 學力", stored: "StatText1"});
  assert.deepEqual(layerLabel(node("Control", {name: "StudyMeter"}, {meter: "學力"}), "en"), {label: "學力 · meter", stored: "StudyMeter"});
  assert.equal(layerLabel(node("TextureButton", {name: "QuickAuto", action: {id: "mode.auto"}}), "ja").label, actionLabel("ja", "mode.auto"), "a button without words is named by what it does");
  assert.equal(identifierWords("SlotConfirmAccept", "zh-TW"), "欄位確認確定");
  assert.equal(identifierWords("NamePlate", "ja"), "名前プレート", "Japanese words run together");
  assert.equal(identifierWords("ADVPanel", "ja"), "ADV パネル", "a space beside a Latin word");
  assert.equal(identifierWords("Page3Label", "en"), "Page 3 label");
  assert.equal(identifierWords("Zorblax", "en"), null, "an unknown word: the name as it is");
  assert.deepEqual(layerLabel(node("Text", {name: "學力文字"}), "en"), {label: "學力文字"}, "an author's name");
  assert.deepEqual(layerLabel(node("Text", {name: "Text2"}), "zh-TW"), {label: "文字 2", stored: "Text2"});
});

test("a layered portrait's combined name reads as words: a PSD's casual_smile", async () => {
  const {translate} = await import("../../src/lib/i18n/index.ts");
  const {story, expressionLabel} = await import("../../src/lib/i18n/messages/story.ts");
  const t = ((key: string) => translate(story, "ja", key as never)) as never;
  assert.equal(expressionLabel(t, "smile"), translate(story, "ja", "expr.smile" as never));
  assert.equal(expressionLabel(t, "casual_smile"), `casual · ${translate(story, "ja", "expr.smile" as never)}`);
  assert.equal(expressionLabel(t, "my_pose"), "my_pose", "no known word: as written");
});
