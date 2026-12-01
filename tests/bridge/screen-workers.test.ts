// A screen is code: screens.compile runs it in a screen worker
// (bridge/screen-workers.ts), never on the bridge's thread, and a screen that
// never finishes is stopped after a time limit and reported as a diagnostic.
// The toolchain is a stand-in written to a temp folder: "TypeScript" passes
// the text through (the screens are plain CommonJS), the SDK echoes what it is
// given.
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

const typescriptStub = `
module.exports = {
  version: "0-stub",
  transpileModule: (text) => ({outputText: text, diagnostics: []}),
  flattenDiagnosticMessageText: (message) => String(message),
  ScriptTarget: {ES2023: 10}, ModuleKind: {CommonJS: 1, ESNext: 99}, ModuleResolutionKind: {Bundler: 100},
  JsxEmit: {ReactJSX: 4, ReactJSXDev: 5}, Extension: {Dts: ".d.ts"}, DiagnosticCategory: {Error: 1},
};
`;

const sdkStub = `
export const authoringSdkVersion = "0-stub";
export const playerActions = {close: {label: "Close"}, run: () => 1};
export const playerLookupNames = () => ({names: new Set(["b", "a"]), prefixes: ["x."]});
export function compileJsxUi(element) {
  return {valid: true, value: {format: "stub", element}, diagnostics: []};
}
`;

async function project() {
  const root = await mkdtemp(path.join(tmpdir(), "studio-screen-worker-"));
  trustProject(root);
  const modules = path.join(root, "node_modules");
  const cli = path.join(modules, "@prismatix", "cli");
  const sdk = path.join(modules, "@prismatix", "authoring-sdk");
  await mkdir(path.join(cli, "dist", "src"), {recursive: true});
  await writeFile(path.join(cli, "dist", "src", "cli.js"), "");
  await writeFile(path.join(cli, "package.json"), JSON.stringify({name: "@prismatix/cli", version: "0.0.0"}));
  await mkdir(path.join(modules, "typescript-compiler"), {recursive: true});
  await writeFile(path.join(modules, "typescript-compiler", "package.json"), JSON.stringify({name: "typescript-compiler", main: "index.js"}));
  await writeFile(path.join(modules, "typescript-compiler", "index.js"), typescriptStub);
  await mkdir(sdk, {recursive: true});
  await writeFile(path.join(sdk, "package.json"), JSON.stringify({
    name: "@prismatix/authoring-sdk", type: "module",
    exports: {".": "./index.js", "./jsx-runtime": "./jsx.js", "./jsx-dev-runtime": "./jsx.js"},
  }));
  await writeFile(path.join(sdk, "index.js"), sdkStub);
  await writeFile(path.join(sdk, "jsx.js"), "export const jsx = () => null;\n");
  await mkdir(path.join(root, "Content", "UI"), {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), "{}");
  const screen = async (name: string, text: string) => {
    const file = path.join(root, "Content", "UI", name);
    await writeFile(file, text);
    return file;
  };
  return {root, screen};
}

type Compiled = {document: {format?: string; element?: unknown} | null; diagnostics: {code: string; message: string; path?: string}[]};
const compile = (projectRoot: string, file: string) =>
  (methods["screens.compile"] as (params: object, context: object) => Promise<Compiled>)({projectRoot, path: file}, {emit: () => {}});

const defaults = {...screenLimits};
afterEach(async () => {
  Object.assign(screenLimits, defaults);
  await stopScreenWorkers();
  await stopCliWorkers(200);
});

test("a screen compiles in the worker, local imports included", async () => {
  const {root, screen} = await project();
  try {
    await screen("Shared.tsx", `exports.title = "Hello";\n`);
    const file = await screen("Title.tsx", `const shared = require("./Shared"); exports.default = {title: shared.title};\n`);
    const compiled = await compile(root, file);
    assert.deepEqual(compiled.diagnostics, []);
    assert.deepEqual(compiled.document, {format: "stub", element: {title: "Hello"}});
    assert.equal(screenWorkerAlive(), true);
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("a screen that never finishes is stopped and reported, and the bridge keeps answering meanwhile", async () => {
  screenLimits.timeoutMs = 1500;
  const {root, screen} = await project();
  try {
    const good = await screen("Good.tsx", `exports.default = {ok: true};\n`);
    // Warm the worker so the limit is spent on the loop, not on loading.
    await compile(root, good);
    const loop = await screen("Loop.tsx", `for (;;) {}\n`);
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
    assert.equal(compiled.diagnostics[0]!.path, "Content/UI/Loop.tsx");
    // A fresh worker takes the next compile.
    assert.deepEqual((await compile(root, good)).document, {format: "stub", element: {ok: true}});
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});

test("a screen that throws is a diagnostic, as before", async () => {
  const {root, screen} = await project();
  try {
    const file = await screen("Broken.tsx", `throw new Error("no title");\n`);
    const compiled = await compile(root, file);
    assert.equal(compiled.document, null);
    assert.equal(compiled.diagnostics[0]!.code, "PXCLIJSX1002");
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
    assert.equal(contract.version, "0-stub");
  } finally {
    await rm(root, {recursive: true, force: true});
  }
});
