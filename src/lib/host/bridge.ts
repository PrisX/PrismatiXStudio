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

/** What the desktop shell reports (src-tauri/src/bridge.rs). */
interface ShellEndpoint {
  port: number;
  token: string;
  /** Which start of the bridge it is: a restarted bridge has a new one. */
  generation?: number;
}

interface ShellStatus {
  state: "starting" | "ready" | "restarting" | "failed";
  endpoint: ShellEndpoint | null;
  /** Grows with every change, so an answer that arrives late can be told from a newer one. */
  sequence?: number;
}

const fromShell = (endpoint: ShellEndpoint): BridgeEndpoint => ({base: `http://127.0.0.1:${endpoint.port}/bridge`, token: endpoint.token});

let endpointPromise: Promise<BridgeEndpoint> | null = null;
/** Settles the calls waiting for the bridge (the first start, or a restart). */
let waiting: {resolve(value: BridgeEndpoint): void; reject(error: Error): void} | null = null;

/**
 * The desktop app's endpoint, once the shell reports the bridge ready. There
 * is no time limit: the shell itself reports a bridge that does not start
 * (and a first start that fails ends the app with a message).
 */
function followShellUntilReady(): Promise<BridgeEndpoint> {
  const first = new Promise<BridgeEndpoint>((resolve, reject) => (waiting = {resolve, reject}));
  first.catch(() => undefined);
  void (async () => {
    // Listen first, then ask: a change between the two arrives as an event.
    await followShell().catch(() => undefined);
    await checkShell();
    // Until the bridge is there, ask again now and then in case an event went missing.
    while (!syncEndpoint && connection !== "failed") {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await checkShell();
    }
  })();
  return first;
}

export function endpoint(): Promise<BridgeEndpoint> {
  endpointPromise ??= isTauri() ? followShellUntilReady() : Promise.resolve({base: "/bridge", token: "dev"});
  return endpointPromise;
}

let syncEndpoint: BridgeEndpoint | null = null;
/** The desktop bridge's generation that `syncEndpoint` belongs to (0 in a browser session). */
let generation = 0;
void endpoint().then((value) => (syncEndpoint ??= value)).catch(() => undefined);

// Endpoint changes ------------------------------------------------------------------
// A file URL (fileUrl) carries the endpoint it was made with. The shell gives a
// restarted bridge the same token and, when it is free, the same port, so URLs
// stay valid; when they cannot, the version below changes and a component
// that keeps file URLs can subscribe to draw them again.

let endpointVersion = 0;
const endpointListeners = new Set<() => void>();

/** Changes whenever file URLs made before would point somewhere else. */
export function bridgeEndpointVersion(): number {
  return endpointVersion;
}

/** For useSyncExternalStore(onBridgeEndpoint, bridgeEndpointVersion). */
export function onBridgeEndpoint(listener: () => void): () => void {
  endpointListeners.add(listener);
  return () => endpointListeners.delete(listener);
}

function endpointChanged() {
  endpointVersion += 1;
  for (const listener of [...endpointListeners]) listener();
}

// Restarts ------------------------------------------------------------------------
// The desktop shell restarts a bridge that stopped (src-tauri/src/bridge.rs).
// The new one knows nothing of this page. Calls made meanwhile wait for it;
// what the old bridge held for the page (file access grants, project watches)
// is given to the new one; the processes the old one ran are reported as
// ended as soon as it goes. Nothing in the page's own state (unsaved edits
// included) is touched.

export type BridgeConnection = "connected" | "reconnecting" | "reconnected" | "failed";

let connection: BridgeConnection = "connected";
const connectionListeners = new Set<(state: BridgeConnection) => void>();

export function bridgeConnection(): BridgeConnection {
  return connection;
}

export function onBridgeConnection(listener: (state: BridgeConnection) => void): () => void {
  connectionListeners.add(listener);
  return () => connectionListeners.delete(listener);
}

function setConnection(next: BridgeConnection) {
  if (next === connection) return;
  connection = next;
  for (const listener of [...connectionListeners]) listener(next);
}

function bridgeDown() {
  if (!waiting) {
    const next = new Promise<BridgeEndpoint>((resolve, reject) => (waiting = {resolve, reject}));
    next.catch(() => undefined);
    endpointPromise = next;
  }
  closeStream();
  endProcesses();
  setConnection("reconnecting");
}

function bridgeFailed() {
  const error = new BridgeError("bridge-down", "The Studio bridge stopped and could not be restarted");
  const failed = Promise.reject<BridgeEndpoint>(error);
  failed.catch(() => undefined);
  endpointPromise = failed;
  waiting?.reject(error);
  waiting = null;
  closeStream();
  endProcesses();
  setConnection("failed");
}

/** Takes the shell's endpoint for bridge `next`; a newer generation is a restarted bridge. */
function adopt(at: BridgeEndpoint, next: number) {
  if (syncEndpoint && next < generation) return;
  const previous = syncEndpoint;
  const restarted = previous !== null && next !== generation;
  syncEndpoint = at;
  generation = next;
  // URLs made with another endpoint, or with the guess used before the first one was known.
  if (previous ? previous.base !== at.base || previous.token !== at.token : earlyUrls > 0) endpointChanged();
  if (waiting) {
    waiting.resolve(at);
    waiting = null;
  }
  endpointPromise = Promise.resolve(at);
  if (restarted) {
    closeStream();
    endProcesses();
    void giveBack();
  }
  if (streamWanted && !stream) openStream();
  if (restarted || connection === "reconnecting" || connection === "failed") setConnection("reconnected");
}

async function followShell() {
  const {listen} = await import("@tauri-apps/api/event");
  await listen<ShellStatus>("bridge-status", (event) => applyShellStatus(event.payload));
}

/** The newest status applied; an older one (a late answer to `bridge_status`) is ignored. */
let lastSequence = -1;

function applyShellStatus(status: ShellStatus) {
  if (typeof status.sequence === "number") {
    if (status.sequence <= lastSequence) return;
    lastSequence = status.sequence;
  }
  if (status.state === "ready" && status.endpoint) adopt(fromShell(status.endpoint), status.endpoint.generation ?? 0);
  else if (status.state === "restarting") bridgeDown();
  else if (status.state === "failed") bridgeFailed();
}

let checking = false;

/** Asks the shell how the bridge is: at start, and after a sign that it may be gone. */
async function checkShell() {
  if (!isTauri() || checking) return;
  checking = true;
  try {
    const {invoke} = await import("@tauri-apps/api/core");
    applyShellStatus(await invoke<ShellStatus>("bridge_status"));
  } catch {
    // The shell's event reports the same once it knows.
  } finally {
    checking = false;
  }
}

/** Starts the bridge again after the shell gave up restarting it. */
export async function restartBridge(): Promise<void> {
  if (!isTauri()) return;
  const {invoke} = await import("@tauri-apps/api/core");
  await invoke("bridge_restart");
}

// What the bridge holds for this page: paths it may serve (access.grant) and
// the project folders it watches (fs.watch, by the id it answered).
const grantedPaths = new Set<string>();
const watchedRoots = new Map<string, string>();

function remember(method: string, params: unknown, result: unknown) {
  const given = (params ?? {}) as {paths?: unknown; root?: unknown; id?: unknown};
  if (method === "access.grant" && Array.isArray(given.paths))
    for (const path of given.paths) if (typeof path === "string") grantedPaths.add(path);
  if (method === "fs.watch" && typeof given.root === "string" && typeof (result as {id?: unknown} | null)?.id === "string")
    watchedRoots.set((result as {id: string}).id, given.root);
  if (method === "fs.unwatch" && typeof given.id === "string") watchedRoots.delete(given.id);
}

/** Gives a restarted bridge what the old one held for this page. */
async function giveBack() {
  if (grantedPaths.size > 0) await call("access.grant", {paths: [...grantedPaths]}).catch(() => undefined);
  for (const root of new Set(watchedRoots.values())) await call("fs.watch", {root}).catch(() => undefined);
}

/** Processes the bridge reported started and not yet ended. */
const runningProcesses = new Set<string>();

/** The old bridge's processes ended with it (process_tree.rs); say so, as it cannot. */
function endProcesses() {
  const ended = [...runningProcesses];
  runningProcesses.clear();
  for (const id of ended) dispatch("proc.exit", {id, code: null, signal: "SIGKILL"});
}

// Every bridge numbers its processes from p1, so a restarted bridge's p1 is
// not the old one's. The page sees a restarted bridge's ids prefixed with its
// generation ("2:p1"); the first bridge's (and a browser session's) stay as they are.
const processMethods = new Set(["cli.run", "proc.kill", "proc.list"]);

function pageProcessId(id: string, of: number): string {
  return of > 1 ? `${of}:${id}` : id;
}

/** The id bridge `of` knows for a page's process id, or null when the process belonged to another bridge. */
function bridgeProcessId(id: string, of: number): string | null {
  const match = /^(\d+):(.*)$/u.exec(id);
  const owner = match ? Number(match[1]) : 1;
  return owner === Math.max(of, 1) ? (match ? match[2]! : id) : null;
}

function withPageIds<T>(method: string, result: T, of: number): T {
  if (method === "cli.run") {
    const run = result as {id?: unknown};
    if (typeof run?.id === "string") return {...run, id: pageProcessId(run.id, of)} as T;
  }
  if (method === "proc.list" && Array.isArray(result))
    return result.map((item: {id: string}) => ({...item, id: pageProcessId(item.id, of)})) as T;
  return result;
}

/** URLs handed out before the endpoint was known (main.tsx waits for it before the first render). */
let earlyUrls = 0;

/** How many file URLs were made with a guessed endpoint, which the desktop app's bridge does not serve. */
export function earlyFileUrls(): number {
  return earlyUrls;
}

/** What project.backup wrote (bridge/backup.ts). */
export interface BackupResult {
  path: string;
  files: number;
  bytes: number;
  skippedLinks: string[];
  /** Files that could not be read (locked, gone): the backup is incomplete without them. */
  skipped: {name: string; reason: string}[];
  incomplete: boolean;
  /** Key-like files a full backup holds. */
  secrets: string[];
  /** What a copy to share left out. */
  leftOut: string[];
}

export class BridgeError extends Error {
  code: string;
  /** Details a refusal carries (names, sizes), when the bridge sent any. */
  data?: Record<string, unknown>;
  constructor(code: string, message: string, data?: Record<string, unknown>) {
    super(message);
    this.code = code;
    if (data) this.data = data;
  }
}

async function failure(response: Response): Promise<BridgeError> {
  const body = (await response.json().catch(() => null)) as {error?: {code: string; message: string}} | null;
  if (body?.error) return new BridgeError(body.error.code, body.error.message);
  return new BridgeError(`http-${response.status}`, `Bridge request failed (${response.status})`);
}

const untrustedListeners = new Set<() => void>();

/** Called when the bridge refused to run project code because the project is not trusted (code `untrusted`). */
export function onUntrusted(listener: () => void): () => void {
  untrustedListeners.add(listener);
  return () => void untrustedListeners.delete(listener);
}

export async function call<T = unknown>(method: string, params?: unknown): Promise<T> {
  const {base, token} = await endpoint();
  const of = generation;
  let sent = params;
  if (method === "proc.kill") {
    const id = bridgeProcessId(String((params as {id?: unknown} | null)?.id ?? ""), of);
    // A process of a bridge that has stopped ended with it.
    if (id === null) return false as T;
    sent = {...(params as object), id};
  }
  let response: Response;
  try {
    response = await fetch(`${base}/rpc`, {
      method: "POST",
      headers: {"content-type": "application/json", "x-bridge-token": token},
      body: JSON.stringify({method, params: sent}),
    });
  } catch (error) {
    // No answer at all: the bridge may be gone.
    void checkShell();
    throw error;
  }
  if (!response.ok) throw await failure(response);
  const body = (await response.json()) as {result?: T; error?: {code: string; message: string; data?: Record<string, unknown>}};
  if (body.error) {
    // Project code that may not run yet (lib/project/trust.ts says so, once).
    if (body.error.code === "untrusted") for (const listener of untrustedListeners) listener();
    throw new BridgeError(body.error.code, body.error.message, body.error.data);
  }
  remember(method, params, body.result);
  return (processMethods.has(method) ? withPageIds(method, body.result, of) : body.result) as T;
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
/**
 * `fs.watchState` {root, state: "lost" | "restored" | "stopped", code?, message?}: a project watch failed,
 * came back or was given up. `bridge.fault` {kind, message}: the bridge caught an error outside any call and kept running.
 * `proc.phase` {id, phase, at}: the step a `create` run has entered ("template", then "install"; bridge/create-progress.ts).
 * `mcp.call` {id, pageId, tool, args, client}: an AI assistant's tool call for this page to run; `mcp.status`: who is connected (lib/mcp/host.ts).
 */
const knownEvents = ["proc.start", "proc.output", "proc.phase", "proc.exit", "fs.change", "fs.watchState", "bridge.fault", "mcp.call", "mcp.status"];

function dispatch(name: string, data: unknown) {
  const id = (data as {id?: unknown} | null)?.id;
  if (name === "proc.start" && typeof id === "string") runningProcesses.add(id);
  if (name === "proc.exit" && typeof id === "string") runningProcesses.delete(id);
  if (name === "bridge.fault") console.error("PrismatiX Studio: the bridge caught an error", data);
  for (const listener of [...(listeners.get(name) ?? [])]) listener(data as never);
}

// Exactly one event stream per page. Browsers allow six connections per host:
// every extra open stream takes one away from bridge calls, and with a few of
// them requests queue forever. Listeners registered before the endpoint
// resolves share the same pending connection. A restarted bridge gets a new
// stream (the old one points at a port nobody listens on any more).
let stream: EventSource | null = null;
let streamWanted = false;
let opening = false;
/** The stream failed: the browser is retrying it. */
let streamLost = false;

function openStream() {
  if (stream || opening) return;
  opening = true;
  void endpoint().then(
    (at) => {
      opening = false;
      if (stream || !streamWanted) return;
      const {base, token} = syncEndpoint ?? at;
      const of = generation;
      const source = new EventSource(`${base}/events?token=${token}`);
      for (const name of knownEvents) {
        source.addEventListener(name, (event) => {
          const data = JSON.parse((event as MessageEvent<string>).data) as {id?: unknown} | null;
          const process = name.startsWith("proc.") && typeof data?.id === "string";
          dispatch(name, process ? {...data, id: pageProcessId(data.id as string, of)} : data);
        });
      }
      source.addEventListener("error", () => streamFailed(source));
      source.addEventListener("open", () => streamOpened(source));
      stream = source;
    },
    () => {
      opening = false;
    },
  );
}

function closeStream() {
  stream?.close();
  stream = null;
  streamLost = false;
}

function streamFailed(source: EventSource) {
  if (source !== stream) return;
  streamLost = true;
  if (isTauri()) {
    void checkShell();
    // The browser gives up on a stream that answered with an error; open another while the same bridge runs.
    if (source.readyState === 2) {
      setTimeout(() => {
        if (stream !== source) return;
        closeStream();
        openStream();
      }, 1000);
    }
  } else {
    // A browser session has no shell to ask: the stream retrying is the only sign.
    setConnection("reconnecting");
  }
}

function streamOpened(source: EventSource) {
  if (source !== stream || !streamLost) return;
  streamLost = false;
  if (!isTauri()) {
    // The development bridge may have been restarted by hand; giving back is harmless if it was not.
    void giveBack();
    setConnection("reconnected");
  }
}

// A module reload during development must not leave the old stream open.
import.meta.hot?.dispose(() => closeStream());

export function on<T>(event: string, listener: (data: T) => void): () => void {
  streamWanted = true;
  openStream();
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
  /** Whether `path` is inside `root` on disk, links and junctions followed (false for a path that does not exist). */
  within: (path: string, root: string) => call<{inside: boolean; real?: string}>("fs.within", {path, root}),
  stat: (path: string) => call<{exists: boolean; kind?: "file" | "directory"; size?: number; mtime?: number}>("fs.stat", {path}),
  /** The cloud drive that syncs `path` (OneDrive, iCloud Drive, Dropbox), or null; null too from a bridge that cannot tell. */
  cloudSync: (path: string) => call<{provider: "onedrive" | "icloud" | "dropbox"; root: string} | null>("fs.cloudSync", {path}).catch(() => null),
  /** Whether the folder exists and can take new folders (new projects go there); false when it cannot be checked. */
  usableFolder: (path: string) => call<boolean>("fs.usableFolder", {path}).catch(() => false),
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
  /**
   * Bring a Story's save-identity sidecar in line with its saved text; `moves`
   * (1-based lines of `previousSource`, the text the sidecar was written for,
   * and of the saved text) are lines that kept their identity where they went.
   */
  syncIds: (projectRoot: string, path: string, carried?: {moves: {from: number; to: number; lines?: number}[]; previousSource: string}) =>
    call<StoryIdsSync>("story.syncIds", {projectRoot, path, ...(carried ? {moves: carried.moves, previousSource: carried.previousSource} : {})}),
  /** syncIds for many Stories in one call, answered by path; one that fails does not stop the others. */
  /** Where save identities are in the Stories on disk: {id: {path, line}} for each one found. */
  locateIds: (projectRoot: string, paths: string[], ids: string[]) =>
    call<Record<string, {path: string; line: number}>>("story.locateIds", {projectRoot, paths, ids}),
  /** Every dialogue and narration line's ID in one Story as saved, by ID. */
  lineIds: (projectRoot: string, path: string) =>
    call<Record<string, {path: string; line: number}>>("story.lineIds", {projectRoot, path}),
  syncIdsMany: (projectRoot: string, paths: string[]) =>
    call<Record<string, StoryIdsSync | {status: "error"; code: string; message: string}>>("story.syncIdsMany", {projectRoot, paths}),
  /** Compile one scene's unsaved text with the project's SDK (live diagnostics); "superseded": a newer check of the scene replaced it. */
  check: (projectRoot: string, path: string, text: string, revision: number) =>
    call<{status: "project" | "standalone" | "no-sdk" | "superseded"; diagnostics: StoryCheckDiagnostic[]; variables: string[]; ms: number}>(
      "story.check", {projectRoot, path, text, revision}),
  /** Lines `startLine`..`endLine` of a Story's unsaved text as a command of the author's own (the SDK's extractStoryCommand). */
  extractCommand: (params: {projectRoot: string; path: string; text: string; startLine: number; endLine: number; name: string; description?: string; revision?: number}) =>
    call<StoryCommandExtraction>("story.extractCommand", params),
};

/** The Story debugger of the game Play started (bridge/methods-debug.ts). */
export const debugBridge = {
  /** One debugger request: the Player's answer and the events since the last request, or no game open. */
  send: (projectRoot: string, request: object) =>
    call<{status: "ok"; response: unknown; events: unknown[]} | {status: "no-game"} | {status: "failed"; code: string; message: string}>(
      "play.debug", {projectRoot, request}),
  /** Waits up to `timeoutMs` for the game's next debugger events (the Player answers as soon as the story stops). */
  events: (projectRoot: string, timeoutMs = 25_000) =>
    call<{status: "ok"; events: unknown[]; timedOut?: boolean; replaced?: boolean} | {status: "no-game"} | {status: "failed"; code: string; message: string}>(
      "play.debugEvents", {projectRoot, timeoutMs}),
};

/** What story.extractCommand answers: the SDK's proposal, or why not ("refused", with what to select). */
export interface StoryCommandExtraction {
  status: "ok" | "refused" | "no-sdk";
  extraction?: {
    name: string;
    parameters: {name: string; type: string; value: string; required: boolean}[];
    definition: string;
    call: string;
    source: string;
  };
  diagnostics: StoryCheckDiagnostic[];
}

let cliGuard: ((projectRoot: string | undefined) => void) | null = null;

/**
 * Checked before every CLI call: lib/project/trust.ts throws (code
 * `untrusted`, in the author's language) for the open project while it is
 * not trusted, so nothing is sent that the bridge would refuse anyway.
 */
export function setCliGuard(guard: ((projectRoot: string | undefined) => void) | null) {
  cliGuard = guard;
}

export const cli = {
  locate: (projectRoot?: string) =>
    call<{cli: string | null; source: "project" | "engine" | null; sdk: string | null}>("cli.locate", {projectRoot}),
  run: async (args: string[], options: {projectRoot?: string; cwd?: string; label?: string} = {}) => {
    cliGuard?.(options.projectRoot);
    return call<{id: string; source: string}>("cli.run", {args, ...options});
  },
  exec: async (args: string[], options: {projectRoot?: string; cwd?: string; timeoutMs?: number} = {}) => {
    cliGuard?.(options.projectRoot);
    return call<{code: number | null; stdout: string; stderr: string; records: CliRecord[]}>("cli.exec", {args, ...options});
  },
  kill: (id: string) => call<boolean>("proc.kill", {id}),
};

export const project = {
  /**
   * Moves the folder that a cancelled or failed `create` run (its page process
   * id) made to the system trash. `removed: false` when the bridge refuses (the
   * folder was there before, the run is still going, or it ran under a bridge
   * that has since restarted).
   */
  discardCreated: async (processId: string): Promise<{removed: boolean}> => {
    const id = bridgeProcessId(processId, generation);
    if (id === null) return {removed: false};
    return call<{removed: boolean}>("project.discardCreated", {processId: id});
  },
  /**
   * Writes `root` as one dated zip into `folder` (bridge/backup.ts): "full"
   * for the author, "share" to give to others. `job` lets cancelBackup stop it.
   */
  backup: (root: string, folder: string, name: string, options: {kind?: "full" | "share"; includeGit?: boolean; fileLabel?: string; job?: string; excludes?: string[]} = {}) =>
    call<BackupResult>("project.backup", {root, folder, project: name, ...options}),
  /** Unpacks a backup into a new folder `name` under `parent`; `trust` and `identity` only for a zip this Studio wrote from a trusted project. */
  restore: (zip: string, parent: string, name: string, options: {encoding?: string; job?: string} = {}) =>
    call<{root: string; files: number; trust: {engine: "project" | "bundled"} | null; incomplete: boolean; project: string | null; identity: ProjectIdentity | null}>("project.restore", {zip, parent, name, ...options}),
  /** Stops the backup or restore started with `job`; what it wrote so far is removed. */
  cancelBackup: (job: string) => call<{cancelled: boolean}>("project.cancelBackup", {job}),
  /** Whether the project holds code the Studio would run, and whether the author trusted it (bridge/trust.ts). */
  trustState: (root: string, options: {fresh?: boolean} = {}) => call<ProjectTrustInfo>("project.trustState", {root, ...options}),
  /** Writes the launcher file that opens the project from the file manager, unless the folder has one (bridge/launcher.ts). */
  writeLauncher: (root: string) => call<{name: string; written: boolean}>("project.writeLauncher", {root}),
  /** Whether the project's engine packages point at the tarballs this Studio carries (bridge/engine-refs.ts). */
  engineRefs: (root: string) => call<EngineRefsPlan>("project.engineRefs", {root}),
  /** Points them there (`version`: also to another engine version, then updates the installed packages). */
  relinkEngine: (root: string, options: {version?: boolean} = {}) =>
    call<{plan: EngineRefsPlan; changed: boolean; installed: boolean; output: string}>("project.relinkEngine", {root, ...options}),
  /** The identity of the folder a create run (page process id) made; null when it was there before. */
  createdIdentity: async (processId: string): Promise<ProjectIdentity | null> => {
    const id = bridgeProcessId(processId, generation);
    if (id === null) return null;
    return call<ProjectIdentity | null>("project.createdIdentity", {processId: id});
  },
};

/** What pointing a project's engine packages at the Studio's would change (bridge/engine-refs.ts). */
export interface EngineRefsPlan {
  state: "none" | "current" | "relink" | "version";
  projectVersion: string | null;
  studioVersion: string | null;
  changes: Record<string, string | null>;
}

export interface ProjectIdentity {
  realRoot: string;
  id: string;
  /** When the folder was made (ms). */
  created: number;
}

export interface ProjectTrustInfo {
  state: "trusted" | "untrusted";
  ownCli: boolean;
  engine: "project" | "bundled" | null;
  identity: ProjectIdentity | null;
}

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

const revealedListeners = new Set<(path: string) => void>();

/** Called when the bridge showed a file in its folder instead of running it (a program, a script, a shortcut). */
export function onRevealedInstead(listener: (path: string) => void): () => void {
  revealedListeners.add(listener);
  return () => void revealedListeners.delete(listener);
}

export const shell = {
  open: async (path: string): Promise<boolean> => {
    const result = await call<boolean | {revealed: true}>("shell.open", {path});
    if (result && typeof result === "object" && result.revealed) {
      for (const listener of revealedListeners) listener(path);
      return false;
    }
    return result === true;
  },
  openUrl,
  reveal: (path: string) => call<boolean>("shell.reveal", {path}),
  editors: () => call<{id: string; command: string; path: string}[]>("shell.editors"),
  edit: (path: string, options: {line?: number; column?: number; editor?: string; application?: string} = {}) =>
    call<boolean>("shell.edit", {path, ...options}),
};

export const app = {
  info: () => call<{node: string; nodePath: string; nodeSource: "bundled" | "PRISMATIX_NODE" | "system" | "dev"; platform: string;
    arch: string;
    /** PRISMATIX_NATIVE_USER_FILES split into folders, as the bridge (and the CLI it starts) sees it. */
    nativeUserFiles: string[];
    home: string; studioRoot: string; engineRoot: string | null;
    /** The folder of the engine's npm tarballs the Studio carries; null in a development run. */
    packagesDir?: string | null;
    /** The tarballs in packagesDir that are this Studio's engine (as its engine names them, not all the folder holds). */
    packages?: string[];
    pathSeparator: string}>("app.info"),
  readSettings: () => call<Record<string, unknown>>("settings.read"),
  writeSettings: (settings: Record<string, unknown>) => call<boolean>("settings.write", {settings}),
  detectProject: (path: string) => call<{root: string; manifest: string; kind: string} | null>("project.detect", {path}),
  storySchema: (projectRoot?: string) => call<{completions: unknown; schema: unknown; actorActions: string[] | null} | null>("sdk.storySchema", {projectRoot}),
  /** What the project's SDK does with Story the block editor must agree with (asked once per SDK). */
};
