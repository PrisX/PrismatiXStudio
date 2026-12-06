// The live Story check (bridge/story-check.ts) keeps what other scenes add
// (labels, [var] declarations), the macro library and the project model
// between checks, and runs in a worker (bridge/story-workers.ts). Whatever it
// keeps, it must report exactly what the uncached check reported
// (tests/bridge/story-check-reference.ts), also after files change on disk.
// Needs the engine's Authoring SDK (PRISMATIX_ENGINE_ROOT or ../PrismatiXEngine);
// skipped without it.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {checkStory as uncached} from "./story-check-reference.ts";
import {checkStory as cached, resetStoryCaches} from "../../bridge/story-check.ts";
import {checkStoryInWorker, stopStoryWorkers, syncIdsInWorker} from "../../bridge/story-workers.ts";
import {feedChange, feedWatching} from "../../bridge/watch-feed.ts";

const studio = path.resolve(import.meta.dirname, "..", "..");
const sdkPath = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(studio, "..", "PrismatiXEngine"), path.resolve(studio, "..", "..", "PrismatiXEngine")]
  .filter((root): root is string => !!root)
  .map((root) => path.join(root, "packages", "authoring-sdk", "dist", "src", "index.js"))
  .find((file) => existsSync(file));

const scene = (n: number, extra = "") => [
  "[var affection=0]",
  `[var seen${n}=false]`,
  "*start",
  "[bg room]",
  `第 ${n} 幕。{affection}`,
  `[set seen${n}=true]`,
  "[choice]",
  "- 留下 -> stay",
  `- 下一幕 -> scene=s${(n + 1) % 4}`,
  "[endchoice]",
  "*stay",
  "[shout who=小光 line=「喂！」]",
  extra,
  n === 3 ? "[end]" : "[jump scene=next]",
  "",
].join("\n");

async function project(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "studio-check-"));
  await mkdir(path.join(root, "Story"), {recursive: true});
  await mkdir(path.join(root, "Assets"), {recursive: true});
  await writeFile(path.join(root, "Assets", "room.png"), "");
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({
    name: "Check", id: "check", defaultLocale: "en-US", resolution: {width: 1920, height: 1080},
    storyIndex: "Story/story.pxindex", storyAssets: {bg: ["Assets"]}, storyMacros: ["Story/macros.pxstory"],
  }, null, 2));
  const ids = ["s0", "s1", "s2", "s3"];
  await writeFile(path.join(root, "Story", "story.pxindex"), JSON.stringify({
    format: "PrismatiXStoryIndex", schemaRevision: 1, id: "main", entryScene: "s0",
    chapters: [{id: "one", title: "One", scenes: ids}],
    scenes: ids.map((id) => ({id, sources: {"en-US": `Story/${id}.pxstory`}})),
  }, null, 2));
  await writeFile(path.join(root, "Story", "macros.pxstory"), "[macro shout who line]\n@%who %line\n[endmacro]\n");
  for (let n = 0; n < 4; n += 1) await writeFile(path.join(root, "Story", `s${n}.pxstory`), scene(n));
  return root;
}

/**
 * Rewrites a file with a later modification time. The reference keeps files
 * by time alone, and some disks (exFAT, FAT) keep times in two-second steps.
 */
let later = 0;
async function rewrite(file: string, text: string) {
  await writeFile(file, text);
  later += 10;
  const time = new Date(Date.now() + later * 1000);
  await utimes(file, time, time);
}

type Check = (params: {projectRoot: string; path: string; text: string; revision?: number}, sdk: string) => Promise<unknown>;

async function agree(check: Check, root: string, file: string, text: string, revision: number, label: string) {
  const params = {projectRoot: root, path: path.join(root, "Story", file), text, revision};
  const strip = (result: unknown) => ({...(result as object), ms: 0});
  const now = strip(await check(params, sdkPath!));
  const before = strip(await uncached(params, sdkPath!));
  assert.deepEqual(now, before, label);
  return now as unknown as {diagnostics: {code: string}[]; variables: string[]};
}

/** Folder watches report a change a moment after it lands. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 250));

/** `close` stops the watches before the project is removed (Windows will not remove a watched folder). */
async function scenario(check: Check, close: () => unknown) {
  const root = await project();
  try {
    const first = await agree(check, root, "s1.pxstory", scene(1), 1, "clean scene");
    assert.ok(first.variables.includes("seen3"), "another scene's [var] counts");
    const broken = await agree(check, root, "s1.pxstory", scene(1, "[set nope=1]\n[jump nowhere]\n[bg missing]\n{who}"), 1, "mistakes");
    assert.ok(broken.diagnostics.length >= 3, "mistakes are reported");
    await agree(check, root, "s1.pxstory", scene(1, "[var affection=\"x\"]"), 1, "a conflicting declaration");

    // Another scene saved: its labels and declarations change.
    await rewrite(path.join(root, "Story", "s2.pxstory"), scene(2).replace("*stay", "*remain").replace("[var seen2=false]", "[var affection=5]"));
    await settle();
    const conflict = await agree(check, root, "s1.pxstory", scene(1), 1, "after another scene changed");
    assert.ok(!conflict.variables.includes("seen2"));
    await agree(check, root, "s1.pxstory", `${scene(1)}\n[jump scene=s2 target=remain]\n`, 1, "a label of the changed scene");

    // The macro library changes.
    await rewrite(path.join(root, "Story", "macros.pxstory"), "[macro yell who line]\n@%who %line\n[endmacro]\n");
    await settle();
    await agree(check, root, "s1.pxstory", scene(1), 1, "after the macros changed");

    // A scene goes missing, an asset comes (with a new file-list revision, as the Studio sends).
    await rm(path.join(root, "Story", "s3.pxstory"));
    await writeFile(path.join(root, "Assets", "missing.png"), "");
    await settle();
    await agree(check, root, "s1.pxstory", scene(1, "[bg missing]"), 2, "after files came and went");

    // The manifest changes: no more macros.
    await rewrite(path.join(root, "prismatix.json"), JSON.stringify({
      name: "Check", id: "check", defaultLocale: "en-US", resolution: {width: 1920, height: 1080},
      storyIndex: "Story/story.pxindex", storyAssets: {bg: ["Assets"]},
    }, null, 2));
    await settle();
    await agree(check, root, "s0.pxstory", scene(0), 2, "after the manifest changed");
    // A scene outside the index is checked on its own.
    await agree(check, root, "loose.pxstory", "*start\n[jump nowhere]\n", 2, "a standalone scene");
  } finally {
    await close();
    await rm(root, {recursive: true, force: true});
  }
}

test("the cached check reports what the uncached one did", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  resetStoryCaches();
  await scenario(cached, resetStoryCaches);
});

test("the check in a worker reports what the uncached one did", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  await scenario(checkStoryInWorker as Check, stopStoryWorkers);
});

test("a waiting check of the same scene is superseded by a newer one", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    const params = (text: string) => ({projectRoot: root, path: path.join(root, "Story", "s0.pxstory"), text, revision: 1});
    const other = checkStoryInWorker({...params(scene(1)), path: path.join(root, "Story", "s1.pxstory")}, sdkPath!);
    const older = checkStoryInWorker(params(scene(0, "[set nope=1]")), sdkPath!);
    const newer = checkStoryInWorker(params(scene(0)), sdkPath!);
    assert.equal((await other).status, "project", "another scene's check still runs");
    assert.equal((await older).status, "superseded");
    const latest = await newer;
    assert.equal(latest.status, "project");
    assert.deepEqual(latest.diagnostics, []);
  } finally {
    await stopStoryWorkers();
    await rm(root, {recursive: true, force: true});
  }
});

test("an edit that keeps a scene's size and time is still seen", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    const check = () => checkStoryInWorker({projectRoot: root, path: path.join(root, "Story", "s0.pxstory"), text: scene(0), revision: 1}, sdkPath!);
    assert.ok((await check()).variables.includes("seen2"));
    const file = path.join(root, "Story", "s2.pxstory");
    const {mtime} = await stat(file);
    await writeFile(file, scene(2).replace("seen2", "seen9"));
    await utimes(file, mtime, mtime);
    await settle();
    const {variables} = await check();
    assert.ok(variables.includes("seen9") && !variables.includes("seen2"), variables.join());
  } finally {
    await stopStoryWorkers();
    await rm(root, {recursive: true, force: true});
  }
});

test("a worker fed by the bridge's watch sees an edit that keeps size and time", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    const check = () => checkStoryInWorker({projectRoot: root, path: path.join(root, "Story", "s0.pxstory"), text: scene(0), revision: 1}, sdkPath!);
    // The bridge announces its watch before the first check, as fs.watch does.
    feedWatching(root, true);
    assert.ok((await check()).variables.includes("seen2"));
    const file = path.join(root, "Story", "s2.pxstory");
    const {mtime} = await stat(file);
    await writeFile(file, scene(2).replace("seen2", "seen9"));
    await utimes(file, mtime, mtime);
    // Not reported yet: the worker has no watch of its own to notice.
    await settle();
    assert.ok((await check()).variables.includes("seen2"));
    feedChange(root, "Story/s2.pxstory");
    const {variables} = await check();
    assert.ok(variables.includes("seen9") && !variables.includes("seen2"), variables.join());
  } finally {
    feedWatching(root, false);
    await stopStoryWorkers();
    await rm(root, {recursive: true, force: true});
  }
});

test("a rebuilt SDK is picked up without restarting the bridge", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "studio-sdk-"));
  const sdk = path.join(root, "sdk", "index.js");
  const stub = (version: string) => `
export const storyRequiresIdentityMap = () => true;
export const synchronizeStoryIdentityMap = (_source, map) => ({valid: true, map, added: 0, removed: []});
export const serializeStoryIdentityMap = () => "${version}";
`;
  try {
    await mkdir(path.dirname(sdk));
    await writeFile(sdk, stub("v1"));
    const story = path.join(root, "a.pxstory");
    await writeFile(story, "Hello.\n");
    await writeFile(`${story}.pxids.json`, "{}");
    const sync = () => syncIdsInWorker({projectRoot: root, path: story}, sdk);
    assert.deepEqual(await sync(), {status: "write", next: "v1", added: 0, removed: 0});
    await rewrite(sdk, stub("v2"));
    await settle();
    assert.deepEqual(await sync(), {status: "write", next: "v2", added: 0, removed: 0});
  } finally {
    await stopStoryWorkers();
    await rm(root, {recursive: true, force: true});
  }
});

// What the SDK adds to a diagnostic -------------------------------------------------------

/** Whether this SDK has the hints and ignoreWarnings (both came in the same change). */
async function sdkHasHints(): Promise<boolean> {
  const sdk = await import(pathToFileURL(sdkPath!).href) as Record<string, unknown>;
  return typeof sdk.ignoredWarningCodes === "function";
}

test("hints arrive with the diagnostic, and the author's ignoreWarnings are left out", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    const hints = await sdkHasHints();
    const file = path.join(root, "Story", "s1.pxstory");
    const check = (text: string, revision: number) => cached({projectRoot: root, path: file, text, revision}, sdkPath!);
    // PXSTORY1253 warns about braces that look like a slip (here one letter
    // off `affection`); other braces are shown as written without a warning.
    const text = `${scene(1)}\n見到 {affectio} 了。\n[jump scene=s01]\n`;
    const first = await check(text, 1);
    const unknownScene = first.diagnostics.find((item) => item.code === "PXSTORY1304");
    const undeclared = first.diagnostics.find((item) => item.code === "PXSTORY1253");
    assert.equal(unknownScene?.severity, "error");
    assert.equal(undeclared?.severity, "warning");
    if (hints) assert.match(unknownScene?.hint ?? "", /^Did you mean scene=s[01]\?/u);

    // The same project telling the SDK to stay quiet about PXSTORY1253.
    const manifest = path.join(root, "prismatix.json");
    await writeFile(manifest, JSON.stringify({...JSON.parse(await readFile(manifest, "utf8")) as object, ignoreWarnings: ["PXSTORY1253"]}, null, 2));
    resetStoryCaches();
    const second = await check(text, 2);
    assert.equal(second.diagnostics.some((item) => item.code === "PXSTORY1253"), !hints);
    // Errors are never left out.
    assert.ok(second.diagnostics.some((item) => item.code === "PXSTORY1304"));
  } finally {
    resetStoryCaches();
    await rm(root, {recursive: true, force: true});
  }
});

test("[hud] and the stop commands take duration=; time= and fade= are errors whose hint is the line with duration=", {skip: !sdkPath && "no Authoring SDK"}, async () => {
  const root = await project();
  try {
    if (!await sdkHasHints()) return;
    const file = path.join(root, "Story", "s2.pxstory");
    const errors = async (lines: string, revision: number) => (await cached({projectRoot: root, path: file, text: `${scene(2)}\n${lines}\n`, revision}, sdkPath!))
      .diagnostics.filter((item) => item.severity === "error");
    assert.deepEqual(await errors("[hud true duration=300ms]\n[hud false 250ms]", 1), []);
    assert.deepEqual(await errors("[bgm.stop duration=1s]\n[se.stop 500ms]", 2), []);
    const older = await errors("[hud false time=300ms]\n[se.stop fade=1s channel=2]", 3);
    assert.deepEqual(older.map((item) => [item.code, item.hint]), [
      ["PXSTORY1017", "[hud false duration=300ms]"], ["PXSTORY1017", "[se.stop duration=1s channel=2]"]]);
  } finally {
    resetStoryCaches();
    await rm(root, {recursive: true, force: true});
  }
});
