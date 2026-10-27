import {spawn, type ChildProcess} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync, watch, type FSWatcher} from "node:fs";
import {copyFile, cp, mkdir, readdir, readFile, rename, rm, stat} from "node:fs/promises";
import {homedir, platform, tmpdir} from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {fileAccess} from "./access.ts";
import {startCliJob, warmCliWorker} from "./cli-workers.ts";
import {isTemporaryPath, writeAtomic} from "./atomic.ts";
import {feedChange, feedWatching, ignoredNames, isIgnoredWatchPath, skippedAtRoot} from "./watch-feed.ts";
import {applicationInvocation, openInvocation, pickWindowsExecutable, programInvocation, safeBrowserUrl, type Invocation} from "./shell-safety.ts";

export {writeAtomic};

export interface BridgeContext {
  emit(event: string, data: unknown): void;
}

type Handler = (params: never, context: BridgeContext) => unknown;

const studioRoot = path.resolve(import.meta.dirname, "..");
const settingsDirectory = path.join(homedir(), ".prismatix-studio");
const settingsFile = path.join(settingsDirectory, "settings.json");
const isWindows = platform() === "win32";

export function toPosix(value: string) {
  return value.replaceAll("\\", "/");
}

function requireAbsolute(value: unknown, name = "path"): string {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw Object.assign(new Error(`${name} must be an absolute path`), {code: "bad-path"});
  return path.normalize(value);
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

interface ListEntry {
  path: string;
  name: string;
  kind: "file" | "directory";
  size: number;
  mtime: number;
}

async function listDirectory(root: string, recursive: boolean, depth: number, includeHidden: boolean): Promise<ListEntry[]> {
  const result: ListEntry[] = [];
  async function walk(directory: string, level: number) {
    let entries;
    try {
      entries = await readdir(directory, {withFileTypes: true});
    } catch {
      return;
    }
    for (const entry of entries) {
      if (ignoredNames.has(entry.name) || isTemporaryPath(entry.name)) continue;
      if (!includeHidden && entry.name.startsWith(".") && entry.name !== ".prismatix-studio") continue;
      // Build output and the Studio trash are not project content.
      if (level === 0 && entry.isDirectory() && skippedAtRoot.has(entry.name)) continue;
      if (entry.name === "trash" && path.basename(directory) === ".prismatix-studio") continue;
      const full = path.join(directory, entry.name);
      const kind = entry.isDirectory() ? "directory" : "file";
      let size = 0;
      let mtime = 0;
      try {
        const info = await stat(full);
        size = info.size;
        mtime = info.mtimeMs;
      } catch {
        continue;
      }
      result.push({path: toPosix(full), name: entry.name, kind, size, mtime});
      if (kind === "directory" && recursive && level < depth) await walk(full, level + 1);
    }
  }
  await walk(root, 0);
  return result;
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
const bundledCli = path.join(bundledEngine, "tools", "node_modules", "@prismatix", "cli", "dist", "src", "cli.js");
if (existsSync(path.join(bundledEngine, "packages")) && !process.env.PRISMATIX_PACKAGES)
  process.env.PRISMATIX_PACKAGES = path.join(bundledEngine, "packages");

function engineRootCandidates(settings: StudioSettings) {
  return [
    process.env.PRISMATIX_ENGINE_ROOT,
    settings.engineRoot,
    path.resolve(studioRoot, "..", "PrismatiXEngine"),
    path.resolve(studioRoot, "..", "..", "PrismatiXEngine"),
  ].filter((value): value is string => typeof value === "string" && value.length > 0);
}

async function locateCli(projectRoot?: string) {
  const settings = await readJson<StudioSettings>(settingsFile, {});
  if (projectRoot) {
    const local = path.join(projectRoot, "node_modules", "@prismatix", "cli", "dist", "src", "cli.js");
    if (existsSync(local)) return {cli: toPosix(local), source: "project" as const, sdk: sdkEntry(projectRoot)};
  }
  for (const engine of engineRootCandidates(settings)) {
    const cli = path.join(engine, "packages", "cli", "dist", "src", "cli.js");
    if (existsSync(cli)) {
      const sdk = path.join(engine, "packages", "authoring-sdk", "dist", "src", "index.js");
      return {cli: toPosix(cli), source: "engine" as const, engineRoot: toPosix(engine), sdk: existsSync(sdk) ? toPosix(sdk) : null};
    }
  }
  if (existsSync(bundledCli)) {
    const sdk = path.join(bundledEngine, "tools", "node_modules", "@prismatix", "authoring-sdk", "dist", "src", "index.js");
    return {cli: toPosix(bundledCli), source: "engine" as const, engineRoot: toPosix(bundledEngine), sdk: existsSync(sdk) ? toPosix(sdk) : null};
  }
  return {cli: null, source: null, sdk: null};
}

function sdkEntry(projectRoot: string) {
  const local = path.join(projectRoot, "node_modules", "@prismatix", "authoring-sdk", "dist", "src", "index.js");
  return existsSync(local) ? toPosix(local) : null;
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

type LocatedCli = {cli: string; sdk?: string | null};

function killProcess(child: ChildProcess) {
  if (isWindows && child.pid) spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {windowsHide: true});
  else child.kill("SIGTERM");
}

function startCli(located: LocatedCli, args: string[], cwd: string, context: BridgeContext, label?: string) {
  const id = `p${++processCounter}`;
  const running: Running = {id, args, started: Date.now(), stop: () => undefined};
  processes.set(id, running);
  context.emit("proc.start", {id, args, label: label ?? args[0], started: running.started});
  const output = (stream: "stdout" | "stderr", chunk: string) => context.emit("proc.output", {id, stream, chunk});
  const exit = (code: number | null, signal: NodeJS.Signals | null) => {
    processes.delete(id);
    context.emit("proc.exit", {id, code, signal});
  };
  const asProcess = () => {
    const child = spawn(process.execPath, [located.cli, ...args], {
      cwd,
      env: {...process.env, FORCE_COLOR: "0", NO_COLOR: "1"},
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    running.stop = () => killProcess(child);
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => output("stdout", chunk));
    child.stderr?.on("data", (chunk: string) => output("stderr", chunk));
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

async function execCli(located: LocatedCli, args: string[], cwd: string, timeoutMs = 300_000) {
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
  return execProcess(located.cli, args, cwd, timeoutMs);
}

function execProcess(cli: string, args: string[], cwd: string, timeoutMs: number) {
  return new Promise<{code: number | null; stdout: string; stderr: string}>((resolve) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd,
      env: {...process.env, FORCE_COLOR: "0", NO_COLOR: "1"},
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => (stdout += chunk));
    child.stderr.on("data", (chunk: string) => (stderr += chunk));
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

function parseNdjson(text: string) {
  const records: unknown[] = [];
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      records.push(JSON.parse(trimmed));
    } catch {
      // Plain progress text between JSON records is not ours to parse.
    }
  }
  return records;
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
  if (path.isAbsolute(target)) cwd = (await stat(target).catch(() => null))?.isDirectory() ? target : path.dirname(target);
  return launch(openInvocation(target, platform(), {cwd}), {wait: isWindows});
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
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => (out += chunk));
    child.on("close", () => resolve(out.trim()));
    child.on("error", () => resolve(""));
  });
  if (isWindows) return pickWindowsExecutable(result);
  return result.split(/\r?\n/u)[0] || null;
}

// Watchers ------------------------------------------------------------------

const watchers = new Map<string, FSWatcher>();
// A reloaded window never says goodbye, so watchers of projects opened earlier
// would pile up (each one a recursive watch over thousands of files). Only the
// most recently opened projects keep theirs.
const maxWatchers = 2;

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
      pathSeparator: path.sep,
    };
  },

  "settings.read": async () => readJson<StudioSettings>(settingsFile, {}),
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
    if (watchers.has(id)) {
      // Re-opened: move it to the newest position.
      const existing = watchers.get(id)!;
      watchers.delete(id);
      watchers.set(id, existing);
      return {id};
    }
    while (watchers.size >= maxWatchers) {
      const [oldest, watcher] = watchers.entries().next().value!;
      watcher.close();
      watchers.delete(oldest);
      feedWatching(oldest, false);
    }
    const pending = new Map<string, NodeJS.Timeout>();
    const watcher = watch(root, {recursive: true}, (_event, filename) => {
      // The Story worker's cached file stamps follow this same watch, as it
      // happens (the debounce below is for the page): it has none of its own.
      if (!filename) {
        feedChange(id, null);
        return;
      }
      const relative = toPosix(filename.toString());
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
    });
    watchers.set(id, watcher);
    feedWatching(id, true);
    return {id};
  },
  "fs.unwatch": async (params: {id: string}) => {
    watchers.get(params.id)?.close();
    watchers.delete(params.id);
    feedWatching(params.id, false);
    return true;
  },

  "project.detect": async (params: {path: string}) => detectProject(requireAbsolute(params.path)),

  "cli.locate": async (params: {projectRoot?: string}) => {
    const located = await locateCli(params.projectRoot);
    // The first command of a project should not wait for a worker to start.
    if (located.cli) warmCliWorker({cli: located.cli, sdk: located.sdk});
    return located;
  },
  // Starts a CLI command and streams its output as proc.* events.
  "cli.run": async (params: {projectRoot?: string; cwd?: string; args: string[]; label?: string}, context) => {
    const located = await locateCli(params.projectRoot);
    if (!located.cli) throw Object.assign(new Error("No PrismatiX CLI was found for this project"), {code: "no-cli"});
    const cwd = params.cwd ?? params.projectRoot ?? homedir();
    const id = startCli({cli: located.cli, sdk: located.sdk}, params.args, cwd, context, params.label);
    return {id, source: located.source};
  },
  // Runs a CLI command to completion and returns its NDJSON records.
  "cli.exec": async (params: {projectRoot?: string; cwd?: string; args: string[]; timeoutMs?: number}) => {
    const located = await locateCli(params.projectRoot);
    if (!located.cli) throw Object.assign(new Error("No PrismatiX CLI was found for this project"), {code: "no-cli"});
    const result = await execCli({cli: located.cli, sdk: located.sdk}, params.args, params.cwd ?? params.projectRoot ?? homedir(), params.timeoutMs);
    return {...result, records: [...parseNdjson(result.stdout), ...parseNdjson(result.stderr)]};
  },
  "proc.kill": async (params: {id: string}) => {
    const running = processes.get(params.id);
    if (!running) return false;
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

  "shell.open": async (params: {path: string}) => openWithDefault(requireAbsolute(params.path)),
  "shell.openUrl": async (params: {url: string}) => openWithDefault(safeBrowserUrl(params.url)),
  "shell.reveal": async (params: {path: string}) => {
    const target = requireAbsolute(params.path);
    if (isWindows) return detached("explorer", [`/select,${target}`], {shown: true});
    if (platform() === "darwin") return detached("open", ["-R", target]);
    return detached("xdg-open", [path.dirname(target)]);
  },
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
