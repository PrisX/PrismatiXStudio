// The first-run language (src/lib/i18n/locale.ts): with nothing chosen, the
// Studio follows the system's language: Japanese reads the ja tables,
// Simplified Chinese (zh-Hans, mainland China, Singapore) the zh-CN ones, any
// other Chinese the zh-TW ones, anything else English.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {localeFor} from "../../src/lib/i18n/locale.ts";

test("Japanese starts in Japanese", () => {
  for (const language of ["ja", "ja-JP", "JA_jp"]) assert.equal(localeFor([language]), "ja", language);
});

test("Simplified Chinese starts in Simplified Chinese", () => {
  for (const language of ["zh-CN", "zh-Hans", "zh-Hans-CN", "zh-SG", "zh_cn", "zh-Hans-HK"]) assert.equal(localeFor([language]), "zh-CN", language);
});

test("Traditional Chinese, and Chinese without a script or region, start in Traditional Chinese", () => {
  for (const language of ["zh-TW", "zh-Hant", "zh-Hant-HK", "zh-HK", "zh-MO", "zh", "ZH-tw", "zh-Hant-CN"]) assert.equal(localeFor([language]), "zh-TW", language);
});

test("everything else starts in English", () => {
  for (const language of ["en-US", "fr", "ko-KR", "zhuang", "jav"]) assert.equal(localeFor([language]), "en", language);
  assert.equal(localeFor([]), "en");
});

test("the first preferred language decides", () => {
  assert.equal(localeFor(["ja-JP", "zh-TW"]), "ja");
  assert.equal(localeFor(["en-US", "ja-JP"]), "en");
  assert.equal(localeFor(["", "zh-CN"]), "zh-CN");
});
