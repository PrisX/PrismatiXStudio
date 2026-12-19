// The engine host (src/lib/preview/core.ts) on the real WASM Preview, with a
// game compiled by the engine's CLI: the binary Runtime IR is staged as it
// is, Story lines are seeked through the index read from the binary source
// map, a text edit patches the story in place, and a JSON or damaged file is
// refused with a message the view shows.
//
// Needs a built engine checkout (PRISMATIX_ENGINE_ROOT, else ../PrismatiXEngine)
// and its WASM Preview (PRISMATIX_PREVIEW_DIR, else the checkout's
// out/build/wasm-preview/PrismatiXEngine); skipped without them.
// Run: pnpm test

import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, before, test} from "node:test";
import {fileURLToPath, pathToFileURL} from "node:url";
import type {CoreFile, CoreReply, CoreRequest} from "../../src/lib/preview/messages.ts";
import {engineReadsFile} from "../../src/lib/preview/story.ts";
import {decodeRuntimeIr, decodeSourceMap, encodeRuntimeIr} from "../../src/lib/story/sdk/runtime-binary.js";

const studio = path.resolve(import.meta.dirname, "..", "..");
const engine = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(studio, "..", "PrismatiXEngine")]
  .find((root): root is string => !!root && existsSync(path.join(root, "packages", "cli", "dist", "src", "cli.js")));
const previewDir = [process.env.PRISMATIX_PREVIEW_DIR, engine && path.join(engine, "out", "build", "wasm-preview", "PrismatiXEngine")]
  .find((dir): dir is string => !!dir && existsSync(path.join(dir, "prismatix-preview.wasm")));
const sample = engine && path.join(engine, "Samples", "Starter");
const skip = !engine ? "no built engine checkout (PRISMATIX_ENGINE_ROOT)" : !previewDir ? "no WASM Preview (PRISMATIX_PREVIEW_DIR)"
  : !existsSync(path.join(sample!, "prismatix.json")) ? "the engine has no Samples/Starter" : false;

let root = "";
let output = "";
const restore: (() => void)[] = [];

before(() => {
  if (skip) return;
  root = mkdtempSync(path.join(tmpdir(), "px-engine-host-"));
  cpSync(sample!, root, {recursive: true, filter: (source) => !["node_modules", ".prismatix", "dist"].includes(path.basename(source))});
  // The engine's own CLI, not a pinned one.
  const packageFile = path.join(root, "package.json");
  const pkg = JSON.parse(readFileSync(packageFile, "utf8")) as Record<string, unknown>;
  delete pkg.devDependencies;
  writeFileSync(packageFile, JSON.stringify(pkg, null, 2));
  output = path.join(root, ".prismatix", "studio-preview");
  execFileSync(process.execPath, [path.join(engine!, "packages", "cli", "dist", "src", "cli.js"), "build", root, "--artifact-only", "--output", output, "--json"],
    {cwd: root, stdio: "ignore", windowsHide: true});
  // As worker.ts runs the host, but in Node: file: URLs, and the module imported from its file.
  const fetchBefore = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const href = String(input instanceof Request ? input.url : input);
    if (!href.startsWith("file:")) return fetchBefore(input, init);
    try {
      return new Response(readFileSync(fileURLToPath(href.split("?")[0]!)));
    } catch {
      return new Response(null, {status: 404, statusText: "Not Found"});
    }
  }) as typeof fetch;
  const create = URL.createObjectURL;
  const revoke = URL.revokeObjectURL;
  URL.createObjectURL = () => pathToFileURL(path.join(previewDir!, "prismatix-preview.mjs")).href;
  URL.revokeObjectURL = () => {};
  restore.push(() => {
    globalThis.fetch = fetchBefore;
    URL.createObjectURL = create;
    URL.revokeObjectURL = revoke;
  });
});

after(() => {
  for (const undo of restore) undo();
  if (root) rmSync(root, {recursive: true, force: true});
});

const runtimeIrPath = () => path.join(output, "Runtime", "main.pxir");
const sourceMapPath = () => path.join(output, "Runtime", "main.pxmap");

let generation = 0;
/** A load of the build, with the story read from these files (each a fresh sha, so it is read again). */
function load(runtimeIr = runtimeIrPath(), sourceMap = sourceMapPath()) {
  generation += 1;
  const listing = JSON.parse(readFileSync(path.join(output, ".prismatix-output.json"), "utf8")) as {files: Record<string, string>};
  const file = (relative: string, at: string, sha256: string): CoreFile => ({path: relative, sha256, url: `${pathToFileURL(at).href}?v=${sha256}`});
  const files = Object.entries(listing.files).filter(([relative, sha]) => sha !== "directory" && engineReadsFile(relative))
    .map(([relative, sha]) => file(relative, path.join(output, relative), sha));
  return {op: "load" as const, files, runtimeIr: file("Runtime/main.pxir", runtimeIr, `ir-${generation}`), sourceMap: file("Runtime/main.pxmap", sourceMap, `map-${generation}`)};
}

const problems = (reply: CoreReply) => reply.error ?? JSON.stringify(reply.diagnostics.slice(0, 3));

test("the host plays, seeks and patches a binary story and refuses a JSON or damaged one", {skip, timeout: 240_000}, async () => {
  const binary = readFileSync(runtimeIrPath());
  assert.equal(binary[0], 0x89, "the CLI writes the binary Runtime IR");
  // core.ts is typed against the DOM, which the tests' TypeScript project leaves out.
  const {PreviewCore} = await import(pathToFileURL(path.join(studio, "src", "lib", "preview", "core.ts")).href) as
    {PreviewCore: new () => {handle(request: CoreRequest): Promise<CoreReply>}};
  const {compile} = (globalThis as unknown as {WebAssembly: {compile(bytes: Uint8Array): Promise<object>}}).WebAssembly;
  const core = new PreviewCore();
  try {
    const booted = await core.handle({op: "boot", moduleText: "", wasm: await compile(readFileSync(path.join(previewDir!, "prismatix-preview.wasm"))), logical: {width: 1280, height: 720}});
    assert.ok(booted.ok, problems(booted));
    assert.ok((core as unknown as {exports: {stage: unknown}}).exports.stage, "the module stages the Runtime IR");

    // Binary: staged as it is, and played.
    let reply = await core.handle(load());
    assert.ok(reply.ok, problems(reply));
    reply = await core.handle({op: "apply"});
    assert.ok(reply.ok, problems(reply));
    assert.deepEqual(reply.diagnostics.filter((item) => item.severity === "error" || item.severity === "fatal"), []);

    // A Story line (the last one shown, not the story's end), found through the binary source map.
    const map = decodeSourceMap(readFileSync(sourceMapPath()));
    const ir = decodeRuntimeIr(binary);
    const shown = ir.operations.findLast((operation) => operation.kind === "narration" || operation.kind === "dialogue")!;
    const line = map.mappings.find((mapping) => mapping.operationId === shown.operationId)!;
    assert.ok(line.startLine > 1);
    reply = await core.handle({op: "seek", sourceUri: line.sourceUri, line: line.startLine});
    assert.ok(reply.ok, problems(reply));
    const seeked = ir.operations[reply.operationIndex!]!.operationId;
    assert.equal(map.mappings.find((mapping) => mapping.operationId === seeked)?.startLine, line.startLine);

    // A text edit: the next revision patches the story where it stands.
    const dialogue = ir.operations.findIndex((operation) => typeof operation.arguments.text === "string" && operation.kind !== "label");
    assert.ok(dialogue >= 0, "the sample has a line of text");
    const edited = path.join(root, "edited.pxir");
    writeFileSync(edited, encodeRuntimeIr({...ir, operations: ir.operations.map((operation, index) => index !== dialogue ? operation
      : {...operation, text: `${operation.text}!`, arguments: {...operation.arguments, text: `${operation.arguments.text}!`}})}));
    reply = await core.handle(load(edited));
    assert.ok(reply.ok, problems(reply));
    reply = await core.handle({op: "apply"});
    assert.ok(reply.ok, problems(reply));
    assert.equal(reply.inPlace, true, "patched in place");

    // JSON (the engine writes only the binary form): refused by name and code.
    const jsonIr = path.join(root, "main.json.pxir");
    writeFileSync(jsonIr, JSON.stringify(ir, null, 2));
    reply = await core.handle(load(jsonIr));
    assert.equal(reply.ok, false);
    assert.match(reply.error ?? "", /^Runtime\/main\.pxir: PXSDKIR1001 Runtime IR is not in the binary form the engine writes/u);

    // Damaged: refused by name and code; the host is fine for the next build.
    const cut = path.join(root, "cut.pxir");
    writeFileSync(cut, binary.subarray(0, binary.length - 5));
    reply = await core.handle(load(cut));
    assert.equal(reply.ok, false);
    assert.match(reply.error ?? "", /^Runtime\/main\.pxir: PXSDKIR1030 Binary Runtime IR is truncated or corrupt/u);
    assert.equal((await core.handle({op: "apply"})).error, "Nothing is loaded");
    reply = await core.handle(load());
    assert.ok(reply.ok, problems(reply));
    reply = await core.handle({op: "apply"});
    assert.ok(reply.ok, problems(reply));

    // A line before the story's first stop ([bg], [show] or a pack's command), after the story moved on:
    // the host asks to start over instead of playing on from where it stands (a later line mid-transition, a black Stage).
    const first = ir.operations.findIndex((operation) => operation.kind === "dialogue" || operation.kind === "narration");
    const before = ir.operations.slice(0, first).findLast((operation) => operation.kind !== "label" && operation.kind !== "jump");
    const beforeLine = before && map.mappings.find((mapping) => mapping.operationId === before.operationId);
    assert.ok(beforeLine, "the sample has a command before its first line of text");
    reply = await core.handle({op: "seek", sourceUri: line.sourceUri, line: line.startLine});
    assert.ok(reply.ok, problems(reply));
    reply = await core.handle({op: "seek", sourceUri: beforeLine.sourceUri, line: beforeLine.startLine});
    assert.equal(reply.ok, false);
    assert.equal(reply.needsStart, true, "start over, not play on");
    assert.deepEqual(reply.diagnostics, [], "no problem to show");
    reply = await core.handle({op: "apply"});
    assert.ok(reply.ok, problems(reply));
    reply = await core.handle({op: "seek", sourceUri: beforeLine.sourceUri, line: beforeLine.startLine});
    assert.ok(reply.ok, problems(reply));
    assert.equal(reply.startedOver, true, "the story's start, from a story just applied");
  } finally {
    await core.handle({op: "dispose"});
  }
});
