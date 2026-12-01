// An in-memory stand-in for the Studio bridge (bridge/server.ts), for tests
// of the project store. The real client code (src/lib/host/bridge.ts) runs
// unchanged: this fakes what is on the other side of it, `fetch` (the RPC
// calls) and `EventSource` (fs.change events), so errors travel the same way
// they do in the app (a BridgeError with the server's code).
//
// It models what the store depends on:
// - files with modification times; `fs.write` is atomic and, given an
//   `expectedHash`, refuses with code `conflict` when the file changed;
// - the watcher: while a root is watched, every change (the Studio's own
//   writes with their temporary files, outside edits) is an `fs.change` event;
// - controllable latency per method, and failures (EPERM on rename, a
//   conflict reply...) to inject.

import {createHash} from "node:crypto";
import type {FakeClock} from "./fake-clock.ts";

export interface FakeFile {
  text: string;
  mtime: number;
}

export interface BridgeCall {
  method: string;
  params: Record<string, unknown>;
  at: number;
}

export interface InjectedError {
  code: string;
  message?: string;
}

interface Rule {
  method: string;
  when?: (params: Record<string, unknown>) => boolean;
  error: InjectedError;
  remaining: number;
}

class RpcFailure extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

// EventSource -----------------------------------------------------------------------

type EventHandler = (event: {data: string}) => void;

/** The page's event stream; the bridge client opens one for good, so it is shared by every test. */
export class FakeEventSource {
  static instances = new Set<FakeEventSource>();
  readonly url: string;
  private handlers = new Map<string, Set<EventHandler>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.add(this);
  }

  addEventListener(name: string, handler: EventHandler) {
    const set = this.handlers.get(name) ?? new Set();
    set.add(handler);
    this.handlers.set(name, set);
  }

  close() {
    FakeEventSource.instances.delete(this);
  }

  static dispatch(name: string, data: unknown) {
    const payload = {data: JSON.stringify(data)};
    for (const source of [...FakeEventSource.instances]) for (const handler of source.handlers.get(name) ?? []) handler(payload);
  }
}

// The bridge ------------------------------------------------------------------------

export class FakeBridge {
  readonly files = new Map<string, FakeFile>();
  readonly directories = new Set<string>();
  readonly calls: BridgeCall[] = [];
  /** Every `fs.write` that landed, in order. */
  readonly writes: {path: string; text: string}[] = [];
  readonly trashed: {from: string; to: string}[] = [];
  /** Watched roots by watch id. */
  readonly watches = new Map<string, string>();
  settings: Record<string, unknown> = {};
  /** Report the Studio's own writes as change events (the real watcher does), with their temporary file. */
  echoWrites = true;
  /** When those events arrive: "after" the write's reply (a millisecond later), or "before" it. */
  echoTiming: "after" | "before" = "after";

  private clock: FakeClock;
  private lastMtime = 0;
  private watchCount = 0;
  private latencies = new Map<string, (params: Record<string, unknown>) => number>();
  private rules: Rule[] = [];
  private handlers = new Map<string, (params: Record<string, unknown>) => unknown>();

  constructor(clock: FakeClock) {
    this.clock = clock;
  }

  // Setting up and changing files -----------------------------------------------------

  private stamp(): number {
    this.lastMtime = Math.max(this.lastMtime + 1, this.clock.now);
    return this.lastMtime;
  }

  /** Puts a file in place without telling anyone (the state before the Studio looked). */
  seed(path: string, text: string): void {
    this.files.set(path, {text, mtime: this.stamp()});
    for (let dir = dirname(path); dir; dir = dirname(dir)) this.directories.add(dir);
  }

  seedAll(files: Record<string, string>): void {
    for (const [path, text] of Object.entries(files)) this.seed(path, text);
  }

  text(path: string): string | undefined {
    return this.files.get(path)?.text;
  }

  /** Another program writes a file: the watcher reports it. */
  edit(path: string, text: string): void {
    this.seed(path, text);
    this.emitChange(path, true);
  }

  /** Another program removes a file. */
  remove(path: string): void {
    this.files.delete(path);
    this.emitChange(path, false);
  }

  /** A change event as the watcher sends it, for the watched root that holds `path`. */
  emitChange(path: string, exists: boolean): void {
    for (const root of this.watches.values()) {
      if (path === root || path.startsWith(`${root}/`)) FakeEventSource.dispatch("fs.change", {root, path, exists});
    }
  }

  // Latency and failures --------------------------------------------------------------

  /** Every call of `method` takes `ms` (or what `ms(params)` says) of virtual time. */
  latency(method: string, ms: number | ((params: Record<string, unknown>) => number)): void {
    this.latencies.set(method, typeof ms === "number" ? () => ms : ms);
  }

  /** The next `times` calls of `method` (matching `when`) fail with `error`. */
  failNext(method: string, error: InjectedError, options: {times?: number; when?: (params: Record<string, unknown>) => boolean} = {}): void {
    this.rules.push({method, when: options.when, error, remaining: options.times ?? 1});
  }

  /** Calls of `method` fail until the returned function is called. */
  failUntilStopped(method: string, error: InjectedError, when?: (params: Record<string, unknown>) => boolean): () => void {
    const rule: Rule = {method, when, error, remaining: Infinity};
    this.rules.push(rule);
    return () => void (this.rules = this.rules.filter((item) => item !== rule));
  }

  clearFailures(): void {
    this.rules = [];
  }

  /** Replaces the answer to a method. */
  handle(method: string, handler: (params: Record<string, unknown>) => unknown): void {
    this.handlers.set(method, handler);
  }

  callsTo(method: string): BridgeCall[] {
    return this.calls.filter((call) => call.method === method);
  }

  // The RPC server --------------------------------------------------------------------

  /** The `fetch` the page's bridge client calls. */
  fetch = async (input: unknown, init?: {body?: unknown}): Promise<Response> => {
    const url = String(input);
    if (!url.endsWith("/rpc")) throw new Error(`FakeBridge: no route for ${url}`);
    const {method, params} = JSON.parse(String(init?.body)) as {method: string; params?: Record<string, unknown>};
    try {
      const result = await this.dispatch(method, params ?? {});
      return new Response(JSON.stringify({result: result ?? null}), {status: 200});
    } catch (error) {
      const failure = error as {code?: string; message?: string};
      return new Response(JSON.stringify({error: {code: failure.code ?? "internal", message: failure.message ?? String(error)}}), {status: 500});
    }
  };

  private async dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
    this.calls.push({method, params, at: this.clock.now});
    const wait = this.latencies.get(method)?.(params) ?? 0;
    if (wait > 0) await this.clock.sleep(wait);
    const rule = this.rules.find((item) => item.method === method && item.remaining > 0 && (!item.when || item.when(params)));
    if (rule) {
      rule.remaining -= 1;
      throw new RpcFailure(rule.error.code, rule.error.message ?? `${rule.error.code}: ${method} failed`);
    }
    const custom = this.handlers.get(method);
    if (custom) return custom(params);
    return this.builtin(method, params);
  }

  private builtin(method: string, params: Record<string, unknown>): unknown {
    switch (method) {
      case "fs.read": {
        const path = String(params.path);
        const file = this.files.get(path);
        if (!file) throw new RpcFailure("ENOENT", `ENOENT: no such file or directory, open '${path}'`);
        return {content: file.text};
      }
      case "fs.readMany":
        return Object.fromEntries((params.paths as string[]).map((path) => [path, this.files.get(path)?.text ?? null]));
      case "fs.stat": {
        const path = String(params.path);
        const file = this.files.get(path);
        if (file) return {exists: true, kind: "file", size: Buffer.byteLength(file.text), mtime: file.mtime};
        if (this.directories.has(path)) return {exists: true, kind: "directory", size: 0, mtime: 0};
        return {exists: false};
      }
      case "fs.write":
        return this.write(String(params.path), String(params.content), params.expectedHash as string | undefined);
      case "fs.list":
        return this.list(String(params.path));
      case "fs.mkdir":
        this.directories.add(String(params.path));
        return true;
      case "fs.rename": {
        const from = String(params.from);
        const file = this.files.get(from);
        if (!file) throw new RpcFailure("ENOENT", `ENOENT: no such file or directory, rename '${from}'`);
        this.files.delete(from);
        this.files.set(String(params.to), {...file, mtime: this.stamp()});
        this.emitChange(from, false);
        this.emitChange(String(params.to), true);
        return {path: String(params.to)};
      }
      case "fs.trash": {
        const from = String(params.path);
        const file = this.files.get(from);
        if (!file) throw new RpcFailure("ENOENT", `ENOENT: no such file or directory, rename '${from}'`);
        const to = `${String(params.projectRoot)}/.prismatix-studio/trash/${this.trashed.length}${from.slice(String(params.projectRoot).length)}`;
        this.files.delete(from);
        this.files.set(to, file);
        this.trashed.push({from, to});
        this.emitChange(from, false);
        return {trashed: to};
      }
      case "fs.restore": {
        const file = this.files.get(String(params.trashed));
        if (!file) throw new RpcFailure("ENOENT", "ENOENT: nothing to restore");
        this.files.delete(String(params.trashed));
        this.seed(String(params.original), file.text);
        this.emitChange(String(params.original), true);
        return true;
      }
      case "fs.watch": {
        const id = `watch-${(this.watchCount += 1)}`;
        this.watches.set(id, String(params.root));
        return {id};
      }
      case "fs.unwatch":
        return this.watches.delete(String(params.id));
      case "project.detect": {
        // As the real bridge: from a file its folder, then up to the first folder with a manifest.
        let root = String(params.path).replace(/\/+$/u, "");
        if (this.files.has(root)) root = dirname(root);
        else if (!this.directories.has(root)) return null;
        for (; root; root = dirname(root)) {
          if (this.files.has(`${root}/prismatix.json`)) return {root, manifest: `${root}/prismatix.json`, kind: "prismatix.json"};
          if (this.files.has(`${root}/project.pxproject`)) return {root, manifest: `${root}/project.pxproject`, kind: "project.pxproject"};
        }
        return null;
      }
      case "settings.read":
        return this.settings;
      case "settings.write":
        this.settings = params.settings as Record<string, unknown>;
        return true;
      case "cli.locate":
        return {cli: null, source: "project", sdk: null};
      case "cli.exec":
        return {code: 0, stdout: "", stderr: "", records: [{valid: true}]};
      case "project.trustState":
        // Trusted unless a test says otherwise (bridge/trust.ts decides in the app).
        return {state: "trusted", ownCli: false, engine: "bundled", identity: {realRoot: String(params.root), id: "1", created: 1}};
      case "story.syncIds":
        return {status: "unchanged"};
      case "story.syncIdsMany":
        return Object.fromEntries((params.paths as string[]).map((path) => [path, {status: "unchanged"}]));
      default:
        throw new RpcFailure("unsupported", `FakeBridge: ${method} is not modelled`);
    }
  }

  private write(path: string, text: string, expectedHash?: string): {mtime: number; size: number} {
    if (typeof expectedHash === "string") {
      const current = this.files.get(path);
      if (current && sha256(current.text) !== expectedHash) throw new RpcFailure("conflict", `${path} changed on disk since it was loaded`);
    }
    this.seed(path, text);
    this.writes.push({path, text});
    if (this.echoWrites) {
      // An atomic write: a temporary file next to the target, renamed over it.
      const echo = () => {
        this.emitChange(`${path}.4242.a1b2.tmp`, true);
        this.emitChange(`${path}.4242.a1b2.tmp`, false);
        this.emitChange(path, true);
      };
      if (this.echoTiming === "before") echo();
      else void this.clock.sleep(1).then(echo);
    }
    const file = this.files.get(path)!;
    return {mtime: file.mtime, size: Buffer.byteLength(text)};
  }

  private list(root: string): unknown[] {
    const hidden = (path: string) => path.slice(root.length + 1).split("/").some((part) => (part.startsWith(".") && part !== ".prismatix-studio") || part === "node_modules") || path.includes("/.prismatix-studio/trash");
    const entries: {path: string; name: string; kind: "file" | "directory"; size: number; mtime: number}[] = [];
    for (const dir of this.directories) {
      if (dir.startsWith(`${root}/`) && !hidden(dir)) entries.push({path: dir, name: dir.slice(dir.lastIndexOf("/") + 1), kind: "directory", size: 0, mtime: 0});
    }
    for (const [path, file] of this.files) {
      if (path.startsWith(`${root}/`) && !hidden(path)) entries.push({path, name: path.slice(path.lastIndexOf("/") + 1), kind: "file", size: Buffer.byteLength(file.text), mtime: file.mtime});
    }
    return entries.sort((a, b) => (a.path < b.path ? -1 : 1));
  }
}
