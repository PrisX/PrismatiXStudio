// Where the save viewer says a save goes on (lib/play/save-landing.ts) agrees
// with the engine's rule for a save whose line an update deleted
// (docs/story-reference.md "A save inside an option's lines", e3233a78):
// the saved line; else the nearest following line of the option's lines
// still there; else the menu when nothing before changed a variable; else
// after the choice. With the real engine, the bridge finds each identity's
// line in today's Story (story.locateIds).
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {after, test} from "node:test";
import {pathToFileURL} from "node:url";
import {landingIds, saveLanding} from "../../src/lib/play/save-landing.ts";
import {methods} from "../../bridge/methods-story.ts";
import {stopStoryWorkers} from "../../bridge/story-workers.ts";

type Save = Parameters<typeof saveLanding>[0];
const save = (body: object | undefined): Save => ({
  header: {gameId: "g"},
  state: {anchor: {sourceId: "source:gone"}, vm: {pc: 3, ...(body ? {optionBody: body} : {})}},
}) as unknown as Save;

test("the saved line when it is still there", () => {
  assert.deepEqual(saveLanding(save(undefined), (id) => id === "source:gone"), {kind: "exact", id: "source:gone"});
});

test("inside an option's lines: the next line still there, else the menu, else after the choice", () => {
  const body = {option: "source:opt", following: [["source:a", "op1"], ["source:b", "op2"]], effectsBefore: false, after: "pxchoice.end"};
  assert.deepEqual(saveLanding(save(body), (id) => id === "source:b" || id === "source:opt"), {kind: "nextLine", id: "source:b"});
  assert.deepEqual(saveLanding(save(body), (id) => id === "source:opt"), {kind: "menu", id: "source:opt"});
  assert.deepEqual(saveLanding(save({...body, effectsBefore: true}), (id) => id === "source:opt"), {kind: "afterChoice", id: "source:opt"});
  // A record without the flag is read as "something changed a variable", as the engine reads it.
  const {effectsBefore: _, ...unflagged} = body;
  assert.equal(saveLanding(save(unflagged), (id) => id === "source:opt").kind, "afterChoice");
  assert.deepEqual(landingIds(save(body)), ["source:gone", "source:a", "source:b", "source:opt"]);
});

test("elsewhere, a deleted line goes back to an earlier line the player read", () => {
  assert.deepEqual(saveLanding(save(undefined), () => false), {kind: "earlier"});
});

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
const skip = !engineRoot ? "PRISMATIX_ENGINE_ROOT is not set" : !existsSync(sdkEntry) ? "the engine's SDK is not built" : false;
let root = "";
after(async () => {
  await stopStoryWorkers();
  if (root) await rm(root, {recursive: true, force: true, maxRetries: 10, retryDelay: 100});
});

test("the bridge finds each identity's line in today's Story", {skip}, async () => {
  const sdk = await import(pathToFileURL(sdkEntry).href) as {
    externalizeStoryIds(source: string, options: {path: string}): {source: string; map: {entries: {sourceId: string}[]}};
    serializeStoryIdentityMap(map: unknown): string;
  };
  root = await mkdtemp(path.join(tmpdir(), "studio-landing-"));
  await mkdir(path.join(root, "Story"), {recursive: true});
  await writeFile(path.join(root, "prismatix.json"), JSON.stringify({name: "landing", id: "66666666-6666-4666-8666-666666666666", defaultLocale: "zh-TW", resolution: {width: 1280, height: 720}}));
  const story = path.join(root, "Story", "main.pxstory").replaceAll("\\", "/");
  const made = sdk.externalizeStoryIds("[var 好感度=0]\n開場。\n[choice]\n- 選項\n  第一句。\n  第二句。\n[endchoice]\n結尾。\n", {path: "Story/main.pxstory"});
  await writeFile(story, made.source);
  await writeFile(`${story}.pxids.json`, sdk.serializeStoryIdentityMap(made.map));
  const ids = made.map.entries.map((entry) => `source:${entry.sourceId}`);
  const found = await methods["story.locateIds"]({projectRoot: root, paths: [story], ids: [...ids, "source:missing"]}, {emit: () => {}});
  const lines = made.source.split("\n");
  assert.equal(Object.keys(found).length, ids.length, "every identity of the sidecar, nothing else");
  assert.equal(lines[found[ids[0]!]!.line - 1], "開場。");
  assert.equal(lines[found[ids.at(-1)!]!.line - 1], "結尾。");
  // Every dialogue and narration line by its ID (the voice a line plays is named by it): commands and the choice are not.
  const all = await methods["story.lineIds"]({projectRoot: root, path: story}, {emit: () => {}}) as Record<string, {line: number}>;
  assert.deepEqual(Object.values(all).map((where) => lines[where.line - 1]!.trim()).sort(), ["開場。", "第一句。", "第二句。", "結尾。"].sort());
  assert.ok(Object.keys(all).every((id) => !id.startsWith("source:")), "bare line IDs, as voice files are named");
});

test("a save's rollback steps are counted from its state; a save that keeps none has none; no state, nothing to tell", async () => {
  const {savedRollbackSteps} = await import("../../src/lib/play/save-landing.ts");
  assert.equal(savedRollbackSteps({state: {values: {}, rollback: [{first: 1, last: 2}, {first: 2, last: 3, keyframe: true}]}}), 2);
  assert.equal(savedRollbackSteps({state: {values: {}}}), 0);
  assert.equal(savedRollbackSteps({anchor: {}}), null);
  assert.equal(savedRollbackSteps(null), null);
});
