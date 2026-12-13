import {nameEncodings, restoreBackup, writeBackup} from "./backup.ts";
import {spawn, type ChildProcess} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync, watch, type FSWatcher} from "node:fs";
import {copyFile, cp, mkdir, mkdtemp, readFile, realpath, rename, rmdir, stat} from "node:fs/promises";
import {homedir, platform, tmpdir} from "node:os";
import path from "node:path";
import {importAllowed, noteCreate} from "./import-guard.ts";
import {pathToFileURL} from "node:url";
import {fileAccess} from "./access.ts";
import {assertProjectCodeAllowed, projectCliPath, projectIdentity, projectTrustInfo, settingsFilePath} from "./trust.ts";
import {cliEnvironment, startCliJob, warmCliWorker} from "./cli-workers.ts";
import {syncedFolderOf} from "./cloud-sync.ts";
import {createPhaseWatcher} from "./create-progress.ts";
import {cliRecords} from "./ndjson.ts";
import {applyEngineRefs, carriedEngine, engineRefsOf, npmBesideNode, type CarriedEngine} from "./engine-refs.ts";
import {writeLauncher} from "./launcher.ts";
import {gatedCommand, runEnded, runOutput, runStarted, runStopping, waitForProject} from "./run-gate.ts";
import {writeAtomic} from "./atomic.ts";
import {engineIdentity} from "./engine-identity.ts";
import {listDirectory} from "./list.ts";
import {readText} from "./text-stream.ts";
import {moveToTrash} from "./trash.ts";
import {syncBeforeCommand, syncStoryData} from "./story-data.ts";
import {feedChange, feedWatching, isIgnoredWatchPath} from "./watch-feed.ts";
import {applicationInvocation, launchesCode, openInvocation, pickWindowsExecutable, programInvocation, safeBrowserUrl, type Invocation} from "./shell-safety.ts";

/** Backups and restores running now, by the job id the page gave them (project.cancelBackup). */
const backupJobs = new Map<string, AbortController>();

async function withBackupJob<T>(job: unknown, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const id = typeof job === "string" && job ? job : null;
  if (id) backupJobs.set(id, controller);
  try {
    return await run(controller.signal);
  } finally {
    if (id && backupJobs.get(id) === controller) backupJobs.delete(id);
  }
}

export {writeAtomic};

export interface BridgeContext {
  emit(event: string, data: unknown): void;
}

type Handler = (params: never, context: BridgeContext) => unknown;

const studioRoot = path.resolve(import.meta.dirname, "..");
// PRISMATIX_STUDIO_SETTINGS_DIR moves the settings elsewhere (tests keep theirs apart from the real ones).
const settingsFile = settingsFilePath();
const isWindows = platform() === "win32";

export function toPosix(value: string) {
  return value.replaceAll("\\", "/");
}

function requireAbsolute(value: unknown, name = "path"): string {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw Object.assign(new Error(`${name} must be an absolute path`), {code: "bad-path"});
  return path.normalize(value);
}

/** `file` is `root` or below it (path.relative ignores case on Windows). */
function isInside(file: string, root: string): boolean {
  const relative = path.relative(root, file);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function binaryElsewhere(encoding: string | undefined, where: string) {
  if (encoding !== undefined && encoding !== "utf8") throw Object.assign(new Error(`fs.read/fs.write carry UTF-8 text only; binary files are ${where}`), {code: "binary-route"});
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
}

/** SHA-256 of text as UTF-8, hex; the UI hashes the text it last loaded or saved the same way. */
export function textHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// Writes to one file run one after another, so a check of what is on disk
// and the write that follows it are never interleaved with another write.
const fileQueues = new Map<string, Promise<unknown>>();

export function serializedByFile<T>(file: string, run: () => Promise<T>): Promise<T> {
  const key = isWindows ? file.toLowerCase() : file;
  const previous = fileQueues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(run);
  const settled = next.catch(() => undefined);
  fileQueues.set(key, settled);
  void settled.then(() => {
    if (fileQueues.get(key) === settled) fileQueues.delete(key);
  });
  return next;
}

export async function uniqueDestination(file: string) {
  if (!existsSync(file)) return file;
  const extension = path.extname(file);
  const stem = file.slice(0, file.length - extension.length);
  for (let index = 2; ; index += 1) {
    const candidate = `${stem}-${index}${extension}`;
    if (!existsSync(candidate)) return candidate;
  }
}

// Projects ------------------------------------------------------------------

const manifestNames = ["prismatix.json", "project.pxproject"];

async function detectProject(start: string) {
  let directory = start;
  try {
    if ((await stat(start)).isFile()) directory = path.dirname(start);
  } catch {
    return null;
  }
  for (;;) {
    for (const name of manifestNames) {
      const candidate = path.join(directory, name);
      if (existsSync(candidate)) {
        fileAccess.allow(directory);
        return {root: toPosix(directory), manifest: toPosix(candidate), kind: name};
      }
    }
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

// A Studio built with the engine inside (scripts/bundle-engine.mjs) carries
// <resources>/engine: tools/ holds an installed CLI for when no project or
// engine checkout has one, packages/ the npm tarballs `prismatix create`
// installs into a new project (PRISMATIX_PACKAGES), so nothing has to come
// from a registry that does not have this version.
const bundledEngine = path.join(studioRoot, "engine");
const bundledCli = path.join(bundledEngine, "tools", "node_modules", "@prisx", "prismatix-cli", "dist", "src", "cli.js");
if (existsSync(path.join(bundledEngine, "packages")) && !process.env.PRISMATIX_PACKAGES)
  process.env.PRISMATIX_PACKAGES = path.join(bundledEngine, "packages");

/**
 * The engine's npm tarballs this Studio carries, as its engine names them
 * (engine-refs.ts carriedEngine: engine/tools/package.json, never a listing
 * of the folder); null without a bundled engine.
 */
function carried(): Promise<CarriedEngine | null> {
  return carriedEngine(bundledEngine);
}

/** Runs a program to its end; its output (stdout and stderr together) and exit code. */
function runToEnd(program: string, args: string[], cwd: string, timeoutMs: number): Promise<{code: number | null; output: string}> {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, {cwd, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]});
    let output = "";
    const take = (chunk: Buffer) => {
      output = (output + chunk.toString("utf8")).slice(-64_000);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve({code, output});
    });
  });
}

function engineRootCandidates(settings: StudioSettings) {
  return [
    process.env.PRISMATIX_ENGINE_ROOT,
    settings.engineRoot,
    path.resolve(studioRoot, "..", "PrismatiXEngine"),
    path.resolve(studioRoot, "..", "..", "PrismatiXEngine"),
  ].filter((value): value is string => typeof value === "string" && value.length > 0);
}

/**
 * The engine the Studio itself runs when a project has none of its own: an
 * engine checkout first (built: its CLI's dist), else the engine the Studio
 * carries. What comes with that engine (its official extension packs,
 * methods-official.ts) is read from here.
 */
export async function studioEngine(): Promise<{root: string; kind: "checkout" | "bundled"} | null> {
  const settings = await readJson<StudioSettings>(settingsFile, {});
  const checkout = engineRootCandidates(settings).find((candidate) => existsSync(path.join(candidate, "packages", "cli", "dist", "src", "cli.js")));
  if (checkout) return {root: path.resolve(checkout), kind: "checkout"};
  return existsSync(bundledCli) ? {root: bundledEngine, kind: "bundled"} : null;
}

// A project's own CLI (node_modules/@prisx/prismatix-cli) is the project's code: it
// runs only for a project the author trusted and chose to run with its own
// engine (bridge/trust.ts). Every other project gets the Studio's engine.

async function locateCli(projectRoot?: string) {
  const settings = await readJson<StudioSettings>(settingsFile, {});
  if (projectRoot) {
    const local = projectCliPath(projectRoot);
    if (local) {
      const trust = await projectTrustInfo(projectRoot);
      // Its own engine is the one it pins: it may hand commands on to it (it is the same).
      if (trust.state === "trusted" && trust.engine === "project") return {cli: toPosix(local), source: "project" as const, sdk: sdkEntry(projectRoot), delegate: true};
    }
  }
  for (const engine of engineRootCandidates(settings)) {
    const cli = path.join(engine, "packages", "cli", "dist", "src", "cli.js");
    if (existsSync(cli)) {
      const sdk = path.join(engine, "packages", "authoring-sdk", "dist", "src", "index.js");
      return {cli: toPosix(cli), source: "engine" as const, engineRoot: toPosix(engine), sdk: existsSync(sdk) ? toPosix(sdk) : null};
    }
  }
  if (existsSync(bundledCli)) {
    const sdk = path.join(bundledEngine, "tools", "node_modules", "@prisx", "prismatix-authoring-sdk", "dist", "src", "index.js");
    return {cli: toPosix(bundledCli), source: "engine" as const, engineRoot: toPosix(bundledEngine), sdk: existsSync(sdk) ? toPosix(sdk) : null};
  }
  return {cli: null, source: null, sdk: null};
}

function sdkEntry(projectRoot: string) {
  const local = path.join(projectRoot, "node_modules", "@prisx", "prismatix-authoring-sdk", "dist", "src", "index.js");
  return existsSync(local) ? toPosix(local) : null;
}

/**
 * Every CLI command but `create` loads the project's screens, tests and
 * extension scripts: it runs only for a trusted project (bridge/trust.ts).
 */
async function assertCommandAllowed(params: {projectRoot?: string; cwd?: string; args: string[]}) {
  // `create` makes a new folder from the Studio's own engine; it runs no project's code.
  if (params.args?.[0] === "create" && !params.projectRoot) {
    noteCreate(params.args, params.cwd && path.isAbsolute(params.cwd) ? params.cwd : undefined);
    return;
  }
  // `import <format> <source> <project>` converts another engine's scripts and media into files
  // (Story, characters, a report): it does not load or run the project's code, and with no
  // projectRoot the Studio's own CLI runs it without delegating. Only into a folder `create` just
  // made in the same flow (import-guard.ts): an existing project is opened, and trusted, first.
  if (params.args?.[0] === "import" && !params.projectRoot && importAllowed(params.args, params.cwd && path.isAbsolute(params.cwd) ? params.cwd : undefined)) return;
  await assertProjectCodeAllowed(params.projectRoot ? requireAbsolute(params.projectRoot, "projectRoot") : undefined, {
    cwd: params.cwd && path.isAbsolute(params.cwd) ? params.cwd : undefined,
    args: params.args ?? [],
    findProject: async (from) => (await detectProject(from))?.root ?? null,
  });
}

// Processes -----------------------------------------------------------------

// A command runs in a CLI worker thread (cli-workers.ts) when its CLI offers
// the API and the command does not start native programs; otherwise `node
// cli.js` runs it in a process, as every command did before. Output, exit and
// stop look the same either way.

interface Running {
  id: string;
  args: string[];
  started: number;
  /** Asks the command to stop (a worker: abort, then terminate; a process: kill it and what it started). */
  stop(): void;
}
const processes = new Map<string, Running>();
let processCounter = 0;

type LocatedCli = {cli: string; sdk?: string | null; delegate?: boolean};

function killProcess(child: ChildProcess) {
  if (isWindows && child.pid) spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {windowsHide: true});
  else child.kill("SIGTERM");
}

/**
 * The folder each `create <name>` run makes (cwd/name) and whether it was
 * there before the run started: project.discardCreated may move it to the
 * trash once the run is over, and only when the run made it. The most recent
 * `maxCreates` runs are kept.
 */
interface CreateRun {
  folder: string;
  existed: boolean;
  running: boolean;
}
const creates = new Map<string, CreateRun>();
const maxCreates = 20;

/** How discarded folders reach the trash; tests replace it so nothing lands in the real one. */
export const trashing = {move: moveToTrash};

/** The folder `create <name>` makes from `cwd`: a plain name only (no path, no `..`). */
function createdFolder(args: readonly string[], cwd: string): string | null {
  const name = args[0] === "create" ? args[1] : undefined;
  if (typeof name !== "string" || name === "" || name === "." || name === ".." || name.startsWith("-") || /[\\/:]/u.test(name)) return null;
  return path.join(cwd, name);
}

function startCli(located: LocatedCli, args: string[], cwd: string, context: BridgeContext, label?: string, projectRoot?: string) {
  const id = `p${++processCounter}`;
  const running: Running = {id, args, started: Date.now(), stop: () => undefined};
  processes.set(id, running);
  // A game build holds its project until its Player starts or it ends (run-gate.ts).
  const gated = projectRoot !== undefined && gatedCommand(args);
  if (gated) runStarted(id, projectRoot);
  const folder = createdFolder(args, cwd);
  if (folder) {
    creates.set(id, {folder, existed: existsSync(folder), running: true});
    while (creates.size > maxCreates) creates.delete(creates.keys().next().value!);
  }
  context.emit("proc.start", {id, args, label: label ?? args[0], started: running.started});
  // A create run says which step it is on (create-progress.ts): New project shows it.
  const phases = folder ? createPhaseWatcher() : null;
  if (phases) context.emit("proc.phase", {id, phase: "template", at: running.started});
  const output = (stream: "stdout" | "stderr", chunk: string) => {
    if (gated) runOutput(id, chunk);
    context.emit("proc.output", {id, stream, chunk});
    const phase = stream === "stderr" ? phases?.push(chunk) : null;
    if (phase) context.emit("proc.phase", {id, phase, at: Date.now()});
  };
  const exit = (code: number | null, signal: NodeJS.Signals | null) => {
    processes.delete(id);
    if (gated) runEnded(id);
    const create = creates.get(id);
    if (create) create.running = false;
    context.emit("proc.exit", {id, code, signal});
  };
  const asProcess = () => {
    const child = spawn(process.execPath, [located.cli, ...args], {
      cwd,
      env: cliEnvironment(located.delegate),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    running.stop = () => killProcess(child);
    readText(child.stdout, (chunk) => output("stdout", chunk));
    readText(child.stderr, (chunk) => output("stderr", chunk));
    child.on("error", (error) => output("stderr", `${error.message}
`));
    child.on("close", exit);
  };
  const job = startCliJob(located, args, cwd, output);
  if (!job) {
    asProcess();
    return id;
  }
  let stopped = false;
  running.stop = () => {
    stopped = true;
    job.abort();
  };
  job.done.then((outcome) => {
    if (outcome.kind === "exit") exit(outcome.code, null);
    else if (outcome.kind === "killed") exit(null, "SIGKILL");
    // The api would not load after all.
    else if (stopped) exit(null, "SIGTERM");
    else asProcess();
  }, (error: Error) => {
    output("stderr", `${error.message}
`);
    exit(1, null);
  });
  return id;
}

export async function execCli(located: LocatedCli, args: string[], cwd: string, timeoutMs = 300_000) {
  let stdout = "";
  let stderr = "";
  const job = startCliJob(located, args, cwd, (stream, text) => {
    if (stream === "stdout") stdout += text;
    else stderr += text;
  });
  if (job) {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      job.abort();
    }, timeoutMs);
    try {
      const outcome = await job.done;
      if (outcome.kind !== "unavailable")
        return {code: outcome.kind === "exit" && !timedOut ? outcome.code : null, stdout, stderr};
    } catch (error) {
      // Like a process that could not run: the call answers, with what it printed.
      return {code: -1, stdout, stderr: `${stderr}${(error as Error).message}`};
    } finally {
      clearTimeout(timer);
    }
  }
  return execProcess(located.cli, args, cwd, timeoutMs, located.delegate);
}

function execProcess(cli: string, args: string[], cwd: string, timeoutMs: number, delegate?: boolean) {
  return new Promise<{code: number | null; stdout: string; stderr: string}>((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd,
      env: cliEnvironment(delegate),
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    readText(child.stdout, (chunk) => (stdout += chunk));
    readText(child.stderr, (chunk) => (stderr += chunk));
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({code, stdout, stderr});
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({code: -1, stdout, stderr: stderr + error.message});
    });
  });
}

// Shell ---------------------------------------------------------------------

/** `shown` for a program whose own window should appear: Explorer obeys windowsHide and opens invisibly. */
function detached(command: string, args: string[], options: {shown?: boolean} = {}) {
  return launch({command, args}, options);
}

/**
 * Starts a program and lets it run on its own. Never through a shell: see
 * shell-safety.ts. With `wait`, resolves once the launcher exits, true when
 * it succeeded (the ShellExecute script fails for a file that cannot open).
 */
function launch(invocation: Invocation, options: {shown?: boolean; wait?: boolean; cwd?: string} = {}) {
  return new Promise<boolean>((resolve) => {
    const child = spawn(invocation.command, invocation.args, {
      detached: !options.wait,
      stdio: "ignore",
      windowsHide: !options.shown,
      windowsVerbatimArguments: invocation.verbatim ?? false,
      cwd: options.cwd,
      env: invocation.env ? {...process.env, ...invocation.env} : process.env,
    });
    child.on("error", () => resolve(false));
    if (options.wait) {
      const timer = setTimeout(() => resolve(true), 15_000);
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve(code === 0);
      });
    } else {
      child.on("spawn", () => {
        child.unref();
        resolve(true);
      });
    }
  });
}

/** Opens a file, folder, program or URL with what the system uses for it; a program starts in its own folder. */
async function openWithDefault(target: string) {
  let cwd: string | undefined;
  const info = path.isAbsolute(target) ? await stat(target).catch(() => null) : null;
  // A program, script or shortcut is never run from here: it is shown in its folder (shell-safety.ts).
  if (path.isAbsolute(target) && launchesCode(target, platform(), info?.isFile() ? info.mode : undefined)) {
    await revealInFolder(target);
    return {revealed: true};
  }
  if (path.isAbsolute(target)) cwd = info?.isDirectory() ? target : path.dirname(target);
  return launch(openInvocation(target, platform(), {cwd}), {wait: isWindows});
}

function revealInFolder(target: string) {
  if (isWindows) return detached("explorer", [`/select,${target}`], {shown: true});
  if (platform() === "darwin") return detached("open", ["-R", target]);
  return detached("xdg-open", [path.dirname(target)]);
}

/** The image or audio editor chosen in Preferences; any other program is refused. */
async function chosenApplication(application: unknown): Promise<string> {
  const settings = await readJson<StudioSettings>(settingsFile, {});
  const chosen = [settings.imageApp, settings.audioApp].filter((value): value is string => typeof value === "string" && path.isAbsolute(value));
  const same = (a: string, b: string) => isWindows ? path.normalize(a).toLowerCase() === path.normalize(b).toLowerCase() : path.normalize(a) === path.normalize(b);
  const match = typeof application === "string" ? chosen.find((value) => same(value, application)) : undefined;
  if (!match) throw Object.assign(new Error("Only the image or audio editor chosen in Preferences can open files"), {code: "not-allowed"});
  return path.normalize(match);
}

const editorCommands: Record<string, {command: string; goto: (file: string, line?: number, column?: number) => string[]}> = {
  vscode: {command: "code", goto: (file, line, column) => line ? ["-g", `${file}:${line}:${column ?? 1}`] : [file]},
  cursor: {command: "cursor", goto: (file, line, column) => line ? ["-g", `${file}:${line}:${column ?? 1}`] : [file]},
  windsurf: {command: "windsurf", goto: (file, line, column) => line ? ["-g", `${file}:${line}:${column ?? 1}`] : [file]},
  zed: {command: "zed", goto: (file, line, column) => [line ? `${file}:${line}:${column ?? 1}` : file]},
  sublime: {command: "subl", goto: (file, line, column) => [line ? `${file}:${line}:${column ?? 1}` : file]},
  webstorm: {command: "webstorm", goto: (file, line) => line ? ["--line", String(line), file] : [file]},
};

async function which(command: string) {
  const finder = isWindows ? "where" : "which";
  const result = await new Promise<string>((resolve) => {
    const child = spawn(finder, [command], {stdio: ["ignore", "pipe", "ignore"], windowsHide: true});
    let out = "";
    readText(child.stdout, (chunk) => (out += chunk));
    child.on("close", () => resolve(out.trim()));
    child.on("error", () => resolve(""));
  });
  if (isWindows) return pickWindowsExecutable(result);
  return result.split(/\r?\n/u)[0] || null;
}

// Watchers ------------------------------------------------------------------

interface ProjectWatch {
  /** False while the watch is lost and waiting to be made again. */
  readonly active: boolean;
  close(): void;
}

const watchers = new Map<string, ProjectWatch>();
// A reloaded window never says goodbye, so watchers of projects opened earlier
// would pile up (each one a recursive watch over thousands of files). Only the
// most recently opened projects keep theirs.
const maxWatchers = 2;

/** Tuning, exported so tests can shorten it. */
export const watchRetry = {
  /** Wait before the first attempt to watch a lost project again; it doubles up to `maxMs`. */
  firstMs: 1000,
  maxMs: 30_000,
  /**
   * Attempts before giving up; opening the project again starts a new watch.
   * They count across losses: a watch that comes back and fails again (Linux
   * out of inotify watches) is not tried forever.
   */
  attempts: 12,
  /** A watch that has stayed up this long since it came back has its attempts again. */
  healthyMs: 60_000,
};

type WatchFunction = (root: string, options: {recursive: boolean}, listener: (event: string, filename: string | Buffer | null) => void) => FSWatcher;

/**
 * A recursive watch of a project folder, reported as `fs.change` events and
 * to the watch feed. A watch can fail while it runs (the folder is removed or
 * renamed, the system runs out of watch handles): that is reported once as
 * `fs.watchState` {root, state: "lost", code, message}, and the watch is made
 * again once the folder is back (`restored`) or given up after
 * `watchRetry.attempts` tries (`stopped`). Changes made while it was lost are
 * unknown, so the feed is told everything may have changed.
 */
export function watchProject(root: string, id: string, context: BridgeContext, watchFolder: WatchFunction = watch): ProjectWatch {
  const pending = new Map<string, NodeJS.Timeout>();
  let watcher: FSWatcher | null = null;
  let retry: NodeJS.Timeout | undefined;
  let healthy: NodeJS.Timeout | undefined;
  let attempts = 0;
  let closed = false;
  const report = (state: "lost" | "restored" | "stopped", error?: NodeJS.ErrnoException) =>
    context.emit("fs.watchState", {root: id, state, ...(error ? {code: error.code ?? "failed", message: error.message} : {})});
  const changed = (event: string, filename: string | Buffer | null) => {
    // A watch whose folder was removed or renamed sees nothing more. On
    // Windows it does not fail either: it reports the folder itself, by its
    // full path, tens of thousands of times a second.
    if (event === "rename" && !existsSync(root)) {
      if (watcher) lost(watcher, Object.assign(new Error(`${id} was removed or renamed`), {code: "ENOENT"}));
      return;
    }
    // The Story worker's cached file stamps follow this same watch, as it
    // happens (the debounce below is for the page): it has none of its own.
    if (!filename) {
      feedChange(id, null);
      return;
    }
    const name = filename.toString();
    // The folder itself (named by its full path) is not a file in it.
    if (path.isAbsolute(name)) return;
    const relative = toPosix(name);
    // Like the listing, only the game's build output (`dist/` at the root) is skipped: an
    // extension's built Studio entry (`Extensions/<name>/dist/studio.js`) must reload when rebuilt.
    // An atomic write's temporary file is skipped too: the rename that follows reports the real change.
    if (isIgnoredWatchPath(relative)) return;
    feedChange(id, relative);
    clearTimeout(pending.get(relative));
    pending.set(relative, setTimeout(() => {
      pending.delete(relative);
      const full = toPosix(path.join(root, relative));
      context.emit("fs.change", {root: id, path: full, exists: existsSync(full)});
    }, 120));
  };
  const open = () => {
    const next = watchFolder(root, {recursive: true}, changed);
    next.on("error", (error: NodeJS.ErrnoException) => lost(next, error));
    watcher = next;
  };
  const lost = (from: FSWatcher, error: NodeJS.ErrnoException) => {
    if (closed || watcher !== from) return;
    watcher = null;
    try {
      from.close();
    } catch {
      // Already closed by the failure.
    }
    // Until it is watched again, nothing says which files changed.
    feedWatching(id, false);
    process.stderr.write(`PrismatiX bridge: lost the watch of ${id}: ${error.message}\n`);
    report("lost", error);
    clearTimeout(healthy);
    again(error);
  };
  const again = (error: NodeJS.ErrnoException) => {
    if (attempts >= watchRetry.attempts) {
      closed = true;
      if (watchers.get(id) === handle) watchers.delete(id);
      report("stopped", error);
      return;
    }
    const delay = Math.min(watchRetry.firstMs * 2 ** attempts, watchRetry.maxMs);
    attempts += 1;
    retry = setTimeout(() => {
      retry = undefined;
      if (closed) return;
      try {
        open();
      } catch (failure) {
        again(failure as NodeJS.ErrnoException);
        return;
      }
      feedWatching(id, true);
      feedChange(id, null);
      report("restored");
      healthy = setTimeout(() => (attempts = 0), watchRetry.healthyMs);
      healthy.unref();
    }, delay);
    retry.unref();
  };
  const handle: ProjectWatch = {
    get active() {
      return watcher !== null;
    },
    close() {
      closed = true;
      clearTimeout(retry);
      clearTimeout(healthy);
      watcher?.close();
      watcher = null;
    },
  };
  // A folder that cannot be watched now fails the call.
  open();
  return handle;
}

// Settings --------------------------------------------------------------------

interface StudioSettings {
  engineRoot?: string;
  imageApp?: string;
  audioApp?: string;
  recentProjects?: {root: string; name: string; opened: number}[];
  [key: string]: unknown;
}

// File access (access.ts) --------------------------------------------------------

/** The bridge's own scratch folder: fs.tempFile and transfers of dropped files. */
export const bridgeTemporaryDirectory = path.join(tmpdir(), "prismatix-studio");

let settingsRoots: {at: number; roots: string[]} | null = null;

/** Folders GET /bridge/file always serves, besides those opened or granted this session. */
async function standingRoots(): Promise<string[]> {
  if (settingsRoots && Date.now() - settingsRoots.at < 2000) return settingsRoots.roots;
  const settings = await readJson<StudioSettings>(settingsFile, {});
  const roots = [
    studioRoot,
    bundledEngine,
    bridgeTemporaryDirectory,
    ...engineRootCandidates(settings),
    ...(settings.recentProjects ?? []).map((item) => item?.root).filter((root): root is string => typeof root === "string"),
    // Folders native extensions' user files are looked up in (relative ones are not servable).
    ...(process.env.PRISMATIX_NATIVE_USER_FILES ?? "").split(path.delimiter).filter((item) => path.isAbsolute(item)),
  ];
  settingsRoots = {at: Date.now(), roots};
  return roots;
}

/** Whether GET /bridge/file may serve `file`. */
export async function fileServable(file: string): Promise<boolean> {
  return fileAccess.allows(file) || fileAccess.allows(file, await standingRoots());
}

export const methods: Record<string, Handler> = {
  // The engine the Studio runs when a project has none of its own (a checkout first, else the bundled
  // one), described for the version check (src/lib/engine-match.ts); and the bundled engine, when there is one.
  "engine.identity": async () => {
    const settings = await readJson<StudioSettings>(settingsFile, {});
    const checkout = engineRootCandidates(settings).find((candidate) => existsSync(path.join(candidate, "packages", "cli", "dist", "src", "cli.js")));
    const bundled = existsSync(bundledCli) ? engineIdentity(bundledEngine, "bundled") : null;
    return {found: checkout ? engineIdentity(path.resolve(checkout), "checkout") : bundled, bundled};
  },
  "app.info": async () => {
    const settings = await readJson<StudioSettings>(settingsFile, {});
    const engine = engineRootCandidates(settings).find((candidate) => existsSync(path.join(candidate, "packages", "cli"))) ??
      (existsSync(bundledCli) ? bundledEngine : undefined);
    return {
      node: process.version,
      // The runtime the bridge, the CLI and the package managers share.
      nodePath: toPosix(process.execPath),
      nodeSource: process.env.PRISMATIX_NODE_SOURCE ?? "dev",
      platform: platform(),
      arch: process.arch,
      // The folders the CLI (which inherits this environment) searches first
      // for files native extensions need; relative ones are against its cwd.
      nativeUserFiles: (process.env.PRISMATIX_NATIVE_USER_FILES ?? "").split(path.delimiter).filter((item) => item.trim() !== "").map(toPosix),
      home: toPosix(homedir()),
      studioRoot: toPosix(studioRoot),
      engineRoot: engine ? toPosix(engine) : null,
      // The engine's npm tarballs a Studio with the engine inside carries, and which files in that folder they are
      // (`create` installs them; src/lib/ship/install.ts).
      ...await carried().then((engine) => ({packagesDir: engine?.directory ?? null, packages: engine?.files ?? []})),
      pathSeparator: path.sep,
    };
  },

  // No file yet is no settings; a file that cannot be read or parsed is an
  // error, so the page never takes it for empty and writes over it.
  "settings.read": async () => {
    let text: string;
    try {
      text = await readFile(settingsFile, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw Object.assign(new Error(`The Studio settings could not be read: ${(error as Error).message}`), {code: "settings-unreadable"});
    }
    try {
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a JSON object");
      return parsed as StudioSettings;
    } catch (error) {
      throw Object.assign(new Error(`The Studio settings file is not valid JSON: ${(error as Error).message}`), {code: "settings-unreadable"});
    }
  },
  "settings.write": async (params: {settings: StudioSettings}) => {
    await writeAtomic(settingsFile, `${JSON.stringify(params.settings, null, 2)}\n`);
    return true;
  },

  // Text only: bytes come from GET /bridge/file and go to PUT /bridge/fs/write
  // (bridge/transfer.ts), raw, never as base64 inside JSON.
  "fs.read": async (params: {path: string; encoding?: string}) => {
    binaryElsewhere(params.encoding, "read with GET /bridge/file");
    return {content: await readFile(requireAbsolute(params.path), "utf8")};
  },
  "fs.readMany": async (params: {paths: string[]}) => {
    const result: Record<string, string | null> = {};
    await Promise.all(params.paths.map(async (item) => {
      try {
        result[item] = await readFile(requireAbsolute(item), "utf8");
      } catch {
        result[item] = null;
      }
    }));
    return result;
  },
  // `expectedHash` (textHash of the text the editor last loaded or saved)
  // makes the write conditional: when the file on disk has changed since,
  // nothing is written and the call fails with `conflict`. A file that is
  // gone is written again.
  "fs.write": async (params: {path: string; content: string; encoding?: string; expectedHash?: string}) => {
    binaryElsewhere(params.encoding, "written with PUT /bridge/fs/write");
    const file = requireAbsolute(params.path);
    return serializedByFile(file, async () => {
      if (typeof params.expectedHash === "string") {
        const current = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (current !== null && textHash(current) !== params.expectedHash)
          throw Object.assign(new Error(`${toPosix(file)} changed on disk since it was loaded`), {code: "conflict"});
      }
      await writeAtomic(file, params.content);
      const info = await stat(file);
      return {mtime: info.mtimeMs, size: info.size};
    });
  },
  "fs.list": async (params: {path: string; recursive?: boolean; depth?: number; hidden?: boolean}) =>
    listDirectory(requireAbsolute(params.path), params.recursive ?? false, params.depth ?? 32, params.hidden ?? false),
  "fs.stat": async (params: {path: string}) => {
    try {
      const info = await stat(requireAbsolute(params.path));
      return {exists: true, kind: info.isDirectory() ? "directory" : "file", size: info.size, mtime: info.mtimeMs};
    } catch {
      return {exists: false};
    }
  },
  // Whether new projects can go into the folder: it is there and a folder can be made in it (a probe, removed at once).
  "fs.usableFolder": async (params: {path: string}) => {
    const folder = requireAbsolute(params.path);
    try {
      if (!(await stat(folder)).isDirectory()) return false;
      await rmdir(await mkdtemp(path.join(folder, ".prismatix-check-")));
      return true;
    } catch {
      return false;
    }
  },
  "fs.mkdir": async (params: {path: string}) => {
    await mkdir(requireAbsolute(params.path), {recursive: true});
    return true;
  },
  "fs.rename": async (params: {from: string; to: string}) => {
    const to = requireAbsolute(params.to, "to");
    if (existsSync(to)) throw Object.assign(new Error(`${to} already exists`), {code: "exists"});
    await mkdir(path.dirname(to), {recursive: true});
    await rename(requireAbsolute(params.from, "from"), to);
    return {path: toPosix(to)};
  },
  "fs.copy": async (params: {from: string; to: string}) => {
    const to = await uniqueDestination(requireAbsolute(params.to, "to"));
    await mkdir(path.dirname(to), {recursive: true});
    await cp(requireAbsolute(params.from, "from"), to, {recursive: true, errorOnExist: true});
    return {path: toPosix(to)};
  },
  // Nothing is deleted outright: removed files go to the project's trash.
  "fs.trash": async (params: {path: string; projectRoot: string}) => {
    const target = requireAbsolute(params.path);
    const root = requireAbsolute(params.projectRoot, "projectRoot");
    const relative = path.relative(root, target);
    if (relative.startsWith("..") || path.isAbsolute(relative)) throw Object.assign(new Error("Only project files can be trashed"), {code: "outside-project"});
    const stamp = new Date().toISOString().replaceAll(/[:.]/gu, "-");
    const destination = path.join(root, ".prismatix-studio", "trash", stamp, relative);
    await mkdir(path.dirname(destination), {recursive: true});
    await rename(target, destination);
    return {trashed: toPosix(destination)};
  },
  "fs.restore": async (params: {trashed: string; original: string}) => {
    const original = requireAbsolute(params.original, "original");
    await mkdir(path.dirname(original), {recursive: true});
    await rename(requireAbsolute(params.trashed, "trashed"), original);
    return true;
  },
  // Copy outside files (or folders) into the project, never overwriting.
  "fs.import": async (params: {sources: string[]; destination: string}) => {
    const destination = requireAbsolute(params.destination, "destination");
    await mkdir(destination, {recursive: true});
    const imported: {source: string; path: string}[] = [];
    for (const source of params.sources) {
      const from = requireAbsolute(source, "source");
      const to = await uniqueDestination(path.join(destination, path.basename(from)));
      const info = await stat(from);
      if (info.isDirectory()) await cp(from, to, {recursive: true});
      else await copyFile(from, to);
      imported.push({source: toPosix(from), path: toPosix(to)});
    }
    return imported;
  },
  // A fresh path outside any project for a file the page hands over (a
  // dropped .pxext in a browser session), written with PUT /bridge/fs/write.
  "fs.tempFile": async (params: {name: string}) => {
    const name = path.basename(String(params.name ?? "")).replace(/[^A-Za-z0-9._-]+/gu, "-").replace(/^[.-]+/u, "") || "file";
    const directory = path.join(bridgeTemporaryDirectory, `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
    await mkdir(directory, {recursive: true});
    return {path: toPosix(path.join(directory, name))};
  },
  "fs.watch": async (params: {root: string}, context) => {
    const root = requireAbsolute(params.root, "root");
    const id = toPosix(root);
    fileAccess.allow(root);
    const existing = watchers.get(id);
    if (existing?.active) {
      // Re-opened: move it to the newest position.
      watchers.delete(id);
      watchers.set(id, existing);
      return {id};
    }
    const wasLost = existing !== undefined;
    if (existing) {
      // Re-opened while its watch is lost: try again now instead of waiting.
      existing.close();
      watchers.delete(id);
      feedWatching(id, false);
    }
    while (watchers.size >= maxWatchers) {
      const [oldest, watcher] = watchers.entries().next().value!;
      watcher.close();
      watchers.delete(oldest);
      feedWatching(oldest, false);
    }
    let opened: ProjectWatch;
    try {
      opened = watchProject(root, id, context);
    } catch (error) {
      // The lost watch is closed and no other comes: the page must not wait for one.
      const failure = error as NodeJS.ErrnoException;
      if (wasLost) context.emit("fs.watchState", {root: id, state: "stopped", code: failure.code ?? "failed", message: failure.message});
      throw error;
    }
    watchers.set(id, opened);
    feedWatching(id, true);
    if (wasLost) {
      // What changed while it was lost is unknown (a Preview build made meanwhile is stale).
      feedChange(id, null);
      context.emit("fs.watchState", {root: id, state: "restored"});
    }
    return {id};
  },
  "fs.unwatch": async (params: {id: string}) => {
    watchers.get(params.id)?.close();
    watchers.delete(params.id);
    feedWatching(params.id, false);
    return true;
  },

  "project.detect": async (params: {path: string}) => detectProject(requireAbsolute(params.path)),
  // The cloud drive (OneDrive, iCloud Drive, Dropbox) that syncs `path`, or null (bridge/cloud-sync.ts).
  "fs.cloudSync": async (params: {path: string}) => {
    const folder = syncedFolderOf(requireAbsolute(params.path));
    return folder ? {provider: folder.provider, root: toPosix(folder.root)} : null;
  },
  // Whether the project holds code and whether the author trusted it (bridge/trust.ts).
  "project.trustState": async (params: {root: string; fresh?: boolean}) => {
    return projectTrustInfo(requireAbsolute(params.root, "root"));
  },
  // The launcher file that opens the project from the file manager (bridge/launcher.ts):
  // written unless the folder has one.
  "project.writeLauncher": async (params: {root: string}) => {
    const root = requireAbsolute(params.root, "root");
    if (!(await detectProject(root))) throw Object.assign(new Error("Only a project folder gets a launcher"), {code: "not-a-project"});
    return writeLauncher(root);
  },
  // Whether the project's engine packages point at the tarballs this Studio
  // carries, and what would change (bridge/engine-refs.ts).
  "project.engineRefs": async (params: {root: string}) => engineRefsOf(requireAbsolute(params.root, "root"), await carried()),
  // Points them there; with `version`, also when that changes the engine's
  // version, then updates the installed packages with npm. Trusted projects only.
  "project.relinkEngine": async (params: {root: string; version?: boolean}) => {
    const root = requireAbsolute(params.root, "root");
    if ((await projectTrustInfo(root)).state !== "trusted")
      throw Object.assign(new Error("The project is not trusted"), {code: "untrusted"});
    const plan = await engineRefsOf(root, await carried());
    if (plan.state === "version" && params.version !== true) return {plan, changed: false, installed: false, output: ""};
    const {needsInstall} = await applyEngineRefs(root, plan);
    if (!needsInstall) return {plan, changed: plan.state === "relink" || plan.state === "version", installed: false, output: ""};
    // A project .npmrc can point npm at another registry or proxy, which no flag
    // fully overrides: npm is not run, as the engine's CLI refuses `add`
    // (its packageManagerHazards); package.json and the lock already name the
    // new packages, so the author reviews the settings and runs npm install.
    if (existsSync(path.join(root, ".npmrc")))
      throw Object.assign(new Error(`${root} has its own package manager settings (.npmrc), which npm would follow; ` +
        "package.json now names the new engine packages: review them, then run `npm install --ignore-scripts` in the project folder"),
      {code: "package-settings", data: {files: [".npmrc"]}});
    // Not while a build or a stopping run uses the installed packages (bridge/run-gate.ts).
    await waitForProject(root);
    const npm = npmBesideNode();
    if (!npm) throw Object.assign(new Error("npm was not found beside the Studio's Node.js"), {code: "no-npm"});
    // Nothing in the project runs: no lifecycle scripts (the engine's packages need none).
    const result = await runToEnd(npm[0]!, [...npm.slice(1), "install", "--ignore-scripts", "--no-audit", "--no-fund"], root, 10 * 60_000);
    if (result.code !== 0)
      throw Object.assign(new Error(`npm install exited with ${result.code ?? "a signal"}`), {code: "install-failed", data: {output: result.output.slice(-8000)}});
    return {plan, changed: true, installed: true, output: result.output.slice(-8000)};
  },
  // The identity of the folder a create run made, so the Studio can trust a
  // project it made itself; null when the folder was there before the run.
  "project.createdIdentity": async (params: {processId: string}) => {
    const create = typeof params.processId === "string" ? creates.get(params.processId) : undefined;
    if (!create || create.running || create.existed) return null;
    return projectIdentity(create.folder);
  },
  // Takes back what a `create` run made (a project the author abandoned
  // half-way): its folder goes to the system trash, never deleted outright.
  // Only for a create run that has ended and whose folder it made itself.
  "project.discardCreated": async (params: {processId: string}) => {
    const create = typeof params.processId === "string" ? creates.get(params.processId) : undefined;
    if (!create) throw Object.assign(new Error("Only a folder made by a project create run can be discarded"), {code: "not-created"});
    if (create.running) throw Object.assign(new Error("The project is still being created"), {code: "still-running"});
    if (create.existed) throw Object.assign(new Error(`${toPosix(create.folder)} was there before it was created, so it is kept`), {code: "existed-before"});
    if (!existsSync(create.folder)) return {removed: false};
    await trashing.move(create.folder);
    creates.delete(params.processId);
    return {removed: true};
  },

  // Back up a project into one dated .zip (bridge/backup.ts): "full" for the
  // author (keys included, .git on request), "share" for others (no .git, no
  // keys, no per-user state). Never node_modules, caches, build output or
  // anything behind a link. `job` names the run for project.cancelBackup.
  "project.backup": async (params: {root: string; folder: string; project: string; kind?: string; includeGit?: boolean; fileLabel?: string; excludes?: string[]; job?: string}) => {
    const root = requireAbsolute(params.root, "root");
    if (!(await stat(path.join(root, "prismatix.json")).then(() => true, () => false)) &&
      !(await stat(path.join(root, "project.pxproject")).then(() => true, () => false))) {
      throw Object.assign(new Error("Only a project folder can be backed up"), {code: "not-a-project"});
    }
    const excludes = Array.isArray(params.excludes) ? params.excludes.filter((item): item is string => typeof item === "string") : [];
    return withBackupJob(params.job, (signal) => writeBackup({
      root, folder: requireAbsolute(params.folder, "folder"), project: String(params.project ?? path.basename(root)),
      kind: params.kind === "share" ? "share" : "full", includeGit: params.includeGit === true,
      fileLabel: typeof params.fileLabel === "string" && params.fileLabel.trim() ? params.fileLabel : undefined, extraExcludes: excludes, signal,
    }));
  },
  // Restore a backup into a new folder (never over an existing one). `trust`
  // only for a zip this Studio wrote from a trusted project (its hash on record).
  "project.restore": async (params: {zip: string; parent: string; name: string; encoding?: string; job?: string}) => {
    const encoding = nameEncodings.find((item) => item === params.encoding);
    const result = await withBackupJob(params.job, (signal) => restoreBackup({
      zip: requireAbsolute(params.zip, "zip"), parent: requireAbsolute(params.parent, "parent"), name: String(params.name ?? ""), encoding, signal,
    }));
    return {...result, identity: result.trust ? await projectIdentity(result.root) : null};
  },
  // Stops a backup or restore started with that `job`: what it wrote so far is removed.
  "project.cancelBackup": async (params: {job: string}) => {
    const job = typeof params.job === "string" ? backupJobs.get(params.job) : undefined;
    job?.abort();
    return {cancelled: !!job};
  },

  "cli.locate": async (params: {projectRoot?: string}) => {
    const located = await locateCli(params.projectRoot);
    // The first command of a project should not wait for a worker to start.
    if (located.cli) warmCliWorker({cli: located.cli, sdk: located.sdk, delegate: located.delegate});
    return located;
  },
  // Starts a CLI command and streams its output as proc.* events.
  "cli.run": async (params: {projectRoot?: string; cwd?: string; args: string[]; label?: string}, context) => {
    await assertCommandAllowed(params);
    const located = await locateCli(params.projectRoot);
    if (!located.cli) throw Object.assign(new Error("No PrismatiX CLI was found for this project"), {code: "no-cli"});
    const cwd = params.cwd ?? params.projectRoot ?? homedir();
    const projectRoot = params.projectRoot ? requireAbsolute(params.projectRoot, "projectRoot") : undefined;
    // A game build of this project still running (or ending after a stop) finishes first:
    // two runs would race for the same output and the second would find it locked.
    if (projectRoot && gatedCommand(params.args)) await waitForProject(projectRoot);
    // The Story's variables on screens and its notices: the runtime the Studio writes, up to date first.
    await syncBeforeCommand(projectRoot, params.args);
    const id = startCli({cli: located.cli, sdk: located.sdk, delegate: located.delegate}, params.args, cwd, context, params.label, projectRoot);
    return {id, source: located.source};
  },
  // Runs a CLI command to completion and returns its NDJSON records.
  "cli.exec": async (params: {projectRoot?: string; cwd?: string; args: string[]; timeoutMs?: number}) => {
    await assertCommandAllowed(params);
    const located = await locateCli(params.projectRoot);
    if (!located.cli) throw Object.assign(new Error("No PrismatiX CLI was found for this project"), {code: "no-cli"});
    await syncBeforeCommand(params.projectRoot ? requireAbsolute(params.projectRoot, "projectRoot") : undefined, params.args);
    const result = await execCli({cli: located.cli, sdk: located.sdk, delegate: located.delegate}, params.args, params.cwd ?? params.projectRoot ?? homedir(), params.timeoutMs);
    return {...result, records: cliRecords(result.stdout, result.stderr)};
  },
  // Writes the story-data runtime now (a notice or a variable on a screen was just added); `force`: even if nothing uses it yet.
  "storyData.sync": async (params: {projectRoot: string; force?: boolean}) => {
    const root = requireAbsolute(params.projectRoot, "projectRoot");
    // The Studio adds the extension to prismatix.json itself (it may have edits of its own to that file under way).
    return syncStoryData(root, {force: params.force === true, list: false});
  },
  "proc.kill": async (params: {id: string}) => {
    const running = processes.get(params.id);
    if (!running) return false;
    runStopping(params.id);
    running.stop();
    return true;
  },
  "proc.list": async () => [...processes.values()].map(({id, args, started}) => ({id, args, started})),

  // The Authoring SDK the project builds with, for schema and completions.
  "sdk.storySchema": async (params: {projectRoot?: string}) => {
    const located = await locateCli(params.projectRoot);
    if (!located.sdk) return null;
    const sdk = await import(pathToFileURL(located.sdk).href) as Record<string, unknown>;
    const completions = typeof sdk.storyCommandCompletions === "function" ? (sdk.storyCommandCompletions as () => unknown)() : null;
    const schema = typeof sdk.storyCommandSchema === "function" ? (sdk.storyCommandSchema as () => unknown)() : null;
    return {completions, schema, actorActions: sdk.storyActorActions ?? null, version: sdk.authoringSdkVersion ?? null};
  },

  // Whether `path` is inside `root` both as written and on disk, with
  // symbolic links and junctions followed: a file reached through a link to
  // another folder is outside. A path that does not exist is not inside.
  "fs.within": async (params: {path: string; root: string}) => {
    const file = requireAbsolute(params.path);
    const root = requireAbsolute(params.root, "root");
    if (!isInside(file, root)) return {inside: false};
    try {
      const [realFile, realRoot] = await Promise.all([realpath(file), realpath(root)]);
      return isInside(realFile, realRoot) ? {inside: true, real: toPosix(realFile)} : {inside: false};
    } catch {
      return {inside: false};
    }
  },

  "shell.open": async (params: {path: string}) => openWithDefault(requireAbsolute(params.path)),
  "shell.openUrl": async (params: {url: string}) => openWithDefault(safeBrowserUrl(params.url)),
  "shell.reveal": async (params: {path: string}) => revealInFolder(requireAbsolute(params.path)),
  "shell.editors": async () => {
    const found: {id: string; command: string; path: string}[] = [];
    await Promise.all(Object.entries(editorCommands).map(async ([id, editor]) => {
      const location = await which(editor.command);
      if (location) found.push({id, command: editor.command, path: toPosix(location)});
    }));
    return found.sort((a, b) => Object.keys(editorCommands).indexOf(a.id) - Object.keys(editorCommands).indexOf(b.id));
  },
  // Opens a file in a code editor (at a line when given), a custom
  // application, or the system default.
  "shell.edit": async (params: {path: string; line?: number; column?: number; editor?: string; application?: string}) => {
    const file = requireAbsolute(params.path);
    if (params.application) return launch(applicationInvocation(await chosenApplication(params.application), file, platform()), {shown: true});
    const editor = params.editor && Object.hasOwn(editorCommands, params.editor) ? editorCommands[params.editor] : undefined;
    if (editor) {
      const executable = await which(editor.command);
      if (!executable) throw Object.assign(new Error(`${editor.command} was not found on PATH`), {code: "no-editor"});
      const line = Number.isInteger(params.line) ? params.line : undefined;
      const column = Number.isInteger(params.column) ? params.column : undefined;
      return launch(programInvocation(executable, editor.goto(file, line, column), platform()));
    }
    return openWithDefault(file);
  },
};
