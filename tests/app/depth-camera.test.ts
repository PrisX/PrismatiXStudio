// Depth, the 2.5D camera and performances in the Story editor (engine
// 3072e160): the fields write [camera]/[depth] lines in the order the engine
// reads them, the sketch moves the camera as StageCamera.cpp does, a stock
// performance's description names "Reset camera" instead of showing syntax,
// and every new interface string is written in all four languages.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {cameraAfterMove, cameraMoveDefaultMs, depthTransform, depthValue, projectDepth, restingCamera} from "../../src/lib/story/camera-depth.ts";
import {readParam, writeParam} from "../../src/lib/story/edit.ts";
import type {CommandBlock} from "../../src/lib/story/model.ts";
import {parseStoryText, withChanges} from "../../src/lib/story/parse.ts";
import {performanceDescription} from "../../src/lib/story/performances.ts";
import {simulateStage} from "../../src/lib/story/stage.ts";
import {diagnostics} from "../../src/lib/i18n/messages/diagnostics.ts";
import {motion} from "../../src/lib/i18n/messages/motion.ts";
import {preview} from "../../src/lib/i18n/messages/preview.ts";
import {screens} from "../../src/lib/i18n/messages/screens.ts";
import {story} from "../../src/lib/i18n/messages/story.ts";

const command = (text: string) => parseStoryText(text).blocks[0] as CommandBlock;
const written = (text: string, param: string, value: string | undefined) => {
  const block = command(text);
  return withChanges(block, {args: writeParam(block, param, value)}).lines.join("").trim();
};

test("camera and depth fields write their words where the engine reads them", () => {
  assert.equal(written("[camera]", "move", "push-in"), "[camera push-in]");
  assert.equal(written("[camera push-in]", "target", "koharu"), "[camera push-in koharu]");
  assert.equal(written("[camera push-in koharu]", "duration", "1s"), "[camera push-in koharu 1s]");
  assert.equal(written("[camera rack-focus bg 1s]", "target", "shirone"), "[camera rack-focus shirone 1s]");
  assert.equal(written("[camera pan-left 2s]", "duration", "3s"), "[camera pan-left 3s]");
  assert.equal(written("[depth]", "target", "bg"), "[depth bg]");
  assert.equal(written("[depth bg]", "value", "far"), "[depth bg far]");
  assert.equal(written("[depth bg far]", "duration", "800ms"), "[depth bg far 800ms]");
  assert.equal(written("[depth koharu near 800ms]", "value", "back"), "[depth koharu back 800ms]");
  assert.equal(written("[depth image=sky]", "value", "far"), "[depth image=sky far]");
  // Read back as the fields show them.
  const focus = command("[camera rack-focus 小春 1s]");
  assert.deepEqual(["move", "target", "duration"].map((name) => readParam(focus, name)), ["rack-focus", "小春", "1s"]);
  const depth = command("[depth 白音 back 400ms]");
  assert.deepEqual(["target", "value", "duration"].map((name) => readParam(depth, name)), ["白音", "back", "400ms"]);
});

test("the sketch's camera follows the engine's named moves and depth projection", () => {
  const context = {width: 1920, height: 1080, centreOf: () => ({x: 1440, y: 540}), depthOf: (who: string) => (who === "far" ? 3 : 0)};
  const pushed = cameraAfterMove(restingCamera, "push-in", "koharu", 1, context);
  assert.equal(pushed.zoom, 1.25);
  assert.ok(pushed.x < 0, "a push-in toward a character on the right moves the picture left");
  const focused = cameraAfterMove(restingCamera, "rack-focus", "far", 1, context);
  assert.equal(focused.focus, 3);
  assert.ok(Math.abs(focused.blur - 0.6) < 1e-9, "rack focus on an unblurred camera blurs 0.6 × amount");
  assert.deepEqual(cameraAfterMove(pushed, "reset", undefined, 1, context), restingCamera);
  assert.equal(cameraMoveDefaultMs("push-in"), 1200);
  assert.equal(cameraMoveDefaultMs("rack-focus"), 800);
  assert.equal(depthValue("far"), 3);
  assert.equal(depthValue("near"), -0.3);
  assert.equal(depthValue("1.5"), 1.5);
  // At rest a layer's depth keeps its size; zoomed in, the far one grows less, and pans less.
  assert.equal(projectDepth(3, 1).scale, projectDepth(0, 1).scale);
  assert.ok(projectDepth(3, 1).pan < projectDepth(0, 1).pan);
  assert.ok(projectDepth(3, 1.25).scale < projectDepth(0, 1.25).scale);
  assert.match(depthTransform(restingCamera, 0, 1920, 1080).transform, /scale\(1\)/u);
});

test("a scene's depth lines and camera moves reach the sketch's stage state", () => {
  const blocks = parseStoryText([
    "[bg street]", "[show 白音 normal left]", "[show 小春 normal right]", "[depth bg far]", "[depth 白音 back]",
    "[camera rack-focus 小春 1s]", "[camera push-in 小春]", "[camera reset]",
  ].join("\n")).blocks;
  const at = (index: number) => simulateStage(blocks, index);
  assert.equal(at(4).depths?.bg ?? at(4).depths?.["$bg"], 3);
  assert.equal(Object.values(at(4).depths ?? {}).includes(1), true);
  assert.ok((at(5).camera.blur ?? 0) > 0, "rack focus blurs what is out of focus");
  assert.ok(at(6).camera.zoom > 1);
  assert.equal(at(7).camera.zoom, 1);
});

test("a stock performance's description names the reset move instead of showing its syntax", () => {
  const performance = {description: {
    "zh-TW": "結束後停在近處（之後寫 [camera reset]）", "zh-CN": "结束后停在近处（之后写 [camera reset]）",
    ja: "寄ったまま止まる（あとで [camera reset]）", en: "it stays close (write [camera reset] after)",
  }};
  assert.equal(performanceDescription(performance, "zh-TW"), "結束後停在近處（之後寫 「鏡頭歸位」）");
  assert.equal(performanceDescription(performance, "en"), "it stays close (write “Reset camera” after)");
  for (const locale of ["zh-TW", "zh-CN", "ja", "en"]) assert.doesNotMatch(performanceDescription(performance, locale)!, /\[camera/u);
});

test("every string this round added is written in all four interface languages", () => {
  type Table = Record<string, Record<string, string>>;
  const keys: [Table, string[]][] = [
    [story as unknown as Table, ["h.depth", "h.perform", "cam.mode.move", "cam.mode.shot", "cam.modeHint", "cam.centre", "cam.pickWho", "cam.preview", "cam.previewHint",
      "cam.hint.push-in", "cam.hint.rack-focus", "cam.hint.reset", "who.onStage", "who.cast", "who.scene", "depth.custom", "depth.numberHint",
      "depth.camera", "depth.rulerHint", "depth.instant", "perform.stock", "perform.project", "perform.length", "perform.edit", "perform.pick"]],
    [preview as unknown as Table, ["seekBlocked"]],
    [screens as unknown as Table, ["hud.shownByPlayer"]],
  ];
  for (const [table, names] of keys) {
    for (const column of ["zh", "en", "ja", "zhCN"]) {
      for (const name of names) assert.ok(table[column]?.[name]?.trim(), `${column} ${name}`);
    }
  }
  // The performance editor and the new codes' problems: four full columns of the same keys.
  for (const table of [motion, diagnostics] as unknown as Record<string, Record<string, string>>[]) {
    const perform = (column: string) => Object.keys(table[column]!).filter((key) => /^(perf|perform|camera|depth)\./u.test(key)).sort();
    assert.ok(perform("zh").length > 0);
    for (const column of ["en", "ja", "zhCN"]) assert.deepEqual(perform(column), perform("zh"), column);
  }
});
