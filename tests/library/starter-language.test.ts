// What the Studio writes into a Story (the library's snippets, the starter's
// opening lines) is in the current language: option lines under their option,
// quoted text values, names in the author's language. Each passes
// `prismatix format --check` (isStoryFormatted) and reads without an error in
// the engine snapshot's SDK.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {affectionChoice, branchWithFlag, chapterOpener, endingRoll, nameEntry} from "../../src/lib/library/snippets.ts";
import {starterCastLines, withOpeningBackground} from "../../src/lib/library/starter.ts";
import {isStoryFormatted} from "../../src/lib/story/format.ts";
import {makeCtx, type Ctx} from "../../src/lib/library/kit.ts";
import {word} from "../../src/lib/library/words.ts";

const roots = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine")].filter(Boolean) as string[];
const entry = roots.map((root) => path.join(root, "packages", "authoring-sdk", "dist", "src", "index.js")).find((file) => existsSync(file));
const sdk = entry ? await import(pathToFileURL(entry).href) as {parseStory(source: string, path?: string): {diagnostics: {severity: string; code: string; message: string}[]}} : undefined;

const unique = () => "";
const contexts = (["zh", "zhCN", "en", "ja"] as const).map((lang) => ({w: 1920, h: 1080, k: 1, lang, game: "雨天"}) as unknown as Ctx);

function stories(): [string, string][] {
  const out: [string, string][] = [];
  for (const ctx of contexts) {
    for (const [name, make] of [["branchWithFlag", branchWithFlag], ["affectionChoice", affectionChoice], ["nameEntry", nameEntry]] as const)
      out.push([`${name} (${ctx.lang})`, `${make(ctx, unique).lines.join("\n")}\n`]);
    out.push([`chapterOpener (${ctx.lang})`, `${chapterOpener(ctx).lines.join("\n")}\n`]);
    out.push([`endingRoll (${ctx.lang})`, `${endingRoll(ctx, "雨天").lines.join("\n")}\n`]);
  }
  for (const locale of ["zh-TW", "zh-CN", "en", "ja"]) out.push([`starter (${locale})`, withOpeningBackground("*start\n雨天。\n[end]\n", "street", starterCastLines(locale))]);
  return out;
}

test("what the Studio writes is laid out as prismatix format writes it", () => {
  for (const [name, source] of stories()) assert.ok(isStoryFormatted(source), `${name}:\n${source}`);
});

test("a Simplified Chinese game gets Simplified screen and story text, a Traditional one Traditional", () => {
  assert.equal(makeCtx(1280, 720, "zh-CN", "").lang, "zhCN");
  assert.equal(makeCtx(1280, 720, "zh-TW", "").lang, "zh");
  assert.equal(word(makeCtx(1280, 720, "zh-CN", ""), "confirm"), "确定要这么做吗？");
  assert.equal(word(makeCtx(1280, 720, "zh-TW", ""), "confirm"), "確定要這麼做嗎？");
  assert.ok(branchWithFlag(contexts[1]!, unique).lines.includes("[var 去过屋顶=false]"));
  assert.match(starterCastLines("zh-CN").join("\n"), /欢迎你来/u);
  assert.match(starterCastLines("zh-TW").join("\n"), /歡迎你來/u);
});

test("the choice snippets write each option's lines under it, with names in the author's language", () => {
  const zh = branchWithFlag(contexts[0]!, unique).lines;
  assert.ok(zh.includes("[var 去過屋頂=false]"));
  assert.ok(zh.includes("  [set 去過屋頂=true]"));
  assert.ok(!zh.some((line) => line.includes("->")), "no labels or jumps needed");
});

test("what the Studio writes reads without an error in the engine's SDK", {skip: sdk ? false : "the engine's Authoring SDK is not built here"}, () => {
  for (const [name, source] of stories()) {
    const errors = sdk!.parseStory(source, "story/main.pxstory").diagnostics.filter((item) => item.severity === "error");
    assert.deepEqual(errors.map((item) => `${item.code} ${item.message}`), [], name);
  }
});
