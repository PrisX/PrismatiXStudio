// The Library previews the serif from a small subset (scripts/subset-fonts.mjs),
// never the 10 MB font that applying a preset copies into a project.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {previewText} from "../../scripts/font-glyphs.mjs";
import {previewKey} from "../../src/lib/library/preview-font.ts";

test("a bundled font previews as its subset, everything else as itself", () => {
  assert.equal(previewKey("fonts/NotoSerifTC-Bold.ttf"), "fonts/NotoSerifTC-Bold.preview.woff2");
  assert.equal(previewKey("fonts/OFL-1.1.txt"), "fonts/OFL-1.1.txt");
  assert.equal(previewKey("skins/Washi/plate.png"), "skins/Washi/plate.png");
  assert.equal(previewKey("skins/fonts/x.ttf"), "skins/fonts/x.ttf");
});

test("the subset keeps ASCII, CJK punctuation and every character the sources spell, once", () => {
  const text = previewText(["開始遊戲 Start", "讀取 開始 「好」\n", "Ωé 😀"]);
  const glyphs = [...text];
  assert.equal(glyphs.length, new Set(glyphs).size, "no repeats");
  for (const wanted of ["A", "z", "0", " ", "~", "「", "。", "開", "始", "遊", "戲", "讀", "取", "好", "Ω", "é", "😀"]) assert.ok(glyphs.includes(wanted), wanted);
  assert.ok(!glyphs.includes("\n"), "no control characters");
  assert.ok(!glyphs.includes("字"), "only what is spelled");
  assert.equal(previewText([]).length > 90, true, "ASCII and punctuation alone");
});
