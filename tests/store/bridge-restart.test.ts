// The desktop shell restarts a bridge that stopped (src-tauri/src/bridge.rs)
// and reports it through the `bridge-status` event (and `bridge_status`). The
// page's bridge client (src/lib/host/bridge.ts) must carry on: calls made
// meanwhile wait for the new bridge, what the old one held for the page is
// given to the new one, its processes are reported as ended as soon as it
// goes, and the event stream moves to the new endpoint. Each test loads its own
// copy of the client, as a page (re)load would.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";

type Client = typeof import("../../src/lib/host/bridge.ts");
type ShellEndpoint = {port: number; token: string; generation: number};
type ShellStatus = {state: string; endpoint: ShellEndpoint | null; sequence: number};

// The Tauri side: commands answered here, events emitted by calling the handler `listen` registered.
const callbacks = new Map<number, (message: unknown) => void>();
let nextCallback = 1;
let shell: ShellStatus = {state: "starting", endpoint: null, sequence: 0};
/** What `bridge_status` answers when it differs from `shell` (a late answer). */
let polled: ShellStatus | null = null;
let restartAsked = 0;
let statusHandler: ((message: unknown) => void) | null = null;
/** `bridge_status` questions since the current client started listening. */
let asks = 0;

(globalThis as Record<string, unknown>).window = {
  __TAURI_INTERNALS__: {
    transformCallback(callback: (message: unknown) => void) {
      const id = nextCallback++;
      callbacks.set(id, callback);
      return id;
    },
    unregisterCallback(id: number) {
      callbacks.delete(id);
    },
    async invoke(command: string, args: Record<string, unknown>) {
      if (command === "bridge_endpoint") return shell.state === "ready" ? shell.endpoint : null;
      if (command === "bridge_status") {
        if (statusHandler) asks += 1;
        return polled ?? shell;
      }
      if (command === "bridge_restart") return void (restartAsked += 1);
      if (command === "plugin:event|listen" && args.event === "bridge-status") {
        statusHandler = callbacks.get(args.handler as number)!;
        asks = 0;
        return 1;
      }
      throw new Error(`unexpected command ${command}`);
    },
  },
};

/** The shell changes state; with `silently` the UI is not told (an event that went missing). */
function emit(state: string, endpoint: ShellEndpoint | null = null, options: {silently?: boolean} = {}) {
  shell = {state, endpoint, sequence: shell.sequence + 1};
  if (!options.silently) statusHandler?.({event: "bridge-status", id: 1, payload: shell});
}

// The bridges' side: RPC calls by port, and the page's event streams.
const calls: {port: number; method: string; params: unknown}[] = [];
globalThis.fetch = (async (url: string, init: {body: string}) => {
  const port = Number(new URL(url).port);
  const {method, params} = JSON.parse(init.body) as {method: string; params: {root?: string}};
  calls.push({port, method, params});
  const result = method === "fs.watch" ? {id: params.root} : method === "cli.run" ? {id: "p1", source: "project"} : true;
  return new Response(JSON.stringify({result}), {status: 200});
}) as typeof fetch;

class FakeStream {
  static open: FakeStream[] = [];
  readyState = 1;
  readonly url: string;
  private handlers = new Map<string, ((event: {data: string}) => void)[]>();
  constructor(url: string) {
    this.url = url;
    FakeStream.open.push(this);
  }
  addEventListener(name: string, handler: (event: {data: string}) => void) {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]);
  }
  close() {
    FakeStream.open = FakeStream.open.filter((stream) => stream !== this);
  }
  send(name: string, data: unknown) {
    for (const handler of this.handlers.get(name) ?? []) handler({data: JSON.stringify(data)});
  }
}
(globalThis as Record<string, unknown>).EventSource = FakeStream;

// No test waits a fixed time for the client: under a loaded machine (the whole
// suite in parallel) its dynamic imports and fake answers take as long as they
// take. `until` waits for what the test needs to have happened; `drain` lets
// every promise continuation already queued run.
const drain = () => new Promise((resolve) => setImmediate(resolve));

async function until(condition: () => boolean, what: string) {
  const deadline = Date.now() + 10_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await drain();
  }
  await drain();
}

let loads = 0;
/**
 * A fresh copy of the client, as after a page load; the streams of the
 * previous one are dropped. Resolves once the client listens to the shell and
 * has applied the shell's answer to its first question.
 */
async function loadClient(): Promise<Client> {
  FakeStream.open = [];
  statusHandler = null;
  polled = null;
  loads += 1;
  const client = await (import(`../../src/lib/host/bridge.ts?load=${loads}`) as Promise<Client>);
  await until(() => statusHandler !== null && asks > 0, "the client to listen and ask the shell");
  return client;
}

const bridgeDown = (error: Error & {code?: string}) => error.code === "bridge-down";

test("a restarted bridge takes over without the page losing its place", async () => {
  emit("ready", {port: 1000, token: "a", generation: 1});
  const bridge = await loadClient();
  const connections: string[] = [];
  bridge.onBridgeConnection((state) => connections.push(state));
  const exits: unknown[] = [];
  bridge.on("proc.exit", (event) => exits.push(event));
  await bridge.endpoint();
  await until(() => FakeStream.open.length === 1, "the event stream");
  assert.match(FakeStream.open[0]!.url, /127\.0\.0\.1:1000\/bridge\/events\?token=a/u);

  // State the first bridge holds for the page.
  await bridge.call("access.grant", {paths: ["C:/art"]});
  await bridge.fs.watch("C:/game");
  await bridge.fs.watch("C:/old");
  await bridge.fs.unwatch("C:/old");
  FakeStream.open[0]!.send("proc.start", {id: "p1", label: "play"});
  FakeStream.open[0]!.send("proc.start", {id: "p2"});
  FakeStream.open[0]!.send("proc.exit", {id: "p2", code: 0});
  assert.deepEqual(exits, [{id: "p2", code: 0}]);

  // It stops: its running process is reported as ended at once, and calls wait instead of failing.
  emit("restarting");
  assert.equal(bridge.bridgeConnection(), "reconnecting");
  assert.deepEqual(exits.at(-1), {id: "p1", code: null, signal: "SIGKILL"});
  assert.equal(exits.length, 2);
  assert.equal(FakeStream.open.length, 0, "the old stream is closed");
  calls.length = 0;
  let answered = false;
  const pending = bridge.call("fs.stat", {path: "C:/game/a.txt"}).then(() => (answered = true));
  await drain();
  assert.equal(answered, false);

  // The new one is ready on another port (the one before was taken) with the same token.
  const version = bridge.bridgeEndpointVersion();
  emit("ready", {port: 2000, token: "a", generation: 2});
  await pending;
  await until(() => calls.some((call) => call.method === "fs.watch") && FakeStream.open.length === 1, "the new bridge to get the page's watches and stream");
  assert.equal(bridge.bridgeConnection(), "reconnected");
  assert.equal(bridge.bridgeEndpointVersion(), version + 1, "file URLs made before point elsewhere now");
  assert.ok(calls.every((call) => call.port === 2000));
  assert.deepEqual(calls.map((call) => call.method).sort(), ["access.grant", "fs.stat", "fs.watch"]);
  assert.deepEqual(calls.find((call) => call.method === "fs.watch")!.params, {root: "C:/game"});
  assert.deepEqual(calls.find((call) => call.method === "access.grant")!.params, {paths: ["C:/art"]});
  assert.equal(exits.length, 2, "nothing more to end");
  assert.equal(FakeStream.open.length, 1);
  assert.match(FakeStream.open[0]!.url, /127\.0\.0\.1:2000\/bridge\/events\?token=a/u);
  assert.match(bridge.fileUrl("C:/game/a.png"), /127\.0\.0\.1:2000/u);

  // The new bridge numbers its processes from p1 again: the page sees them apart from the old p1.
  const run = await bridge.cli.run(["play"]);
  assert.equal(run.id, "2:p1");
  FakeStream.open[0]!.send("proc.exit", {id: "p1", code: 0});
  assert.deepEqual(exits.at(-1), {id: "2:p1", code: 0});
  calls.length = 0;
  assert.equal(await bridge.cli.kill("p1"), false, "the old bridge's p1 is gone; nothing is sent");
  await bridge.cli.kill("2:p1");
  assert.deepEqual(calls.map((call) => [call.method, call.params]), [["proc.kill", {id: "p1"}]]);

  // A restart that keeps the port and token leaves file URLs as they are.
  const kept = bridge.bridgeEndpointVersion();
  emit("restarting");
  emit("ready", {port: 2000, token: "a", generation: 3});
  await drain();
  assert.equal(bridge.bridgeEndpointVersion(), kept);

  // It stops for good: calls fail with a code the page can show, until a retry succeeds.
  emit("restarting");
  const failing = bridge.call("fs.stat", {path: "C:/game/a.txt"});
  emit("failed");
  await assert.rejects(failing, bridgeDown);
  assert.equal(bridge.bridgeConnection(), "failed");
  await assert.rejects(bridge.call("fs.stat", {path: "C:/game/a.txt"}), bridgeDown);
  await bridge.restartBridge();
  assert.equal(restartAsked, 1);
  emit("restarting");
  emit("ready", {port: 3000, token: "c", generation: 4});
  await bridge.call("fs.stat", {path: "C:/game/a.txt"});
  assert.equal(calls.at(-1)!.port, 3000);
  assert.deepEqual(connections, [
    "reconnecting", "reconnected", "reconnecting", "reconnected", "reconnecting", "failed", "reconnecting", "reconnected",
  ]);
});

test("a slow first start: calls wait, events flow and guessed file URLs are replaced", async () => {
  emit("starting");
  const bridge = await loadClient();
  const outputs: unknown[] = [];
  bridge.on("proc.output", (event) => outputs.push(event));
  const early = bridge.fileUrl("C:/game/a.png");
  assert.doesNotMatch(early, /127\.0\.0\.1/u);
  let answered = false;
  const pending = bridge.call("fs.stat", {path: "C:/game/a.txt"}).then(() => (answered = true));
  // Well past the old ten-second limit is out of reach here; what matters is that nothing gives up
  // across a few rounds of the client asking the shell.
  await until(() => asks >= 3, "the client to ask the shell again");
  assert.equal(answered, false);
  assert.equal(FakeStream.open.length, 0);
  emit("ready", {port: 4000, token: "d", generation: 1});
  await pending;
  await until(() => FakeStream.open.length === 1, "the event stream");
  assert.equal(bridge.bridgeConnection(), "connected");
  FakeStream.open[0]!.send("proc.output", {id: "p1", stream: "stdout", chunk: "hi"});
  assert.equal(outputs.length, 1);
  assert.match(bridge.fileUrl("C:/game/a.png"), /127\.0\.0\.1:4000/u);
  assert.equal(bridge.bridgeEndpointVersion(), 1, "the URL made with the guess is to be drawn again");
});

test("a ready the UI never heard of is found by asking", async () => {
  emit("starting");
  const bridge = await loadClient();
  emit("ready", {port: 4500, token: "e", generation: 1}, {silently: true});
  const at = await bridge.endpoint();
  assert.equal(at.base, "http://127.0.0.1:4500/bridge");
});

test("a page loaded while the shell has given up shows it and can try again", async () => {
  emit("failed");
  const bridge = await loadClient();
  assert.equal(bridge.bridgeConnection(), "failed");
  await assert.rejects(bridge.call("fs.stat", {path: "C:/game/a.txt"}), bridgeDown);
  await bridge.restartBridge();
  emit("restarting");
  emit("ready", {port: 5000, token: "f", generation: 6});
  await bridge.call("fs.stat", {path: "C:/game/a.txt"});
  assert.equal(calls.at(-1)!.port, 5000);
  assert.equal(bridge.bridgeConnection(), "reconnected");
});

test("a late answer to bridge_status does not undo a newer event", async () => {
  emit("ready", {port: 6000, token: "g", generation: 7});
  const bridge = await loadClient();
  await bridge.endpoint();
  emit("restarting");
  const stale = shell;
  emit("ready", {port: 6100, token: "h", generation: 8});
  // An RPC call fails at the network level, so the client asks the shell; the answer is the older "restarting".
  polled = {...stale};
  const asked = asks;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  await assert.rejects(bridge.call("fs.stat", {path: "C:/x"}));
  globalThis.fetch = realFetch;
  await until(() => asks > asked, "the client to ask the shell after the failed call");
  assert.equal(bridge.bridgeConnection(), "reconnected");
  await bridge.call("fs.stat", {path: "C:/x"});
  assert.equal(calls.at(-1)!.port, 6100);
});
