// The first-run language (src/lib/i18n/index.ts): with nothing chosen, the
// Studio follows the system's language: any Chinese reads the zh-TW tables,
// anything else English.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {localeFor} from "../../src/lib/i18n/index.ts";

test("Chinese of any region starts in Traditional Chinese", () => {
  for (const language of ["zh-TW", "zh-Hant-HK", "zh-CN", "zh", "ZH-tw"]) assert.equal(localeFor([language]), "zh-TW", language);
});

test("everything else starts in English", () => {
  for (const language of ["en-US", "ja-JP", "fr", "zhuang"]) assert.equal(localeFor([language]), "en", language);
  assert.equal(localeFor([]), "en");
});

test("the first preferred language decides", () => {
  assert.equal(localeFor(["ja-JP", "zh-TW"]), "en");
  assert.equal(localeFor(["", "zh-TW"]), "zh-TW");
});
