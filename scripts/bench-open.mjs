// Measures opening a project in the Studio without a browser: the real bridge
// (bridge/server.ts, a child process) and the real project store
// (src/lib/project/store.ts) on this thread, with fetch limited to the five
// connections a page has left beside its event stream. It reports each
// milestone's time and every bridge call: how many of each method, the bytes
// sent and received, and the time spent.
//
//   node --import ./tests/support/register.mjs scripts/bench-open.mjs <project> [--runs 3] [--studio <checkout>] [--json]
//
// Milestones, as the Studio reaches them:
//   open       useProject.open() resolved: the workspace replaces Home;
//   scene      the first scene's text is in the store (the Story editor shows it);
//   stories    every Story file is in the store (the macro catalog, Flow, Cast);
//   validated  the first validation finished (the status bar's problem count).
// A bridge is started once and reused (warm, as when a second project opens);
// the first run is also reported on its own (cold: CLI and Story workers start).
// Settings go to a scratch home (USERPROFILE/HOME), never the user's own.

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
const root = path.resolve(argv.find((value, at) => !value.startsWith("--") && !argv[at - 1]?.startsWith("--")) ?? "");
const runs = Number(option("runs", 3));
const studio = path.resolve(option("studio", path.resolve(import.meta.dirname, "..")));
const asJson = argv.includes("--json");

// The bridge ------------------------------------------------------------------------
const home = path.join(process.env.TEMP ?? tmpdir(), "bench-open-home");
mkdirSync(home, {recursive: true});
const bridge = spawn(process.execPath, [path.join(studio, "bridge", "server.ts"), "--port", "0", "--token", "dev"], {
  env: {...process.env, USERPROFILE: home, HOME: home},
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

// A page's globals --------------------------------------------------------------------
const storage = new Map();
globalThis.window ??= globalThis;
globalThis.window.location = new URL(`${origin}/`);
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => void storage.set(key, String(value)),
  removeItem: (key) => void storage.delete(key),
};
globalThis.EventSource = class {
  addEventListener() {}
  close() {}
};

// Every bridge call, counted; at most five at a time (six per host, one is the event stream).
const calls = [];
const nativeFetch = globalThis.fetch;
let active = 0;
const queue = [];
const slot = () => (active < 5 ? (active += 1, Promise.resolve()) : new Promise((resolve) => queue.push(resolve)));
const release = () => {
  const next = queue.shift();
  if (next) next();
  else active -= 1;
};
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  const absolute = url.startsWith("/") ? `${origin}${url}` : url;
  const body = typeof init.body === "string" ? init.body : "";
  const method = absolute.includes("/rpc") ? JSON.parse(body).method : new URL(absolute).pathname;
  const queued = performance.now();
  await slot();
  const started = performance.now();
  try {
    const response = await nativeFetch(absolute, init);
    const bytes = await response.arrayBuffer();
    calls.push({method, sent: Buffer.byteLength(body), received: bytes.byteLength, ms: performance.now() - started, waited: started - queued, at: started});
    return new Response(bytes, {status: response.status, headers: response.headers});
  } finally {
    release();
  }
};

const load = (file) => import(pathToFileURL(path.join(studio, file)).href);
const {useProject, join} = await load("src/lib/project/store.ts");
const {loadTexts} = await load("src/lib/project/load-texts.ts");

/** The Story files the macro catalog reads (lib/extensions/stories.ts useProjectStories). */
function projectStories() {
  const {root: open, manifest, scenes, files} = useProject.getState();
  const result = new Set((manifest?.storyMacros ?? []).map((rel) => join(open, rel)));
  for (const scene of scenes) for (const source of Object.values(scene.sources)) result.add(source);
  for (const file of files) {
    if (file.kind !== "file" || !file.path.endsWith(".pxstory")) continue;
    const rel = file.path.slice(open.length + 1);
    if (!rel.startsWith(".") && !rel.includes("/.")) result.add(file.path);
  }
  return [...result];
}

async function waitFor(check, limitMs = 300_000) {
  const until = performance.now() + limitMs;
  while (!check()) {
    if (performance.now() > until) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function once() {
  calls.length = 0;
  useProject.getState().close();
  const started = performance.now();
  const marks = {};
  await useProject.getState().open(root);
  marks.open = performance.now() - started;
  // What mounts with the workspace: the Story editor's scene, the macro catalog's stories.
  const first = useProject.getState().scenes[0]?.path;
  const scene = first ? useProject.getState().loadText(first).then(() => (marks.scene = performance.now() - started)) : Promise.resolve();
  const stories = loadTexts(projectStories()).then(() => (marks.stories = performance.now() - started));
  await Promise.all([scene, stories]);
  await waitFor(() => useProject.getState().validation.state === "done" || useProject.getState().validation.state === "failed");
  marks.validated = performance.now() - started;
  // Let what the open started (recent projects, a late listing) finish before counting.
  await new Promise((resolve) => setTimeout(resolve, 300));
  const byMethod = new Map();
  for (const call of calls) {
    const entry = byMethod.get(call.method) ?? {method: call.method, count: 0, sent: 0, received: 0, ms: 0, maxMs: 0};
    entry.count += 1;
    entry.sent += call.sent;
    entry.received += call.received;
    entry.ms += call.ms;
    entry.maxMs = Math.max(entry.maxMs, call.ms);
    byMethod.set(call.method, entry);
  }
  const documents = Object.keys(useProject.getState().documents).length;
  const files = useProject.getState().files.length;
  return {marks, requests: calls.length, sent: calls.reduce((sum, call) => sum + call.sent, 0), received: calls.reduce((sum, call) => sum + call.received, 0),
    methods: [...byMethod.values()].sort((a, b) => b.received - a.received), documents, files};
}

const results = [];
try {
  for (let run = 0; run < runs; run += 1) results.push(await once());
} finally {
  useProject.getState().close();
  bridge.stdin.end();
  setTimeout(() => bridge.kill(), 4000).unref();
}

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const warm = results.slice(1).length > 0 ? results.slice(1) : results;
const summary = {
  project: root,
  cold: results[0],
  warm: {
    marks: Object.fromEntries(Object.keys(results[0].marks).map((key) => [key, median(warm.map((result) => result.marks[key]))])),
    requests: median(warm.map((result) => result.requests)),
    received: median(warm.map((result) => result.received)),
    sent: median(warm.map((result) => result.sent)),
  },
};
if (asJson) console.log(JSON.stringify(summary, null, 2));
else {
  const marks = (value) => Object.entries(value).map(([key, ms]) => `${key} ${Math.round(ms)} ms`).join(", ");
  console.log(`${root}: ${results[0].files} files listed, ${results[0].documents} documents read`);
  console.log(`cold: ${marks(results[0].marks)}; ${results[0].requests} requests, ${kb(results[0].sent)} sent, ${kb(results[0].received)} received`);
  console.log(`warm (median of ${warm.length}): ${marks(summary.warm.marks)}; ${summary.warm.requests} requests, ${kb(summary.warm.sent)} sent, ${kb(summary.warm.received)} received`);
  console.log("\nlast run, by method:");
  for (const entry of results.at(-1).methods) {
    console.log(`  ${entry.method.padEnd(22)} ${String(entry.count).padStart(4)} calls  ${kb(entry.received).padStart(10)} in  ${kb(entry.sent).padStart(10)} out  ${Math.round(entry.ms).toString().padStart(6)} ms total  ${Math.round(entry.maxMs).toString().padStart(5)} ms max`);
  }
}
process.exit(0);
