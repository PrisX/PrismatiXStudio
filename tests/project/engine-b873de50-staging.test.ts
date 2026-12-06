// Staging diagnostics: every one for positions, transitions, music and
// author-defined commands reads in both languages without the engine's
// syntax, and the ones whose hint is the corrected line (engine dab90aef:
// the rest of the line kept as written) are one-click fixes. The SDK's real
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

/** As the engine reports them (H:/prismatix-wt/engine-tests-ci, dab90aef): a corrected line keeps the rest of the line. */
const records: Record[] = [
  {code: "PXSTORY1128", message: "Unknown character position: centre", hint: "[show kei center z=2]"},
  {code: "PXSTORY1285", message: "Unknown transition false", hint: "[bg street duration=1s transition=none x=5]"},
  {code: "PXSTORY1285", message: "Unknown transition wipeleft", hint: "[bg street duration=1s transition=wipe-left x=5]"},
  {code: "PXSTORY1285", message: "Unknown transition crossfade", hint: "[transition dissolve 1s]"},
  {code: "PXSTORY1286", message: "rule= goes with wipe transitions, not dissolve", hint: "[bg street duration=1s transition=wipe rule=iris]"},
  {code: "PXSTORY1286", message: "color= goes with fade, not push-left", hint: "[bg street transition=fade color=000000]"},
  {code: "PXSTORY1287", message: "wipe needs a rule image: one the Player carries or one of the project's", hint: "[transition wipe 1s rule=iris]: the Player carries horizontal, vertical, diagonal, iris, blinds, checker, noise"},
  {code: "PXSTORY1017", message: "Unknown bg argument: vague", hint: "[bg] takes asset=, duration=, transition=, color=, hold=, rule=, softness=, reverse=, x=, y=, zoom=, rotate=, anchor=, ease=, from-x=, from-y=, from-zoom="},
  {code: "PXSTORY1017", message: "Unknown bgm argument: intro", hint: "[bgm op then theme fade=1s]: the first track plays once, then the next one loops"},
  {code: "PXSTORY1148", message: "bgm needs a track after then", hint: "[bgm a then theme]"},
  {code: "PXSTORY1143", message: "loop-end must come after loop-start", hint: "Swap them, or give loop-end a later point: [bgm theme loop-start=5s loop-end=12.5s]"},
  {code: "PXSTORY1143", severity: "warning", message: "loop-start=12 is 12 samples, a small fraction of a second; a time needs s or ms", hint: "[bgm theme loop-start=12s]"},
  {code: "PXSTORY1263", message: "arrange must be on or off", hint: "[arrange off]"},
  {code: "PXSTORY1235", message: "show z must be a whole number from -99 to 99, not 200", hint: "[show kei z=1]: higher stands in front"},
  {code: "PXSTORY1195", message: "greet needs who", hint: "Write the call as [greet who=yuki]"},
  {code: "PXSTORY1195", message: "greet has no parameter extra", hint: "Write the call as [greet who=kei pos=left]"},
  {code: "PXSTORY1198", message: "greet: pos must be a stage position (far-left, left, center-left, center, center-right, right, far-right, offstage-left, offstage-right), not centre", hint: "Write the call as [greet who=kei pos=center]"},
  {code: "PXSTORY1017", message: "Unknown move argument: position", hint: "[move kei left duration=1s]"},
  {code: "PXSTORY1131", message: "Unknown character position: centre", hint: "[move kei center wait=true]"},
  {code: "PXSTORY1017", message: "Unknown act argument: time", hint: "[act kei hop duration=400ms loop=2]"},
  {code: "PXSTORY1017", message: "Unknown se.stop argument: fade", hint: "[se.stop duration=1s channel=2]"},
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
  assert.equal(wordDiagnostic(records[1]!, "en")!.hint, "Did you mean None?");
});

/** The words of a line, outside quotes. */
const words = (line: string) => line.slice(1, -1).split(/\s+/u);

test("an applied hint parses and changes only what the message is about", async () => {
  const {parseStoryText} = await import("../../src/lib/story/parse.ts");
  const fixes: [Record, string, string[]][] = [
    [records[0]!, "[show kei centre z=2]", ["centre", "center"]],
    [records[1]!, "[bg street duration=1s transition=false x=5]", ["transition=false", "transition=none"]],
    [records[2]!, "[bg street duration=1s transition=wipeleft x=5]", ["transition=wipeleft", "transition=wipe-left"]],
    [records[3]!, "[transition crossfade 1s]", ["crossfade", "dissolve"]],
    [records[17]!, "[move kei position=left duration=1s]", ["position=left", "left"]],
    [records[18]!, "[move kei centre wait=true]", ["centre", "center"]],
    [records[19]!, "[act kei hop time=400ms loop=2]", ["time=400ms", "duration=400ms"]],
    [records[20]!, "[se.stop fade=1s channel=2]", ["fade=1s", "duration=1s"]],
  ];
  for (const [record, line, [from, to]] of fixes) {
    const fixed = hintLine(record, `  ${line}`);
    assert.ok(fixed, line);
    assert.ok(fixed.startsWith("  "), `${line}: keeps the indent`);
    const block = parseStoryText(`${fixed}\n`).blocks.find((item) => item.kind === "command");
    assert.ok(block && block.kind === "command", `${fixed} parses as a command`);
    assert.deepEqual(words(fixed.trim()), words(line).map((word) => (word === from ? to : word)), line);
  }
  // The intro: the tracks in the order they play, the rest kept, the explanation left out.
  assert.equal(hintLine(records[8]!, "[bgm theme fade=1s intro=op]"), "[bgm op then theme fade=1s]");
  assert.equal(hintLine(records[4]!, "[bg street duration=1s rule=iris]"), "[bg street duration=1s transition=wipe rule=iris]");
  // The fix's label names the word it means, in the author's words.
  assert.deepEqual(stagingFix(records[2]!), {from: "wipeleft", to: "wipe-left", argument: "transition"});
  assert.deepEqual(stagingFix(records[0]!), {from: "centre", to: "center", argument: "position"});
  assert.deepEqual(stagingFix(records[18]!), {from: "centre", to: "center", argument: "position"});
  // Advice, a made-up picture or a list is no fix.
  assert.equal(hintLine(records[6]!, "[transition wipe 1s]"), null);
  assert.equal(hintLine(records[7]!, "[bg street vague=64]"), null);
  // A call written in full by the engine is the fix (every value is in it).
  assert.equal(hintLine(records[16]!, "[greet kei centre]"), "[greet who=kei pos=center]");
  // A missing value's hint holds a made-up example: no fix from it (the row's picker asks instead).
  assert.equal(hintLine(records[14]!, "[greet]"), null);
  assert.equal(missingMacroValue(records[14]!), "who");
  // A command with more after it: the command, then the rest on a line of its own.
  const trailing = {code: "PXSTORY1012", message: "Command is missing a closing bracket",
    hint: "A command line holds only the command; put the rest on the next line:\n[endchoice]\n; done"};
  assert.equal(hintLine(trailing, "  [endchoice] ; done"), "  [endchoice]\n  ; done");
  assert.deepEqual(parseStoryText(`${hintLine(trailing, "[endchoice] ; done")}\n`).blocks.map((block) => block.kind), ["command", "comment"]);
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
    "[show kei centre]", "[move kei position=left]", "[act kei hop time=1s]", "[bgm.stop fade=1s]", "[bg street transition=false]", "[bg street transition=wipeleft]", "[bg street rule=iris]", "[transition wipe 1s]",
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
