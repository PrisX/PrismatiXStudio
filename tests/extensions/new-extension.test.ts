// "New extension" (src/lib/extensions/new-extension.ts): what the author says
// it adds becomes `prismatix extension create` arguments, the files it will
// write, and the asset type the Studio side lists. With PRISMATIX_ENGINE_ROOT
// the real CLI makes each kind in a scratch project, and the engine's SDK
// checks the result (validateDocument("extension")).
// Run: pnpm test

import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {test} from "node:test";
import {
  assetTypeId, choiceProblem, createArgs, manifestFor, namesOf, plannedFiles, sideOf, withAssetType, type NewExtensionChoice,
  extensionTemplates, openAfterCreate,
} from "../../src/lib/extensions/new-extension.ts";
import {validateManifest, type ExtensionManifest} from "../../src/lib/extensions/manifest.ts";
import {scratchFolder} from "../support/scratch.ts";

const base: NewExtensionChoice = {id: "glow", folder: "Content/Extensions/glow", language: "typescript", commands: null, actions: null, asset: null};

test("the choice: at least one thing, names the engine accepts, a file-name pattern, and asset types only with a CLI", () => {
  assert.equal(choiceProblem(base, true), "none");
  assert.equal(choiceProblem({...base, commands: ["burst"]}, true), null);
  assert.equal(choiceProblem({...base, commands: []}, true), "names");
  assert.equal(choiceProblem({...base, actions: ["1st"]}, true), "names");
  assert.equal(choiceProblem({...base, asset: {name: "Model", pattern: "models/*.json"}}, true), "pattern");
  assert.equal(choiceProblem({...base, asset: {name: "Model", pattern: "*"}}, true), "pattern");
  assert.equal(choiceProblem({...base, asset: {name: "Model", pattern: "*.model3.json"}}, false), "assetsNeedCli");
  assert.deepEqual(namesOf("burst, fade  burst，glow"), ["burst", "fade", "glow"]);
});

test("the sides and the arguments follow what it adds", () => {
  assert.equal(sideOf({commands: ["a"], actions: null, asset: null}), "game");
  assert.equal(sideOf({commands: null, actions: null, asset: {name: "M", pattern: "*.m"}}), "studio");
  assert.equal(sideOf({commands: null, actions: ["b"], asset: {name: "M", pattern: "*.m"}}), "both");
  assert.deepEqual(createArgs({...base, commands: ["burst", "fade"], actions: ["toggle"]}, "/p"),
    ["extension", "create", "glow", "--lang", "ts", "--dir", "Content/Extensions/glow", "--command", "burst,fade", "--action", "toggle", "--side", "game", "--project", "/p", "--json"]);
  assert.deepEqual(plannedFiles({...base, language: "javascript", asset: {name: "M", pattern: "*.m"}}),
    ["Content/Extensions/glow/glow.pxextension", "Content/Extensions/glow/studio.js"]);
});

test("the asset type is listed once in the Studio side, with an id made from its name", () => {
  assert.equal(assetTypeId("Live2D Model"), "live2d-model");
  assert.equal(assetTypeId("模型"), "type");
  const manifest = {format: "PrismatiXExtension", schemaRevision: 2, id: "glow", version: "1.0.0", requiredEngineVersion: ">=0.1.0 <0.2.0",
    studio: {entry: "studio.js", requiredStudioVersion: ">=0.1.0"}} as ExtensionManifest;
  const once = withAssetType(manifest, {name: "Live2D Model", pattern: " *.model3.json "});
  assert.deepEqual(once.studio?.contributes?.assetTypes, [{id: "live2d-model", displayName: "Live2D Model", patterns: ["*.model3.json"]}]);
  assert.equal(withAssetType(once, {name: "Live2D Model", pattern: "*.x"}), once);
});

test("without a CLI the JavaScript game side passes the Studio's manifest check", () => {
  const manifest = manifestFor({...base, language: "javascript", commands: ["burst"], actions: ["toggle"]}, "main.js", "0.1.0-rc.2");
  assert.deepEqual(manifest.commands?.map((command) => command.id), ["glow.burst"]);
  assert.deepEqual(manifest.capabilities, ["runtime", "ui"]);
  assert.deepEqual(validateManifest(manifest, {engineVersion: "0.1.0-rc.2"}).filter((issue) => issue.level === "error"), []);
});

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const cli = engineRoot ? path.join(engineRoot, "packages", "cli", "dist", "src", "cli.js") : "";
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(cli) || !existsSync(sdkEntry) ? "the engine is not built" : false;

test("the real CLI makes each kind, writes the planned files, and the engine accepts the manifest", {skip, timeout: 300_000}, async () => {
  const sdk = await import(pathToFileURL(sdkEntry).href) as {validateDocument(contract: string, value: unknown): {valid: boolean; diagnostics: {code: string; message: string}[]}};
  const root = mkdtempSync(path.join(scratchFolder(), "new-extension-"));
  try {
    writeFileSync(path.join(root, "prismatix.json"), `${JSON.stringify({name: "X", id: "x", defaultLocale: "en", resolution: {width: 1280, height: 720}}, null, 2)}\n`);
    const kinds: NewExtensionChoice[] = [
      {...base, id: "story-fx", folder: "Content/Extensions/story-fx", commands: ["burst", "fade"], actions: ["toggle"]},
      {...base, id: "models", folder: "Content/Extensions/models", asset: {name: "Live2D Model", pattern: "*.model3.json"}},
      {...base, id: "both", folder: "Content/Extensions/both", language: "javascript", actions: ["open"], asset: {name: "Map", pattern: "*.tmx"}},
    ];
    for (const choice of kinds) {
      const result = spawnSync(process.execPath, [cli, ...createArgs(choice, root)], {encoding: "utf8", timeout: 240_000, windowsHide: true,
        env: {...process.env, PRISMATIX_NO_DELEGATE: "1"}});
      assert.equal(result.status, 0, `${choice.id}: ${result.stderr}${result.stdout}`);
      const record = JSON.parse(result.stdout.trim().split("\n").at(-1)!) as {created: string[]; manifest: string};
      assert.deepEqual([...record.created].sort(), [...plannedFiles(choice)].sort(), choice.id);
      const file = path.join(root, record.manifest);
      let manifest = JSON.parse(readFileSync(file, "utf8")) as ExtensionManifest;
      if (choice.asset) manifest = withAssetType(manifest, choice.asset);
      const checked = sdk.validateDocument("extension", manifest);
      assert.ok(checked.valid, `${choice.id}: ${JSON.stringify(checked.diagnostics)}`);
      if (choice.commands) assert.deepEqual(manifest.commands?.map((command) => command.id.split(".").at(-1)), choice.commands);
      if (choice.asset) assert.equal(manifest.studio?.contributes?.assetTypes?.[0]?.patterns[0], choice.asset.pattern);
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test("the real CLI starts each purpose from its template; the planned files come and the next editor has what it opens", {skip, timeout: 300_000}, async () => {
  const root = mkdtempSync(path.join(scratchFolder(), "new-extension-template-"));
  try {
    writeFileSync(path.join(root, "prismatix.json"), `${JSON.stringify({name: "X", id: "x", defaultLocale: "en", resolution: {width: 1280, height: 720}}, null, 2)}\n`);
    for (const template of extensionTemplates) {
      const choice: NewExtensionChoice = {...base, id: `t-${template}`, folder: `Content/Extensions/t-${template}`, template, commands: null};
      const result = spawnSync(process.execPath, [cli, ...createArgs(choice, root)], {encoding: "utf8", timeout: 240_000, windowsHide: true,
        env: {...process.env, PRISMATIX_NO_DELEGATE: "1"}});
      assert.equal(result.status, 0, `${template}: ${result.stderr}${result.stdout}`);
      const record = JSON.parse(result.stdout.trim().split("\n").at(-1)!) as {created: string[]; extension: Parameters<typeof openAfterCreate>[2]};
      for (const file of plannedFiles(choice)) assert.ok(record.created.includes(file), `${template}: ${file}`);
      const next = openAfterCreate(template, record.created, record.extension);
      if (template === "screen" || template === "hud" || template === "effect") assert.ok(next, template);
      else assert.equal(next, null, template);
      if (next?.rel) assert.ok(existsSync(path.join(root, next.rel)), `${template}: ${next.rel}`);
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
