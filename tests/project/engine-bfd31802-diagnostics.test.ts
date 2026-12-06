// Engine bfd31802: every diagnostic carries a hint (its own, else its code's
// catalogue hint), so a place that showed "the hint, else the details" never
// showed the details. Each problem now shows what is wrong, what to do, and
// the engine's details one click away (lib/project/diagnostic-display.ts),
// in both languages, and no name the compiler made up (`pxchoice.…`,
// `pxloop.…`, `pxfor.…`, `pxscene.label.…`) ever reaches the author. The
// changed diagnostics (an empty choice is 1242, [endchoice] with more after
// it, [list.clear]/[table.clear] with words left over, the loops naming
// [for], a duplicate label naming the first one's line) are worded with
// their fixes. The corpus parts run the snapshot's SDK (PRISMATIX_ENGINE_ROOT).
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {cataloguedCodes, wordDiagnostic, wordedCodes, type DiagnosticRecord} from "../../src/lib/project/diagnostic-wording.ts";
import {displayDiagnostic, shownStrings} from "../../src/lib/project/diagnostic-display.ts";
import {hintLine} from "../../src/lib/project/diagnostic-fixes.ts";
import {parseConsoleLine} from "../../src/lib/play/console.ts";
import {diagnosticHints} from "../../src/lib/story/sdk/diagnostic-hints.js";
import {corpusSources, projectSources} from "./diagnostic-corpus.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
interface SdkDiagnostic extends DiagnosticRecord {code: string; message: string; severity: string; span?: {start: {line: number}}}
const sdk = sdkEntry && existsSync(sdkEntry) ? await import(pathToFileURL(sdkEntry).href) as {
  parseStory(source: string, path: string): unknown & {diagnostics: SdkDiagnostic[]};
  compileStory(document: unknown, options: object): {diagnostics: SdkDiagnostic[]};
  compileStoryProject(input: object): {diagnostics: SdkDiagnostic[]};
  diagnosticHints?: Record<string, string>;
} : undefined;
const skip = sdk ? false : "the engine's Authoring SDK is not built here";

const internalName = /pxchoice\.|pxloop\.|pxfor\.|pxscene\.label\./u;
const game = {format: "PrismatiXGame", schemaRevision: 1, variables: [{name: "好感度", type: "integer", default: 0, scope: "session"}], gallery: [], unlockables: []};

function corpus(): SdkDiagnostic[] {
  const found: SdkDiagnostic[] = [];
  for (const source of corpusSources) {
    const document = sdk!.parseStory(source, "Story/main.pxstory");
    found.push(...document.diagnostics, ...sdk!.compileStory(document, {documentId: "main", game}).diagnostics);
  }
  const storyIndex = {format: "PrismatiXStoryIndex", schemaRevision: 1, id: "s", entryScene: "intro",
    chapters: [{id: "c", title: "C", scenes: ["intro", "other"]}],
    scenes: [{id: "intro", sources: {en: "intro.pxstory"}}, {id: "other", sources: {en: "other.pxstory"}}]};
  found.push(...sdk!.compileStoryProject({storyIndex, locale: "en", sourceFiles: projectSources}).diagnostics);
  return found;
}

test("the vendored hint catalogue is the snapshot's", {skip}, () => {
  assert.deepEqual(diagnosticHints, sdk!.diagnosticHints);
});

test("across the snapshot's diagnostics nothing shown names a made-up name, and every Studio-worded code stays worded", {skip}, () => {
  const all = corpus();
  assert.ok(all.length > 100, `the corpus reports problems (${all.length})`);
  const codes = new Set(all.map((item) => item.code));
  assert.ok(codes.size > 40, `the corpus covers many codes (${codes.size})`);
  for (const record of all) {
    assert.ok(typeof record.hint === "string" && record.hint !== "", `${record.code} carries a hint`);
    for (const locale of ["zh-TW", "en"] as const) {
      const display = displayDiagnostic(record, locale);
      assert.ok(display.headline !== "", `${record.code}: a headline`);
      for (const text of shownStrings(display)) assert.doesNotMatch(text, internalName, `${record.code} (${locale}): ${text}`);
      // The engine's details are never lost behind its hint.
      if (typeof record.details === "string" && record.details.trim() !== "" && wordDiagnostic(record, locale)?.details !== null)
        assert.ok(display.details?.includes(record.details.trim()), `${record.code}: details one click away`);
    }
    // A code the Studio words keeps its wording with the engine's new hints (they used to make it fall back to English).
    if (wordedCodes.includes(record.code)) assert.ok(wordDiagnostic(record, "zh-TW"), `${record.code} is worded: ${record.message} | ${record.hint}`);
  }
});

test("a made-up name in a problem's text (the Player's own) is shown as words, never as the name", () => {
  const record = {code: "PXSTORY1118", severity: "error", message: "Unknown jump target: pxchoice.0123456789abcdef.body",
    hint: "Add a label line *pxscene.label.b0b25c0123456789 where the story should continue", details: "via pxloop.0123456789abcdef.top and pxfor.0123456789abcdef.end"};
  for (const locale of ["zh-TW", "en"] as const)
    for (const text of shownStrings(displayDiagnostic(record, locale))) assert.doesNotMatch(text, internalName, text);
});

test("the hint is the action line and the details stay one click away, in Problems and in Play's console", () => {
  const record = {code: "PXCLI1999", severity: "error", message: "The pack failed", hint: "Check the output folder", details: "EACCES: C:/out/game.exe"};
  const en = displayDiagnostic(record, "en");
  assert.equal(en.hint, "Check the output folder");
  assert.equal(en.details, "EACCES: C:/out/game.exe");
  const zh = displayDiagnostic(record, "zh-TW");
  assert.ok(zh.details?.includes("EACCES") && zh.details.includes("Check the output folder"), "the engine's text, untranslated, behind Details");
  const entry = parseConsoleLine(JSON.stringify({...record, span: {path: "Story/main.pxstory", start: {line: 3}}}), "stderr");
  assert.equal(entry.detail, "Check the output folder");
  assert.equal(entry.details, "EACCES: C:/out/game.exe");
});

test("every catalogue hint of a code the Studio words reads in both languages", () => {
  const catalogue = diagnosticHints as Record<string, string>;
  const missing = wordedCodes.filter((code) => catalogue[code] !== undefined && !cataloguedCodes.includes(code));
  // Codes whose rules already word the catalogue's hint through their own shape (or have a hint wording when none is given).
  const own = new Set(["PXSTORY1128", "PXSTORY1131", "PXSTORY1101"]);
  assert.deepEqual(missing.filter((code) => !own.has(code)), []);
});

// The changed diagnostics, as the snapshot writes them (bfd31802).
const changed: {source: string; code: string; fix?: string | null; zh: RegExp}[] = [
  {source: "[choice]\n[endchoice]\n", code: "PXSTORY1242", zh: /沒有任何選項/u},
  {source: "[choice]\n- a -> x\n[endchoice] ; done\n*x\n", code: "PXSTORY1241", fix: "[endchoice]\n; done", zh: /\[endchoice\] 後面還有/u},
  {source: "[choice]\n- a -> x\n*x\n", code: "PXSTORY1241", zh: /少了 \[endchoice\]/u},
  {source: "[endchoice]\n", code: "PXSTORY1241", zh: /前面沒有 \[choice\]/u},
  {source: "[var L=[]]\n[list.clear L x]\n", code: "PXSTORY1310", fix: "[list.clear L]", zh: /清空清單.*「x」/u},
  {source: "[var T={}]\n[table.clear T x y]\n", code: "PXSTORY1310", fix: "[table.clear T]", zh: /清空表格.*「x y」/u},
  {source: "[break]\n", code: "PXSTORY1292", zh: /\[break\] 只能寫在 \[while\] 或 \[for\]/u},
  {source: "[continue]\n", code: "PXSTORY1292", zh: /\[continue\]/u},
  {source: "[var L=[]]\n[var x=0]\n[if x > 0]\n[for item in L]\n[endif]\n[endfor]\n", code: "PXSTORY1290", zh: /迴圈裡的 \[endif\]/u},
  {source: "[var x=0]\n[while x < 3]\n[endfor]\n", code: "PXSTORY1290", fix: "[endwhile]", zh: /\[endfor\] 結束不了 \[while\]/u},
  {source: "[endwhile]\n", code: "PXSTORY1290", zh: /前面沒有迴圈/u},
  {source: "[var L=[]]\n[for item in L]\n", code: "PXSTORY1290", zh: /\[for\] 迴圈少了 \[endfor\]/u},
  {source: "[var L=[]]\n[var x=0]\n[for item in L]\n[if x > 1]\n[endfor]\n[endif]\n", code: "PXSTORY1290", zh: /還沒結束/u},
  {source: "[var x=0]\n[if x > 0]\n[while x < 3]\n[else]\n[endwhile]\n[endif]\n", code: "PXSTORY1290", zh: /迴圈外面的 \[if\]/u},
  {source: "*合流\nx\n*合流\ny\n", code: "PXSTORY1101", zh: /第 1 行已經有 \*合流.*\*合流_2/u},
  {source: "*a b\nx\n", code: "PXSTORY1010", fix: "*a_b", zh: /./u},
];

test("the changed diagnostics read in both languages, with their one-click fixes", {skip}, () => {
  for (const item of changed) {
    const document = sdk!.parseStory(item.source, "Story/main.pxstory");
    const found = [...document.diagnostics, ...sdk!.compileStory(document, {documentId: "main", game}).diagnostics].find((record) => record.code === item.code);
    assert.ok(found, `${item.code} from ${JSON.stringify(item.source)}`);
    const zh = displayDiagnostic(found, "zh-TW");
    const en = displayDiagnostic(found, "en");
    assert.match(`${zh.headline} ${zh.hint ?? ""}`, item.zh, `${item.code}: ${found.message} | ${found.hint} → ${zh.headline} / ${zh.hint}`);
    assert.ok(zh.hint, `${item.code} has a hint in Chinese: ${found.hint}`);
    assert.ok(en.hint, `${item.code} has a hint in English`);
    assert.doesNotMatch(`${zh.headline}${zh.hint}`, /[A-Za-z]{4,} [a-z]{3,} [a-z]{3,}/u, `${item.code}: no English sentence in the Chinese view: ${zh.headline} / ${zh.hint}`);
    if (item.fix !== undefined) {
      const line = item.source.split("\n")[found.span!.start.line - 1]!;
      assert.equal(hintLine(found, line), item.fix, `${item.code}: the fix for ${line}`);
    }
  }
});

test("a project build names a duplicate label as written, with the first one's line", {skip}, () => {
  const storyIndex = {format: "PrismatiXStoryIndex", schemaRevision: 1, id: "s", entryScene: "intro",
    chapters: [{id: "c", title: "C", scenes: ["intro", "other"]}],
    scenes: [{id: "intro", sources: {en: "intro.pxstory"}}, {id: "other", sources: {en: "other.pxstory"}}]};
  const result = sdk!.compileStoryProject({storyIndex, locale: "en", sourceFiles: projectSources});
  const duplicate = result.diagnostics.find((item) => item.code === "PXSTORY1101");
  assert.ok(duplicate, JSON.stringify(result.diagnostics));
  const zh = displayDiagnostic(duplicate, "zh-TW");
  assert.equal(zh.headline, "標籤「合流」重複了");
  assert.match(zh.hint ?? "", /第 1 行/u);
});

test("a closer with nothing to close offers to delete the line (the engine says so)", {skip}, () => {
  for (const source of ["[endchoice]\n", "[endmacro]\n", "[endcredits]\n"]) {
    const document = sdk!.parseStory(source, "Story/main.pxstory");
    const found = [...document.diagnostics, ...sdk!.compileStory(document, {documentId: "main", game}).diagnostics];
    assert.ok(found.some((record) => /^Delete this line\b/u.test(String(record.hint ?? ""))), `${source}: ${JSON.stringify(found)}`);
  }
});
