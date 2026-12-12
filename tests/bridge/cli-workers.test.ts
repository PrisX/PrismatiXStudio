// cli.exec and cli.run run commands in long-lived CLI worker threads
// (bridge/cli-workers.ts) when the located CLI has `@prisx/prismatix-cli/api`, and
// in a process otherwise, with the same results, events and stop semantics.
// The workers import a fake CLI here (fixtures written to a temp folder); the
// parity test needs the engine's built CLI (PRISMATIX_ENGINE_ROOT) and is
// skipped without it.
// Run: pnpm test

import {trustProject} from "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, rm, utimes, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterEach, test} from "node:test";
import {limits, runsInWorker, stopCliWorkers, workerCount, workerHeaps} from "../../bridge/cli-workers.ts";
import {methods} from "../../bridge/methods.ts";

interface Event {
  event: string;
  data: Record<string, unknown>;
}
interface Exec {
  code: number | null;
  stdout: string;
  stderr: string;
  records: Record<string, unknown>[];
}

const defaults = {...limits};
afterEach(async () => {
  Object.assign(limits, defaults);
  await stopCliWorkers(200);
});

const exec = (projectRoot: string, args: string[], extra: {cwd?: string; timeoutMs?: number} = {}) =>
  (methods["cli.exec"] as (params: object, context: object) => Promise<Exec>)({projectRoot, args, ...extra}, {emit: () => {}});

function run(projectRoot: string, args: string[]) {
  const events: Event[] = [];
  const waiting: (() => void)[] = [];
  const context = {
    emit: (event: string, data: Record<string, unknown>) => {
      events.push({event, data});
      for (const wake of waiting.splice(0)) wake();
    },
  };
  const until = async (done: () => boolean) => {
    while (!done()) await new Promise<void>((resolve) => { waiting.push(resolve); });
  };
  return (methods["cli.run"] as (params: object, context: object) => Promise<{id: string}>)({projectRoot, args}, context).then(({id}) => ({
    id,
    events,
    exited: () => until(() => events.some((item) => item.event === "proc.exit")).then(() => events.find((item) => item.event === "proc.exit")!.data),
    output: (stream: string) => events.filter((item) => item.event === "proc.output" && item.data.stream === stream).map((item) => item.data.chunk).join(""),
  }));
}

const kill = (id: string) => (methods["proc.kill"] as (params: object, context: object) => Promise<boolean>)({id}, {emit: () => {}});

// The fake CLI ----------------------------------------------------------------

const apiSource = (tag: string) => `
import {threadId} from "node:worker_threads";
export const tag = ${JSON.stringify(tag)};
export async function runCommand(args, {cwd, onOutput, signal}) {
  const [command, value] = args;
  const wait = () => new Promise((resolve) => signal.addEventListener("abort", resolve, {once: true}));
  switch (command) {
    case "info":
      onOutput("stdout", "plain progress\\n" + JSON.stringify({via: "worker", tag, threadId, cwd, args}) + "\\n");
      onOutput("stderr", JSON.stringify({diagnostic: "from stderr"}) + "\\n");
      return {exitCode: 0};
    case "exit": return {exitCode: Number(value)};
    case "hang": onOutput("stdout", "started\\n"); await wait(); return {exitCode: 130};
    case "stubborn": onOutput("stdout", "started\\n"); await new Promise(() => {}); return {exitCode: 0};
    case "crash": process.exit(3);
    case "throw": throw new Error("boom");
    case "slow": await new Promise((resolve) => setTimeout(resolve, Number(value))); onOutput("stdout", JSON.stringify({via: "worker", threadId, cwd}) + "\\n"); return {exitCode: 0};
    case "garbage": {
      // Leaves about 200 MB of garbage behind, like a validate of a large project.
      let held = [];
      for (let at = 0; at < 200; at += 1) held.push(new Array(128 * 1024).fill(at));
      held = null;
      onOutput("stdout", JSON.stringify({via: "worker", threadId}) + "\\n");
      return {exitCode: 0};
    }
    default: return {exitCode: 2};
  }
}
`;

const cliSource = `
process.stdout.write(JSON.stringify({via: "process", args: process.argv.slice(2), cwd: process.cwd()}) + "\\n");
process.exit(Number(process.argv[3] ?? 0));
`;

/** A project whose node_modules holds a fake CLI; `api` null leaves the api out (a CLI older than it). */
async function fakeProject(api: string | null = apiSource("v1")): Promise<{root: string; api: string; dist: string}> {
  const root = await mkdtemp(path.join(tmpdir(), "studio-cli-worker-"));
  trustProject(root);
  const dist = path.join(root, "node_modules", "@prisx", "prismatix-cli", "dist", "src");
  await mkdir(dist, {recursive: true});
  await writeFile(path.join(dist, "cli.js"), cliSource);
  if (api !== null) await writeFile(path.join(dist, "api.js"), api);
  await writeFile(path.join(root, "node_modules", "@prisx", "prismatix-cli", "package.json"), JSON.stringify({name: "@prisx/prismatix-cli", version: "0.1.0"}));
  return {root, api: path.join(dist, "api.js"), dist};
}

const lastRecord = (result: Exec) => result.records.find((record) => "via" in record)!;

async function waitFor(done: () => boolean | Promise<boolean>, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await done())) {
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function withProject<T>(api: string | null, body: (project: Awaited<ReturnType<typeof fakeProject>>) => Promise<T>): Promise<T> {
  const project = await fakeProject(api);
  try {
    return await body(project);
  } finally {
    await stopCliWorkers(200);
    await rm(project.root, {recursive: true, force: true});
  }
}

// Which commands run where -------------------------------------------------------

test("only commands that start native programs run in a process", () => {
  for (const args of [["validate", "p", "--json"], ["ids", "p", "--check"], ["add", "scene", "x"], ["build", "p"], ["run", "p", "--dev", "--prepare", "--json"], ["run", "p", "--dev", "--reuse-only", "--at", "main:3", "--json"], ["extension", "types", "a"]])
    assert.equal(runsInWorker(args), true, args.join(" "));
  for (const args of [["dev", "p"], ["dev", "p", "--once"], ["run", "p", "--dev", "--json"], ["run", "p", "--dev", "--at", "main:3"], ["run", "p", "--dev", "--keep-open", "--json"], ["run", "p", "--dev", "--reuse"], ["test", "j"], ["publish", "web", "--serve"], [], ["--json", "validate"]])
    assert.equal(runsInWorker(args), false, args.join(" "));
});

// Running in a worker ------------------------------------------------------------

test("cli.exec runs in a worker thread that later calls reuse", () => withProject(apiSource("v1"), async ({root}) => {
  const other = await mkdtemp(path.join(tmpdir(), "studio-cli-cwd-"));
  try {
    const first = await exec(root, ["info", "a"]);
    assert.equal(first.code, 0);
    // stdout records, then stderr records, as parseNdjson read the two streams.
    assert.deepEqual(first.records.map((record) => Object.keys(record)[0]), ["via", "diagnostic"]);
    assert.equal(first.stdout.startsWith("plain progress\n"), true);
    assert.equal(first.stderr, '{"diagnostic":"from stderr"}\n');
    const record = lastRecord(first);
    assert.equal(record.via, "worker");
    assert.equal(path.resolve(String(record.cwd)), path.resolve(root));

    // Another working directory is passed to the command; the worker's own never changes.
    const second = await exec(root, ["info", "b"], {cwd: other});
    assert.equal(lastRecord(second).threadId, record.threadId);
    assert.equal(path.resolve(String(lastRecord(second).cwd)), path.resolve(other));
    assert.equal(workerCount(), 1);
    assert.equal((await exec(root, ["exit", "7"])).code, 7);
  } finally {
    await rm(other, {recursive: true, force: true});
  }
}));

test("cli.exec calls overlap on the workers", () => withProject(apiSource("v1"), async ({root}) => {
  const results = await Promise.all(Array.from({length: 6}, (_, at) => exec(root, ["slow", String(60 + at)])));
  assert.deepEqual(results.map((result) => result.code), [0, 0, 0, 0, 0, 0]);
  // At most two workers took the six calls.
  assert.equal(new Set(results.map((result) => lastRecord(result).threadId)).size <= limits.maxWorkers, true);
  assert.equal(workerCount() <= limits.maxWorkers, true);
}));

test("a quick command is not sent to a worker that is still loading", () => withProject(apiSource("v1"), async ({root}) => {
  const warm = lastRecord(await exec(root, ["info"])).threadId;
  const hung = await run(root, ["hang"]);
  while (!hung.output("stdout").includes("started")) await new Promise((resolve) => setTimeout(resolve, 10));
  // The loaded worker has a command, yet it takes this one; another worker starts for the next burst.
  assert.equal(lastRecord(await exec(root, ["info"])).threadId, warm);
  assert.equal(workerCount(), 2);
  await kill(hung.id);
  await hung.exited();
}));

test("cli.run streams the command's output as proc events", () => withProject(apiSource("v1"), async ({root}) => {
  const started = await run(root, ["info", "x"]);
  assert.deepEqual(await started.exited(), {id: started.id, code: 0, signal: null});
  assert.equal(started.events[0]!.event, "proc.start");
  assert.deepEqual(Object.keys(started.events[0]!.data).sort(), ["args", "id", "label", "started"]);
  assert.equal(started.events[0]!.data.label, "info");
  assert.equal(started.output("stdout").includes('"via":"worker"'), true);
  assert.equal(started.output("stderr"), '{"diagnostic":"from stderr"}\n');
  assert.equal(started.events.at(-1)!.event, "proc.exit");
  assert.deepEqual(await (methods["proc.list"] as () => Promise<unknown[]>)(), []);

  const failing = await run(root, ["exit", "5"]);
  assert.equal((await failing.exited()).code, 5);
}));

// Stopping -------------------------------------------------------------------------

test("proc.kill aborts a command and keeps its worker", () => withProject(apiSource("v1"), async ({root}) => {
  const before = lastRecord(await exec(root, ["info"])).threadId;
  const hung = await run(root, ["hang"]);
  while (!hung.output("stdout").includes("started")) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal((await (methods["proc.list"] as () => Promise<{id: string}[]>)()).some((item) => item.id === hung.id), true);
  assert.equal(await kill(hung.id), true);
  assert.deepEqual(await hung.exited(), {id: hung.id, code: 130, signal: null});
  assert.equal(await kill(hung.id), false);
  assert.equal(lastRecord(await exec(root, ["info"])).threadId, before);
}));

test("a command that ignores the stop request is ended with its worker, which is replaced", () => withProject(apiSource("v1"), async ({root}) => {
  limits.stopGraceMs = 150;
  const before = lastRecord(await exec(root, ["info"])).threadId;
  const stuck = await run(root, ["stubborn"]);
  while (!stuck.output("stdout").includes("started")) await new Promise((resolve) => setTimeout(resolve, 10));
  await kill(stuck.id);
  assert.deepEqual(await stuck.exited(), {id: stuck.id, code: null, signal: "SIGKILL"});
  const after = lastRecord(await exec(root, ["info"])).threadId;
  assert.notEqual(after, before);
}));

test("cli.exec stops a command at its timeout and answers with what it printed", () => withProject(apiSource("v1"), async ({root}) => {
  const result = await exec(root, ["hang"], {timeoutMs: 150});
  assert.equal(result.code, null);
  assert.equal(result.stdout, "started\n");
  limits.stopGraceMs = 150;
  assert.equal((await exec(root, ["stubborn"], {timeoutMs: 100})).code, null);
  assert.equal((await exec(root, ["exit", "0"])).code, 0);
}));

// Failure ------------------------------------------------------------------------------

test("a worker that crashes fails its commands clearly and is replaced", () => withProject(apiSource("v1"), async ({root}) => {
  limits.maxWorkers = 1;
  const first = lastRecord(await exec(root, ["info"])).threadId;
  const running = await run(root, ["hang"]);
  while (!running.output("stdout").includes("started")) await new Promise((resolve) => setTimeout(resolve, 10));
  const crashed = await exec(root, ["crash"]);
  assert.equal(crashed.code, -1);
  assert.match(crashed.stderr, /CLI worker stopped unexpectedly \(exit code 3\) while running "crash"/u);
  // The command that was running on the same worker fails the same way.
  assert.equal((await running.exited()).code, 1);
  assert.match(running.output("stderr"), /CLI worker stopped unexpectedly/u);
  const next = await exec(root, ["info"]);
  assert.equal(next.code, 0);
  assert.notEqual(lastRecord(next).threadId, first);
}));

test("a command that throws exits 1 with its error and leaves the worker alone", () => withProject(apiSource("v1"), async ({root}) => {
  const before = lastRecord(await exec(root, ["info"])).threadId;
  const result = await exec(root, ["throw"]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /boom/u);
  assert.equal(lastRecord(await exec(root, ["info"])).threadId, before);
}));

// Fallback to a process ------------------------------------------------------------------

test("a CLI without the api runs in a process", () => withProject(null, async ({root}) => {
  const result = await exec(root, ["exit", "4"]);
  assert.equal(result.code, 4);
  assert.equal(lastRecord(result).via, "process");
  assert.equal(workerCount(), 0);
  const started = await run(root, ["info"]);
  assert.equal((await started.exited()).code, 0);
  assert.equal(started.output("stdout").includes('"via":"process"'), true);
}));

test("a CLI whose api will not import runs in a process", () => withProject("throw new Error('cannot load');", async ({root}) => {
  const first = await exec(root, ["exit", "0"]);
  assert.equal(first.code, 0);
  assert.equal(lastRecord(first).via, "process");
  assert.equal(workerCount(), 0);
  // Not tried again until the CLI's files change.
  assert.equal(lastRecord(await exec(root, ["exit", "0"])).via, "process");
  assert.equal(workerCount(), 0);
}));

test("commands that start native programs run in a process even when the api exists", () => withProject(apiSource("v1"), async ({root}) => {
  assert.equal(lastRecord(await exec(root, ["dev", "0"])).via, "process");
  assert.equal(lastRecord(await exec(root, ["run", "0"])).via, "process");
  assert.equal(lastRecord(await exec(root, ["info"])).via, "worker");
}));

// Replacing workers -------------------------------------------------------------------

test("a worker is replaced when the CLI's files change", () => withProject(apiSource("v1"), async ({root, api, dist}) => {
  const first = lastRecord(await exec(root, ["info"]));
  assert.equal(first.tag, "v1");

  // A rebuild: new api code.
  await writeFile(api, apiSource("v2"));
  const later = new Date(Date.now() + 5000);
  await utimes(api, later, later);
  const second = lastRecord(await exec(root, ["info"]));
  assert.equal(second.tag, "v2");
  assert.notEqual(second.threadId, first.threadId);

  // A rebuild that left api.js alone still writes the build stamp.
  const same = lastRecord(await exec(root, ["info"]));
  assert.equal(same.threadId, second.threadId);
  await writeFile(path.join(dist, ".prismatix-source-stamp.json"), "{}");
  const stamped = lastRecord(await exec(root, ["info"]));
  assert.notEqual(stamped.threadId, second.threadId);
}));

test("a command running when the CLI changes finishes on its old worker, which then closes", () => withProject(apiSource("v1"), async ({root, api}) => {
  limits.maxWorkers = 1;
  const hung = await run(root, ["hang"]);
  while (!hung.output("stdout").includes("started")) await new Promise((resolve) => setTimeout(resolve, 10));
  await writeFile(api, apiSource("v2"));
  const later = new Date(Date.now() + 5000);
  await utimes(api, later, later);
  const fresh = lastRecord(await exec(root, ["info"]));
  assert.equal(fresh.tag, "v2");
  assert.equal(workerCount(), 2);
  await kill(hung.id);
  assert.equal((await hung.exited()).code, 130);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(workerCount(), 1);
}));

test("a worker is replaced after its command budget", () => withProject(apiSource("v1"), async ({root}) => {
  limits.maxCommands = 2;
  const threads = [];
  for (let at = 0; at < 5; at += 1) threads.push(lastRecord(await exec(root, ["info"])).threadId);
  assert.equal(threads[0], threads[1]);
  assert.notEqual(threads[1], threads[2]);
  assert.equal(threads[2], threads[3]);
  assert.notEqual(threads[3], threads[4]);
}));

test("a worker is replaced when its heap is still large once collected", () => withProject(apiSource("v1"), async ({root}) => {
  limits.maxHeapMb = 0;
  limits.collectMs = 0;
  const first = lastRecord(await exec(root, ["info"])).threadId;
  await waitFor(() => workerCount() === 0);
  assert.notEqual(lastRecord(await exec(root, ["info"])).threadId, first);
}));

test("a large heap right after a command is not a reason to replace the worker", () => withProject(apiSource("v1"), async ({root}) => {
  limits.maxHeapMb = 100;
  limits.collectMs = 0;
  const first = lastRecord(await exec(root, ["garbage"])).threadId;
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(lastRecord(await exec(root, ["info"])).threadId, first);
}));

test("a worker that goes idle hands the garbage of its last command back", () => withProject(apiSource("v1"), async ({root}) => {
  limits.collectMs = 50;
  limits.collectAboveMb = 32;
  const first = lastRecord(await exec(root, ["garbage"])).threadId;
  // Collected and returned to the system, not just freed inside the heap.
  await waitFor(async () => (await workerHeaps())[0]!.total < 64 * 1024 * 1024);
  // Still the same warm worker.
  assert.equal(lastRecord(await exec(root, ["info"])).threadId, first);
}));

test("a worker is not collected while it runs a command", () => withProject(apiSource("v1"), async ({root}) => {
  limits.collectMs = 0;
  limits.collectAboveMb = 0;
  await exec(root, ["garbage"]);
  // The collection was due at once; the command that started meanwhile runs undisturbed.
  const slow = exec(root, ["slow", "200"]);
  assert.equal(lastRecord(await slow).via, "worker");
  assert.equal(workerCount(), 1);
}));

test("an idle worker is closed, and the next command starts another", () => withProject(apiSource("v1"), async ({root}) => {
  limits.idleMs = 100;
  const first = lastRecord(await exec(root, ["info"])).threadId;
  assert.equal(workerCount(), 1);
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(workerCount(), 0);
  const next = lastRecord(await exec(root, ["info"]));
  assert.equal(next.via, "worker");
  assert.notEqual(next.threadId, first);
  assert.equal(workerCount(), 1);
}));

test("a busy worker is not closed for being idle", () => withProject(apiSource("v1"), async ({root}) => {
  limits.idleMs = 150;
  await exec(root, ["info"]);
  const first = lastRecord(await exec(root, ["slow", "300"])).threadId;
  assert.equal(lastRecord(await exec(root, ["info"])).threadId, first);
}));

test("the idle time starts again with every command", () => withProject(apiSource("v1"), async ({root}) => {
  limits.idleMs = 500;
  const first = lastRecord(await exec(root, ["info"])).threadId;
  for (let at = 0; at < 4; at += 1) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(lastRecord(await exec(root, ["info"])).threadId, first);
  }
}));

// The engine's own CLI ------------------------------------------------------------------

const studio = path.resolve(import.meta.dirname, "..", "..");
const engine = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(studio, "..", "PrismatiXEngine"), path.resolve(studio, "..", "..", "PrismatiXEngine")]
  .filter((root): root is string => !!root)
  .find((root) => existsSync(path.join(root, "packages", "cli", "dist", "src", "api.js")));

function parseNdjson(text: string) {
  const records: unknown[] = [];
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      records.push(JSON.parse(trimmed));
    } catch {
      // Plain text between records.
    }
  }
  return records;
}

test("validate in a worker returns what the CLI process returns", {skip: engine ? false : "the engine's built CLI is not here (set PRISMATIX_ENGINE_ROOT to a built PrismatiXEngine checkout)"}, async () => {
  // validate keeps a Story cache in <project>/.prismatix/cache, and a later
  // run that finds it reports "Reusing Story cache". So every run gets a
  // project of its own that no run has touched: deleting the cache between
  // runs instead is not reliable on Windows, where a file just written can
  // stay "delete pending" while a scanner still has it open (ENOTEMPTY).
  // Only the project's own path differs between runs.
  const parent = await mkdtemp(path.join(tmpdir(), "studio-cli-parity-"));
  const saved = process.env.PRISMATIX_ENGINE_ROOT;
  process.env.PRISMATIX_ENGINE_ROOT = engine!;
  let projects = 0;
  const freshProject = async () => {
    const root = path.join(parent, `mini-${++projects}`);
    await mkdir(path.join(root, "Story"), {recursive: true});
    await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "Mini", id: "mini", defaultLocale: "zh-TW", resolution: {width: 1280, height: 720}}));
    await writeFile(path.join(root, "Story", "main.pxstory"), "Hello.\n");
    // The bridge runs a project's commands only once it is trusted (bridge/trust.ts).
    trustProject(root);
    return root;
  };
  /** The run's text with its project path (as written, and as JSON escapes it) replaced. */
  const general = (text: string, root: string) => text.replaceAll(JSON.stringify(root).slice(1, -1), "<root>").replaceAll(root, "<root>");
  try {
    const cli = path.join(engine!, "packages", "cli", "dist", "src", "cli.js");
    const processRoot = await freshProject();
    const child = spawn(process.execPath, [cli, "validate", processRoot, "--json"], {cwd: processRoot, env: {...process.env, FORCE_COLOR: "0", NO_COLOR: "1"}, stdio: ["ignore", "pipe", "pipe"], windowsHide: true});
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    stdout = general(stdout, processRoot);
    stderr = general(stderr, processRoot);
    assert.match(stdout, /"valid":true/u);

    // Twice: the second run reuses the worker the first one started.
    for (let run = 0; run < 2; run += 1) {
      const root = await freshProject();
      const worker = await exec(root, ["validate", root, "--json"]);
      assert.equal(worker.code, code);
      assert.equal(general(worker.stdout, root), stdout);
      assert.equal(general(worker.stderr, root), stderr);
      assert.deepEqual(parseNdjson(general(`${worker.stdout}\n${worker.stderr}`, root)), [...parseNdjson(stdout), ...parseNdjson(stderr)]);
    }
    assert.equal(workerCount(), 1);
  } finally {
    if (saved === undefined) delete process.env.PRISMATIX_ENGINE_ROOT;
    else process.env.PRISMATIX_ENGINE_ROOT = saved;
    await stopCliWorkers(200);
    // Cleanup of a temp folder must not fail the test for the same reason.
    await rm(parent, {recursive: true, force: true, maxRetries: 10, retryDelay: 100}).catch(() => undefined);
  }
});
