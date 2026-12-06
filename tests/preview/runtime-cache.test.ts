// The engine views' compiled WASM module (src/lib/preview/runtime.ts
// loadRuntime): fetched and compiled once per version of its files for the
// life of the page, shared by every view after the first (the same view
// mounted again, another workspace, another project on the same engine), and
// compiled while it downloads when the bridge serves it as application/wasm;
// its bytes are kept in Cache Storage for the next launch.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {setupHarness} from "../support/project-harness.ts";
import {settle} from "../support/fake-clock.ts";
import {compileResponse, compileStats, forgetRuntimes, loadRuntime, moduleCacheKey, PreviewUnavailable} from "../../src/lib/preview/runtime.ts";
import {protocolVersion, schemaRevision} from "../../src/lib/preview/protocol.ts";

const h = setupHarness();

/** The smallest valid module: the magic number and version. */
const emptyModule = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
const contract = {format: "PrismatiXPreviewContract", schemaRevision, protocolVersion, engineVersion: "0.1.0", surfaces: ["canvas", "memory"]};
let engineDir = "/engines/a";
let mtime = 1000;

/** The bridge's side: preview.runtime, the contract, and the module's bytes over GET /bridge/file. */
function serve(options: {contractText?: () => string} = {}) {
  const fetched: string[] = [];
  h.bridge.handle("preview.runtime", () => ({
    ok: true, dir: engineDir, module: `${engineDir}/prismatix-preview.mjs`, wasm: `${engineDir}/prismatix-preview.wasm`, contract,
    source: "engine-build", engineVersion: "0.1.0", moduleBytes: 20, wasmBytes: emptyModule.length, mtime,
  }));
  h.bridge.handle("fs.read", (params) => {
    if (String(params.path).endsWith("/preview-contract.json")) return {content: options.contractText?.() ?? JSON.stringify(contract)};
    throw Object.assign(new Error("ENOENT"), {code: "ENOENT"});
  });
  const rpc = globalThis.fetch;
  globalThis.fetch = (async (input: unknown, init?: unknown) => {
    const url = String(input);
    if (!url.includes("/file?")) return rpc(input as never, init as never);
    const path = decodeURIComponent(/[?&]path=([^&]*)/u.exec(url)![1]!);
    fetched.push(path);
    if (path.endsWith(".wasm")) return new Response(emptyModule, {headers: {"content-type": "application/wasm"}});
    return new Response("export default async () => ({});", {headers: {"content-type": "text/javascript"}});
  }) as typeof fetch;
  return fetched;
}

/** Runs `loadRuntime` to the end (its bridge calls wait on real macrotasks). */
async function load(root: string) {
  const loading = loadRuntime(root);
  loading.catch(() => undefined);
  await settle(40);
  return loading;
}

const wasmFetches = (fetched: string[]) => fetched.filter((path) => path.endsWith(".wasm")).length;

test("a second view, a view mounted again and another project on the same engine reuse the compiled module", async () => {
  engineDir = "/engines/reuse";
  const fetched = serve();
  const streamed = compileStats.streamed;
  const first = await load("/work/game");
  assert.ok(first.wasm instanceof WebAssembly.Module);
  assert.ok(first.ms > 0, "the first view pays for it");
  const again = await load("/work/game");
  const other = await load("/work/other-game");
  assert.equal(again.wasm, first.wasm, "the same compiled module");
  assert.equal(other.wasm, first.wasm);
  assert.equal(again.ms, 0, "cold only once");
  assert.equal(other.ms, 0);
  assert.equal(wasmFetches(fetched), 1, "the 18 MB file is fetched once");
  assert.equal(compileStats.streamed - streamed, 1, "and compiled once, while it downloads");
  assert.equal(h.bridge.callsTo("preview.runtime").length, 3, "each view still asks which files are current");
});

test("views starting together share one compile", async () => {
  engineDir = "/engines/together";
  const fetched = serve();
  const loads = [loadRuntime("/work/game"), loadRuntime("/work/game"), loadRuntime("/work/b")];
  await settle(40);
  const [a, b, c] = await Promise.all(loads);
  assert.equal(b.wasm, a.wasm);
  assert.equal(c.wasm, a.wasm);
  assert.equal(wasmFetches(fetched), 1);
});

test("rebuilt files are compiled again and the old module is let go", async () => {
  engineDir = "/engines/rebuilt";
  mtime = 1000;
  const fetched = serve();
  const first = await load("/work/game");
  mtime = 2000;
  const rebuilt = await load("/work/game");
  assert.notEqual(rebuilt.wasm, first.wasm);
  assert.ok(rebuilt.ms > 0);
  assert.equal(wasmFetches(fetched), 2);
  mtime = 1000;
  const back = await load("/work/game");
  assert.notEqual(back.wasm, first.wasm, "the old version was forgotten, not kept beside the new one");
});

test("a web view without streaming compilation compiles from the whole file", async () => {
  engineDir = "/engines/buffered";
  serve();
  const streaming = WebAssembly.compileStreaming;
  (WebAssembly as {compileStreaming?: unknown}).compileStreaming = undefined;
  try {
    const buffered = compileStats.buffered;
    const loaded = await load("/work/game");
    assert.ok(loaded.wasm instanceof WebAssembly.Module);
    assert.equal(compileStats.buffered - buffered, 1);
  } finally {
    WebAssembly.compileStreaming = streaming;
  }
});

test("files that no longer fit the Studio are refused, and are not kept", async () => {
  engineDir = "/engines/changed";
  let text = JSON.stringify({...contract, protocolVersion: protocolVersion + 1});
  const fetched = serve({contractText: () => text});
  await assert.rejects(load("/work/game"), (error) => error instanceof PreviewUnavailable && error.problem.kind === "protocol");
  text = JSON.stringify(contract);
  const loaded = await load("/work/game");
  assert.ok(loaded.ms > 0, "loaded afresh once the files fit");
  assert.equal(wasmFetches(fetched), 2);
});

test("a failed download is an error, not a module", async () => {
  await assert.rejects(compileResponse(new Response("gone", {status: 404})), /404/u);
  await assert.rejects(compileResponse(new Response(new Uint8Array([1, 2, 3]), {headers: {"content-type": "application/wasm"}})), WebAssembly.CompileError);
});

test("the bridge serves the module as application/wasm, so it compiles while it downloads", async () => {
  const {mimeType} = await import("../../bridge/mime.ts");
  assert.equal(mimeType("/engine/out/prismatix-preview.wasm"), "application/wasm");
  assert.equal(mimeType("/engine/out/PRISMATIX-PREVIEW.WASM"), "application/wasm");
});

/** Cache Storage as the WebView has it, in memory: one store per name, entries by URL. */
class MemoryCache {
  readonly entries = new Map<string, {bytes: ArrayBuffer; headers: [string, string][]}>();
  async match(key: string) {
    const entry = this.entries.get(String(key));
    return entry ? new Response(entry.bytes.slice(0), {headers: entry.headers}) : undefined;
  }
  async put(key: string, response: Response) {
    this.entries.set(String(key), {bytes: await response.arrayBuffer(), headers: [...response.headers]});
  }
  async keys() {
    return [...this.entries.keys()].map((url) => ({url}));
  }
  async delete(key: string | {url: string}) {
    return this.entries.delete(typeof key === "string" ? key : key.url);
  }
}

function withCacheStorage(run: (store: MemoryCache) => Promise<void>) {
  return async () => {
    const store = new MemoryCache();
    const globals = globalThis as Record<string, unknown>;
    globals.caches = {open: async (name: string) => (name === "prismatix-preview-modules" ? store : new MemoryCache())};
    try {
      await run(store);
    } finally {
      delete globals.caches;
    }
  };
}

test("the next launch compiles the copy kept in Cache Storage instead of fetching the module again", withCacheStorage(async (store) => {
  engineDir = "/engines/kept";
  mtime = 1000;
  const fetched = serve();
  await load("/work/game");
  await settle(10);
  assert.equal(wasmFetches(fetched), 1);
  assert.equal(store.entries.size, 1, "a copy is kept");
  const key = [...store.entries.keys()][0]!;
  assert.ok(!key.includes("token") && !key.includes("127.0.0.1"), "under the files' version, not the bridge's address");
  assert.equal(key, moduleCacheKey({wasm: `${engineDir}/prismatix-preview.wasm`, wasmBytes: emptyModule.length, mtime}));
  // A new launch: nothing compiled in this page yet.
  forgetRuntimes();
  const kept = compileStats.kept;
  const next = await load("/work/game");
  assert.ok(next.wasm instanceof WebAssembly.Module);
  assert.equal(wasmFetches(fetched), 1, "the module's bytes came from the kept copy");
  assert.equal(compileStats.kept - kept, 1);
}));

test("a rebuilt module replaces its kept copy; a damaged copy is dropped and fetched again", withCacheStorage(async (store) => {
  engineDir = "/engines/kept-rebuilt";
  mtime = 1000;
  const fetched = serve();
  await load("/work/game");
  await settle(10);
  mtime = 3000;
  forgetRuntimes();
  await load("/work/game");
  await settle(10);
  assert.equal(wasmFetches(fetched), 2);
  assert.deepEqual([...store.entries.keys()], [moduleCacheKey({wasm: `${engineDir}/prismatix-preview.wasm`, wasmBytes: emptyModule.length, mtime})], "only the new version is kept");
  // The kept bytes are damaged (a disk error): the bridge's module is used, and kept instead.
  const key = [...store.entries.keys()][0]!;
  store.entries.set(key, {bytes: new Uint8Array([9, 9, 9]).buffer, headers: [["content-type", "application/wasm"]]});
  forgetRuntimes();
  const loaded = await load("/work/game");
  await settle(10);
  assert.ok(loaded.wasm instanceof WebAssembly.Module);
  assert.equal(wasmFetches(fetched), 3);
  assert.equal(new Uint8Array(store.entries.get(key)!.bytes).length, emptyModule.length, "the good bytes are kept again");
}));

test("without Cache Storage (or when it fails) the module comes from the bridge as before", async () => {
  engineDir = "/engines/no-storage";
  const fetched = serve();
  const globals = globalThis as Record<string, unknown>;
  globals.caches = {open: async () => Promise.reject(new Error("SecurityError"))};
  try {
    const loaded = await load("/work/game");
    assert.ok(loaded.wasm instanceof WebAssembly.Module);
    assert.equal(wasmFetches(fetched), 1);
  } finally {
    delete globals.caches;
  }
});
