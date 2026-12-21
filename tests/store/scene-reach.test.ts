// Scenes the game never plays: a Story file the game does not contain is
// "Not in game" (another language's copy of a scene in the game and the
// custom-command files are not), a scene nothing leads to from the entry is
// "No way in" (a scene a screen opens, such as replay, is a way in, so the
// story map's roots include it), and "Add to game" puts the file in the story
// index, making one around main.pxstory when there is none, as one undo step.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {setupHarness, useProject} from "../support/project-harness.ts";
import {windowTarget} from "../support/project-env.ts";
import {sceneReach, reachOf} from "../../src/lib/project/scene-reach.ts";
import {buildGraph, parsedScene} from "../../src/lib/flow/graph.ts";
import {storyFacts} from "../../src/lib/story/analyze.ts";
import {addFileToGame, flowHistory} from "../../src/workspaces/flow/actions.ts";
import {undoEdit} from "../../src/lib/project/history.ts";
import type {SceneInfo} from "../../src/lib/project/types.ts";

const h = setupHarness();
// Saving schedules the game's next build on `window`'s timers (lib/play.ts): the fake clock's.
Object.assign(windowTarget, {
  setTimeout: (run: () => void, ms?: number) => globalThis.setTimeout(run, ms),
  clearTimeout: (id?: number) => globalThis.clearTimeout(id),
});

/** Lets the fake clock run while `work` (which waits on the bridge) finishes. */
async function settle<T>(work: Promise<T>): Promise<T> {
  let finished = false;
  void work.finally(() => { finished = true; });
  for (let step = 0; step < 200 && !finished; step += 1) await h.clock.advance(20);
  return work;
}

const scene = (id: string, path: string, extra: Record<string, string> = {}): SceneInfo =>
  ({id, title: id, chapterId: "c", path, sources: {en: path, ...extra}});

test("only files the game does not contain are Not in game", () => {
  const root = "/work/game";
  const reach = sceneReach({
    files: [
      {path: `${root}/Story/main.pxstory`, kind: "file"},
      {path: `${root}/Story/zh-CN/main.pxstory`, kind: "file"},
      {path: `${root}/Story/macros.pxstory`, kind: "file"},
      {path: `${root}/Story/maptest.pxstory`, kind: "file"},
      {path: `${root}/Story`, kind: "dir"},
      {path: `${root}/Story/notes.txt`, kind: "file"},
    ],
    scenes: [scene("main", `${root}/Story/main.pxstory`)],
    macroFiles: [`${root}/Story/macros.pxstory`],
    unreachable: ["ghost", "main"],
  });
  assert.deepEqual([...reach.notInGame], [`${root}/story/maptest.pxstory`]);
  assert.equal(reachOf(reach, `${root}/Story/maptest.pxstory`), "notInGame");
  assert.equal(reachOf(reach, `${root}/Story/zh-CN/main.pxstory`), null);
  assert.equal(reachOf(reach, `${root}/Story/main.pxstory`, "main"), "noWayIn");
  // A scene id the project does not have is not marked.
  assert.equal(reach.noWayIn.has("ghost"), false);
});

test("No way in: nothing leads there from the entry; a scene a screen opens (replay) is a way in", () => {
  const scenes = [scene("a", "/g/a.pxstory"), scene("b", "/g/b.pxstory"), scene("memory", "/g/memory.pxstory"), scene("lost", "/g/lost.pxstory")];
  const index = {format: "PrismatiXStoryIndex", schemaRevision: 1, id: "s", entryScene: "a", chapters: [{id: "c", title: "c", scenes: scenes.map((item) => item.id)}],
    scenes: scenes.map((item) => ({id: item.id, sources: {en: item.path}}))} as const;
  const parsed = new Map(scenes.map((item) => {
    const {model, facts} = storyFacts(item.path, item.id === "a" ? "*top\n[jump scene=b]\n" : "*top\nThe end.\n");
    return [item.id, parsedScene(model, facts)];
  }));
  const graph = buildGraph({scenes, index: index as never, parsed, catalogVariables: [], uiEntries: new Set(["memory"])});
  const unreachable = graph.scenes.filter((item) => item.unreachable).map((item) => item.id);
  assert.deepEqual(unreachable, ["lost"]);
  const reach = sceneReach({files: [], scenes, macroFiles: [], unreachable});
  assert.equal(reachOf(reach, "/g/memory.pxstory", "memory"), null);
  assert.equal(reachOf(reach, "/g/lost.pxstory", "lost"), "noWayIn");
});

test("Add to game without an index makes one around main, adds the file, and undoes as one step", async () => {
  h.project({"Story/main.pxstory": "*top\nHello.\n", "Story/maptest.pxstory": "*top\nMap.\n"});
  await h.open();
  assert.equal(useProject.getState().storyIndex, null);
  const id = await settle(addFileToGame(h.abs("Story/maptest.pxstory")));
  assert.equal(id, "maptest");
  const index = JSON.parse(h.bridge.text(h.abs("Story/story.pxindex"))!);
  assert.equal(index.entryScene, "main");
  assert.deepEqual(index.scenes.map((item: {id: string; sources: Record<string, string>}) => [item.id, item.sources.en]), [["main", "Story/main.pxstory"], ["maptest", "Story/maptest.pxstory"]]);
  assert.deepEqual(index.chapters.flatMap((chapter: {scenes: string[]}) => chapter.scenes), ["main", "maptest"]);
  assert.deepEqual(useProject.getState().scenes.map((item) => item.id), ["main", "maptest"]);

  assert.equal(await settle(undoEdit(flowHistory)), true);
  assert.equal(h.bridge.text(h.abs("Story/story.pxindex")), undefined);
});

test("Add to game with an index adds the scene to the last chapter under a free id", async () => {
  const index = {format: "PrismatiXStoryIndex", schemaRevision: 1, id: "s", entryScene: "main",
    chapters: [{id: "one", title: "One", scenes: ["main"]}, {id: "two", title: "Two", scenes: ["side"]}],
    scenes: [{id: "main", sources: {en: "Story/main.pxstory"}}, {id: "side", sources: {en: "Story/side.pxstory"}}]};
  h.project({
    "Story/main.pxstory": "*top\n[jump scene=side]\n", "Story/side.pxstory": "*top\nSide.\n",
    "Story/old/side.pxstory": "*top\nOld.\n", "Story/story.pxindex": JSON.stringify(index),
  }, {name: "Test Game", defaultLocale: "en", storyIndex: "Story/story.pxindex"});
  await h.open();
  const id = await settle(addFileToGame(h.abs("Story/old/side.pxstory")));
  assert.equal(id, "side-2");
  const written = JSON.parse(h.bridge.text(h.abs("Story/story.pxindex"))!);
  assert.deepEqual(written.chapters.at(-1).scenes, ["side", "side-2"]);
  assert.equal(written.scenes.at(-1).sources.en, "Story/old/side.pxstory");
});
