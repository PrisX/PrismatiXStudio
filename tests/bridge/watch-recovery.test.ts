// A project's recursive watch can fail while it runs (the folder is removed,
// the system runs out of watch handles). The bridge must survive that: the
// failure is reported as `fs.watchState`, the watch is made again once it
// can be, and it gives up after a few tries (bridge/methods.ts watchProject).
// Run: pnpm test

import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import type {FSWatcher} from "node:fs";
import {mkdir, mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {afterEach, test} from "node:test";
import {methods, watchProject, watchRetry} from "../../bridge/methods.ts";
import {subscribeWatchFeed, watchedRoots} from "../../bridge/watch-feed.ts";

const defaults = {...watchRetry};
afterEach(() => Object.assign(watchRetry, defaults));

class FakeWatcher extends EventEmitter {
  closed = false;
  close() {
    this.closed = true;
  }
}

/** A stand-in for fs.watch: `failing` makes the next calls throw, like a folder that is gone. */
function fakeWatch() {
  const made: FakeWatcher[] = [];
  const state = {failing: false, calls: 0};
  const watch = () => {
    state.calls += 1;
    if (state.failing) throw Object.assign(new Error("no such folder"), {code: "ENOENT"});
    const watcher = new FakeWatcher();
    made.push(watcher);
    return watcher as unknown as FSWatcher;
  };
  return {watch, made, state};
}

function recorder() {
  const events: {event: string; data: Record<string, unknown>}[] = [];
  const context = {emit: (event: string, data: unknown) => void events.push({event, data: data as Record<string, unknown>})};
  const states = () => events.filter((item) => item.event === "fs.watchState").map((item) => item.data.state);
  return {context, events, states};
}

async function waitFor(done: () => boolean, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (!done()) {
    if (Date.now() > deadline) throw new Error("timed out waiting");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const silenced = async <T>(body: () => Promise<T>): Promise<T> => {
  // The bridge logs a lost watch to stderr; keep the test output clean.
  const write = process.stderr.write;
  process.stderr.write = (() => true) as typeof process.stderr.write;
  try {
    return await body();
  } finally {
    process.stderr.write = write;
  }
};

test("a watch that fails is reported and made again once the folder is back", () => silenced(async () => {
  Object.assign(watchRetry, {firstMs: 10, maxMs: 40, attempts: 20});
  const {watch, made, state} = fakeWatch();
  const {context, states} = recorder();
  const root = "/projects/lost-and-found";
  const handle = watchProject(root, root, context, watch);
  try {
    assert.equal(handle.active, true);
    state.failing = true;
    made[0]!.emit("error", Object.assign(new Error("operation not permitted"), {code: "EPERM"}));
    assert.equal(made[0]!.closed, true);
    assert.equal(handle.active, false);
    assert.deepEqual(states(), ["lost"]);
    // Still gone: it keeps trying, quietly.
    await waitFor(() => state.calls >= 3);
    assert.deepEqual(states(), ["lost"]);
    state.failing = false;
    await waitFor(() => handle.active);
    assert.deepEqual(states(), ["lost", "restored"]);
    // The new watch reports failures too.
    made.at(-1)!.emit("error", Object.assign(new Error("again"), {code: "EPERM"}));
    assert.equal(handle.active, false);
    await waitFor(() => handle.active);
    assert.deepEqual(states(), ["lost", "restored", "lost", "restored"]);
  } finally {
    handle.close();
  }
}));

test("a watch that cannot be made again is given up after its attempts", () => silenced(async () => {
  Object.assign(watchRetry, {firstMs: 5, maxMs: 10, attempts: 3});
  const {watch, made, state} = fakeWatch();
  const {context, events, states} = recorder();
  const handle = watchProject("/projects/gone", "/projects/gone", context, watch);
  state.failing = true;
  made[0]!.emit("error", Object.assign(new Error("gone"), {code: "EPERM"}));
  await waitFor(() => states().includes("stopped"));
  assert.equal(state.calls, 1 + 3);
  const stopped = events.find((item) => item.data.state === "stopped")!.data;
  assert.deepEqual({root: stopped.root, code: stopped.code}, {root: "/projects/gone", code: "ENOENT"});
  // Closing it now is harmless, and nothing tries again.
  handle.close();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(state.calls, 4);
}));

test("a watch that keeps failing right after coming back is still given up", () => silenced(async () => {
  Object.assign(watchRetry, {firstMs: 5, maxMs: 10, attempts: 4, healthyMs: 60_000});
  const {watch, made} = fakeWatch();
  const {context, states} = recorder();
  const handle = watchProject("/projects/flaky", "/projects/flaky", context, watch);
  try {
    // Every watch opens, then fails at once (Linux out of inotify watches).
    let failed = 0;
    while (!states().includes("stopped")) {
      if (made.length > failed) {
        made[failed]!.emit("error", Object.assign(new Error("no space"), {code: "ENOSPC"}));
        failed += 1;
      }
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (failed > 20) throw new Error("never gave up");
    }
    assert.equal(states().filter((state) => state === "restored").length, 4);
  } finally {
    handle.close();
  }
}));

test("a watch that stays up for a while has its attempts again", () => silenced(async () => {
  Object.assign(watchRetry, {firstMs: 5, maxMs: 10, attempts: 2, healthyMs: 50});
  const {watch, made} = fakeWatch();
  const {context, states} = recorder();
  const handle = watchProject("/projects/steady", "/projects/steady", context, watch);
  try {
    for (let round = 0; round < 4; round += 1) {
      made.at(-1)!.emit("error", Object.assign(new Error("blip"), {code: "EPERM"}));
      await waitFor(() => handle.active);
      // Up long enough to count as healthy.
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    assert.ok(!states().includes("stopped"));
    assert.equal(states().filter((state) => state === "restored").length, 4);
  } finally {
    handle.close();
  }
}));

test("a closed watch ignores a late failure and does not try again",() => silenced(async () => {
  Object.assign(watchRetry, {firstMs: 5, maxMs: 10, attempts: 3});
  const {watch, made, state} = fakeWatch();
  const {context, states} = recorder();
  const handle = watchProject("/projects/closed", "/projects/closed", context, watch);
  handle.close();
  made[0]!.emit("error", new Error("late"));
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.deepEqual(states(), []);
  assert.equal(state.calls, 1);
}));

test("fs.watch of a real folder survives the folder being removed", () => silenced(async () => {
  Object.assign(watchRetry, {firstMs: 20, maxMs: 40, attempts: 50});
  const parent = await mkdtemp(path.join(tmpdir(), "studio-watch-lost-"));
  const root = path.join(parent, "project");
  await mkdir(root);
  const {context, states} = recorder();
  const watchMethod = methods["fs.watch"] as (params: {root: string}, context: object) => Promise<{id: string}>;
  const unwatch = methods["fs.unwatch"] as (params: {id: string}, context: object) => Promise<boolean>;
  const {id} = await watchMethod({root}, context);
  try {
    assert.ok(watchedRoots().includes(id));
    await rm(root, {recursive: true, force: true});
    // Windows reports the removal as endless changes of the folder itself,
    // which the bridge takes as a lost watch; elsewhere it may stay quiet.
    if (process.platform === "win32") await waitFor(() => states().includes("lost"));
    else await new Promise((resolve) => setTimeout(resolve, 300));
    if (states().includes("lost")) {
      assert.deepEqual(states(), ["lost"], "reported once");
      assert.ok(!watchedRoots().includes(id));
      await mkdir(root);
      await waitFor(() => states().includes("restored"));
      assert.ok(watchedRoots().includes(id));
    }
  } finally {
    await unwatch({id}, context);
    await rm(parent, {recursive: true, force: true});
  }
}));

test("reopening a project whose watch is lost watches it again, or says it stopped", {skip: process.platform !== "win32" && "folder removal is only seen as a lost watch on Windows"}, () => silenced(async () => {
  // Slow retries: only the reopening may bring the watch back here.
  Object.assign(watchRetry, {firstMs: 60_000, maxMs: 60_000, attempts: 50});
  const parent = await mkdtemp(path.join(tmpdir(), "studio-watch-reopen-"));
  const root = path.join(parent, "project");
  await mkdir(root);
  const {context, events, states} = recorder();
  const watchMethod = methods["fs.watch"] as (params: {root: string}, context: object) => Promise<{id: string}>;
  const unwatch = methods["fs.unwatch"] as (params: {id: string}, context: object) => Promise<boolean>;
  const unknown: string[] = [];
  const unsubscribe = subscribeWatchFeed({change: (changed, relative) => void (relative === null && unknown.push(changed)), watching: () => undefined});
  const {id} = await watchMethod({root}, context);
  try {
    await rm(root, {recursive: true, force: true});
    await waitFor(() => states().includes("lost"));
    // Still gone: the call fails, and the page hears that the watch stopped.
    await assert.rejects(watchMethod({root}, context));
    assert.deepEqual(states(), ["lost", "stopped"]);
    assert.ok(!watchedRoots().includes(id));

    await mkdir(root);
    await watchMethod({root}, context);
    // Lost again, then reopened once the folder is back.
    await rm(root, {recursive: true, force: true});
    await waitFor(() => states().filter((state) => state === "lost").length === 2);
    await mkdir(root);
    unknown.length = 0;
    await watchMethod({root}, context);
    assert.equal(states().at(-1), "restored");
    assert.ok(watchedRoots().includes(id));
    assert.deepEqual(unknown, [id], "everything may have changed while it was lost");
    assert.ok(events.every((item) => item.event !== "fs.watchState" || item.data.root === id));
  } finally {
    unsubscribe();
    await unwatch({id}, context);
    await rm(parent, {recursive: true, force: true});
  }
}));
