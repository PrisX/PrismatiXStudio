// The translation editor's bridge methods (bridge/methods-l10n.ts) and the
// pseudo-localised Preview build (bridge/methods-preview.ts), against a
// stand-in CLI: reading a language's lines for the editor leaves the
// translator's record as it was, the editor's lines reach `l10n import` as a
// CSV the engine reads, only translation commands go through l10n.exec, and
// the pseudo-localised build has its own folder and flag.
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, test} from "node:test";
import {stopCliWorkers} from "../../bridge/cli-workers.ts";
import {csvCell, methods} from "../../bridge/methods-l10n.ts";
import {methods as previewMethods} from "../../bridge/methods-preview.ts";

// export: writes the CSV and the record's lastExport, as the engine does; import: answers what it read;
// build: writes the output listing and says which flags it got. A project with a file "engine-new"
// has an engine with \`l10n units\` and \`import --clear-empty\`; without it, those are refused as unknown.
const cliSource = `
const args = process.argv.slice(2);
const fs = await import("node:fs");
const path = await import("node:path");
const say = (line) => process.stdout.write(JSON.stringify(line) + "\\n");
const value = (name) => args[args.indexOf(name) + 1];
const root = value("--project");
const newer = fs.existsSync(path.join(root, "engine-new"));
const refuse = (hint) => { say({severity: "error", code: "PXCLI0001", message: "Invalid command arguments", hint}); process.exitCode = 2; };
if (args[0] === "l10n" && args[1] === "units" && newer) {
  say({locale: value("--locale"), sourceLocale: "en", provisionalIds: 0, units: [
    {id: "story-1", kind: "dialogue", file: "Story/main.pxstory", line: 3, speaker: "Aoi", source: "Hi, {name}", after: "Bye.", state: "stale", translation: "やあ", previousSource: "Hi", changedSinceExport: true},
    {id: "ui-title", kind: "ui", file: "Content/UI/Title.tsx", line: 4, source: "Start", maxCharacters: 12, state: "missing", changedSinceExport: false}]});
} else if (args[0] === "l10n" && args.includes("--clear-empty") && !newer) {
  refuse("Unknown option for l10n: --clear-empty");
} else if (args[0] === "l10n" && args[1] === "export") {
  fs.writeFileSync(value("--output"), "id,source,target,state\\r\\nstory-1,\\"Hi, {name}\\",,missing\\r\\n");
  fs.mkdirSync(path.join(root, "Content", "Localization"), {recursive: true});
  fs.writeFileSync(path.join(root, "Content", "Localization", value("--locale") + ".l10n.json"), '{"lastExport":"changed by export"}');
  say({exported: value("--output"), locale: value("--locale"), units: 1});
} else if (args[0] === "l10n" && args[1] === "import") {
  say({imported: 1, read: fs.readFileSync(args[2], "utf8"), locale: value("--locale"), rejected: 0, clearEmpty: args.includes("--clear-empty")});
} else if (args[0] === "build") {
  const output = value("--output");
  fs.mkdirSync(path.join(output, "Runtime"), {recursive: true});
  fs.writeFileSync(path.join(output, ".prismatix-output.json"), JSON.stringify({files: {"Runtime/main.pxir": "abc"}}));
  say({built: true, output, runtimeIr: "Runtime/main.pxir", sourceMap: "Runtime/main.pxmap", pseudo: args.includes("--pseudo-localize")});
} else say({severity: "error", code: "PXCLI0001", message: "unknown " + args[0]});
`;

const roots: string[] = [];
async function fakeProject() {
  const root = await mkdtemp(path.join(process.env.PRISMATIX_TEST_SCRATCH ?? tmpdir(), "studio-l10n-"));
  roots.push(root);
  trustProject(root);
  const dist = path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src");
  await mkdir(dist, {recursive: true});
  await writeFile(path.join(dist, "cli.js"), cliSource);
  await writeFile(path.join(root, "node_modules", "@prisx", "prismatix-cli", "package.json"), JSON.stringify({name: "@prisx/prismatix-cli", version: "0.0.0"}));
  return root;
}
const call = <T>(name: string, params: object) => (methods[name as keyof typeof methods] as unknown as (params: object, context: object) => Promise<T>)(params, {emit: () => {}});

after(async () => {
  await stopCliWorkers(200);
  // Only the stand-in projects made here (their node_modules is a plain folder, not an engine junction).
  for (const root of roots) await rm(root, {recursive: true, force: true});
});

test("reading a language's lines leaves the translator's record as it was", async () => {
  const root = await fakeProject();
  const record = path.join(root, "Content", "Localization", "ja.l10n.json");
  const first = await call<{csv: string | null; result: {units: number} | null}>("l10n.units", {projectRoot: root, locale: "ja"});
  assert.match(first.csv ?? "", /^id,source,target,state/u);
  assert.equal(first.result?.units, 1);
  assert.equal(existsSync(record), false, "no record before: none after");
  await writeFile(record, "{\"lastExport\":\"what the translator got\"}");
  await call("l10n.units", {projectRoot: root, locale: "ja"});
  assert.equal(await readFile(record, "utf8"), "{\"lastExport\":\"what the translator got\"}");
  assert.equal(existsSync(path.join(root, ".prismatix", "studio-l10n", "ja-units.csv")), false, "its own copy is removed");
});

test("with an engine that lists units, the editor reads them without an export, and an emptied line is cleared", async () => {
  const root = await fakeProject();
  await writeFile(path.join(root, "engine-new"), "");
  const listed = await call<{units: {id: string; translation?: string}[] | null; csv?: string}>("l10n.units", {projectRoot: root, locale: "ja"});
  assert.deepEqual(listed.units?.map((unit) => unit.id), ["story-1", "ui-title"]);
  assert.equal(listed.csv, undefined, "no export ran");
  assert.equal(existsSync(path.join(root, "Content", "Localization", "ja.l10n.json")), false, "nothing written");
  const saved = await call<{result: {clearEmpty: boolean} | null}>("l10n.save", {projectRoot: root, locale: "ja", rows: [{id: "story-1", source: "Hi, {name}", target: ""}]});
  assert.equal(saved.result?.clearEmpty, true);
  // An engine before --clear-empty: the import runs as before.
  await rm(path.join(root, "engine-new"));
  const older = await call<{result: {clearEmpty: boolean; imported: number} | null}>("l10n.save", {projectRoot: root, locale: "ja", rows: [{id: "story-1", source: "Hi", target: "やあ"}]});
  assert.equal(older.result?.imported, 1);
  assert.equal(older.result?.clearEmpty, false);
});

test("the editor's lines reach the import as a CSV, quoted where needed", async () => {
  const root = await fakeProject();
  const saved = await call<{result: {read: string; locale: string} | null}>("l10n.save", {projectRoot: root, locale: "ja", rows: [
    {id: "story-1", source: "Hi, {name}", target: "やあ、「{name}」"},
    {id: "story-2", source: "Say \"cheese\"", target: "「チーズ」"},
  ]});
  assert.equal(saved.result?.locale, "ja");
  assert.equal(saved.result?.read, "id,source,target\r\nstory-1,\"Hi, {name}\",やあ、「{name}」\r\nstory-2,\"Say \"\"cheese\"\"\",「チーズ」\r\n");
  assert.equal(csvCell("plain"), "plain");
  await assert.rejects(call("l10n.save", {projectRoot: root, locale: "ja", rows: []}), /Nothing to save/u);
  await assert.rejects(call("l10n.units", {projectRoot: root, locale: "../ja"}), /language tag/u);
});

test("l10n.exec runs translation, voice and ID commands only; a browser's file is staged in the project", async () => {
  const root = await fakeProject();
  await assert.rejects(call("l10n.exec", {projectRoot: root, args: ["build", root]}), /l10n, voice and ids/u);
  const staged = await call<{path: string}>("l10n.stage", {projectRoot: root, name: "../../ja translated.xlf", text: "<xliff/>"});
  assert.equal(staged.path, `${root.replaceAll("\\", "/")}/.prismatix/studio-l10n/incoming/ja_translated.xlf`);
  assert.equal(await readFile(staged.path, "utf8"), "<xliff/>");
});

test("the pseudo-localised Preview is a build of its own, with --pseudo-localize", async () => {
  const root = await fakeProject();
  const build = (pseudo: boolean) => (previewMethods["preview.build"] as (params: object, context: object) => Promise<{ok: boolean; output: string}>)({projectRoot: root, force: true, pseudo}, {emit: () => {}});
  const plain = await build(false);
  const pseudo = await build(true);
  assert.ok(plain.ok && pseudo.ok);
  assert.match(plain.output, /\.prismatix\/studio-preview$/u);
  assert.match(pseudo.output, /\.prismatix\/studio-preview-pseudo$/u);
});
