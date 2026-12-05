// Every Story diagnostic the engine snapshot can report is worded in the
// Studio: the codes of the new language (option bodies, names in any
// language, subroutines, loops, text tags) have a wording of their own in
// zh-TW and English, checked against the SDK's real messages; every other
// PXSTORY code in the SDK at least gets its kind's sentence. A code the SDK
// adds without either fails here. Hints that spell out the fixed line become
// a one-click fix (hintLine). Needs the engine's built SDK
// (PRISMATIX_ENGINE_ROOT), else the SDK parts are skipped.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync, readdirSync, readFileSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {wordDiagnostic, wordedCodes} from "../../src/lib/project/diagnostic-wording.ts";
import {diagnosticFamily} from "../../src/lib/project/diagnostic-family.ts";
import {hintLine} from "../../src/lib/project/diagnostic-fixes.ts";

const roots = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine")].filter(Boolean) as string[];
const sdkRoot = roots.map((root) => path.join(root, "packages", "authoring-sdk")).find((root) => existsSync(path.join(root, "dist", "src", "index.js")));
interface SdkDiagnostic {code: string; message: string; hint?: string; severity: string}
const sdk = sdkRoot ? await import(pathToFileURL(path.join(sdkRoot, "dist", "src", "index.js")).href) as {
  parseStory(source: string, path?: string): {diagnostics: SdkDiagnostic[]};
} : undefined;
const skip = sdk ? false : "the engine's Authoring SDK is not built here";

/** The codes the new language brought or changed (the round's list); each needs its own wording. */
const newCodes = ["PXSTORY1160", "PXSTORY1179", "PXSTORY1189", "PXSTORY1197", "PXSTORY1240", "PXSTORY1256", "PXSTORY1257", "PXSTORY1312",
  "PXSTORY1324", "PXSTORY1325", "PXSTORY1326", "PXSTORY1336", "PXSTORY1337", "PXSTORY1405",
  // Engine bfd31802: an empty choice is 1242; the loop messages name [for] (1290, 1292).
  "PXSTORY1242", "PXSTORY1290", "PXSTORY1292"];
/** Codes the language removed: no wording may stay for them. */
const removedCodes = ["PXSTORY1255", "PXSTORY1330", "PXSTORY1331", "PXSTORY1332", "PXSTORY1333", "PXSTORY1334", "PXSTORY1335"];

test("the new language's codes have a wording of their own; removed codes have none", () => {
  for (const code of newCodes) assert.ok(wordedCodes.includes(code), `${code} has no wording`);
  for (const code of removedCodes) assert.ok(!wordedCodes.includes(code), `${code} was removed from the engine`);
});

test("every PXSTORY code in the engine snapshot's SDK is worded, at least by its kind", {skip}, () => {
  const dist = path.join(sdkRoot!, "dist", "src");
  const codes = new Set<string>();
  for (const file of readdirSync(dist).filter((name) => name.endsWith(".js")))
    for (const match of readFileSync(path.join(dist, file), "utf8").matchAll(/PXSTORY\d{4}/gu)) codes.add(match[0]);
  assert.ok(codes.size > 100, "the SDK's codes were found");
  const unworded = [...codes].filter((code) => !wordedCodes.includes(code) && diagnosticFamily(code) === null);
  assert.deepEqual(unworded, []);
  // The codes the engine dropped must not linger in the Studio either.
  for (const code of removedCodes) if (!codes.has(code)) assert.ok(!wordedCodes.includes(code));
});

const word = (record: SdkDiagnostic) => ({zh: wordDiagnostic(record, "zh-TW"), en: wordDiagnostic(record, "en")});

function diagnosticsOf(source: string, code: string): SdkDiagnostic[] {
  const found = sdk!.parseStory(source, "story/main.pxstory").diagnostics.filter((item) => item.code === code);
  assert.ok(found.length > 0, `${code} from ${JSON.stringify(source)}`);
  return found;
}

test("the SDK's own messages for option bodies, names and text tags read in both languages", {skip}, () => {
  const cases: [string, string][] = [
    ["[choice]\n- A\n  *inside\n  x\n- B\n[endchoice]\n", "PXSTORY1336"],
    ["[choice]\n- A\n  [if x]\n  y\n- B\n[endchoice]\n", "PXSTORY1337"],
    ["[choice]\n- C ->\n[endchoice]\n", "PXSTORY1240"],
    ["*公園　夜\nx\n", "PXSTORY1010"],
  ];
  // Text tags are checked when the game is compiled: the SDK's messages (story-text-markup.ts) as written.
  for (const record of [
    {code: "PXSTORY1179", severity: "error", message: "A line holding only [w] shows nothing; [wait] waits for a click without text"},
    {code: "PXSTORY1189", severity: "error", message: "[u] is not closed: close the underline with [/u]"},
    {code: "PXSTORY1197", severity: "error", message: "[w] does not work in a choice option's text: an option is shown whole and clicked"},
  ]) assert.ok(word(record).zh && word(record).en, record.code);
  for (const [source, code] of cases) {
    for (const record of diagnosticsOf(source, code)) {
      const worded = word(record);
      assert.ok(worded.zh && worded.en, `${code}: ${record.message}`);
      assert.doesNotMatch(worded.zh.message, /PXSTORY/u);
      if (record.hint) assert.ok(worded.zh.hint, `${code} hint: ${record.hint}`);
    }
  }
});

test("a hint that spells out the corrected line is a one-click fix", {skip}, () => {
  const [arrow] = diagnosticsOf("[choice]\n- C ->\n[endchoice]\n", "PXSTORY1240");
  assert.equal(hintLine(arrow!, "  - C ->"), "  - C");
  assert.equal(hintLine({code: "PXSTORY1326", message: "x", hint: "[var gold=0]"}, "[local gold=0]"), "[var gold=0]");
  assert.equal(hintLine({code: "PXSTORY1257", message: "x", hint: "[call shop item=\"sword\"]"}, "[call shop item=sword]"), "[call shop item=\"sword\"]");
  assert.equal(hintLine({code: "PXSTORY1336", message: "x", hint: "Move *a out of the choice"}, "*a"), null, "advice, not a line");
  assert.equal(hintLine({code: "PXSTORY1118", message: "x", hint: "[jump end]"}, "Hello."), null, "another kind of line");
});
