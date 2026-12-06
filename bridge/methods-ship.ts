// Play and Ship workspace methods: summarising build outputs (size, kind,
// executable, package identity) in one request, the host tools Android and
// Web exports need, the packaged Player's per-user data folder, and a local
// static server for previewing a Web export with the headers it requires.
// Merged into the bridge by server.ts.

import {servedPorts} from "./served-ports.ts";
import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {readdir, readFile, stat} from "node:fs/promises";
import {createServer, type Server} from "node:http";
import {homedir, platform} from "node:os";
import path from "node:path";
import {readText} from "./text-stream.ts";
import {projectTrustInfo} from "./trust.ts";

type Handler = (params: never, context: unknown) => unknown;

const isWindows = platform() === "win32";

function toPosix(value: string) {
  return value.replaceAll("\\", "/");
}

function requireAbsolute(value: unknown, name = "path"): string {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw Object.assign(new Error(`${name} must be an absolute path`), {code: "bad-path"});
  return path.normalize(value);
}

async function which(command: string): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn(isWindows ? "where" : "which", [command], {stdio: ["ignore", "pipe", "ignore"], windowsHide: true});
    let out = "";
    readText(child.stdout, (chunk) => (out += chunk));
    child.on("close", () => {
      const first = out.trim().split(/\r?\n/u)[0];
      resolve(first ? toPosix(first) : null);
    });
    child.on("error", () => resolve(null));
  });
}

async function exists(file: string) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

// Output summaries ------------------------------------------------------------

interface OutputSummary {
  path: string;
  name: string;
  kind: "desktop" | "web" | "android" | "artifact" | "patch" | "folder";
  bytes: number;
  files: number;
  mtime: number;
  executable: string | null;
  packages: string[];
  manifest: {gameId?: string; packageFingerprint?: string; contentVersion?: string; saveVersion?: number; engineVersion?: string} | null;
}

async function walk(directory: string, limit = 200_000): Promise<{bytes: number; files: number; mtime: number}> {
  let bytes = 0;
  let files = 0;
  let mtime = 0;
  const pending = [directory];
  while (pending.length > 0 && files < limit) {
    const current = pending.pop()!;
    let entries;
    try {
      entries = await readdir(current, {withFileTypes: true});
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
        continue;
      }
      try {
        const info = await stat(full);
        bytes += info.size;
        files += 1;
        mtime = Math.max(mtime, info.mtimeMs);
      } catch {
        // Vanished while counting.
      }
    }
  }
  return {bytes, files, mtime};
}

async function summarise(directory: string): Promise<OutputSummary | null> {
  let info;
  try {
    info = await stat(directory);
  } catch {
    return null;
  }
  if (!info.isDirectory()) return null;
  const names = await readdir(directory).catch(() => [] as string[]);
  const has = (name: string) => names.includes(name);
  let manifest: OutputSummary["manifest"] = null;
  if (has("Package")) {
    try {
      const parsed = JSON.parse(await readFile(path.join(directory, "Package", "manifest.json"), "utf8")) as Record<string, unknown>;
      manifest = {
        gameId: parsed.gameId as string | undefined,
        packageFingerprint: parsed.packageFingerprint as string | undefined,
        contentVersion: parsed.contentVersion as string | undefined,
        saveVersion: parsed.saveVersion as number | undefined,
        engineVersion: parsed.engineVersion as string | undefined,
      };
    } catch {
      manifest = null;
    }
  }
  const packages = names.filter((name) => /\.(apk|aab)$/iu.test(name)).map((name) => toPosix(path.join(directory, name)));
  const executables = names.filter((name) => (isWindows ? /\.exe$/iu.test(name) : /\.app$/iu.test(name) || name === "PrismatiXPlayer"));
  const executable = executables.find((name) => !/QA/u.test(name) && name !== "PrismatiXPlayer.exe") ?? executables[0] ?? null;
  const kind: OutputSummary["kind"] = packages.length > 0 ? "android"
    : has("index.html") && (has("_data") || has("web-player.json") || has("sw.js")) ? "web"
    : manifest ? "desktop"
    : has("Patch") ? "patch"
    : has(".prismatix-output.json") ? "artifact"
    : "folder";
  const totals = await walk(directory);
  return {
    path: toPosix(directory), name: path.basename(directory), kind, ...totals,
    mtime: totals.mtime || info.mtimeMs,
    executable: executable ? toPosix(path.join(directory, executable)) : null,
    packages, manifest,
  };
}

// Web preview server ------------------------------------------------------------

const servers = new Map<string, {server: Server; directory: string; url: string}>();
let serverCounter = 0;

const webTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".json": "application/json", ".png": "image/png",
  ".webp": "image/webp", ".svg": "image/svg+xml", ".mp4": "video/mp4", ".ico": "image/x-icon",
};

function webServer(directory: string): Server {
  const root = path.resolve(directory);
  return createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
      const file = path.join(root, pathname === "/" ? "index.html" : pathname);
      const within = path.relative(root, file);
      if (within === ".." || within.startsWith(`..${path.sep}`) || path.isAbsolute(within)) throw new Error("outside");
      const info = await stat(file);
      if (!info.isFile()) throw new Error("not a file");
      response.writeHead(200, {
        "Content-Type": webTypes[path.extname(file).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": info.size,
        "Cache-Control": pathname.startsWith("/_data/") ? "public, max-age=31536000, immutable" : "no-cache",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      });
      if (request.method === "HEAD") response.end();
      else createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
}

// The packaged Player's per-user folder (SDL_GetPrefPath("PrismatiXEngine", "Game <sha256(gameId)>")).
// `dev`: the game `prismatix run --dev` plays (the Studio's Play) keeps its own,
// "Game <sha256(gameId)> Dev" beside it; `run --dev --pack-media`, a plain
// `run` and a released game use the shipped one (the engine's docs/shipping.md,
// "Packaged Player user data"). PRISMATIX_PLAYER_DATA_ROOT is the parent of both.
export function userDataDirectory(gameId: string, dev = false): string {
  const leaf = `Game ${createHash("sha256").update(gameId).digest("hex")}${dev ? " Dev" : ""}`;
  if (process.env.PRISMATIX_PLAYER_DATA_ROOT) return path.join(process.env.PRISMATIX_PLAYER_DATA_ROOT, leaf);
  if (isWindows) return path.join(process.env.APPDATA ?? path.join(homedir(), "AppData", "Roaming"), "PrismatiXEngine", leaf);
  if (platform() === "darwin") return path.join(homedir(), "Library", "Application Support", "PrismatiXEngine", leaf);
  return path.join(process.env.XDG_DATA_HOME ?? path.join(homedir(), ".local", "share"), "PrismatiXEngine", leaf);
}

// Installed updates and optional packs --------------------------------------------

/**
 * The folder of a distribution that holds `Package/`: the distribution itself
 * (flat layout, Linux), its Windows engine folder (`Engine/` by default, any
 * name), or a macOS app's `Contents/Resources`.
 */
export async function distributionDataRoot(directory: string): Promise<string | null> {
  const holds = (folder: string) => exists(path.join(folder, "Package", "manifest.json"));
  if (await holds(directory)) return directory;
  const entries = await readdir(directory, {withFileTypes: true}).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const candidate = /\.app$/iu.test(entry.name) ? path.join(directory, entry.name, "Contents", "Resources") : path.join(directory, entry.name);
    if (await holds(candidate)) return candidate;
  }
  return null;
}

/** The `.pdx` files in a distribution's `Package/updates/` and the packs this computer's player enabled. */
export async function installedOverlays(directory: string, gameId?: string) {
  const dataRoot = await distributionDataRoot(directory);
  if (!dataRoot) return {dataRoot: null, updatesDirectory: null, gameId: gameId ?? null, files: [], enabled: null, preference: null};
  let id = gameId;
  try {
    const manifest = JSON.parse(await readFile(path.join(dataRoot, "Package", "manifest.json"), "utf8")) as Record<string, unknown>;
    if (typeof manifest.gameId === "string" && manifest.gameId) id = manifest.gameId;
  } catch {
    // The project's id stands in.
  }
  const updatesDirectory = path.join(dataRoot, "Package", "updates");
  const entries = await readdir(updatesDirectory, {withFileTypes: true}).catch(() => []);
  const files = await Promise.all(entries.filter((entry) => entry.isFile() && /\.pdx$/iu.test(entry.name)).map(async (entry) => {
    const info = await stat(path.join(updatesDirectory, entry.name)).catch(() => null);
    return {name: entry.name, size: info?.size ?? 0, mtime: info?.mtimeMs ?? 0};
  }));
  // optional-pack.txt in the game's per-user folder: one enabled pack ID per line.
  const preference = id ? path.join(userDataDirectory(id), "optional-pack.txt") : null;
  const enabled = preference ? await readFile(preference, "utf8").catch(() => null) : null;
  return {
    dataRoot: toPosix(dataRoot), updatesDirectory: toPosix(updatesDirectory), gameId: id ?? null, files,
    enabled, preference: preference ? toPosix(preference) : null,
  };
}

// Running a published game ------------------------------------------------------

/**
 * The Player of a published game that `target` names: the program itself
 * (an .exe, a macOS .app, a Linux executable) or the distribution folder
 * holding it. Only a PrismatiX distribution (a Package/manifest.json in it,
 * distributionDataRoot) whose program sits at its top level; null otherwise.
 */
export async function publishedPlayer(target: string, system: NodeJS.Platform = platform()): Promise<{folder: string; program: string} | null> {
  const info = await stat(target).catch(() => null);
  if (!info) return null;
  const isApp = /\.app$/iu.test(target);
  const folder = info.isDirectory() && !isApp ? target : path.dirname(target);
  if (!await distributionDataRoot(folder)) return null;
  const entries = await readdir(folder, {withFileTypes: true}).catch(() => []);
  const programs: string[] = [];
  for (const entry of entries) {
    const full = path.join(folder, entry.name);
    if (system === "win32") {
      if (entry.isFile() && /\.exe$/iu.test(entry.name)) programs.push(full);
    } else if (system === "darwin" && entry.isDirectory() && /\.app$/iu.test(entry.name)) {
      programs.push(full);
    } else if (entry.isFile() && !/\.(so|dylib|json|txt|md|pdx|pak)$/iu.test(entry.name)) {
      const mode = (await stat(full).catch(() => null))?.mode ?? 0;
      if ((mode & 0o111) !== 0) programs.push(full);
    }
  }
  if (programs.length === 0) return null;
  const same = (a: string, b: string) => (system === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);
  // The program named, else the game's own (not the QA build, not the plain Player when the game was renamed).
  const named = programs.find((item) => same(path.resolve(item), path.resolve(target)));
  const chosen = named ?? programs.find((item) => !/QA/u.test(path.basename(item)) && !/^PrismatiXPlayer(\.exe)?$/iu.test(path.basename(item))) ?? programs[0]!;
  return {folder, program: chosen};
}

/** How a published game starts on `system`: the program itself, in its folder; a macOS app through `open`. */
export function gameInvocation(player: {folder: string; program: string}, system: NodeJS.Platform): {command: string; args: string[]; cwd: string} {
  if (system === "darwin" && /\.app$/iu.test(player.program)) return {command: "open", args: ["-n", player.program], cwd: player.folder};
  return {command: player.program, args: [], cwd: player.folder};
}

export const methods: Record<string, Handler> = {
  /**
   * Starts a published game (Ship's "Run game"): the program of a PrismatiX
   * distribution, in its own folder, as a player would. Only for a trusted
   * project: the game runs the project's screens and scripts.
   */
  "ship.runGame": async (params: {path: string; projectRoot: string}) => {
    const projectRoot = requireAbsolute(params.projectRoot, "projectRoot");
    const trust = await projectTrustInfo(projectRoot);
    if (trust.state !== "trusted") throw Object.assign(new Error("A game runs only for a trusted project"), {code: "untrusted"});
    const player = await publishedPlayer(requireAbsolute(params.path));
    if (!player) throw Object.assign(new Error("This is not a published game"), {code: "not-a-game"});
    const invocation = gameInvocation(player, platform());
    await new Promise<void>((resolve, reject) => {
      const child = spawn(invocation.command, invocation.args, {cwd: invocation.cwd, detached: true, stdio: "ignore", windowsHide: false});
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
    return {program: toPosix(player.program)};
  },

  /** Size, kind, executable and package identity of build output folders. */
  "ship.outputs": async (params: {paths: string[]}) => {
    const unique = [...new Set((params.paths ?? []).map((item) => requireAbsolute(item)))];
    const results = await Promise.all(unique.map((item) => summarise(item)));
    return results.filter((item): item is OutputSummary => item !== null);
  },
  /** Subfolders of a folder (e.g. dist/), each summarised. */
  "ship.outputsIn": async (params: {path: string}) => {
    const parent = requireAbsolute(params.path);
    const entries = await readdir(parent, {withFileTypes: true}).catch(() => []);
    const results = await Promise.all(entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".prismatix-stage"))
      .map((entry) => summarise(path.join(parent, entry.name))));
    return results.filter((item): item is OutputSummary => item !== null);
  },

  /** Host tools the Android and Web exports need. */
  "ship.env": async () => {
    const variables = ["JAVA_HOME", "ANDROID_HOME", "ANDROID_SDK_ROOT", "ANDROID_NDK_HOME", "VCPKG_ROOT", "PRISMATIX_PLAYER_DATA_ROOT"];
    const env = Object.fromEntries(variables.map((name) => [name, process.env[name] ? toPosix(process.env[name]!) : null]));
    const [gradle, ffmpeg, java, adb] = await Promise.all(["gradle", "ffmpeg", "java", "adb"].map((tool) => which(tool)));
    return {platform: platform(), env, tools: {gradle, ffmpeg, java, adb}};
  },

  /** Paths that exist among `paths` (cheap probing for Player/runtime folders). */
  "ship.probe": async (params: {paths: string[]}) => {
    const found: string[] = [];
    for (const item of params.paths ?? []) if (typeof item === "string" && path.isAbsolute(item) && await exists(item)) found.push(toPosix(item));
    return found;
  },

  /** The game's per-user folder and its saves: the released game's, or with `dev` the Studio's playtests'. */
  "ship.userData": async (params: {gameId: string; dev?: boolean}) => {
    if (typeof params.gameId !== "string" || !params.gameId) throw Object.assign(new Error("gameId is required"), {code: "bad-params"});
    const directory = userDataDirectory(params.gameId, params.dev === true);
    const saveDirectory = path.join(directory, "Save");
    const entries = await readdir(saveDirectory, {withFileTypes: true}).catch(() => []);
    const saves = await Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
      const full = path.join(saveDirectory, entry.name);
      const info = await stat(full).catch(() => null);
      return {path: toPosix(full), name: entry.name, size: info?.size ?? 0, mtime: info?.mtimeMs ?? 0};
    }));
    return {directory: toPosix(directory), saveDirectory: toPosix(saveDirectory), exists: await exists(directory), saves};
  },

  /** A distribution's installed update and optional packs, and the packs enabled on this computer (raw optional-pack.txt). */
  "ship.overlays": async (params: {distribution: string; gameId?: string}) =>
    installedOverlays(requireAbsolute(params.distribution, "distribution"), typeof params.gameId === "string" && params.gameId ? params.gameId : undefined),

  /** Serves a Web export on 127.0.0.1 with COOP/COEP, as the engine's serve script does. */
  "ship.serveWeb": async (params: {directory: string; port?: number}) => {
    const directory = requireAbsolute(params.directory, "directory");
    if (!await exists(path.join(directory, "index.html"))) throw Object.assign(new Error("This folder has no index.html; export the Web game first"), {code: "not-exported"});
    for (const [id, running] of servers) if (running.directory === directory) return {id, url: running.url};
    const server = webServer(directory);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(params.port ?? 0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : params.port;
    const id = `web${++serverCounter}`;
    const url = `http://127.0.0.1:${port}/`;
    servers.set(id, {server, directory, url});
    if (typeof port === "number") servedPorts.add(port);
    return {id, url};
  },
  "ship.stopServe": async (params: {id: string}) => {
    const running = servers.get(params.id);
    if (!running) return false;
    servers.delete(params.id);
    servedPorts.delete(Number(new URL(running.url).port));
    await new Promise<void>((resolve) => running.server.close(() => resolve()));
    return true;
  },
  "ship.servers": async () => [...servers.entries()].map(([id, running]) => ({id, url: running.url, directory: toPosix(running.directory)})),
};
