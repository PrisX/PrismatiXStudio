// A screen is code: screens.compile runs it through `prismatix ui compile`
// (a process of the CLI's, never the bridge's thread), and a screen that never
// finishes is stopped after a time limit and reported as a diagnostic. A
// canonical .pxui file holds no code and is read as it is. The screen
// contract is read in a screen worker (bridge/screen-workers.ts). The CLI and
// SDK are stand-ins written to a temp folder: the CLI's `ui compile` runs the
// screen (plain CommonJS) and prints the report the real one prints; the SDK
// echoes what it is given.
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterEach, test} from "node:test";
import {stopCliWorkers} from "../../bridge/cli-workers.ts";
import {methods} from "../../bridge/methods-screens.ts";
import {screenLimits, screenWorkerAlive, stopScreenWorkers} from "../../bridge/screen-workers.ts";

/** `ui compile <file> ... --json`: runs the screen and prints its report, as the real CLI does. */
const cliStub = String.raw`
const path = require("node:path");
const [command, action, file] = process.argv.slice(2);
if (command !== "ui" || action !== "compile") process.exit(2);
const relative = path.relative(process.cwd(), file).split(path.sep).join("/");
const report = {valid: false, path: relative, kind: "scene", typescript: "0-stub", typeChecked: false, evaluated: false,
  nodes: [], diagnostics: [], dependencies: []};
try {
  const screen = require(file).default;
  Object.assign(report, {valid: true, evaluated: true, document: {format: "stub", element: screen}});
} catch (error) {
  report.diagnostics.push({severity: "error", code: "PXCLIJSX1002", message: "JSX UI module could not be evaluated",
    details: String(error.message), path: relative});
}
process.stdout.write(JSON.stringify(report) + "\n");
`;

const sdkStub = `
export const authoringSdkVersion = "0-stub";
export const playerActions = {close: {label: "Close"}, run: () => 1};
export const playerLookupNames = () => ({names: new Set(["b", "a"]), prefixes: ["x."]});
export const playerUiDataPaths = () => ["dialogue.text"];
`;

async function project() {
  const root = await mkdtemp(path.join(tmpdir(), "studio-screen-worker-"));
  trustProject(root);
  const modules = path.join(root, "node_modules");
  const cli = path.join(modules, "@prisx", "prismatix-cli");
  const sdk = path.join(modules, "@prisx", "prismatix-authoring-sdk");
  await mkdir(path.join(cli, "dist", "src"), {recursive: true});
  await writeFile(path.join(cli, "dist", "src", "cli.js"), cliStub);
  await writeFile(path.join(cli, "package.json"), JSON.stringify({name: "@prisx/prismatix-cli", version: "0.0.0", type: "commonjs"}));
  await mkdir(sdk, {recursive: true});
  await writeFile(path.join(sdk, "package.json"), JSON.stringify({name: "@prisx/prismatix-authoring-sdk", type: "module", exports: {".": "./index.js"}}));
  await writeFile(path.join(sdk, "index.js"), sdkStub);
  await mkdir(path.join(root, "Content", "UI"), {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), "{}");
  // The screens are plain CommonJS (the stand-in CLI requires them).
  await writeFile(path.join(root, "Content", "UI", "package.json"), JSON.stringify({type: "commonjs"}));
  const screen = async (name: string, text: string) => {
    const file = path.join(root, "Content", "UI", name);
    await writeFile(file, text);
    return file;
  };
  return {root, screen};
}

type Compiled = {document: unknown; diagnostics: {code: string; message: string; path?: string}[]};
const compile = (projectRoot: string, file: string) =>
  (methods["screens.compile"] as (params: object, context: object) => Promise<Compiled>)({projectRoot, path: file}, {emit: () => {}});

const defaults = {...screenLimits};
afterEach(async () => {
  Object.assign(screenLimits, defaults);
  await stopScreenWorkers();
  await stopCliWorkers(200);
});

test("a screen compiles through the CLI's ui compile, local imports included", async () => {
  const {root, screen} = await project();
  try {
    await screen("Shared.js", `exports.title = "Hello";\n`);
    const file = await screen("Title.jsx", `const shared = require("./Shared.js"); exports.default = {title: shared.title};\n`);
    const compiled = await compile(root, file);
    assert.deepEqual(compiled.diagnostics, []);
    assert.deepEqual(compiled.document, {format: "stub", element: {title: "Hello"}});
    // No screen code ran in a screen worker.
    assert.equal(screenWorkerAlive(), false);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("a screen that never finishes is stopped and reported, and the bridge keeps answering meanwhile", async () => {
  screenLimits.timeoutMs = 1500;
  const {root, screen} = await project();
  try {
    const good = await screen("Good.jsx", `exports.default = {ok: true};\n`);
    await compile(root, good);
    const loop = await screen("Loop.jsx", `for (;;) {}\n`);
    const started = Date.now();
    let ticks = 0;
    const ticker = setInterval(() => (ticks += 1), 50);
    const compiled = await compile(root, loop);
    clearInterval(ticker);
    assert.ok(ticks >= 10, `the bridge's thread ran timers during the loop (${ticks})`);
    assert.ok(Date.now() - started >= 1400);
    assert.equal(compiled.document, null);
    assert.equal(compiled.diagnostics.length, 1);
    assert.equal(compiled.diagnostics[0]!.code, "PXSTUDIOUI1003");
    assert.equal(compiled.diagnostics[0]!.path, "Content/UI/Loop.jsx");
    // The next compile runs again.
    await writeFile(good, `exports.default = {ok: 2};\n`);
    assert.deepEqual((await compile(root, good)).document, {format: "stub", element: {ok: 2}});
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("a screen that throws is a diagnostic; a .pxui file is read as it is", async () => {
  const {root, screen} = await project();
  try {
    const file = await screen("Broken.jsx", `throw new Error("no title");\n`);
    const compiled = await compile(root, file);
    assert.equal(compiled.document, null);
    assert.equal(compiled.diagnostics[0]!.code, "PXCLIJSX1002");
    const canonical = await screen("Plain.pxui", JSON.stringify({format: "PrismatiXUI", nodes: []}));
    assert.deepEqual((await compile(root, canonical)).document, {format: "PrismatiXUI", nodes: []});
    const broken = await screen("Broken.pxui", "{");
    assert.equal((await compile(root, broken)).diagnostics[0]!.code, "PXSTUDIOUI1001");
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("the contract is read in the worker, as plain JSON", async () => {
  const {root} = await project();
  try {
    const contract = await (methods["screens.contract"] as (params: object, context: object) => Promise<Record<string, unknown>>)({projectRoot: root}, {emit: () => {}});
    assert.deepEqual(contract.lookupNames, ["a", "b"]);
    assert.deepEqual(contract.playerActions, {close: {label: "Close"}});
    assert.deepEqual(contract.dataPaths, ["dialogue.text"]);
    assert.equal(contract.version, "0-stub");
    assert.equal(screenWorkerAlive(), true);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("the contract lists what the project's extensions publish for screens, with their fields and words", async () => {
  const {root} = await project();
  try {
    await mkdir(path.join(root, "Extensions", "quiz"), {recursive: true});
    await writeFile(path.join(root, "Extensions", "quiz", "quiz.pxextension"), JSON.stringify({id: "quiz", uiData: {
      "ext.quiz.score": {type: "number", description: "Points so far"},
      "ext.quiz.answers": {type: "list", fields: ["text", "right"]},
    }}));
    await writeFile(path.join(root, "prismatix.json"), JSON.stringify({extensions: ["Extensions/quiz/quiz.pxextension", "Extensions/missing/missing.pxextension"]}));
    const contract = await (methods["screens.contract"] as (params: object, context: object) => Promise<Record<string, unknown>>)({projectRoot: root}, {emit: () => {}});
    assert.deepEqual(contract.dataPaths, ["dialogue.text", "ext.quiz.answers", "ext.quiz.score"]);
    assert.deepEqual(contract.extensionData, {
      "ext.quiz.score": {type: "number", description: "Points so far", extension: "quiz", manifest: "Extensions/quiz/quiz.pxextension"},
      "ext.quiz.answers": {type: "list", fields: ["text", "right"], extension: "quiz", manifest: "Extensions/quiz/quiz.pxextension"},
    });
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
