// The engine's findings on an extension manifest's two sides (PXSDKSEM1126-
// 1132, 1141; engine docs/studio-extensions.md) are worded in the Studio's
// languages, so the Extensions editor's engine check shows what is wrong and
// what to do. With PRISMATIX_ENGINE_ROOT the SDK makes the findings itself.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";

const base = {format: "PrismatiXExtension", id: "glow", version: "1.0.0", requiredEngineVersion: ">=0.1.0 <0.2.0"};
const studio = {entry: "studio.js", requiredStudioVersion: ">=0.1.0"};
const broken: [string, unknown][] = [
  ["PXSDKSEM1126", {...base, schemaRevision: 1, language: "javascript", entry: "main.js", capabilities: [], commands: [], actions: [], studio}],
  ["PXSDKSEM1127", {...base, schemaRevision: 2}],
  ["PXSDKSEM1128", {...base, schemaRevision: 2, commands: [{id: "glow.a", parameters: []}], studio}],
  ["PXSDKSEM1129", {...base, schemaRevision: 2, studio: {...studio, requiredStudioVersion: "soon"}}],
  ["PXSDKSEM1130", {...base, schemaRevision: 2, studio: {...studio, contributes: {assetTypes: [{id: "m", displayName: "M", patterns: ["*.m"]}, {id: "m", displayName: "N", patterns: ["*.n"]}]}}}],
  ["PXSDKSEM1131", {...base, schemaRevision: 2, studio: {...studio, contributes: {inspectors: [{assetType: "live2d"}]}}}],
  ["PXSDKSEM1132", {...base, schemaRevision: 2, studio: {...studio, contributes: {inspectors: [{assetType: "text"}, {assetType: "text"}]}}}],
  ["PXSDKSEM1141", {...base, schemaRevision: 2, studio: {...studio, contributes: {importers: [{id: "i", displayName: "I", pick: "directory", accept: ["*.x"]}]}}}],
  ["PXSDKSEM1149", {...base, schemaRevision: 2, language: "javascript", entry: "main.js", capabilities: [], commands: [], actions: [],
    data: [{path: "Content/Glow/glow.json", default: {}, schema: {type: "object", properties: {name: {type: "string", labels: {fr: "Nom"}}, note: {type: "string", descriptions: "Note"}}}}]}],
];

test("each finding the SDK makes on a broken manifest is worded, with what to do", {skip: !engineRoot || !existsSync(sdkEntry) ? "no built engine (PRISMATIX_ENGINE_ROOT)" : false}, async () => {
  const sdk = await import(pathToFileURL(sdkEntry).href) as {validateDocument(contract: string, value: unknown, path?: string): {diagnostics: {code: string; message: string; details?: string}[]}};
  for (const [code, manifest] of broken) {
    const found = sdk.validateDocument("extension", manifest, "glow.pxextension").diagnostics.filter((item) => item.code === code);
    assert.ok(found.length > 0, `${code} is not what the SDK reports for its sample: ${JSON.stringify(sdk.validateDocument("extension", manifest).diagnostics)}`);
    for (const record of found)
      for (const locale of ["zh-TW", "en", "ja", "zh-CN"] as const) {
        const worded = wordDiagnostic(record, locale);
        assert.ok(worded && worded.hint, `${code} (${locale}): ${record.message}`);
      }
  }
});

test("the wording takes the engine's sentences as written (without an engine)", () => {
  const worded = wordDiagnostic({code: "PXSDKSEM1128", message: "A Studio-only extension (no \"entry\") cannot have \"commands\"; add an \"entry\" to give it a game side"}, "en");
  assert.equal(worded?.message, "A Studio-only extension cannot have \"commands\"");
  assert.ok(wordDiagnostic({code: "PXSDKSEM1132", message: "An extension has at most one Studio inspector per asset type"}, "zh-TW")?.hint);
  // A data file the game lacks (the Player's warning, engine 8e5a8b95): by its file name, with what to do.
  const missing = wordDiagnostic({code: "PXJS7002", message: "extension data file is missing: Content/Phone/phone.json",
    details: "prisx.phone reads Content/Phone/phone.json, which this game does not have; it carries on with the file's declared default. Write the file (prismatix extension data --init) and ship its folder (resourceIncludes)"}, "en");
  assert.ok(missing?.message.includes("phone.json") && !missing.message.includes("Content/"), String(missing?.message));
  assert.ok(missing?.hint);
  for (const locale of ["zh-TW", "en", "ja", "zh-CN"] as const)
    assert.ok(wordDiagnostic({code: "PXSDKSEM1149", message: "Extension data field text: labels takes zh-TW, zh-CN, ja, en, not fr"}, locale)?.hint, locale);
});
