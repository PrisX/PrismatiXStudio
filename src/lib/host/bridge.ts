import {buildFileUrl} from "./file-url";
import {isTauri} from "./native";

// The UI never touches the disk itself: every file, SDK and CLI operation is
// a call to the bridge process (bridge/server.ts). In a browser dev session
// Vite proxies /bridge to it; in the desktop app Tauri starts it and tells us
// where it listens.

export interface BridgeEndpoint {
  base: string;
  token: string;
}

let endpointPromise: Promise<BridgeEndpoint> | null = null;

async function resolveEndpoint(): Promise<BridgeEndpoint> {
  if (isTauri()) {
    const {invoke} = await import("@tauri-apps/api/core");
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const endpoint = await invoke<{port: number; token: string} | null>("bridge_endpoint");
      if (endpoint) return {base: `http://127.0.0.1:${endpoint.port}/bridge`, token: endpoint.token};
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("The Studio bridge did not start");
  }
  return {base: "/bridge", token: "dev"};
}

export function endpoint(): Promise<BridgeEndpoint> {
  endpointPromise ??= resolveEndpoint();
  return endpointPromise;
}

let syncEndpoint: BridgeEndpoint | null = null;
void endpoint().then((value) => (syncEndpoint = value)).catch(() => undefined);

/** URLs handed out before the endpoint was known (main.tsx waits for it before the first render). */
let earlyUrls = 0;

/** How many file URLs were made with a guessed endpoint, which the desktop app's bridge does not serve. */
export function earlyFileUrls(): number {
  return earlyUrls;
}

export class BridgeError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function failure(response: Response): Promise<BridgeError> {
  const body = (await response.json().catch(() => null)) as {error?: {code: string; message: string}} | null;
  if (body?.error) return new BridgeError(body.error.code, body.error.message);
  return new BridgeError(`http-${response.status}`, `Bridge request failed (${response.status})`);
}

export async function call<T = unknown>(method: string, params?: unknown): Promise<T> {
  const {base, token} = await endpoint();
  const response = await fetch(`${base}/rpc`, {
    method: "POST",
    headers: {"content-type": "application/json", "x-bridge-token": token},
    body: JSON.stringify({method, params}),
  });
  if (!response.ok) throw await failure(response);
  const body = (await response.json()) as {result?: T; error?: {code: string; message: string}};
  if (body.error) throw new BridgeError(body.error.code, body.error.message);
  return body.result as T;
}

// Raw bytes ----------------------------------------------------------------------
// Files travel as the request/response body (application/octet-stream), never
// as base64 inside JSON: a File or Blob streams from disk to disk without
// being copied into a JS string on either side.

export type Bytes = Blob | ArrayBuffer;

/** Writes bytes to `path` atomically; `unique` never overwrites (a taken name becomes name-2). */
async function writeBytes(path: string, data: Bytes, options: {unique?: boolean} = {}): Promise<{path: string; size: number; mtime: number}> {
  const {base, token} = await endpoint();
  const response = await fetch(`${base}/fs/write${options.unique ? "?mode=unique" : ""}`, {
    method: "PUT",
    headers: {"content-type": "application/octet-stream", "x-bridge-token": token, "x-bridge-path": encodeURIComponent(path)},
    body: data,
  });
  if (!response.ok) throw await failure(response);
  const body = (await response.json()) as {result?: {path: string; size: number; mtime: number}; error?: {code: string; message: string}};
  if (body.error) throw new BridgeError(body.error.code, body.error.message);
  return body.result!;
}

/**
 * New files that never overwrite; returns where each one landed, in order.
 * A few uploads at a time: the page has six connections and the event stream
 * holds one.
 */
async function writeBytesMany(files: readonly {path: string; data: Bytes}[]): Promise<string[]> {
  const written: string[] = new Array<string>(files.length);
  let failed: unknown = null;
  let next = 0;
  const worker = async () => {
    while (next < files.length) {
      const index = next++;
      try {
        written[index] = (await writeBytes(files[index]!.path, files[index]!.data, {unique: true})).path;
      } catch (error) {
        failed ??= error;
      }
    }
  };
  await Promise.all(Array.from({length: Math.min(3, files.length)}, worker));
  if (failed) throw failed;
  return written;
}

async function readBytes(path: string): Promise<ArrayBuffer> {
  const {base, token} = await endpoint();
  const response = await fetch(`${base}/file?path=${encodeURIComponent(path)}`, {headers: {"x-bridge-token": token}, cache: "no-store"});
  if (!response.ok) throw new BridgeError(response.status === 404 ? "ENOENT" : `http-${response.status}`, `Could not read ${path} (${response.status})`);
  return response.arrayBuffer();
}

/**
 * A URL that serves a project file's bytes, for <img>, <audio> and <video>.
 * `version` lets the browser keep them: pass the file's own version
 * (`fileVersion`/`entryVersion` in lib/project/file-versions), not the revision.
 */
export function fileUrl(path: string, version?: number | string): string {
  if (!syncEndpoint) earlyUrls += 1;
  return buildFileUrl(syncEndpoint ?? {base: "/bridge", token: "dev"}, path, version);
}

type Listener = (data: never) => void;
const listeners = new Map<string, Set<Listener>>();
const knownEvents = ["proc.start", "proc.output", "proc.exit", "fs.change"];

// Exactly one event stream per page. Browsers allow six connections per host:
// every extra open stream takes one away from bridge calls, and with a few of
// them requests queue forever. Listeners registered before the endpoint
// resolves share the same pending connection.
let connecting: Promise<EventSource> | null = null;

function connect(): Promise<EventSource> {
  connecting ??= endpoint().then(({base, token}) => {
    const source = new EventSource(`${base}/events?token=${token}`);
    for (const name of knownEvents) {
      source.addEventListener(name, (event) => {
        const data = JSON.parse((event as MessageEvent<string>).data) as never;
        for (const listener of listeners.get(name) ?? []) listener(data);
      });
    }
    // A module reload during development must not leave the old stream open.
    import.meta.hot?.dispose(() => source.close());
    return source;
  });
  return connecting;
}

export function on<T>(event: string, listener: (data: T) => void): () => void {
  void connect();
  const set = listeners.get(event) ?? new Set();
  set.add(listener as Listener);
  listeners.set(event, set);
  return () => set.delete(listener as Listener);
}

// Typed helpers ----------------------------------------------------------------

export interface FileEntry {
  path: string;
  name: string;
  kind: "file" | "directory";
  size: number;
  mtime: number;
}

export const fs = {
  /** A text file (UTF-8). */
  read: (path: string) => call<{content: string}>("fs.read", {path}).then((result) => result.content),
  readBytes,
  readMany: (paths: string[]) => call<Record<string, string | null>>("fs.readMany", {paths}),
  /**
   * A text file (UTF-8), written atomically. With `expectedHash` (SHA-256 of
   * the text last read or written) it fails with code `conflict` instead when
   * the file changed on disk since.
   */
  write: (path: string, content: string, options: {expectedHash?: string} = {}) =>
    call<{mtime: number; size: number}>("fs.write", {path, content, ...options}),
  writeBytes,
  list: (path: string, options: {recursive?: boolean; depth?: number; hidden?: boolean} = {}) =>
    call<FileEntry[]>("fs.list", {path, ...options}),
  stat: (path: string) => call<{exists: boolean; kind?: "file" | "directory"; size?: number; mtime?: number}>("fs.stat", {path}),
  mkdir: (path: string) => call<boolean>("fs.mkdir", {path}),
  rename: (from: string, to: string) => call<{path: string}>("fs.rename", {from, to}),
  copy: (from: string, to: string) => call<{path: string}>("fs.copy", {from, to}),
  trash: (path: string, projectRoot: string) => call<{trashed: string}>("fs.trash", {path, projectRoot}),
  restore: (trashed: string, original: string) => call<boolean>("fs.restore", {trashed, original}),
  /** Copies files on disk into `destination` (never through the page). */
  import: (sources: string[], destination: string) => call<{source: string; path: string}[]>("fs.import", {sources, destination}),
  writeBytesMany,
  /** A new path in the system's temporary folder, for a file handed over by the page. */
  tempFile: (name: string) => call<{path: string}>("fs.tempFile", {name}).then((result) => result.path),
  watch: (root: string) => call<{id: string}>("fs.watch", {root}),
  unwatch: (id: string) => call<boolean>("fs.unwatch", {id}),
};

export interface CliRecord {
  severity?: "error" | "warning" | "information";
  code?: string;
  message?: string;
  path?: string;
  details?: string;
  span?: {path: string; start: {line: number; column: number}; end: {line: number; column: number}};
  event?: string;
  [key: string]: unknown;
}

export type StoryIdsSync =
  | {status: "none" | "no-sdk" | "unchanged"}
  | {status: "updated"; added: number; removed: number}
  | {status: "failed"; diagnostics: {code?: string; message?: string}[]};

/** A problem in a Story being written; 1-based, columns in UTF-16 units (endColumn 0: the whole line). */
export interface StoryCheckDiagnostic {
  severity: "error" | "warning" | "information";
  code: string;
  message: string;
  details?: string;
  hint?: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
}

export const story = {
  /** Bring a Story's save-identity sidecar in line with its saved text. */
  syncIds: (projectRoot: string, path: string) => call<StoryIdsSync>("story.syncIds", {projectRoot, path}),
  /** Compile one scene's unsaved text with the project's SDK (live diagnostics); "superseded": a newer check of the scene replaced it. */
  check: (projectRoot: string, path: string, text: string, revision: number) =>
    call<{status: "project" | "standalone" | "no-sdk" | "superseded"; diagnostics: StoryCheckDiagnostic[]; variables: string[]; ms: number}>(
      "story.check", {projectRoot, path, text, revision}),
};

export const cli = {
  locate: (projectRoot?: string) =>
    call<{cli: string | null; source: "project" | "engine" | null; sdk: string | null}>("cli.locate", {projectRoot}),
  run: (args: string[], options: {projectRoot?: string; cwd?: string; label?: string} = {}) =>
    call<{id: string; source: string}>("cli.run", {args, ...options}),
  exec: (args: string[], options: {projectRoot?: string; cwd?: string; timeoutMs?: number} = {}) =>
    call<{code: number | null; stdout: string; stderr: string; records: CliRecord[]}>("cli.exec", {args, ...options}),
  kill: (id: string) => call<boolean>("proc.kill", {id}),
};

/**
 * Opens an http(s) link in the browser: through the opener plugin in the
 * desktop app, else through the bridge. Never a shell command line.
 */
async function openUrl(url: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new BridgeError("bad-url", "Only http(s) URLs open in the browser");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new BridgeError("bad-url", "Only http(s) URLs open in the browser");
  if (isTauri()) {
    const opener = await import("@tauri-apps/plugin-opener");
    await opener.openUrl(parsed.href);
    return true;
  }
  return call<boolean>("shell.openUrl", {url: parsed.href});
}

export const shell = {
  open: (path: string) => call<boolean>("shell.open", {path}),
  openUrl,
  reveal: (path: string) => call<boolean>("shell.reveal", {path}),
  editors: () => call<{id: string; command: string; path: string}[]>("shell.editors"),
  edit: (path: string, options: {line?: number; column?: number; editor?: string; application?: string} = {}) =>
    call<boolean>("shell.edit", {path, ...options}),
};

export const app = {
  info: () => call<{node: string; nodePath: string; nodeSource: "bundled" | "PRISMATIX_NODE" | "system" | "dev"; platform: string;
    /** Absent from bridges that predate it, as is nativeUserFiles. */
    arch?: string;
    /** PRISMATIX_NATIVE_USER_FILES split into folders, as the bridge (and the CLI it starts) sees it. */
    nativeUserFiles?: string[];
    home: string; studioRoot: string; engineRoot: string | null; pathSeparator: string}>("app.info"),
  readSettings: () => call<Record<string, unknown>>("settings.read"),
  writeSettings: (settings: Record<string, unknown>) => call<boolean>("settings.write", {settings}),
  detectProject: (path: string) => call<{root: string; manifest: string; kind: string} | null>("project.detect", {path}),
  storySchema: (projectRoot?: string) => call<{completions: unknown; schema: unknown; actorActions: string[] | null} | null>("sdk.storySchema", {projectRoot}),
};
