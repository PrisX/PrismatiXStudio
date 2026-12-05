// The diagnostics engine e3233a78 added or changed read in both languages, and
// the hints that spell out the corrected line are one-click fixes:
// PXSTORY1294 (input-method look-alikes), 1240 (words after an option's
// label, an arrow look-alike), 1241 (a full-width [endchoice]), 1310 (words
// left over after a list or table command's calculation), 1413–1417 (an
// ambiguous identity sync, naming the lines), PXCLI1150/1151 (a development
// artifact), PXCLI1233/1234 (a font or native extension without a licence,
// with "加入授權檔…") and PXPKG1332/1333 (the runtime's notice map).
// The Story cases come from the SDK itself when PRISMATIX_ENGINE_ROOT is set.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {wordDiagnostic, type DiagnosticRecord} from "../../src/lib/project/diagnostic-wording.ts";
import {hintLine} from "../../src/lib/project/diagnostic-fixes.ts";
import {licencePlacement, licenceTarget, withLicenceAsset} from "../../src/lib/ship/licence-files.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
const sdk = sdkEntry && existsSync(sdkEntry) ? await import(pathToFileURL(sdkEntry).href) as {
  parseStory(source: string, path: string): unknown & {diagnostics: SdkDiagnostic[]};
  compileStory(document: unknown, options: {documentId: string}): {diagnostics: SdkDiagnostic[]};
  synchronizeStoryIdentityMap(source: string, map: unknown, options: object): {diagnostics: SdkDiagnostic[]};
  externalizeStoryIds(source: string, options: {path: string}): {source: string; map: unknown};
} : undefined;
const skip = sdk ? false : "the engine's Authoring SDK is not built here";
interface SdkDiagnostic {code: string; message: string; hint?: string; severity: string; span?: {start: {line: number}}}

function bothLanguages(record: DiagnosticRecord): {zh: string; en: string; zhHint?: string; enHint?: string} {
  const zh = wordDiagnostic(record, "zh-TW");
  const en = wordDiagnostic(record, "en");
  assert.ok(zh && en, `${record.code} is worded: ${record.message} / ${String(record.hint)}`);
  assert.doesNotMatch(zh.message, /PX[A-Z]+\d{4}|prismatix /u, "no code or command line in the wording");
  assert.doesNotMatch(zh.hint ?? "", /prismatix |--/u);
  assert.doesNotMatch(en.hint ?? "", /prismatix |--/u);
  return {zh: zh.message, en: en.message, ...(zh.hint ? {zhHint: zh.hint} : {}), ...(en.hint ? {enHint: en.hint} : {})};
}

function storyDiagnostics(source: string, code: string): SdkDiagnostic[] {
  const document = sdk!.parseStory(source, "Story/main.pxstory");
  const all = [...document.diagnostics, ...sdk!.compileStory(document, {documentId: "main"}).diagnostics];
  const found = all.filter((item) => item.code === code);
  assert.ok(found.length > 0, `${code} from ${JSON.stringify(source)}: ${JSON.stringify(all)}`);
  return found;
}

/** The line a diagnostic is on, as written. */
const lineOf = (source: string, diagnostic: SdkDiagnostic) => source.split("\n")[diagnostic.span!.start.line - 1]!;

test("input-method slips, option words and full-width brackets: worded, and fixed in one click", {skip}, () => {
  const cases: [string, string, string | null][] = [
    // [Story, code, the line the fix writes (null: no fix, the hint is advice)]
    ["[choice]\n- 晴\n  好\n  － 雨\n[endchoice]\n", "PXSTORY1294", "  - 雨"],
    ["［set x = 1］\n", "PXSTORY1294", "[set x = 1]"],
    ["[choice]\n- 晴\n［endchoice］\n", "PXSTORY1241", "[endchoice]"],
    ["*shop\n[choice]\n- 行く → shop if 星\n[endchoice]\n", "PXSTORY1240", "- 行く -> shop if 星"],
    ["*x\n[choice]\n- yes -> x y\n[endchoice]\n", "PXSTORY1240", "- yes -> x"],
    ["*x\n[choice]\n- yes -> x else disabled\n[endchoice]\n", "PXSTORY1240", null],
    ["[var L=[]]\n[list.add L \"a\" \"b\"]\n", "PXSTORY1310", "[list.add L \"a\"]\n[list.add L \"b\"]"],
    ["[var L=[]]\n[list.add L, \"a\", \"b\"]\n", "PXSTORY1310", "[list.add L \"a\"]\n[list.add L \"b\"]"],
    ["[var T={}]\n[table.remove T \"k\" 3]\n", "PXSTORY1310", "[table.remove T \"k\"]"],
    ["[var T={}]\n[table.set T \"k\" 1 2]\n", "PXSTORY1310", null],
  ];
  for (const [source, code, fix] of cases) {
    const [diagnostic] = storyDiagnostics(source, code);
    const worded = bothLanguages(diagnostic!);
    assert.ok(worded.zhHint && worded.enHint, `${code} has a hint in both languages: ${diagnostic!.hint}`);
    assert.equal(hintLine(diagnostic!, lineOf(source, diagnostic!)), fix, `${code}: ${diagnostic!.message}`);
  }
});

test("a whole calculation after the list (and key) is no longer a problem", {skip}, () => {
  const source = "[var L=[]]\n[var T={}]\n[var a=1]\n[list.add L a + 3]\n[list.add L max(1, 2)]\n[table.set T \"k\" a + 2]\n[table.add T \"k\" a * 2]\n";
  const document = sdk!.parseStory(source, "Story/main.pxstory");
  const errors = [...document.diagnostics, ...sdk!.compileStory(document, {documentId: "main"}).diagnostics].filter((item) => item.severity === "error");
  assert.deepEqual(errors, []);
});

test("an ambiguous identity sync names its lines in the message, in both languages", {skip}, () => {
  const base = "; @prismatix-ids\n開場。\n[add 好感度 1]\n中間。\n[add 好感度 1]\n結尾。\n";
  const made = sdk!.externalizeStoryIds(base.replace("; @prismatix-ids\n", ""), {path: "Story/main.pxstory"});
  // Inserting a line that reads like two others (PXSTORY1416), without renew: refused, naming the lines.
  const inserted = made.source.replace("結尾。", "[add 好感度 1]\n結尾。");
  const result = sdk!.synchronizeStoryIdentityMap(inserted, made.map, {path: "Story/main.pxstory"});
  const [diagnostic] = result.diagnostics.filter((item) => item.code.startsWith("PXSTORY141"));
  assert.ok(diagnostic, JSON.stringify(result.diagnostics));
  const worded = bothLanguages(diagnostic!);
  assert.match(worded.zh, /\d/u, "the lines are named");
  assert.ok(worded.zhHint && worded.enHint);
});

test("identity sync hints that name lines read in both languages (engine texts)", () => {
  const records: DiagnosticRecord[] = [
    {code: "PXSTORY1413", message: "Story operation appears to have moved; review its saved identity manually",
      hint: "Lines 5 and 9 read the same, so it cannot be told which one moved or changed. Undo the move, run prismatix ids --sync --write, then move the line again with no other edit (or change one of the lines so they differ)"},
    {code: "PXSTORY1413", message: "Removed Story operation appears elsewhere; review its saved identity manually",
      hint: "Operation 4 of the sidecar is gone from its place and reads the same as line 7. Lines 7 read the same, so it cannot be told which one moved or changed. Undo the move, run prismatix ids --sync --write, then move the line again with no other edit (or change one of the lines so they differ)"},
    {code: "PXSTORY1414", message: "Story edits are ambiguous: changed and inserted/removed operations overlap. If possible, sync the prose rewrite first, then add/remove lines and sync again; otherwise review old save identities manually",
      hint: "Lines 3 to 6 were both rewritten and added or removed. Sync the rewrite first (prismatix ids --sync --write), then add or remove lines and sync again"},
    {code: "PXSTORY1415", message: "Story operation changed kind or command; review its saved identity manually",
      hint: "Line 8 was narration and is now [jump]: a save made there cannot resume on it. If that is intended, run prismatix validate (it gives the line a new ID), then prismatix ids --sync --write"},
    {code: "PXSTORY1416", message: "Inserted Story operation duplicates an existing operation; review identities manually",
      hint: "Line 6 reads the same as line 3 and line 5, so it cannot be told which one is new. Add it in a separate step: undo, sync, add it, sync again"},
    {code: "PXSTORY1417", message: "previousSource is not the Story this sidecar was written for",
      hint: "Pass the Story as it was when the sidecar was last written; run prismatix ids --sync --write after each save"},
  ];
  const zh = records.map((record) => bothLanguages(record).zh);
  assert.match(zh[0]!, /5、9/u);
  assert.match(zh[2]!, /3.*6/u);
  assert.match(zh[4]!, /6.*3、5/u);
});

test("release and pack: development artifacts, licences and notice maps read in both languages", () => {
  const records: DiagnosticRecord[] = [
    {code: "PXCLI1150", message: "This artifact is a development build or was built with --provisional-ids: Story lines may have temporary save IDs",
      hint: "Run prismatix ids --sync --write, then prismatix build --artifact-only (without --provisional-ids)"},
    {code: "PXCLI1151", message: "This artifact is a development build or was built with --placeholder-images: missing pictures may be stand-ins",
      hint: "Add any missing pictures, then prismatix build --artifact-only (without --placeholder-images)"},
    {code: "PXCLI1233", message: "Warning: Content/Fonts/Noto.ttf ships without its licence: its name table says it is under the SIL Open Font License 1.1. Its copyright line: \"(c) X\". Put the OFL text with that copyright line next to it (for example Content/Fonts/Noto-OFL.txt) and list it in prismatix.json's assets as a \"license\"; release then ships it in Notices/licenses/project/"},
    {code: "PXCLI1233", message: "Warning: Fonts/a.otf ships without a licence, and its name table names none. Ask its author for the licence, put it next to the font and list it in prismatix.json's assets as a \"license\""},
    {code: "PXCLI1234", message: "Warning: the native extension acme/fx ships libraries without a licence: put its LICENSE next to Extensions/fx/extension.json; release then ships it with its libraries and in Notices/licenses/project/"},
    {code: "PXPKG1332", message: "The runtime has no notice-map.json (share/PrismatiX), so the game's libraries cannot be matched with their licences",
      hint: "The runtime was built without its notice map: rebuild it (the PrismatiXRuntimeNotices target writes share/PrismatiX/notice-map.json on every platform) or reinstall it (prismatix doctor says how)."},
    {code: "PXPKG1333", message: "libavcodec.so ships with the game but Notices/notice-map.json does not list it"},
  ];
  for (const record of records) bothLanguages(record);
});

test("加入授權檔… puts a font's licence next to it, named after it, and an extension's next to its manifest", () => {
  const font = licenceTarget({code: "PXCLI1233", message: "Warning: Content/Fonts/Noto.ttf ships without its licence: its name table says it is under the SIL Open Font License 1.1. Put …"});
  assert.deepEqual(font, {kind: "font", font: "Content/Fonts/Noto.ttf"});
  assert.equal(licencePlacement(font!, "C:/Downloads/OFL.txt"), "Content/Fonts/Noto-OFL.txt");
  assert.equal(licencePlacement(font!, "/tmp/Noto-LICENSE.txt"), "Content/Fonts/Noto-LICENSE.txt", "already named after the font");
  const extension = licenceTarget({code: "PXCLI1234", message: "Warning: the native extension acme/fx ships libraries without a licence: put its LICENSE next to Extensions/fx/extension.json; release then …"});
  assert.deepEqual(extension, {kind: "extension", id: "acme/fx", manifestPath: "Extensions/fx/extension.json"});
  assert.equal(licencePlacement(extension!, "D:/x/LICENSE"), "Extensions/fx/LICENSE");
  assert.equal(licencePlacement(extension!, "D:/x/MIT.txt"), "Extensions/fx/LICENSE-MIT.txt", "a name the engine reads as a licence");
  assert.equal(licenceTarget({code: "PXCLI1233", message: "Warning: ../outside.ttf ships without a licence, and its name table names none."}), null);
  const manifest = withLicenceAsset({assets: [{kind: "font", source: "Content/Fonts/Noto.ttf"}]}, "Content/Fonts/Noto-OFL.txt", "Noto licence", "id-1");
  assert.deepEqual(manifest.assets.at(-1), {id: "id-1", name: "Noto licence", kind: "license", source: "Content/Fonts/Noto-OFL.txt"});
  assert.equal(withLicenceAsset(manifest, "Content/Fonts/Noto-OFL.txt", "again", "id-2"), manifest, "listed once");
});
