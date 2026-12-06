import {app, BridgeError, call, fs} from "@/lib/host/bridge";
import {join} from "@/lib/project/store";
import {writeSetting} from "@/lib/settings";

// Typed clients for bridge/methods-ship.ts. Each one degrades to what the
// core bridge can do when the bridge predates these methods (it merges new
// method files only when it restarts).

export interface OutputSummary {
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

export interface HostEnvironment {
  platform: string;
  env: Record<string, string | null>;
  tools: {gradle: string | null; ffmpeg: string | null; java: string | null; adb: string | null};
}

export interface UserData {
  directory: string;
  saveDirectory: string;
  exists: boolean;
  saves: {path: string; name: string; size: number; mtime: number}[];
}

export interface InstalledOverlays {
  /** The folder holding Package/, or null when the folder is no distribution. */
  dataRoot: string | null;
  updatesDirectory: string | null;
  gameId: string | null;
  files: {name: string; size: number; mtime: number}[];
  /** This computer's optional-pack.txt as written (null: none). */
  enabled: string | null;
  preference: string | null;
}

export function missingMethod(error: unknown): boolean {
  return error instanceof BridgeError && error.code === "unknown-method";
}

async function fallbackSummary(path: string): Promise<OutputSummary | null> {
  const info = await fs.stat(path).catch(() => null);
  if (!info?.exists || info.kind !== "directory") return null;
  const entries = await fs.list(path, {recursive: true, hidden: true}).catch(() => []);
  const top = entries.filter((entry) => entry.path.slice(path.length + 1).split("/").length === 1).map((entry) => entry.name);
  const files = entries.filter((entry) => entry.kind === "file");
  const has = (name: string) => top.includes(name);
  const packages = files.filter((entry) => /\.(apk|aab)$/iu.test(entry.name)).map((entry) => entry.path);
  const executable = files.find((entry) => /\.exe$/iu.test(entry.name) && !entry.path.slice(path.length + 1).includes("/"))?.path ?? null;
  let manifest: OutputSummary["manifest"] = null;
  if (has("Package")) {
    try {
      manifest = JSON.parse(await fs.read(join(path, "Package/manifest.json"))) as OutputSummary["manifest"];
    } catch {
      manifest = null;
    }
  }
  return {
    path, name: path.split("/").pop() ?? path,
    kind: packages.length ? "android" : has("index.html") ? "web" : manifest ? "desktop" : has("Patch") ? "patch" : has(".prismatix-output.json") ? "artifact" : "folder",
    bytes: files.reduce((sum, entry) => sum + entry.size, 0),
    files: files.length,
    mtime: files.reduce((latest, entry) => Math.max(latest, entry.mtime), info.mtime ?? 0),
    executable, packages, manifest,
  };
}

export const shipHost = {
  async outputs(paths: string[]): Promise<OutputSummary[]> {
    try {
      return await call<OutputSummary[]>("ship.outputs", {paths});
    } catch (error) {
      if (!missingMethod(error)) throw error;
      const results = await Promise.all(paths.map((path) => fallbackSummary(path)));
      return results.filter((item): item is OutputSummary => item !== null);
    }
  },
  async outputsIn(path: string): Promise<OutputSummary[]> {
    try {
      return await call<OutputSummary[]>("ship.outputsIn", {path});
    } catch (error) {
      if (!missingMethod(error)) throw error;
      const entries = await fs.list(path).catch(() => []);
      const results = await Promise.all(entries.filter((entry) => entry.kind === "directory").map((entry) => fallbackSummary(entry.path)));
      return results.filter((item): item is OutputSummary => item !== null);
    }
  },
  env: () => call<HostEnvironment>("ship.env"),
  async probe(paths: string[]): Promise<string[]> {
    try {
      return await call<string[]>("ship.probe", {paths});
    } catch (error) {
      if (!missingMethod(error)) throw error;
      const found: string[] = [];
      for (const path of paths) if ((await fs.stat(path).catch(() => null))?.exists) found.push(path);
      return found;
    }
  },
  /**
   * The game's per-user folder and saves. `dev`: the folder of the game the
   * Studio's Play runs (`run --dev`: "Game <sha256(gameId)> Dev"), apart from
   * the released game's (bridge/methods-ship.ts userDataDirectory).
   */
  async userData(gameId: string, options: {dev?: boolean} = {}): Promise<UserData> {
    const dev = options.dev === true;
    try {
      return await call<UserData>("ship.userData", {gameId, dev});
    } catch (error) {
      if (!missingMethod(error)) throw error;
      // Same rule as the Player (SDL_GetPrefPath), computed here.
      const info = await app.info();
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(gameId));
      const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
      const home = info.home.replaceAll("\\", "/");
      const base = info.platform === "win32" ? `${home}/AppData/Roaming/PrismatiXEngine`
        : info.platform === "darwin" ? `${home}/Library/Application Support/PrismatiXEngine` : `${home}/.local/share/PrismatiXEngine`;
      const directory = `${base}/Game ${hex}${dev ? " Dev" : ""}`;
      const saveDirectory = `${directory}/Save`;
      const entries = await fs.list(saveDirectory).catch(() => []);
      return {
        directory, saveDirectory, exists: (await fs.stat(directory).catch(() => null))?.exists ?? false,
        saves: entries.filter((entry) => entry.kind === "file").map((entry) => ({path: entry.path, name: entry.name, size: entry.size, mtime: entry.mtime})),
      };
    }
  },
  /** Null while the running bridge predates the method (it learns it on restart). */
  async overlays(distribution: string, gameId?: string): Promise<InstalledOverlays | null> {
    try {
      return await call<InstalledOverlays>("ship.overlays", {distribution, gameId});
    } catch (error) {
      if (missingMethod(error)) return null;
      throw error;
    }
  },
  serveWeb: (directory: string, port?: number) => call<{id: string; url: string}>("ship.serveWeb", {directory, port}),
  /** Starts a published game (its program, or the distribution folder holding it) as a player would. */
  runGame: (path: string, projectRoot: string) => call<{program: string}>("ship.runGame", {path, projectRoot}),
  stopServe: (id: string) => call<boolean>("ship.stopServe", {id}),
  servers: () => call<{id: string; url: string; directory: string}[]>("ship.servers").catch(() => []),
};

/** Where an engine checkout keeps the Players a QA run, Web or Android export needs. */
export async function engineCandidates(): Promise<{engineRoot: string | null; qaPlayer: string | null; webPlayer: string | null; androidPlayer: string | null}> {
  const info = await app.info().catch(() => null);
  const engineRoot = info?.engineRoot?.replaceAll("\\", "/") ?? null;
  if (!engineRoot) return {engineRoot, qaPlayer: null, webPlayer: null, androidPlayer: null};
  const windows = info?.platform === "win32";
  const suffix = windows ? ".exe" : "";
  const qa = ["x64-release", "x64-debug", "arm64-release", "release"]
    .map((preset) => `${engineRoot}/out/build/${preset}/PrismatiXEngine/PrismatiXPlayerQA${suffix}`);
  const web = [`${engineRoot}/out/package/wasm-player`];
  const android = [`${engineRoot}/out/build/android-arm64/android/shipped/arm64-v8a`];
  const found = await shipHost.probe([...qa, ...web.map((path) => `${path}/web-player.json`), ...android]);
  return {
    engineRoot,
    qaPlayer: qa.find((path) => found.includes(path)) ?? null,
    webPlayer: web.find((path) => found.includes(`${path}/web-player.json`)) ?? null,
    androidPlayer: android.find((path) => found.includes(path)) ?? null,
  };
}

/** Machine-specific paths (Players, keys) live in Studio settings, not the project. */
export async function readStudioSetting<T>(key: string): Promise<T | undefined> {
  const settings = await app.readSettings().catch(() => ({} as Record<string, unknown>));
  return settings[key] as T | undefined;
}

export async function writeStudioSetting(key: string, value: unknown): Promise<void> {
  await writeSetting(key, value);
}
