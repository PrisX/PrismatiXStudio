// Measures getting the engine view's WASM module ready without a browser:
// the real bridge (a child process) finds and serves the Preview module, and
// src/lib/preview/runtime.ts loadRuntime fetches and compiles it on this
// thread, as the page does. Reports the first view (cold: fetch and compile),
// a second view of the same project (the view mounted again, another
// workspace's view) and a view of another project on the same engine.
//
//   node --import ./tests/support/register.mjs scripts/bench-preview-runtime.mjs \
//     --runtime <dir of prismatix-preview.wasm> <project> [<other project>] [--studio <checkout>] [--runs 3]
//
// Each run is a fresh process for the page's side (nothing compiled yet);
// V8 here compiles WebAssembly as Chromium's does (Liftoff first, optimized
// later in the background), so the numbers stand for the WebView's.

import {spawn} from "node:child_process";
import {mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {performance} from "node:perf_hooks";
import {pathToFileURL} from "node:url";

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
};
const positional = argv.filter((value, at) => !value.startsWith("--") && !argv[at - 1]?.startsWith("--"));
const [project, other = project] = positional.map((value) => path.resolve(value).replaceAll("\\", "/"));
const runtimeDir = path.resolve(option("runtime", ""));
const studio = path.resolve(option("studio", path.resolve(import.meta.dirname, "..")));

const home = path.join(process.env.TEMP ?? tmpdir(), "bench-preview-home");
mkdirSync(home, {recursive: true});
const bridge = spawn(process.execPath, [path.join(studio, "bridge", "server.ts"), "--port", "0", "--token", "dev"], {
  env: {...process.env, USERPROFILE: home, HOME: home, PRISMATIX_PREVIEW_DIR: runtimeDir},
  stdio: ["pipe", "pipe", "inherit"],
});
const port = await new Promise((resolve, reject) => {
  let out = "";
  bridge.stdout.setEncoding("utf8");
  bridge.stdout.on("data", (chunk) => {
    out += chunk;
    const match = /PRISMATIX_BRIDGE (\{.*\})/u.exec(out);
    if (match) resolve(JSON.parse(match[1]).port);
  });
  bridge.on("exit", (code) => reject(new Error(`The bridge exited (${code})`)));
});
const origin = `http://127.0.0.1:${port}`;
globalThis.window ??= globalThis;
globalThis.window.location = new URL(`${origin}/`);
globalThis.localStorage = {getItem: () => null, setItem() {}, removeItem() {}};
globalThis.EventSource = class { addEventListener() {} close() {} };
const nativeFetch = globalThis.fetch;
let fetchedBytes = 0;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url;
  const response = await nativeFetch(url.startsWith("/") ? `${origin}${url}` : url, init);
  fetchedBytes += Number(response.headers.get("content-length") ?? 0);
  return response;
};

const {loadRuntime, compileStats} = await import(pathToFileURL(path.join(studio, "src/lib/preview/runtime.ts")).href);
const time = async (root) => {
  const before = fetchedBytes;
  const started = performance.now();
  const runtime = await loadRuntime(root);
  return {ms: performance.now() - started, compiledMs: runtime.ms, bytes: fetchedBytes - before, module: runtime.wasm};
};
try {
  const first = await time(project);
  const again = await time(project);
  const elsewhere = await time(other);
  const how = compileStats ? (compileStats.streamed ? "streamed" : "buffered") : "buffered (no compileStats: before)";
  const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;
  console.log(JSON.stringify({
    first: {ms: Math.round(first.ms), fetched: mb(first.bytes), compile: how},
    sameProjectAgain: {ms: Math.round(again.ms), fetched: mb(again.bytes), sameModule: again.module === first.module},
    otherProject: {ms: Math.round(elsewhere.ms), fetched: mb(elsewhere.bytes), sameModule: elsewhere.module === first.module},
  }));
} finally {
  bridge.stdin.end();
  setTimeout(() => bridge.kill(), 3000).unref();
}
process.exit(0);
