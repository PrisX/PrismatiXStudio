// Engine b873de50 (staging): every new or changed diagnostic for positions,
// transitions, music and author-defined commands reads in both languages
// without the engine's syntax, and the ones a line can be repaired from get a
// one-click fix that keeps the line's other arguments. The SDK's real
// messages are checked when the engine's built SDK is here
// (PRISMATIX_ENGINE_ROOT); the shapes below are the snapshot's own.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {wordDiagnostic, wordedCodes} from "../../src/lib/project/diagnostic-wording.ts";
import {hintLine, missingMacroValue, stagingFix} from "../../src/lib/project/diagnostic-fixes.ts";

interface Record {code: string; message: string; hint?: string; severity?: string}

/** As the snapshot reports them (H:/prismatix-wt/engine-tests-ci, b873de50). */
const records: Record[] = [
  {code: "PXSTORY1128", message: "Unknown character position: centre", hint: "[show kei center]"},
  {code: "PXSTORY1285", message: "Unknown transition false", hint: "[bg street transition=none]"},
  {code: "PXSTORY1285", message: "Unknown transition wipeleft", hint: "[bg street transition=wipe-left]"},
  {code: "PXSTORY1285", message: "Unknown transition crossfade", hint: "[transition dissolve]"},
  {code: "PXSTORY1286", message: "rule= goes with wipe transitions, not dissolve", hint: "[bg street transition=wipe rule=iris]"},
  {code: "PXSTORY1286", message: "color= goes with fade, not push-left", hint: "[bg street transition=fade color=000000]"},
  {code: "PXSTORY1287", message: "wipe needs a rule image: one the Player carries or one of the project's", hint: "[transition wipe rule=iris]: the Player carries horizontal, vertical, diagonal, iris, blinds, checker, noise"},
  {code: "PXSTORY1017", message: "Unknown bg argument: vague", hint: "docs/story-reference.md lists what [bg] takes"},
  {code: "PXSTORY1017", message: "Unknown bgm argument: intro", hint: "[bgm] takes asset=, fade=, loop=, volume=, loop-start=, loop-end="},
  {code: "PXSTORY1148", message: "bgm needs a track after then", hint: "[bgm a then theme]"},
  {code: "PXSTORY1143", message: "loop-end must come after loop-start", hint: "Swap them, or give loop-end a later point: [bgm theme loop-start=5s loop-end=12.5s]"},
  {code: "PXSTORY1143", severity: "warning", message: "loop-start=12 is 12 samples, a small fraction of a second; a time needs s or ms", hint: "[bgm theme loop-start=12s]"},
  {code: "PXSTORY1263", message: "arrange must be on or off", hint: "[arrange off]"},
  {code: "PXSTORY1235", message: "show z must be a whole number from -99 to 99, not 200", hint: "[show kei z=1]: higher stands in front"},
  {code: "PXSTORY1195", message: "greet needs who", hint: "Write the call as [greet who=yuki]"},
  {code: "PXSTORY1195", message: "greet has no parameter extra", hint: "Write the call as [greet who=kei pos=left]"},
  {code: "PXSTORY1198", message: "greet: pos must be a stage position (far-left, left, center-left, center, center-right, right, far-right, offstage-left, offstage-right), not centre", hint: "Write the call as [greet who=kei pos=center]"},
];

test("every staging diagnostic is worded in both languages, with no syntax and no code", () => {
  for (const code of ["PXSTORY1128", "PXSTORY1285", "PXSTORY1286", "PXSTORY1287", "PXSTORY1148", "PXSTORY1143", "PXSTORY1263", "PXSTORY1235", "PXSTORY1195", "PXSTORY1198", "PXSTORY1192"])
    assert.ok(wordedCodes.includes(code), code);
  for (const record of records) {
    for (const locale of ["zh-TW", "en"] as const) {
      const worded = wordDiagnostic(record, locale);
      assert.ok(worded, `${record.code} ${record.message} (${locale})`);
      assert.doesNotMatch(worded.message, /PXSTORY|\[|=/u, `${record.message}: ${worded.message}`);
      assert.ok(worded.hint, `${record.code} ${record.message} hint (${locale})`);
      assert.doesNotMatch(worded.hint!, /\[|=|PXSTORY/u, `${record.message}: ${worded.hint}`);
    }
  }
  assert.equal(wordDiagnostic(records[0]!, "zh-TW")!.hint, "你是不是要「中」？");
  assert.equal(wordDiagnostic(records[2]!, "zh-TW")!.hint, "你是不是要「擦除・向左」？");
});

test("a fix keeps every other argument of the line", () => {
  // The engine's hint drops the rest of the line: the Studio changes only the word at fault.
  assert.equal(hintLine(records[2]!, "[bg street duration=1s transition=wipeleft x=5]"), null);
  assert.deepEqual(stagingFix(records[2]!), {from: "wipeleft", to: "wipe-left", argument: "transition"});
  assert.deepEqual(stagingFix(records[0]!), {from: "centre", to: "center", argument: "position"});
  // A call written in full by the engine is the fix (every value is in it).
  assert.equal(hintLine(records[16]!, "[greet kei centre]"), "[greet who=kei pos=center]");
  // A missing value's hint holds a made-up example: no fix from it (the row's picker asks instead).
  assert.equal(hintLine(records[14]!, "[greet]"), null);
  assert.equal(missingMacroValue(records[14]!), "who");
});

const roots = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine")].filter(Boolean) as string[];
const sdkRoot = roots.map((root) => path.join(root, "packages", "authoring-sdk")).find((root) => existsSync(path.join(root, "dist", "src", "index.js")));
const skip = sdkRoot ? false : "the engine's Authoring SDK is not built here";

test("the SDK's own staging messages read in both languages", {skip}, async () => {
  const sdk = await import(pathToFileURL(path.join(sdkRoot!, "dist", "src", "index.js")).href) as {
    parseStory(source: string, path?: string): unknown;
    compileStory(document: unknown, context: unknown): {diagnostics: Record[]};
  };
  const character = {schema: "PrismatiXCharacter", id: "00000000-0000-4000-8000-000000000001", name: "Kei", aliases: ["kei"], expressions: []};
  const sources = [
    "[show kei centre]", "[bg street transition=false]", "[bg street transition=wipeleft]", "[bg street rule=iris]", "[transition wipe 1s]",
    "[bg street vague=64]", "[bgm theme intro=op]", "[bgm a then]", "[bgm theme loop-start=12.5s loop-end=5s]", "[arrange maybe]",
    "[show kei z=200]", "[macro greet who:character pos:position=center]\n[show %who %pos]\n[endmacro]\n[greet kei centre]\n[greet]\n[greet kei left extra=1]",
  ];
  for (const source of sources) {
    const result = sdk.compileStory(sdk.parseStory(`${source}\n`, "Story/t.pxstory"), {documentId: "t", characters: [character]});
    assert.ok(result.diagnostics.length > 0, source);
    for (const record of result.diagnostics) {
      if (record.code === "PXSTORY1160") continue;
      const worded = wordDiagnostic(record, "zh-TW");
      assert.ok(worded, `${record.code} ${record.message}`);
      assert.doesNotMatch(worded.message, /PXSTORY|\[/u, `${record.message}`);
    }
  }
});
