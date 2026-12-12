// The Story debugger in the Studio (lib/debug/store.ts, bridge/methods-debug.ts):
// breakpoints and watches are kept per project on this computer and sent
// only when the author set some; the engine's recorded session
// (Contracts/fixtures/story-debug-protocol.json) drives the store through
// stops, steps, variables and the end; breakpoints follow their lines as the
// file is edited; play.debug speaks the development Player's session (a fake
// one here: newline JSON with the CLI's token).
// Run: pnpm test

import "../support/bridge-settings.ts";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {createServer, type Socket} from "node:net";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {
  addWatch, attachChannel, breakpointKey, detachChannel, followEdit, openDebugProject, parseTypedValue, receive, setBreakpointCondition, setDebugStorage,
  setupRequests, stateListsBreakpoints, step, toggleBreakpoint, useStoryDebug,
} from "../../src/lib/debug/store.ts";
import {closeDebugConnections, methods} from "../../bridge/methods-debug.ts";
import type {StoryDebugRequest} from "../../src/lib/story/sdk/story-debug-protocol.js";
import {debugMessages} from "../../src/lib/preview/protocol.ts";

const saved = new Map<string, string>();
setDebugStorage({read: (key) => saved.get(key) ?? null, write: (key, value) => void saved.set(key, value)});

const studio = path.resolve(import.meta.dirname, "..", "..");
const fixture = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(studio, "..", "PrismatiXEngine")]
  .filter((root): root is string => !!root)
  .map((root) => path.join(root, "Contracts", "fixtures", "story-debug-protocol.json"))
  .find((file) => existsSync(file));

function reset(root = "C:/games/a") {
  openDebugProject(null);
  openDebugProject(root);
}

test("nothing is sent until the author sets a breakpoint or a watch; they come back with the project", async () => {
  saved.clear();
  reset();
  assert.deepEqual(setupRequests(), []);
  const sent: StoryDebugRequest[] = [];
  await attachChannel("game", async (request) => {
    sent.push(request);
    return [{ok: true, command: request.command}];
  });
  assert.equal(sent.length, 0, "an author who never debugs sends nothing");
  toggleBreakpoint("Story/main.pxstory", 12);
  setBreakpointCondition("Story/main.pxstory", 20, "gold > 10");
  addWatch("gold * 2");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(sent.map((request) => request.command), ["initialize", "setBreakpoints", "setBreakpoints", "setWatches"]);
  const last = sent.findLast((request) => request.command === "setBreakpoints") as Extract<StoryDebugRequest, {command: "setBreakpoints"}>;
  assert.equal(last.breakpoints.length, 2);
  const conditional = last.breakpoints[1] as {condition?: {expression: string; encoded?: unknown}};
  assert.equal(conditional.condition?.expression, "gold > 10");
  assert.ok(conditional.condition?.encoded, "the condition is compiled as [if] is");
  detachChannel("game");
  // Another project, then back: its breakpoints and watches return.
  openDebugProject("C:/games/b");
  assert.deepEqual(useStoryDebug.getState().breakpoints, []);
  openDebugProject("C:/games/a");
  assert.deepEqual(useStoryDebug.getState().breakpoints.map((point) => [point.line, point.condition ?? null]), [[12, null], [20, "gold > 10"]]);
  assert.deepEqual(useStoryDebug.getState().watches, ["gold * 2"]);
  assert.deepEqual(setupRequests().map((request) => request.command), ["initialize", "setBreakpoints", "setWatches"]);
});

test("breakpoints follow their lines as the file is edited", () => {
  saved.clear();
  reset();
  toggleBreakpoint("Story/main.pxstory", 3);
  toggleBreakpoint("Story/main.pxstory", 6);
  toggleBreakpoint("Story/other.pxstory", 3);
  const before = ["a", "b", "c", "d", "e", "f"].join("\n");
  // Two lines added above line 3.
  followEdit("Story/main.pxstory", before, ["a", "x", "y", "b", "c", "d", "e", "f"].join("\n"));
  assert.deepEqual(useStoryDebug.getState().breakpoints.map((point) => `${point.file}:${point.line}`), ["Story/main.pxstory:5", "Story/main.pxstory:8", "Story/other.pxstory:3"]);
  // Line 5 ("c") deleted outright: its breakpoint goes; the one below moves up.
  followEdit("Story/main.pxstory", ["a", "x", "y", "b", "c", "d", "e", "f"].join("\n"), ["a", "x", "y", "b", "d", "e", "f"].join("\n"));
  assert.deepEqual(useStoryDebug.getState().breakpoints.map((point) => `${point.file}:${point.line}`), ["Story/main.pxstory:7", "Story/other.pxstory:3"]);
});

test("a value typed in the variables panel keeps the variable's type", () => {
  assert.deepEqual(parseTypedValue("integer", " 42 "), {value: 42});
  assert.equal(parseTypedValue("integer", "4.5"), null);
  assert.deepEqual(parseTypedValue("boolean", "是"), {value: true});
  assert.deepEqual(parseTypedValue("text", " 湊 "), {value: " 湊 "});
  assert.deepEqual(parseTypedValue("list", "[1, \"a\"]"), {value: [1, "a"]});
  assert.equal(parseTypedValue("table", "[1]"), null);
});

test("the engine's recorded session drives the stops, steps, variables and end", {skip: !fixture && "no engine checkout"}, async () => {
  saved.clear();
  reset();
  const steps = (JSON.parse(readFileSync(fixture!, "utf8")) as {steps: {request?: {command: string}; response?: unknown; events: unknown[]}[]}).steps;
  // Breakpoints as the fixture asks, so its answers line up with them.
  toggleBreakpoint("Story/main.pxstory", 20);
  toggleBreakpoint("Story/main.pxstory", 29);
  toggleBreakpoint("Story/other.pxstory", 1);
  let stops = 0;
  let ended = false;
  for (const item of steps) {
    receive("preview", [...(item.response ? [item.response] : []), ...item.events]);
    const state = useStoryDebug.getState();
    if (item.request?.command === "setBreakpoints") {
      assert.equal(state.verified[breakpointKey("Story/main.pxstory", 20)]?.line, 21, "a blank line stops at the next line with a command");
      assert.equal(state.verified[breakpointKey("Story/other.pxstory", 1)]?.verified, false);
    }
    if (item.events.some((event) => (event as {event?: string}).event === "stopped")) {
      stops += 1;
      assert.ok(state.stopped, "stopped");
      assert.ok(state.stopped!.event.frames.length > 0);
    }
    if (item.request?.command === "variables" && (item.response as {ok?: boolean}).ok) {
      assert.ok(state.variables?.some((variable) => variable.name === "gold"));
    }
    if (item.events.some((event) => (event as {event?: string}).event === "ended")) ended = true;
  }
  assert.ok(stops >= 3, `stops: ${stops}`);
  assert.ok(ended);
  assert.equal(useStoryDebug.getState().stopped, null, "the end clears the stop");
});

test("a step goes to the channel that stopped and waits for the next stop", async () => {
  saved.clear();
  reset();
  toggleBreakpoint("Story/main.pxstory", 21);
  const sent: string[] = [];
  await attachChannel("preview", async (request) => {
    sent.push(request.command);
    return request.command === "next" ? [{ok: true, command: "next", running: true}] : [{ok: true, command: request.command}];
  }, {setupSent: true});
  receive("preview", [{event: "stopped", reason: "breakpoint", breakpoint: 1, hiddenFrames: 0, watches: [],
    frames: [{index: 0, kind: "scene", name: "start", file: "Story/main.pxstory", line: 21, level: 0}]}]);
  assert.equal(useStoryDebug.getState().stopped?.channel, "preview");
  await step("next");
  assert.equal(useStoryDebug.getState().stopped, null);
  assert.equal(useStoryDebug.getState().running, "preview");
  assert.deepEqual(sent.slice(-1), ["next"]);
  detachChannel("preview");
  assert.equal(useStoryDebug.getState().running, null);
});

test("play.debug speaks the development Player's session with its token", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-debug-"));
  const token = "t".repeat(43);
  const seen: Record<string, unknown>[] = [];
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
        const message = JSON.parse(buffer.slice(0, at)) as Record<string, unknown>;
        buffer = buffer.slice(at + 1);
        seen.push(message);
        if (message.token !== token) {
          socket.write(`${JSON.stringify({id: message.id, ok: false, error: {code: "PXPLAYER5040", message: "bad token"}})}\n`);
          continue;
        }
        const request = message.request as {command: string};
        socket.write(`${JSON.stringify({id: message.id, ok: true, result: {
          response: {ok: true, command: request.command, paused: false},
          events: request.command === "state" ? [{event: "ended"}] : [],
        }})}\n`);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as {port: number}).port;
  try {
    assert.deepEqual(await methods["play.debug"]({projectRoot: root, request: {command: "state"}}), {status: "no-game"});
    await mkdir(path.join(root, ".prismatix"), {recursive: true});
    await writeFile(path.join(root, ".prismatix", "play-session.json"), JSON.stringify({
      format: "PrismatiXPlaySession", schemaRevision: 1, ownerPid: process.pid, playerPid: process.pid, port, token, keepOpen: true, output: root,
    }));
    const answer = await methods["play.debug"]({projectRoot: root, request: {command: "state"}});
    assert.deepEqual(answer, {status: "ok", response: {ok: true, command: "state", paused: false}, events: [{event: "ended"}]});
    await methods["play.debug"]({projectRoot: root, request: {command: "continue"}});
    assert.equal(seen.length, 2);
    assert.deepEqual(seen.map((message) => [message.op, message.token === token, (message.request as {command: string}).command]), [["debug", true, "state"], ["debug", true, "continue"]]);
    await assert.rejects(methods["play.debug"]({projectRoot: root, request: "state"}), /request must be/u);
  } finally {
    await closeDebugConnections();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, {recursive: true, force: true});
  }
});

test("the Preview's debug events carry the debugger's answers and events", () => {
  assert.deepEqual(debugMessages([
    {type: "debug", kind: "storyDebug", response: {ok: true, command: "pause", running: false}},
    {type: "debug", kind: "storyDebug", event: {event: "ended"}},
    {type: "debug", kind: "other", response: {}},
    {type: "runtimeFocus", line: 3},
  ]), [{ok: true, command: "pause", running: false}, {event: "ended"}]);
});

test("pending breakpoints show as waiting, bind when the engine says so, and an unbindable one says why", () => {
  reset("C:/games/bind");
  toggleBreakpoint("Story/main.pxstory", 3);
  toggleBreakpoint("Story/main.pxstory", 9);
  toggleBreakpoint("Story/side.pxstory", 2);
  // Before the story loads (engine 768d773c): every one kept, pending.
  receive("game", [{ok: true, command: "setBreakpoints", breakpoints: [
    {id: 1, verified: false, pending: true, file: "Story/main.pxstory", line: 3, message: "Waits for the story to load"},
    {id: 2, verified: false, pending: true, file: "Story/main.pxstory", line: 9, message: "Waits for the story to load"},
    {id: 3, verified: false, pending: true, file: "Story/side.pxstory", line: 2, message: "Waits for the story to load"},
  ]}]);
  assert.equal(useStoryDebug.getState().verified[breakpointKey("Story/main.pxstory", 3)]?.pending, true);
  // Bound when the story loaded: the event lists them all by id, in any order; one moved to the next line that runs.
  receive("game", [{event: "breakpoints", breakpoints: [
    {id: 3, verified: false, file: "Story/side.pxstory", requestedLine: 2, message: "This file has no line the running story uses"},
    {id: 2, verified: true, file: "Story/main.pxstory", line: 10, requestedLine: 9},
    {id: 1, verified: true, file: "Story/main.pxstory", line: 3},
  ]}]);
  const verified = useStoryDebug.getState().verified;
  assert.equal(verified[breakpointKey("Story/main.pxstory", 3)]?.verified, true);
  assert.equal(verified[breakpointKey("Story/main.pxstory", 9)]?.line, 10);
  assert.equal(verified[breakpointKey("Story/side.pxstory", 2)]?.verified, false);
  // A breakpoints event while paused does not end the pause.
  useStoryDebug.setState({stopped: {channel: "game", event: {event: "stopped", reason: "breakpoint", frames: [], hiddenFrames: 0, watches: []}}});
  receive("game", [{event: "breakpoints", breakpoints: []}]);
  assert.ok(useStoryDebug.getState().stopped);
  useStoryDebug.setState({stopped: null});
  // Asking before the story loaded is not the author's problem; pausing then is.
  receive("game", [{ok: false, command: "variables", error: {code: "PXDEBUG1103", message: "no story", fix: ""}}]);
  assert.equal(useStoryDebug.getState().error, null);
  receive("game", [{ok: false, command: "pause", error: {code: "PXDEBUG1103", message: "no story", fix: ""}}]);
  assert.equal(useStoryDebug.getState().error?.code, "PXDEBUG1103");
});

test("a Studio that connects late draws the breakpoints its game's state lists; an older Player's counted state still reports a stop", () => {
  reset("C:/games/late");
  toggleBreakpoint("Story/main.pxstory", 4);
  toggleBreakpoint("Story/main.pxstory", 8);
  // Engine 56bab074: state lists every breakpoint as bound, the shape setBreakpoints answers.
  const listed = [{ok: true, command: "state", paused: false, vmState: "waitingClick", watches: 0, breakpoints: [
    {id: 1, verified: true, file: "Story/main.pxstory", line: 4},
    {id: 2, verified: false, pending: true, file: "Story/main.pxstory", line: 8, message: "Waits for the story to load"},
  ]}];
  assert.equal(stateListsBreakpoints(listed), true);
  receive("game", listed);
  const verified = useStoryDebug.getState().verified;
  assert.equal(verified[breakpointKey("Story/main.pxstory", 4)]?.verified, true);
  assert.equal(verified[breakpointKey("Story/main.pxstory", 8)]?.pending, true);
  // An older Player counts them: no bindings are made up, the bindings shown stay, and its stop is still read.
  const stop = {event: "stopped", reason: "breakpoint", frames: [{index: 0, kind: "scene", name: "start", file: "Story/main.pxstory", line: 4, level: 0}], hiddenFrames: 0, watches: []};
  const counted = [{ok: true, command: "state", paused: true, vmState: "paused", breakpoints: 2, watches: 0, stop}];
  assert.equal(stateListsBreakpoints(counted), false);
  receive("game", counted);
  assert.equal(useStoryDebug.getState().verified[breakpointKey("Story/main.pxstory", 4)]?.verified, true);
  assert.equal(useStoryDebug.getState().stopped?.event.reason, "breakpoint");
  useStoryDebug.setState({stopped: null});
});

test("play.debugEvents keeps one wait in the Player and says when the Player has no such op", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-debug-events-"));
  const token = "e".repeat(43);
  const seen: Record<string, unknown>[] = [];
  const sockets = new Set<Socket>();
  let knowsOp = true;
  const server = createServer((socket) => {
    sockets.add(socket);
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
        const message = JSON.parse(buffer.slice(0, at)) as Record<string, unknown>;
        buffer = buffer.slice(at + 1);
        seen.push(message);
        if (!knowsOp) {
          socket.write(`${JSON.stringify({id: message.id, ok: false, error: {code: "PXPLAYER5042", message: "unknown op debugEvents"}})}\n`);
          continue;
        }
        // The story stops a moment later: the waiting request is answered then.
        setTimeout(() => socket.write(`${JSON.stringify({id: message.id, ok: true, result: {events: [{event: "stopped", reason: "breakpoint", frames: [], hiddenFrames: 0}]}})}\n`), 50);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as {port: number}).port;
  try {
    assert.deepEqual(await methods["play.debugEvents"]({projectRoot: root, timeoutMs: 2000}), {status: "no-game"});
    await mkdir(path.join(root, ".prismatix"), {recursive: true});
    await writeFile(path.join(root, ".prismatix", "play-session.json"), JSON.stringify({
      format: "PrismatiXPlaySession", schemaRevision: 1, ownerPid: process.pid, playerPid: process.pid, port, token, keepOpen: true, output: root,
    }));
    const answer = await methods["play.debugEvents"]({projectRoot: root, timeoutMs: 99_999});
    assert.equal(answer.status, "ok");
    assert.deepEqual((answer as {events: unknown[]}).events.length, 1);
    // At most a minute, as the Player takes it.
    assert.deepEqual(seen.map((message) => [message.op, message.timeoutMs, message.token === token]), [["debugEvents", 60_000, true]]);
    knowsOp = false;
    assert.deepEqual(await methods["play.debugEvents"]({projectRoot: root}), {status: "failed", code: "PXPLAYER5042", message: "unknown op debugEvents"});
  } finally {
    await closeDebugConnections();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, {recursive: true, force: true});
  }
});
