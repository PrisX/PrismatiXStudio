// One game build at a time per project (bridge/run-gate.ts, through cli.run in
// bridge/methods.ts). The installed-app test found Play's first run being
// stopped half-way while it copied the Player, and the next run started at
// once and failed on the output the first one still held. Here a stand-in
// CLI holds a lock folder while it "builds", like the engine's output lock:
// a second run of the same project waits until the first has started its
// Player, a run the Studio stopped is waited for until it has ended, a run
// of another project never waits, and a run whose Player is up holds nothing
// (`--reuse-only` and `--prepare` work beside an open game).
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, test} from "node:test";
import {methods} from "../../bridge/methods.ts";
import {holding, runGate} from "../../bridge/run-gate.ts";

// `run <root> [--build-ms N] [--then-play] [--fail-if-locked]`: takes the lock, "builds",
// releases it, and with --then-play prints the run.player start record and stays (a game).
const cliSource = `
const {mkdirSync, rmdirSync, appendFileSync} = require("node:fs");
const path = require("node:path");
const args = process.argv.slice(2);
const root = args[1];
const value = (name, fallback) => { const at = args.indexOf(name); return at >= 0 ? Number(args[at + 1]) : fallback; };
const lock = path.join(root, ".prismatix", ".output.lock");
const log = (line) => appendFileSync(path.join(root, "runs.log"), line + "\\n");
const locking = !args.includes("--no-lock");
try { if (locking) mkdirSync(lock); }
catch {
  log("locked " + process.pid);
  console.log(JSON.stringify({severity: "error", code: "PXCLI1301", message: "Run failed", details: "Error: Output is locked by another publication (or an interrupted process): " + root}));
  process.exit(1);
}
log("build " + process.pid);
setTimeout(() => {
  if (locking) rmdirSync(lock);
  if (!args.includes("--then-play")) { log("done " + process.pid); process.exit(0); }
  console.log(JSON.stringify({event: "run.player", phase: "start", code: "PXCLI1313", pid: process.pid}));
  log("play " + process.pid);
  setTimeout(() => {}, 60_000);
}, value("--build-ms", 600));
`;

const roots: string[] = [];
after(async () => {
  for (const root of roots) await rm(root, {recursive: true, force: true});
});

async function project() {
  const root = await mkdtemp(path.join(tmpdir(), "studio-run-gate-"));
  roots.push(root);
  trustProject(root);
  const dist = path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src");
  await mkdir(dist, {recursive: true});
  await mkdir(path.join(root, ".prismatix"));
  await writeFile(path.join(dist, "cli.js"), cliSource);
  return root;
}

type Event = {event: string; data: Record<string, unknown>};
const events: Event[] = [];
const context = {emit: (event: string, data: Record<string, unknown>) => void events.push({event, data})};
const run = (root: string, args: string[]) =>
  (methods["cli.run"] as (params: object, context: object) => Promise<{id: string}>)({projectRoot: root, args: [args[0]!, root, ...args.slice(1)]}, context);
const kill = (id: string) => (methods["proc.kill"] as (params: object, context: object) => Promise<boolean>)({id}, context);

async function until(check: () => boolean, ms = 10_000) {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
const exitOf = (id: string) => events.find((item) => item.event === "proc.exit" && item.data.id === id)?.data.code;
const ended = (id: string) => events.some((item) => item.event === "proc.exit" && item.data.id === id);
const runsLog = async (root: string) => (await readFile(path.join(root, "runs.log"), "utf8").catch(() => "")).trim().split("\n").map((line) => line.split(" ")[0]);

test("a second run of the project waits until the first has started its Player, and never finds the output locked", async () => {
  const root = await project();
  const first = await run(root, ["run", "--dev", "--keep-open", "--json", "--then-play", "--build-ms", "700"]);
  const started = Date.now();
  // Asked while the first is still building: the call answers once that build is over.
  const second = await run(root, ["run", "--dev", "--reuse-only", "--json", "--build-ms", "50"]);
  assert.ok(Date.now() - started >= 500, "the second run waited for the first build");
  await until(() => ended(second.id));
  assert.equal(exitOf(second.id), 0);
  assert.deepEqual(await runsLog(root), ["build", "play", "build", "done"]);
  await kill(first.id);
  await until(() => ended(first.id));
  assert.equal(holding(root), 0);
});

test("a run the Studio stopped holds the project until it has ended", async () => {
  const root = await project();
  // Ignores a polite stop for a while, as a run copying a large Player may (a forced
  // stop leaves no time to release a lock: that one is the engine's to take over, so none here).
  const slowStop = `process.on("SIGTERM", () => {}); ${cliSource}`;
  await writeFile(path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src", "cli.js"), slowStop);
  const first = await run(root, ["run", "--dev", "--keep-open", "--json", "--no-lock", "--build-ms", "900"]);
  await new Promise((resolve) => setTimeout(resolve, 150));
  await kill(first.id);
  const second = await run(root, ["run", "--dev", "--keep-open", "--json", "--no-lock", "--build-ms", "50"]);
  // The second started only after the first had ended.
  assert.ok(ended(first.id), "the stopped run ended before the next one started");
  await until(() => ended(second.id));
  assert.equal(exitOf(second.id), 0);
});

test("an open game holds nothing, and another project never waits", async () => {
  const root = await project();
  const other = await project();
  const game = await run(root, ["run", "--dev", "--keep-open", "--json", "--then-play", "--build-ms", "100"]);
  await until(() => holding(root) === 0);
  const started = Date.now();
  const elsewhere = await run(other, ["run", "--dev", "--keep-open", "--json", "--build-ms", "50"]);
  const reload = await run(root, ["run", "--dev", "--reuse-only", "--json", "--build-ms", "50"]);
  assert.ok(Date.now() - started < 400, "neither run waited");
  await until(() => ended(elsewhere.id) && ended(reload.id));
  assert.equal(exitOf(reload.id), 0);
  await kill(game.id);
  await until(() => ended(game.id));
});

test("the wait is bounded: past it the run starts and the CLI says what holds the output", async () => {
  const root = await project();
  const waitMs = runGate.waitMs;
  runGate.waitMs = 200;
  try {
    const first = await run(root, ["run", "--dev", "--keep-open", "--json", "--build-ms", "1500"]);
    // The first holds the output before the second asks: on a busy computer it may take longer than the wait to start.
    await until(() => existsSync(path.join(root, ".prismatix", ".output.lock")));
    const second = await run(root, ["run", "--dev", "--keep-open", "--json"]);
    await until(() => ended(second.id));
    assert.equal(exitOf(second.id), 1);
    const output = events.filter((item) => item.event === "proc.output" && item.data.id === second.id).map((item) => item.data.chunk).join("");
    assert.match(output, /Output is locked/u);
    await kill(first.id);
    await until(() => ended(first.id));
  } finally {
    runGate.waitMs = waitMs;
  }
});
