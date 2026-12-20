// The Performances editor (Motion → Performances): a duplicated built-in
// performance is a valid .pxperform, dragging and resizing step bars writes
// the right times into the step, a step move undoes and redoes as one step,
// and registering a file in prismatix.json `storyPerformances` never lists it
// twice.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import type {ProjectManifest} from "../../src/lib/project/types.ts";
import {performanceDocument, readPerformanceDocument, serializePerformance, stockPerformances, type Performance} from "../../src/lib/story/performances.ts";
import {
  checkPerformance, commitEdit, duplicatePerformance, emptyPerformance, moveStep, readStepParam, redoEdit, renameParameter, resizeStep, setLength,
  snapMs, stepTiming, takenNames, undoEdit, withPerformanceRegistered, withoutPerformanceRegistered, type EditHistoryState,
} from "../../src/workspaces/motion/performances/model.ts";
import {planPreview, playedSteps, previewAt} from "../../src/workspaces/motion/performances/simulate.ts";

const suffix = {"zh-TW": "（副本）", "zh-CN": "（副本）", ja: "（コピー）", en: " (copy)"};
const stock = (name: string): Performance => {
  const found = stockPerformances.find((performance) => performance.name === name);
  assert.ok(found, `built-in ${name}`);
  return found;
};

test("a duplicated built-in performance gets a free name, suffixed labels and reads back unchanged", () => {
  const impact = stock("impact");
  const copy = duplicatePerformance(impact, takenNames([]), suffix);
  assert.equal(copy.name, "impact-2");
  assert.equal(copy.labels["zh-TW"], `${impact.labels["zh-TW"]}（副本）`);
  assert.equal(copy.labels.en, `${impact.labels.en} (copy)`);
  assert.deepEqual(copy.steps, impact.steps);
  assert.deepEqual(checkPerformance(copy), [], "a copy of a built-in one has nothing to fix");

  const text = serializePerformance(performanceDocument(copy));
  const json = JSON.parse(text) as Record<string, unknown>;
  assert.equal(json.format, "PrismatiXPerformance");
  assert.equal(json.schemaRevision, 1);
  const back = readPerformanceDocument(text, "Story/Performances/impact-2.pxperform");
  assert.ok(back);
  assert.equal(back.name, copy.name);
  assert.deepEqual(back.labels, copy.labels);
  assert.deepEqual(back.parameters, copy.parameters);
  assert.equal(back.length, copy.length);
  assert.deepEqual(back.steps, copy.steps);

  // A second copy does not take the first one's name.
  assert.equal(duplicatePerformance(impact, takenNames([copy]), suffix).name, "impact-3");
});

test("every built-in performance duplicates into a file the editor reads back", () => {
  for (const performance of stockPerformances) {
    const copy = duplicatePerformance(performance, takenNames(stockPerformances), suffix);
    assert.deepEqual(checkPerformance(copy), [], performance.name);
    const back = readPerformanceDocument(serializePerformance(performanceDocument(copy)));
    assert.ok(back, performance.name);
    assert.deepEqual(back.steps, copy.steps, performance.name);
  }
});

test("moving a step bar writes its start, snapped and kept inside the length", () => {
  const base: Performance = {...emptyPerformance("hit", suffix), length: 1000, steps: [{at: 0, command: "[shake 300ms 8]"}, {at: 100, command: "[flash color=FFFFFF alpha=0.6 duration=200ms]"}]};
  assert.equal(snapMs(337), 350);
  assert.equal(snapMs(337, false), 337);
  const moved = moveStep(base, 1, snapMs(412));
  assert.equal(moved.steps[1]!.at, 400);
  assert.equal(moved.steps[0], base.steps[0], "other steps are untouched");
  assert.equal(moveStep(base, 0, 5000).steps[0]!.at, 1000, "never after the end");
  assert.equal(moveStep(base, 0, -200).steps[0]!.at, 0, "never before the start");
});

test("resizing a step bar writes its duration where the command keeps it", () => {
  const base: Performance = {
    ...emptyPerformance("hit", suffix),
    length: 3000,
    steps: [
      {at: 0, command: "[shake 300ms 8]"},
      {at: 0, command: "[flash color=FFFFFF alpha=0.6 duration=200ms]"},
      {at: 0, command: "[camera move=zoom-in target=%who amount=1.2]"},
      {at: 0, command: "[tone mode=sepia]"},
    ],
  };
  const shake = resizeStep(base, 0, 450);
  assert.equal(stepTiming(shake.steps[0]!.command).durationMs, 450);
  assert.equal(readStepParam(shake.steps[0]!.command, "amplitude"), "8", "the amplitude stays");

  const flash = resizeStep(base, 1, 500);
  assert.equal(readStepParam(flash.steps[1]!.command, "duration"), "500ms");
  assert.equal(stepTiming(flash.steps[1]!.command).durationMs, 500);

  const camera = resizeStep(base, 2, 1200);
  assert.equal(stepTiming(camera.steps[2]!.command).durationMs, 1200);
  assert.equal(readStepParam(camera.steps[2]!.command, "move"), "zoom-in");
  assert.equal(readStepParam(camera.steps[2]!.command, "target"), "%who");

  // A tone with no duration written plays its default; resizing writes one.
  assert.equal(stepTiming(base.steps[3]!.command).written, false);
  const tone = resizeStep(base, 3, 1500);
  assert.equal(stepTiming(tone.steps[3]!.command).durationMs, 1500);
  assert.equal(readStepParam(tone.steps[3]!.command, "mode"), "sepia");

  // A sound plays at an instant: it has no end to drag.
  assert.equal(stepTiming("[se hit]").resizable, false);
});

test("a step move is one undo step: undo puts it back, redo moves it again", () => {
  const base: Performance = {...emptyPerformance("hit", suffix), length: 2000};
  let history: EditHistoryState<Performance> = {present: base, past: [], future: [], group: null, at: 0};
  // A drag commits on every pointer move; with one gesture group it stays one step.
  for (const [index, at] of [100, 250, 400, 650].entries()) history = commitEdit(history, moveStep(history.present, 0, at), "drag:1", 1000 + index * 2000);
  assert.equal(history.past.length, 1);
  assert.equal(history.present.steps[0]!.at, 650);

  history = undoEdit(history);
  assert.equal(history.present, base);
  assert.equal(history.present.steps[0]!.at, 0);
  assert.equal(history.future.length, 1);

  history = redoEdit(history);
  assert.equal(history.present.steps[0]!.at, 650);
  assert.equal(history.past.length, 1);

  // A new edit after an undo drops what could be redone.
  history = undoEdit(history);
  history = commitEdit(history, setLength(history.present, 1500), undefined, 9000);
  assert.equal(history.future.length, 0);
  assert.equal(history.present.length, 1500);
});

test("registering a performance lists its file once, however it is spelled", () => {
  const manifest = {storyPerformances: ["Story/Performances/a.pxperform"]} as unknown as ProjectManifest;
  const added = withPerformanceRegistered(manifest, "Story\\Performances\\b.pxperform");
  assert.deepEqual(added.storyPerformances, ["Story/Performances/a.pxperform", "Story/Performances/b.pxperform"]);
  assert.equal(withPerformanceRegistered(added, "Story/Performances/b.pxperform"), added, "already listed: unchanged");
  assert.equal(withPerformanceRegistered(added, "./Story/Performances/a.pxperform"), added, "another spelling of a listed file");
  const fresh = withPerformanceRegistered({} as ProjectManifest, "Story/Performances/c.pxperform");
  assert.deepEqual(fresh.storyPerformances, ["Story/Performances/c.pxperform"]);
  const removed = withoutPerformanceRegistered(fresh, "Story/Performances/c.pxperform");
  assert.equal("storyPerformances" in removed, false, "an empty list goes");
});

test("renaming a field renames its uses in the steps", () => {
  const heartbeat = duplicatePerformance(stock("heartbeat"), takenNames([]), suffix);
  const who = heartbeat.parameters.find((parameter) => parameter.kind === "who");
  if (!who) return;
  const renamed = renameParameter(heartbeat, who.name, "target");
  assert.ok(renamed.parameters.some((parameter) => parameter.name === "target"));
  assert.ok(renamed.steps.every((step) => !step.command.includes(`%${who.name} `) && !step.command.endsWith(`%${who.name}]`)));
  assert.deepEqual(checkPerformance(renamed), []);
});

test("the checks say what is wrong and what to do", () => {
  const broken: Performance = {
    name: "Bad Name",
    labels: {"zh-TW": "壞", en: "Bad"},
    parameters: [],
    length: 500,
    steps: [{at: 800, command: "[shake 300ms %amount]"}, {at: 0, command: "[flash wait=true]"}, {at: 0, command: "[bg forest]"}],
  };
  const keys = checkPerformance(broken).map((issue) => issue.key);
  for (const key of ["perf.issue.name", "perf.issue.labels", "perf.issue.afterEnd", "perf.issue.unknownParameter", "perf.issue.waits", "perf.issue.notStep"] as const)
    assert.ok(keys.includes(key), key);
  assert.ok(checkPerformance(broken).every((issue) => issue.fix.startsWith("perf.fix.")));
});

test("the preview plays a built-in performance: shake moves the stage, flash lights it, then it rests", () => {
  const impact = stock("impact");
  const steps = playedSteps(impact.steps, Object.fromEntries(impact.parameters.map((parameter) => [parameter.name, parameter.kind === "who" ? "a" : parameter.default ?? ""])));
  const plan = planPreview(steps, {width: 1920, height: 1080, cast: [{name: "a", at: 0.5}]});
  const during = [0, 30, 60, 90, 120].map((ms) => previewAt(plan, ms));
  assert.ok(during.some((frame) => frame.flash !== null && frame.flash.level > 0), "a flash shows");
  assert.ok(during.some((frame) => frame.shake.x !== 0 || frame.shake.y !== 0), "the stage shakes");
  const after = previewAt(plan, impact.length + 2000);
  assert.equal(after.flash, null);
  assert.deepEqual(after.shake, {x: 0, y: 0});
});
