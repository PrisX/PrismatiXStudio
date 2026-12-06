// One recursive watch per project (bridge/methods.ts fs.watch): the Story
// worker's file stamps follow its events (bridge/watch-feed.ts) instead of a
// watch of their own. A stamp must still drop on exactly the changes the
// watch reports, including an edit that keeps a file's size and time (exFAT
// keeps two seconds), and files the watch skips must never be trusted.
// Run: pnpm test

import assert from "node:assert/strict";
import {mkdir, mkdtemp, rm, utimes, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {Stamps} from "../../bridge/story-check.ts";
import {feedChange, feedWatching, isIgnoredWatchPath, subscribeWatchFeed, watchedRoots} from "../../bridge/watch-feed.ts";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("the watch skips tool folders, build output at the root and temporary files", () => {
  for (const skipped of [
    "node_modules/x/index.js", "a/node_modules/b.js", ".git/HEAD", ".prismatix/run/pack.json", ".prismatix-studio/trash/a",
    "dist/game.js", "out/a.png", "release/b.zip", "Story/.s0.pxstory.0a1b2c3d4e5f.pxtmp", "Story/s0.pxstory.123.abc.tmp", "Assets/Thumbs.db", ".DS_Store",
  ]) assert.ok(isIgnoredWatchPath(skipped), skipped);
  for (const kept of [
    "Story/s0.pxstory", "prismatix.json", "Extensions/pack/dist/studio.js", "Assets/dist/a.png", "Content/UI/Title.tsx", "Characters/小光.pxcharacter",
  ]) assert.ok(!isIgnoredWatchPath(kept), kept);
});

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "studio-feed-"));
  await mkdir(path.join(root, "Story"));
  await mkdir(path.join(root, ".prismatix"));
  await writeFile(path.join(root, "Story", "a.pxstory"), "one\n");
  await writeFile(path.join(root, ".prismatix", "state.json"), "{}");
  return root;
}

test("a fed stamp is trusted until the bridge reports the file", async () => {
  const root = await fixture();
  const stamps = new Stamps();
  try {
    stamps.setFed(root, true);
    stamps.project(root);
    const file = path.join(root, "Story", "a.pxstory");
    const first = await stamps.stamp(file);
    // No watch of its own: an unreported change is not looked for.
    await writeFile(file, "one, then two\n");
    await pause(150);
    assert.deepEqual(await stamps.stamp(file), first);
    stamps.feed(root, "Story/a.pxstory");
    const second = await stamps.stamp(file);
    assert.equal(second.size, "one, then two\n".length);
    assert.notEqual(second.seen, first.seen);
  } finally {
    stamps.close();
    await rm(root, {recursive: true, force: true});
  }
});

test("a reported edit that keeps size and time is still seen", async () => {
  const root = await fixture();
  const stamps = new Stamps();
  try {
    stamps.setFed(root, true);
    stamps.project(root);
    const file = path.join(root, "Story", "a.pxstory");
    // A whole second, which every file system keeps exactly.
    await utimes(file, 1_700_000_000, 1_700_000_000);
    const first = await stamps.stamp(file);
    await writeFile(file, "two\n");
    await utimes(file, 1_700_000_000, 1_700_000_000);
    stamps.feed(root, "Story/a.pxstory");
    const second = await stamps.stamp(file);
    assert.equal(second.mtime, first.mtime);
    assert.equal(second.size, first.size);
    assert.notEqual(second.seen, first.seen, "the report alone tells it apart");
  } finally {
    stamps.close();
    await rm(root, {recursive: true, force: true});
  }
});

test("a change without a name, or a folder, drops every stamp inside", async () => {
  const root = await fixture();
  const stamps = new Stamps();
  try {
    stamps.setFed(root, true);
    stamps.project(root);
    const file = path.join(root, "Story", "a.pxstory");
    const first = await stamps.stamp(file);
    stamps.feed(root, "Story");
    const second = await stamps.stamp(file);
    assert.notEqual(second.seen, first.seen, "the folder changed");
    stamps.feed(root, null);
    assert.notEqual((await stamps.stamp(file)).seen, second.seen, "the watch lost track");
  } finally {
    stamps.close();
    await rm(root, {recursive: true, force: true});
  }
});

test("files the watch skips are looked at every time", async () => {
  const root = await fixture();
  const stamps = new Stamps();
  try {
    stamps.setFed(root, true);
    stamps.project(root);
    const file = path.join(root, ".prismatix", "state.json");
    const first = await stamps.stamp(file);
    await writeFile(file, '{"changed": true}');
    const second = await stamps.stamp(file);
    assert.equal(second.size, '{"changed": true}'.length);
    assert.notEqual(second.size, first.size);
  } finally {
    stamps.close();
    await rm(root, {recursive: true, force: true});
  }
});

test("when the bridge stops watching, every stamp is taken again", async () => {
  const root = await fixture();
  const stamps = new Stamps();
  try {
    stamps.setFed(root, true);
    stamps.project(root);
    const file = path.join(root, "Story", "a.pxstory");
    await stamps.stamp(file);
    await writeFile(file, "changed while unwatched\n");
    stamps.setFed(root, false);
    assert.equal((await stamps.stamp(file)).size, "changed while unwatched\n".length);
    // Back to a watch of its own: it sees the next edit.
    stamps.project(root);
    await stamps.stamp(file);
    await writeFile(file, "and again, a little longer\n");
    // The system reports the change after a while (macOS's FSEvents can take over 300 ms on a busy runner).
    let size = -1;
    for (let waited = 0; waited <= 3000 && size !== "and again, a little longer\n".length; waited += 100) {
      await pause(100);
      size = (await stamps.stamp(file)).size;
    }
    assert.equal(size, "and again, a little longer\n".length);
  } finally {
    stamps.close();
    await rm(root, {recursive: true, force: true});
  }
});

test("a listener hears the projects already watched, then every change", () => {
  const heard: string[] = [];
  feedWatching("/projects/one", true);
  const stop = subscribeWatchFeed({
    watching: (root, on) => heard.push(`${on ? "watch" : "unwatch"} ${root}`),
    change: (root, relative) => heard.push(`change ${root} ${relative}`),
  });
  try {
    assert.ok(watchedRoots().includes("/projects/one"));
    feedChange("/projects/one", "Story/a.pxstory");
    feedChange("/projects/one", null);
    feedWatching("/projects/one", false);
    feedWatching("/projects/one", false);
  } finally {
    stop();
  }
  assert.deepEqual(heard, [
    "watch /projects/one", "change /projects/one Story/a.pxstory", "change /projects/one null", "unwatch /projects/one",
  ]);
});

test("fs.watch is the one watch: the page hears it debounced, the worker's feed hears it at once", async () => {
  const {methods} = await import("../../bridge/methods.ts");
  const root = await fixture();
  const id = root.replaceAll("\\", "/");
  const fed: string[] = [];
  const emitted: {path: string}[] = [];
  const stop = subscribeWatchFeed({
    watching: (watched, on) => {
      if (watched === id) fed.push(on ? "watch" : "unwatch");
    },
    change: (changed, relative) => {
      if (changed === id) fed.push(`change ${relative}`);
    },
  });
  try {
    await (methods["fs.watch"] as (params: {root: string}, context: unknown) => Promise<unknown>)(
      {root},
      {emit: (name: string, data: {path: string}) => name === "fs.change" && emitted.push(data)},
    );
    await pause(100);
    await writeFile(path.join(root, "Story", "a.pxstory"), "edited\n");
    await writeFile(path.join(root, "Story", ".a.pxstory.0a1b2c3d4e5f.pxtmp"), "half");
    await writeFile(path.join(root, ".prismatix", "state.json"), "{}");
    await pause(600);
    assert.ok(fed.includes("change Story/a.pxstory"), fed.join());
    assert.ok(!fed.some((entry) => entry.includes("pxtmp") || entry.includes(".prismatix")), fed.join());
    assert.ok(emitted.some((event) => event.path.endsWith("/Story/a.pxstory")));
    assert.ok(!emitted.some((event) => event.path.includes(".prismatix") || event.path.endsWith(".pxtmp")));
    await (methods["fs.unwatch"] as (params: {id: string}) => Promise<unknown>)({id});
    assert.equal(fed.at(-1), "unwatch");
  } finally {
    stop();
    await rm(root, {recursive: true, force: true});
  }
});
