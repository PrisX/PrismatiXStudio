// Engine 0.1.0-rc.5 and the Performances editor: a camera step shows only the
// settings that apply (no x, y or zoom on a named move), Delete removes the
// selected step as one undo step, renaming a performance renames every
// `[perform old]` in the project's Stories (by the engine's
// findStoryPerformanceUses) in the same undo step, and the unknown-performance
// problem names the nearest one by the name the author sees.
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {setupHarness} from "../support/project-harness.ts";
import {performanceLabelFor, setPerformanceWords, wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";
import {hintLine} from "../../src/lib/project/diagnostic-fixes.ts";
import {commandSpec} from "../../src/lib/story/catalog.ts";
import {performanceDocument, serializePerformance, type Performance} from "../../src/lib/story/performances.ts";
import {
  cameraStepMode, removeStep, setCameraStepMode, setCameraStepMove, stepParamApplies,
} from "../../src/workspaces/motion/performances/model.ts";
import {renamedTexts, renamePerformanceUses} from "../../src/workspaces/motion/performances/rename.ts";
import {usePerformanceEditor} from "../../src/workspaces/motion/performances/store.ts";

const engineRoot = process.env.PRISMATIX_ENGINE_ROOT;
const sdkEntry = engineRoot ? path.join(engineRoot, "packages", "authoring-sdk", "dist", "src", "index.js") : "";
const sdk = sdkEntry && existsSync(sdkEntry) ? await import(pathToFileURL(sdkEntry).href) as {
  findStoryPerformanceUses?: (files: Record<string, string>, name: string) => {path: string; offset: number; length: number}[];
} : undefined;
const find = sdk?.findStoryPerformanceUses;

const h = setupHarness();

const shown = (text: string) => (commandSpec("camera")?.params ?? []).map((param) => param.name).filter((name) => stepParamApplies("camera", text, name));

test("a camera step shows only what applies: a named move no x, y or zoom; a shot no move", () => {
  assert.deepEqual(shown("[camera pull-back 300ms]").filter((name) => !["duration", "ease", "wait", "image", "value"].includes(name)), ["move"]);
  assert.deepEqual(shown("[camera push-in %who amount=0.4 duration=500ms]").filter((name) => ["x", "y", "zoom", "rotate", "blur", "sway", "focus"].includes(name)), []);
  assert.ok(shown("[camera push-in %who amount=0.4]").includes("target") && shown("[camera push-in]").includes("amount"));
  assert.ok(!shown("[camera reset]").includes("target") && !shown("[camera reset]").includes("amount"));
  const shot = shown("[camera zoom=1.3 x=0.1 600ms]");
  for (const name of ["x", "y", "zoom", "rotate", "focus", "blur", "sway"]) assert.ok(shot.includes(name), name);
  for (const name of ["move", "target", "amount"]) assert.ok(!shot.includes(name), name);
  // Other steps keep all their settings.
  assert.ok(stepParamApplies("shake", "[shake 300ms 8]", "amplitude"));

  assert.equal(cameraStepMode("[camera 600ms]"), "move", "an empty camera step is a move");
  const asShot = setCameraStepMode("[camera push-in %who amount=0.4 duration=600ms ease=outCubic]", "shot");
  assert.equal(cameraStepMode(asShot), "shot");
  assert.doesNotMatch(asShot, /push-in|%who|amount/u);
  assert.match(asShot, /duration=600ms/u);
  assert.equal(setCameraStepMode("[camera pull-back 300ms]", "shot"), "[camera duration=300ms zoom=1.2]", "a time written bare stays the time");
  assert.match(asShot, /outCubic/u);
  const back = setCameraStepMode(asShot, "move");
  assert.equal(cameraStepMode(back), "move");
  assert.doesNotMatch(back, /zoom/u);
  // A move that takes neither who nor amount drops them in the same edit.
  assert.doesNotMatch(setCameraStepMove("[camera push-in %who amount=0.4 600ms]", "reset"), /%who|amount/u);
  assert.match(setCameraStepMove("[camera push-in %who amount=0.4 600ms]", "rack-focus"), /%who/u);
});

const words = (en: string) => ({"zh-TW": en, "zh-CN": en, ja: en, en});
const slam: Performance = {
  name: "door-slam", labels: {"zh-TW": "甩門", "zh-CN": "甩门", ja: "ドアを閉める", en: "Door slam"},
  parameters: [{name: "who", kind: "who", labels: words("Who"), default: ""}], length: 1200,
  steps: [{at: 0, command: "[shake 250ms 6]"}, {at: 300, command: "[camera push-in %who amount=0.4 duration=500ms]"}],
};
const perfRel = "Story/door-slam.pxperform";
const manifest = {storyPerformances: [perfRel]};
const main = "*start\n[perform door-slam koharu]\n@koharu Hi.\n  [perform  door-slam]\n[perform name=door-slam wait=false]\n[perform door-slammer]\n";
const side = "*side\n[perform impact]\n[perform DOOR-SLAM koharu]\n";

/** The engine's helper when its SDK is built; else the same rules written here (so the plain run still checks the editor's side). */
const uses = (files: Record<string, string>, name: string) => find ? find(files, name)
  : Object.entries(files).flatMap(([file, text]) => [...text.matchAll(/^([ \t]*\[[ \t]*perform[ \t]+(?:name[ \t]*=[ \t]*)?)([^\s\]"'=]+)(?=[\s\]])/gmu)]
    .filter((match) => match[2]!.toLowerCase() === name.toLowerCase())
    .map((match) => ({path: file, offset: match.index! + match[1]!.length, length: match[2]!.length})));

async function openEditor() {
  h.project({"Story/main.pxstory": main, "Story/side.pxstory": side, [perfRel]: serializePerformance(performanceDocument(slam))}, manifest);
  h.bridge.handle("story.performanceUses", (params) => {
    const {files, name} = params as {files: Record<string, string>; name: string};
    return {status: "ok", uses: uses(files, name)};
  });
  await h.open();
  const file = h.abs(perfRel);
  const text = await h.load(file);
  usePerformanceEditor.getState().load(file, perfRel, text);
}

test("renamedTexts replaces each use, last first, and leaves text that changed alone", () => {
  const files = {"a.pxstory": main};
  const found = uses(files, "door-slam");
  assert.equal(found.length, 3);
  assert.equal(renamedTexts(files, found, "door-slam", "slam")["a.pxstory"],
    "*start\n[perform slam koharu]\n@koharu Hi.\n  [perform  slam]\n[perform name=slam wait=false]\n[perform door-slammer]\n");
  assert.deepEqual(renamedTexts({"a.pxstory": "[perform other]\n"}, found, "door-slam", "slam"), {}, "a use whose text moved is not written over");
});

test("renaming a performance renames its Story lines; one Undo puts both back, Redo renames again", {skip: find ? false : "the engine's Authoring SDK 0.1.0-rc.5 is not built here"}, async () => {
  await openEditor();
  const editor = usePerformanceEditor.getState();
  const doc = editor.doc!;
  editor.commit({...doc, name: "slam"}, undefined, {from: "door-slam", to: "slam"});
  await renamePerformanceUses("x", "x"); // waits for the queued rename
  assert.match(h.doc(perfRel)!.text, /"name": "slam"/u);
  assert.equal(h.doc("Story/main.pxstory")!.text,
    "*start\n[perform slam koharu]\n@koharu Hi.\n  [perform  slam]\n[perform name=slam wait=false]\n[perform door-slammer]\n");
  assert.equal(h.doc("Story/side.pxstory")!.text, "*side\n[perform impact]\n[perform slam koharu]\n");

  usePerformanceEditor.getState().undo();
  await renamePerformanceUses("x", "x");
  assert.match(h.doc(perfRel)!.text, /"name": "door-slam"/u);
  assert.equal(h.doc("Story/main.pxstory")!.text, main.replace(/\[perform name=door-slam/u, "[perform name=door-slam"));
  assert.match(h.doc("Story/side.pxstory")!.text, /\[perform door-slam koharu\]/u);
  assert.equal(usePerformanceEditor.getState().history!.past.length, 0, "the rename was one step");

  usePerformanceEditor.getState().redo();
  await renamePerformanceUses("x", "x");
  assert.match(h.doc(perfRel)!.text, /"name": "slam"/u);
  assert.match(h.doc("Story/main.pxstory")!.text, /\[perform slam koharu\]/u);
  usePerformanceEditor.getState().close();
});

test("removing the selected step (what Delete runs) is one undo step", async () => {
  await openEditor();
  usePerformanceEditor.getState().selectStep(0);
  const {doc, selectedStep} = usePerformanceEditor.getState();
  usePerformanceEditor.getState().commit(removeStep(doc!, selectedStep!));
  const after = usePerformanceEditor.getState().doc!;
  assert.equal(after.steps.length, 1);
  assert.match(after.steps[0]!.command, /^\[camera push-in/u);
  assert.match(h.doc(perfRel)!.text, /camera push-in/u);
  assert.doesNotMatch(h.doc(perfRel)!.text, /shake/u);
  usePerformanceEditor.getState().undo();
  assert.equal(usePerformanceEditor.getState().doc!.steps.length, 2);
  assert.match(h.doc(perfRel)!.text, /shake/u);
  usePerformanceEditor.getState().close();
});

test("a camera move or preset written with framing values says so in four languages (PXSTORY1455; PXSTORY1220 before rc.6)", () => {
  const move = {code: "PXSTORY1455", message: "camera push-in cannot be combined with x, y, zoom, rotate, focus, blur or sway",
    hint: "Write the move alone ([camera push-in]), or the values alone in another [camera]"};
  // rc.6's preset message and hint (story.ts).
  const preset = {code: "PXSTORY1455", message: "camera close-up is a preset, which cannot be combined with x, y, zoom, rotate, focus, blur or sway",
    hint: "Write the preset alone ([camera close-up]), or the values alone: [camera zoom=1.2 300ms]"};
  // rc.5 and earlier: the same problems under PXSTORY1220, with [motion]'s hint.
  const oldMove = {...move, code: "PXSTORY1220"};
  const oldPreset = {code: "PXSTORY1220", message: "camera preset cannot be combined with x, y, or zoom", hint: "Name the motion file: [motion Assets/motion/wave.pxmotion]"};
  assert.deepEqual(wordDiagnostic(move, "zh-TW"), {message: "「推近」不能和取景的數值一起用", hint: "只用「運鏡」或「取景」其中一種"});
  assert.deepEqual(wordDiagnostic(preset, "zh-TW"), {message: "鏡頭預設不能和取景的數值一起用", hint: "留下其中一個就好"});
  for (const locale of ["zh-TW", "en", "ja", "zh-CN"] as const)
    for (const record of [move, preset, oldMove, oldPreset]) {
      const worded = wordDiagnostic(record, locale)!;
      assert.ok(worded.message && worded.hint && !worded.engineHint, `${locale} ${record.message}`);
      assert.doesNotMatch(`${worded.message} ${worded.hint}`, /\[|push-in|\bmotion\b/u, `${locale}: ${worded.message} ${worded.hint}`);
    }
});

test("the unknown-performance problem names the nearest by its label in the editor's language", () => {
  // rc.5's message and hint (story-performances.ts).
  const record = {code: "PXSTORY1451", message: "door-slm is not a performance; the nearest is “Door slam”", hint: "[perform door-slam]"};
  setPerformanceWords([{name: "door-slam", labels: slam.labels}]);
  assert.deepEqual(wordDiagnostic(record, "zh-TW"), {message: "「door-slm」不是演出", hint: "最接近的是「甩門」，從清單選它"});
  assert.deepEqual(wordDiagnostic(record, "en"), {message: "“door-slm” is not a performance", hint: "The nearest is “Door slam”: pick it from the list"});
  assert.equal(wordDiagnostic(record, "ja")!.hint, "近いのは「ドアを閉める」です。一覧から選んでください");
  assert.equal(wordDiagnostic(record, "zh-CN")!.hint, "最接近的是“甩门”，从列表中选它");
  // A stock one by the engine's own label.
  setPerformanceWords([]);
  const stock = wordDiagnostic({code: "PXSTORY1451", message: "impakt is not a performance; the nearest is “Impact”", hint: "[perform impact]"}, "zh-TW")!;
  assert.doesNotMatch(stock.hint!, /impact|\[perform/u);
  // Nothing near: pick from the list.
  assert.equal(wordDiagnostic({code: "PXSTORY1451", message: "zzz is not a performance", hint: "Write one of impact, heartbeat"}, "en")!.hint, "Pick a performance from the list");
});

test("the unknown-performance fix changes only the name: whom it plays on and its values stay", () => {
  const record = {code: "PXSTORY1451", message: "door-slm is not a performance; the nearest is “Door slam”", hint: "[perform door-slam]"};
  assert.equal(hintLine(record, "[perform door-slm 白音]"), "[perform door-slam 白音]");
  assert.equal(hintLine(record, "  [perform name=door-slm who=白音 wait=false]"), "  [perform name=door-slam who=白音 wait=false]");
  assert.equal(hintLine({...record, hint: "Write one of impact, heartbeat"}, "[perform door-slm]"), null);
  setPerformanceWords([{name: "door-slam", labels: slam.labels}]);
  assert.equal(performanceLabelFor("door-slam"), slam.labels["zh-TW"]);
});

test("the bridge answers story.performanceUses with the project's SDK, and the engine's own unknown-performance record is worded", {skip: find ? false : "the engine's Authoring SDK 0.1.0-rc.5 is not built here"}, async () => {
  const {performanceUses} = await import("../../bridge/story-check.ts");
  const found = await performanceUses({files: {"Story/main.pxstory": main, "Story/side.pxstory": side, "Story/notes.txt": "[perform door-slam]"}, name: "door-slam"}, sdkEntry);
  assert.equal(found.status, "ok");
  assert.deepEqual(found.status === "ok" ? found.uses.map((use) => [use.path, use.line]) : [],
    [["Story/main.pxstory", 2], ["Story/main.pxstory", 4], ["Story/main.pxstory", 5], ["Story/side.pxstory", 3]]);
  assert.deepEqual(await performanceUses({files: {}, name: "x"}, null), {status: "no-sdk"});

  const engine = await import(pathToFileURL(sdkEntry).href) as {
    parseStory(source: string, path: string): {nodes: unknown[]};
    createStoryPerformanceLibrary(files: {path: string; source: string}[]): {library: unknown};
    expandStoryPerformances(nodes: unknown[], options: object): {diagnostics: {code: string; message: string; hint?: string}[]};
  };
  const {library} = engine.createStoryPerformanceLibrary([{path: perfRel, source: serializePerformance(performanceDocument(slam))}]);
  const parse = (text: string, file: string) => engine.parseStory(text, file);
  const record = engine.expandStoryPerformances(parse("[perform door-slm koharu]\n", "Story/main.pxstory").nodes, {library, parse}).diagnostics
    .find((item) => item.code === "PXSTORY1451");
  assert.ok(record, "the engine reports the unknown performance");
  setPerformanceWords([{name: "door-slam", labels: slam.labels}]);
  assert.equal(wordDiagnostic(record, "zh-TW")!.hint, "最接近的是「甩門」，從清單選它");
  assert.equal(wordDiagnostic(record, "ja")!.hint, "近いのは「ドアを閉める」です。一覧から選んでください");
  setPerformanceWords([]);
});
