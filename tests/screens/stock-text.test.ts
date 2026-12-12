// The stock screens' words the Screens editor's text table shows
// (src/lib/screens/stock-text.ts): the same table and language choice as
// the Player's (Engine/UI/StockText.h), checked against an engine checkout
// when one is at hand (PRISMATIX_ENGINE_ROOT or a sibling PrismatiXEngine).
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {stockLanguageOf, stockStringKey, stockText, stockTexts} from "../../src/lib/screens/stock-text.ts";

const studio = path.resolve(import.meta.dirname, "..", "..");
const header = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(studio, "..", "PrismatiXEngine")]
  .filter((root): root is string => !!root)
  .map((root) => path.join(root, "PrismatiXEngine", "Engine", "UI", "StockText.h"))
  .find((file) => existsSync(file));

test("each locale reads as the Player reads it; the script wins over the region", () => {
  const table: [string, string][] = [
    ["zh-TW", "zh-TW"], ["zh-HK", "zh-TW"], ["zh-MO", "zh-TW"], ["zh-Hant", "zh-TW"], ["zh-Hant-CN", "zh-TW"], ["zh-CHT", "zh-TW"], ["zh_tw", "zh-TW"],
    ["zh-Hans-TW", "zh-CN"], ["zh-Hans", "zh-CN"], ["zh-CN", "zh-CN"], ["zh-SG", "zh-CN"], ["zh", "zh-CN"],
    ["ja", "ja"], ["ja-JP", "ja"], ["en-US", "en"], ["ko-KR", "en"], ["", "en"], ["zho", "en"],
  ];
  for (const [tag, language] of table) assert.equal(stockLanguageOf(tag), language, tag);
  assert.equal(stockText("title.start", "ja-JP"), "はじめから");
  assert.equal(stockText("title.start", "zh-TW"), "開始遊戲");
  assert.equal(stockStringKey("title.start"), "ui.title.start");
});

test("the table is the engine's", {skip: !header && "no engine checkout"}, () => {
  // An entry may wrap onto the next line (the longer save questions do).
  const source = readFileSync(header!, "utf8");
  const engine = [...source.matchAll(/\{"([^"]+)",\s*\{"([^"]*)",\s*"([^"]*)",\s*"([^"]*)",\s*"([^"]*)"\}\}/gu)].map((match) => [match[1], [match[2], match[3], match[4], match[5]]]);
  assert.deepEqual(stockTexts, engine);
});
