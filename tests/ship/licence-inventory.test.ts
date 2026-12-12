// Ship → 授權 (src/lib/ship/licence-inventory.ts): the page reads the engine's
// `prismatix licenses --json` (PrismatiXLicenceInventory) and keeps no rules
// of its own; movies and sounds show as one row each; the page's headline
// facts are held to the documents they come from. With PRISMATIX_ENGINE_ROOT
// the engine's own report on a real project is read as the page reads it.
// Run: pnpm test

import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {test} from "node:test";
import {inventoryFrom, mediaGroups, type InventoryItem} from "../../src/lib/ship/licence-inventory.ts";
import {licenceTarget} from "../../src/lib/ship/licence-files.ts";
import {wordDiagnostic, type DiagnosticRecord} from "../../src/lib/project/diagnostic-wording.ts";
import {licences} from "../../src/lib/i18n/messages/licences.ts";
import {scratchFolder} from "../support/scratch.ts";

const repo = join(import.meta.dirname, "..", "..");
const of = <K extends InventoryItem["kind"]>(items: InventoryItem[], kind: K) => items.filter((item) => item.kind === kind) as (InventoryItem & {kind: K})[];

/** A report as the engine prints it (docs/shipping.md, engine eca8a47e). */
const report = {
  format: "PrismatiXLicenceInventory", schemaRevision: 1,
  items: [
    {kind: "engine", coverage: "shown"},
    {kind: "font", coverage: "missing", path: "Content/Fonts/Serif.ttf", licence: null, bundled: false, names: {family: "Noto Serif TC"},
      diagnostic: {code: "PXCLI1233", severity: "warning", message: "Warning: Content/Fonts/Serif.ttf ships without its licence: its name table says it is under the SIL Open Font License 1.1. Put …"}},
    {kind: "movie", coverage: "author", path: "Assets/Movies/op.mp4", codecs: [{name: "H.264", patents: true}, {name: "AAC", patents: true}], identified: true},
    {kind: "movie", coverage: "free", path: "Assets/Movies/ed.webm", codecs: [{name: "VP9", patents: false}, {name: "Opus", patents: false}], identified: true},
    {kind: "sound", coverage: "free", path: "Assets/BGM/theme.ogg", codecs: [], identified: false},
    {kind: "extension", coverage: "shown", id: "fx", manifest: "Content/Extensions/fx/fx.pxextension", native: false, licenceFiles: ["Content/Extensions/fx/LICENSE.txt"]},
    {kind: "hologram", coverage: "shown"},
  ],
  screen: {reachable: false, via: null, diagnostic: {code: "PXCLI1229", severity: "warning", message: "Warning: no screen opens the Licenses screen (licenses.open): …"}},
  attention: 2, authorChecks: 1,
};

test("the engine's report is read as it is: a newer kind is left out, problems keep release's wording and fixes", () => {
  // Among other records (a progress line, a diagnostic), as cli.exec returns them.
  const inventory = inventoryFrom([{severity: "information", message: "…"}, report]);
  assert.ok(inventory);
  assert.equal(inventory.items.length, 6, "a kind this Studio does not know is not shown wrong");
  assert.equal(inventory.attention, 2);
  assert.equal(inventory.authorChecks, 1);
  const [font] = of(inventory.items, "font");
  assert.equal(font?.diagnostic?.code, "PXCLI1233");
  assert.ok(wordDiagnostic(font!.diagnostic as DiagnosticRecord, "zh-TW"));
  assert.deepEqual(licenceTarget(font!.diagnostic as DiagnosticRecord), {kind: "font", font: "Content/Fonts/Serif.ttf"});
  assert.equal(inventory.screen.reachable, false);
  assert.equal(inventory.screen.diagnostic?.code, "PXCLI1229");
  // A script extension's licence file reaches the screen by itself: shown, nothing to list by hand.
  assert.equal(of(inventory.items, "extension")[0]?.coverage, "shown");

  assert.equal(inventoryFrom([{format: "Other"}]), null);
  assert.equal(inventoryFrom([{...report, schemaRevision: 0}]), null);
  assert.equal(inventoryFrom([{severity: "error", code: "PXCLI0001", message: "Invalid command arguments", hint: "Unknown command: licenses"}]), null);
});

test("movies and sounds show as one row each: the codecs among them, and only the files to check when some are", () => {
  const groups = mediaGroups(inventoryFrom([report])!.items);
  const movies = groups.find((group) => group.kind === "movies");
  const sounds = groups.find((group) => group.kind === "sounds");
  assert.equal(movies?.coverage, "author");
  assert.deepEqual(movies?.paths, ["Assets/Movies/op.mp4"]);
  assert.deepEqual(movies?.codecs.map((codec) => codec.name), ["AAC", "H.264", "Opus", "VP9"], "patented first");
  assert.equal(sounds?.coverage, "free");
  assert.deepEqual(sounds?.paths, ["Assets/BGM/theme.ogg"]);
  assert.deepEqual(sounds?.unknown, ["Assets/BGM/theme.ogg"]);
  assert.deepEqual(mediaGroups([{kind: "engine", coverage: "shown"}]), []);
});

test("the Studio keeps no copy of the engine's licence rules", () => {
  const source = readFileSync(join(repo, "src/lib/ship/licence-inventory.ts"), "utf8");
  for (const rule of ["readFontNames", "codecsIn", "avc1", "licenses.open\")", "PXCLI1233\","]) assert.ok(!source.includes(rule), rule);
  const view = readFileSync(join(repo, "src/workspaces/ship/LicencesView.tsx"), "utf8");
  assert.ok(!view.includes("withLicenceAsset"), "no manual listing of a script extension's licence");
});

test("the headline facts say what the repository's licence documents say", () => {
  const read = (name: string) => readFileSync(join(repo, name), "utf8");
  assert.match(read("LICENSE"), /^MIT License/u);
  assert.match(read("package.json"), /"license": "MIT"/u);
  assert.match(read("LICENSE-CONTENT"), /CC0 1\.0 Universal/u);
  assert.match(read("LICENSE-CONTENT"), /commercially or not, without asking and without\s+giving notice/u);
  assert.match(read("LICENSE-CONTENT"), /NotoSerifTC|Noto Serif TC/u);
  assert.match(read("TRADEMARKS.md"), /This is optional and never\s+required; you may remove or replace the startup logo/u);
  assert.match(read("THIRD_PARTY_NOTICES.md"), /This page is an inventory, not legal advice\./u);
  for (const column of [licences.zh, licences.en, licences.ja, licences.zhCN]) {
    assert.equal(column["fact.code.value"], "MIT");
    assert.equal(column["fact.art.value"], "CC0");
  }
});

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const cliEntry = engineRoot ? join(engineRoot, "packages", "cli", "dist", "src", "cli.js") : "";
const noEngine = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(cliEntry) ? "the engine's CLI is not built"
  : !existsSync(join(engineRoot, "packages", "cli", "dist", "src", "licence-inventory.js")) ? "the engine has no `prismatix licenses` (before eca8a47e)" : false;

test("the engine's own report on a project: a font without its licence, a script extension's LICENSE, an H.264 movie", {skip: noEngine}, () => {
  const root = mkdtempSync(join(scratchFolder(), "px-licences-"));
  try {
    const write = (path: string, data: string | Uint8Array) => {
      mkdirSync(dirname(join(root, path)), {recursive: true});
      writeFileSync(join(root, path), data);
    };
    write("prismatix.json", JSON.stringify({
      formatVersion: 1, id: "licence-check", name: "Licence check",
      assets: [{id: "serif", kind: "font", source: "Content/Fonts/Serif.ttf"}],
      extensions: ["Content/Extensions/fx/fx.pxextension"],
    }));
    write("Content/Fonts/Serif.ttf", readFileSync(join(repo, "src/lib/library/assets/fonts/NotoSerifTC-Bold.ttf")));
    write("Content/Extensions/fx/fx.pxextension", JSON.stringify({formatVersion: 1, id: "fx", name: "FX", version: "1.0.0"}));
    write("Content/Extensions/fx/LICENSE.txt", "MIT");
    write("Assets/Movies/op.mp4", Uint8Array.from("ftypisom moov stsd avc1 mp4a", (character) => character.charCodeAt(0)));
    const stdout = execFileSync(process.execPath, [cliEntry, "licenses", "--project", root, "--json"], {encoding: "utf8", env: {...process.env, PRISMATIX_NO_DELEGATE: "1"}});
    const inventory = inventoryFrom(stdout.split(/\r?\n/u).filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as unknown));
    assert.ok(inventory, stdout);
    const [font] = of(inventory.items, "font");
    assert.equal(font?.coverage, "missing");
    assert.deepEqual(licenceTarget(font!.diagnostic as DiagnosticRecord), {kind: "font", font: "Content/Fonts/Serif.ttf"});
    const groups = mediaGroups(inventory.items);
    assert.equal(groups.find((group) => group.kind === "movies")?.coverage, "author");
    const extension = of(inventory.items, "extension").find((item) => item.id === "fx");
    assert.equal(extension?.coverage, "shown");
    assert.deepEqual(extension?.licenceFiles, ["Content/Extensions/fx/LICENSE.txt"]);
    assert.equal(inventory.attention, 1);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
