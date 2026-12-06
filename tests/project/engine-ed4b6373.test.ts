// Engine ed4b6373 removed the last doubled forms: an `[id]` line is an error
// (PXSTORY1419) whose fix is the engine's identity write, `player.titleBgm`
// is a list of rules (PXBUILD1112), and `inputBindings` is rejected
// (PXSDKSEM1121). Each reads in the author's language without syntax, and
// the [id] problem offers the one-click identity write. The compiler parts
// run the snapshot's SDK (PRISMATIX_ENGINE_ROOT).
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {wordDiagnostic, type DiagnosticRecord} from "../../src/lib/project/diagnostic-wording.ts";
import {inputBindingsAsActions, type GameCatalog} from "../../src/lib/project-settings/game.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
interface SdkDiagnostic extends DiagnosticRecord {code: string; message: string; severity: string}
const sdk = sdkEntry && existsSync(sdkEntry) ? await import(pathToFileURL(sdkEntry).href) as {
  parseStory(source: string, path: string): unknown;
  compileStory(document: unknown, options: object): {diagnostics: SdkDiagnostic[]};
  validateDocument(contract: string, value: unknown): {diagnostics: SdkDiagnostic[]};
} : undefined;
const skip = sdk ? false : "the engine's Authoring SDK is not built here";

const syntax = /\[id|\.pxids|prismatix |titleBgm|PX[A-Z]+\d/u;

test("an [id] line reads as a save position in the wrong place, with the identity write as its fix", {skip}, () => {
  const document = sdk!.parseStory("*start\n[id hello]\nHello.\n", "Story/main.pxstory");
  const record = sdk!.compileStory(document, {documentId: "main"}).diagnostics.find((item) => item.code === "PXSTORY1419");
  assert.ok(record, "the engine reports the [id] line");
  for (const locale of ["zh-TW", "en"] as const) {
    const worded = wordDiagnostic(record, locale);
    assert.ok(worded, `worded in ${locale}`);
    assert.doesNotMatch(`${worded.message} ${worded.hint ?? ""}`, syntax);
  }
});

test("player.titleBgm written as one path is worded without the setting's name", () => {
  const record = {code: "PXBUILD1112", message: "player.titleBgm is a list of rules, not a path", hint: "\"player.titleBgm\": [{\"path\": \"a.ogg\"}]"};
  for (const locale of ["zh-TW", "en"] as const) {
    const worded = wordDiagnostic(record, locale);
    assert.ok(worded);
    assert.doesNotMatch(`${worded.message} ${worded.hint ?? ""}`, syntax);
  }
});

test("a catalogue with inputBindings is rejected by the engine; the one-step conversion makes it valid", {skip}, () => {
  const catalog = {format: "PrismatiXGame", schemaRevision: 1, variables: [], gallery: [], unlockables: [],
    inputBindings: [{key: "Escape", command: "screen.open", argument: "settings"}]} as unknown as GameCatalog;
  const record = sdk!.validateDocument("game", catalog).diagnostics.find((item) => item.code === "PXSDKSEM1121");
  assert.ok(record);
  for (const locale of ["zh-TW", "en"] as const) {
    const worded = wordDiagnostic(record, locale);
    assert.ok(worded);
    assert.doesNotMatch(`${worded.message} ${worded.hint ?? ""}`, /inputBindings|inputActions|\{/u);
  }
  const converted = inputBindingsAsActions(catalog)!;
  assert.deepEqual(converted.inputActions, [{id: "screen.open.settings", context: "game", keys: ["Escape"], route: "settings"}]);
  assert.deepEqual(sdk!.validateDocument("game", converted).diagnostics.filter((item) => item.severity === "error"), []);
});
