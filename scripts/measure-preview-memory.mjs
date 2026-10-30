// What the engine view (src/lib/preview) holds in memory on a project, and
// how long it takes to start and to take a text edit, without a browser:
// the page's side runs on this thread, the engine host (core.ts) in a Node
// worker, as it runs in a Web Worker in the Studio.
//
//   node --import ./tests/support/register.mjs scripts/measure-preview-memory.mjs \
//     --project <root with .prismatix/studio-preview> --runtime <dir of prismatix-preview.mjs> \
//     [--at Story/x.pxstory:12] [--runs 3] [--edits 3] [--idle-ms 7000] [--json] [--legacy --core <an older core.ts>]
//
// Prints, after each step and a full GC, the worker's JS heap, the Runtime
// IR it keeps (packed once idle), the bytes in the engine's file system
// (MEMFS, JS memory), the wasm linear memory, and this thread's heap (the
// page's). The renderer holds about their sum plus the Studio itself.

import {existsSync, readFileSync, rmSync, statSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import v8 from "node:v8";
import vm from "node:vm";
import {isMainThread, parentPort, Worker, workerData} from "node:worker_threads";
import {engineReadsFile} from "../src/lib/preview/story.ts";
import {decodeRuntimeIr, encodeRuntimeIr} from "../src/lib/story/sdk/runtime-binary.js";

// The page's side (runtime.ts gameFiles, storyFiles): what it sends for a build.
// --legacy: as the Studio did before the host fetched the story itself (the
// page read both texts with fs.read, kept them and posted them), with --core.
const kept = new Map();
const editedFile = (edit) => path.join(tmpdir(), `measure-preview-${process.pid}-${edit}.pxir`);
/**
 * A text edit, written before it is timed: the Runtime IR with one line's
 * text changed and the story's structure the same (the patch path). Binary
 * (revision 2) through the SDK's codec, JSON (revision 1) by its text.
 */
function prepareEdit(build, edit) {
  const source = readFileSync(path.join(build.output, build.runtimeIr));
  if (source[0] === 0x89) {
    const document = decodeRuntimeIr(source);
    let changed = false;
    const operations = document.operations.map((operation) => {
      if (changed || typeof operation.arguments.text !== "string") return operation;
      changed = true;
      const text = `${operation.arguments.text} (edit ${edit})`;
      return {...operation, text: operation.text === operation.arguments.text ? text : operation.text, arguments: {...operation.arguments, text}};
    });
    writeFileSync(editedFile(edit), encodeRuntimeIr({...document, operations}));
  } else {
    writeFileSync(editedFile(edit), source.toString("utf8").replace(/"text": "([^"]*)"/u, (_, line) => `"text": "${line} (edit ${edit})"`));
  }
}
async function gameRequest(build, {edit = 0, legacy = false} = {}) {
  const url = (file, sha) => `${pathToFileURL(file).href}?v=${sha}`;
  const sha = (file) => build.files.find((item) => item.path === file)?.sha256 ?? "";
  const runtimeIrPath = edit ? editedFile(edit) : path.join(build.output, build.runtimeIr);
  if (legacy) {
    const read = (file) => JSON.parse(JSON.stringify({content: readFileSync(file, "utf8")})).content;
    const runtimeIr = read(runtimeIrPath);
    const sourceMap = read(path.join(build.output, build.sourceMap));
    kept.set(build.output, {runtimeIr, sourceMap});
    const files = build.files.map((file) => ({path: file.path, sha256: file.sha256, url: url(path.join(build.output, file.path), file.sha256)}));
    return {op: "load", files, runtimeIr, sourceMap};
  }
  const files = build.files.filter((file) => engineReadsFile(file.path))
    .map((file) => ({path: file.path, sha256: file.sha256, url: url(path.join(build.output, file.path), file.sha256)}));
  const irSha = `${sha(build.runtimeIr)}${edit ? `-edit-${edit}` : ""}`;
  return {op: "load", files,
    runtimeIr: {path: build.runtimeIr, sha256: irSha, url: url(runtimeIrPath, irSha)},
    sourceMap: {path: build.sourceMap, sha256: sha(build.sourceMap), url: url(path.join(build.output, build.sourceMap), sha(build.sourceMap))}};
}
function retained() {
  let bytes = 0;
  for (const game of kept.values()) for (const text of Object.values(game)) bytes += text.length * (/[^\u0000-\u00ff]/u.test(text) ? 2 : 1);
  return bytes;
}

const mb = (bytes) => Math.round(bytes / 1048576 * 10) / 10;

v8.setFlagsFromString("--expose-gc");
const gc = vm.runInNewContext("gc");

function heap() {
  gc();
  gc();
  const stats = v8.getHeapStatistics();
  return {used: stats.used_heap_size, total: stats.total_heap_size, external: stats.external_memory ?? 0};
}

if (isMainThread) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : fallback;
  };
  const project = path.resolve(option("project", ""));
  const runtimeDir = path.resolve(option("runtime", ""));
  const at = option("at", "");
  const runs = Number(option("runs", "1"));
  const legacy = args.includes("--legacy");
  const edits = Number(option("edits", "1"));
  const idleMs = Number(option("idle-ms", "7000"));
  const core = path.resolve(option("core", path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "lib", "preview", "core.ts")));
  const output = path.join(project, ".prismatix", "studio-preview");
  const listing = JSON.parse(readFileSync(path.join(output, ".prismatix-output.json"), "utf8"));
  const files = Object.entries(listing.files)
    .filter(([, sha]) => sha !== "directory")
    .map(([file, sha256]) => ({path: file, sha256, size: statSync(path.join(output, file)).size}));
  const build = {ok: true, output: output.replaceAll("\\", "/"), runtimeIr: "Runtime/main.pxir", sourceMap: "Runtime/main.pxmap", files, generation: 1, diagnostics: [], elapsedMs: 0};
  const moduleText = readFileSync(path.join(runtimeDir, "prismatix-preview.mjs"), "utf8");
  const wasm = await WebAssembly.compile(readFileSync(path.join(runtimeDir, "prismatix-preview.wasm")));
  const [sourceUri, lineText] = at ? [at.slice(0, at.lastIndexOf(":")), at.slice(at.lastIndexOf(":") + 1)] : ["", "1"];

  const results = [];
  for (let run = 0; run < runs; run += 1) {
    const worker = new Worker(fileURLToPath(import.meta.url), {workerData: {runtimeDir, core}});
    let next = 1;
    const waiting = new Map();
    worker.on("message", (message) => {
      const resolve = waiting.get(message.id);
      waiting.delete(message.id);
      resolve?.(message);
    });
    worker.on("error", (error) => { console.error(error); process.exitCode = 1; });
    const ask = (request) => new Promise((resolve) => {
      const id = next++;
      waiting.set(id, resolve);
      worker.postMessage({id, request});
    });
    const stages = [];
    const note = (stage, reply, extra = {}) => {
      const main = heap();
      stages.push({stage, ms: Math.round(reply.ms), workerHeap: reply.stats.heap.used, story: reply.stats.story, memfs: reply.stats.memfs, wasm: reply.stats.wasm,
        mainHeap: main.used, inUse: reply.stats.inUse, inPlace: reply.reply?.inPlace, ...extra});
      if (reply.reply && !reply.reply.ok) console.error(`${stage}: ${reply.reply.error ?? JSON.stringify(reply.reply.diagnostics?.slice(0, 2))}`);
    };
    const started = performance.now();
    note("boot", await ask({op: "boot", moduleText, wasm, logical: {width: 1920, height: 1080}}));
    const load = await gameRequest(build, {legacy});
    note("load", await ask(load));
    note("apply", await ask({op: "apply"}));
    if (sourceUri) note("seek", await ask({op: "seek", sourceUri, line: Number(lineText)}));
    const coldMs = performance.now() - started;
    // Text edits: the same game, one line's text changed (the patch path).
    const editTimes = [];
    for (let edit = 1; edit <= edits; edit += 1) {
      prepareEdit(build, edit);
      const editStarted = performance.now();
      const edited = await gameRequest({...build, generation: 1 + edit}, {edit, legacy});
      note(`edit ${edit} load`, await ask(edited));
      note(`edit ${edit} apply`, await ask({op: "apply"}));
      editTimes.push(performance.now() - editStarted);
    }
    const editMs = editTimes.reduce((sum, ms) => sum + ms, 0) / Math.max(1, editTimes.length);
    // Idle past packDelayMs (core.ts): the host packs the Runtime IR it keeps.
    await new Promise((resolve) => setTimeout(resolve, idleMs));
    note("idle", await ask({op: "render"}));
    const main = retained();
    results.push({coldMs: Math.round(coldMs), editMs: Math.round(editMs), mainRetained: main, stages});
    await ask({op: "dispose"});
    await worker.terminate();
  }
  for (let edit = 1; edit <= edits; edit += 1) if (existsSync(editedFile(edit))) rmSync(editedFile(edit));
  if (args.includes("--json")) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    for (const [index, result] of results.entries()) {
      console.log(`run ${index + 1}: cold start ${result.coldMs} ms, text edit ${result.editMs} ms (mean), page keeps ${mb(result.mainRetained)} MB`);
      console.log("  stage           ms   worker heap   story   memfs    wasm   page heap   sum");
      for (const stage of result.stages) {
        const sum = stage.workerHeap + stage.story + stage.memfs + stage.wasm + stage.mainHeap;
        console.log(`  ${(stage.stage + (stage.inPlace ? "*" : "")).padEnd(13)} ${String(stage.ms).padStart(5)}   ${String(mb(stage.workerHeap)).padStart(9)}   ${String(mb(stage.story)).padStart(5)}   ${String(mb(stage.memfs)).padStart(5)}   ${String(mb(stage.wasm)).padStart(5)}   ${String(mb(stage.mainHeap)).padStart(9)}   ${mb(sum)}${stage.inUse ? `   (wasm in use ${mb(stage.inUse)})` : ""}`);
      }
    }
  }
} else {
  // The engine host, as worker.ts runs it.
  const fetchFile = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const href = String(url);
    if (!href.startsWith("file:")) return fetchFile(url, init);
    return new Response(readFileSync(fileURLToPath(href.split("?")[0])));
  };
  // Node imports neither blob: nor (for this module) data: URLs: import the same module from its file.
  let moduleUrl = "";
  const runtimeDir = workerData.runtimeDir;
  URL.createObjectURL = () => moduleUrl;
  URL.revokeObjectURL = () => {};
  const {PreviewCore} = await import(pathToFileURL(workerData.core).href);
  const core = new PreviewCore();
  const memfs = () => {
    const module = core.module;
    if (!module) return 0;
    let total = 0;
    const walk = (dir) => {
      let names;
      try { names = module.FS.readdir(dir); } catch { return; }
      for (const name of names) {
        if (name === "." || name === "..") continue;
        const full = `${dir}/${name}`;
        const node = module.FS.lookupPath(full).node;
        if (module.FS.isDir(node.mode)) walk(full);
        else total += node.usedBytes ?? node.contents?.length ?? 0;
      }
    };
    walk("/project");
    return total;
  };
  parentPort.on("message", async ({id, request}) => {
    if (request.op === "boot") moduleUrl = pathToFileURL(path.join(runtimeDir, "prismatix-preview.mjs")).href;
    const started = performance.now();
    const reply = await core.handle(request);
    const ms = performance.now() - started;
    // story: the Runtime IR bytes the host keeps, packed or not (ArrayBuffers, outside the heap).
    const stats = {heap: heap(), memfs: memfs(), wasm: core.module?.HEAPU8?.buffer.byteLength ?? 0, story: (core.story?.bytes?.byteLength ?? 0) + (core.story?.packed?.byteLength ?? 0),
      // malloc's bytes in use, from a module built with a heap probe (px_preview_heap_in_use).
      inUse: core.module?._px_preview_heap_in_use?.() ?? 0};
    parentPort.postMessage({id, reply: {...reply, events: reply.events.length}, ms, stats});
  });
  void workerData;
}
