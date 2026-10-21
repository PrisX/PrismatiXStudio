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

export class BridgeError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export async function call<T = unknown>(method: string, params?: unknown): Promise<T> {
  const {base, token} = await endpoint();
  const response = await fetch(`${base}/rpc`, {
    method: "POST",
    headers: {"content-type": "application/json", "x-bridge-token": token},
    body: JSON.stringify({method, params}),
  });
  if (!response.ok) throw new BridgeError(`http-${response.status}`, `Bridge request failed (${response.status})`);
  const body = (await response.json()) as {result?: T; error?: {code: string; message: string}};
  if (body.error) throw new BridgeError(body.error.code, body.error.message);
  return body.result as T;
}

/** A URL that serves a project file's bytes, for <img>, <audio> and <video>. */
export function fileUrl(path: string, version?: number | string): string {
  const current = syncEndpoint ?? {base: "/bridge", token: "dev"};
  const v = version === undefined ? "" : `&v=${encodeURIComponent(String(version))}`;
  return `${current.base}/file?token=${current.token}&path=${encodeURIComponent(path)}${v}`;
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
  read: (path: string) => call<{content: string}>("fs.read", {path}).then((result) => result.content),
  readBase64: (path: string) => call<{content: string}>("fs.read", {path, encoding: "base64"}).then((result) => result.content),
  readMany: (paths: string[]) => call<Record<string, string | null>>("fs.readMany", {paths}),
  write: (path: string, content: string) => call<{mtime: number; size: number}>("fs.write", {path, content}),
  writeBase64: (path: string, content: string) => call<{mtime: number; size: number}>("fs.write", {path, content, encoding: "base64"}),
  list: (path: string, options: {recursive?: boolean; depth?: number; hidden?: boolean} = {}) =>
    call<FileEntry[]>("fs.list", {path, ...options}),
  stat: (path: string) => call<{exists: boolean; kind?: "file" | "directory"; size?: number; mtime?: number}>("fs.stat", {path}),
  mkdir: (path: string) => call<boolean>("fs.mkdir", {path}),
  rename: (from: string, to: string) => call<{path: string}>("fs.rename", {from, to}),
  copy: (from: string, to: string) => call<{path: string}>("fs.copy", {from, to}),
  trash: (path: string, projectRoot: string) => call<{trashed: string}>("fs.trash", {path, projectRoot}),
  restore: (trashed: string, original: string) => call<boolean>("fs.restore", {trashed, original}),
  import: (sources: string[], destination: string) => call<{source: string; path: string}[]>("fs.import", {sources, destination}),
  writeBase64Many: (files: {path: string; content: string}[]) => call<string[]>("fs.writeBase64Many", {files}),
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
  /** Compile one scene's unsaved text with the project's SDK (live diagnostics). */
  check: (projectRoot: string, path: string, text: string, revision: number) =>
    call<{status: "project" | "standalone" | "no-sdk"; diagnostics: StoryCheckDiagnostic[]; variables: string[]; ms: number}>(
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

export const shell = {
  open: (path: string) => call<boolean>("shell.open", {path}),
  openUrl: (url: string) => call<boolean>("shell.openUrl", {url}),
  reveal: (path: string) => call<boolean>("shell.reveal", {path}),
  editors: () => call<{id: string; command: string; path: string}[]>("shell.editors"),
  edit: (path: string, options: {line?: number; column?: number; editor?: string; application?: string} = {}) =>
    call<boolean>("shell.edit", {path, ...options}),
};

export const app = {
  info: () => call<{node: string; nodePath: string; nodeSource: "bundled" | "PRISMATIX_NODE" | "system" | "dev"; platform: string; home: string; studioRoot: string; engineRoot: string | null; pathSeparator: string}>("app.info"),
  readSettings: () => call<Record<string, unknown>>("settings.read"),
  writeSettings: (settings: Record<string, unknown>) => call<boolean>("settings.write", {settings}),
  detectProject: (path: string) => call<{root: string; manifest: string; kind: string} | null>("project.detect", {path}),
  storySchema: (projectRoot?: string) => call<{completions: unknown; schema: unknown; actorActions: string[] | null} | null>("sdk.storySchema", {projectRoot}),
};
