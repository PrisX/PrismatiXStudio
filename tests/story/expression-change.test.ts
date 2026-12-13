// 換表情 (src/lib/story/expression-change.ts): the insert menu's "Change
// expression" writes `[show 角色 表情]` for a character already on stage (the
// engine keeps its slot, offset and scale), and a row written that way reads
// as 換表情 again; one that places the character, or shows someone not on
// stage, stays 顯示角色. The camera pad's frame (src/lib/story/camera-frame.ts
// cameraFrame) is what the engine's camera shows, and dragging it back to a
// point gives the same X and Y.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {expressionChangeStops, isExpressionChange} from "../../src/lib/story/expression-change.ts";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {simulateStage} from "../../src/lib/story/stage.ts";
import {cameraFrame, shotCentredOn} from "../../src/lib/story/camera-frame.ts";
import {missingParams, onlyStops, paramStops} from "../../src/lib/story/tab-stops.ts";
import {commandSpecs} from "../../src/lib/story/catalog.ts";

const scene = [
  "[bg street]",
  "[show kei normal left]",
  "@kei おはよう。",
  "[show kei smile]",
  "[show aoi smile]",
  "[show kei sad right]",
  "[hide kei]",
  "[show kei happy]",
  "[show kei smile transition=auto]",
  "[show kei]",
  "[show kei smile x=40]",
  "",
].join("\n");

const blocks = parseStoryText(scene).blocks;
/** The row of the scene's 1-based line (every line above is written once). */
const row = (line: number) => blocks.findIndex((block) => block.lines[0] === scene.split("\n")[line - 1]);

test("an expression for a character on stage is 換表情", () => {
  assert.equal(isExpressionChange(blocks, row(4)), true);
});

test("showing someone not on stage, or placing them, is not", () => {
  // aoi was never shown.
  assert.equal(isExpressionChange(blocks, row(5)), false);
  // A position places kei afresh.
  assert.equal(isExpressionChange(blocks, row(6)), false);
  // The first [show] of a scene.
  assert.equal(isExpressionChange(blocks, row(2)), false);
  // After [hide kei], kei comes back: that is 顯示角色.
  assert.equal(isExpressionChange(blocks, row(8)), false);
  // No expression, or an offset.
  assert.equal(isExpressionChange(blocks, row(10)), false);
  assert.equal(isExpressionChange(blocks, row(11)), false);
  // Not a [show] at all.
  assert.equal(isExpressionChange(blocks, row(1)), false);
  assert.equal(isExpressionChange(blocks, row(3)), false);
});

test("a transition does not stop it being 換表情", () => {
  assert.equal(isExpressionChange(blocks, row(9)), true);
});

test("換表情 keeps the character where it stood", () => {
  // The engine keeps the slot when [show] has no position (story-reference.md): so does the Studio's stage.
  const before = simulateStage(blocks, row(3)).characters.find((character) => character.alias === "kei");
  const after = simulateStage(blocks, row(4)).characters.find((character) => character.alias === "kei");
  assert.ok(before && after);
  assert.equal(after.at, before.at);
  assert.equal(after.expression, "smile");
});

test("換表情 asks for who and which face, and both are needed", () => {
  const show = commandSpecs.find((spec) => spec.name === "show")!;
  const stops = onlyStops(paramStops(show, () => false), expressionChangeStops);
  assert.deepEqual(stops.map((stop) => (stop.kind === "param" ? stop.name : "+")), ["character", "expression"]);
  assert.deepEqual(missingParams(show, (name) => name === "character", expressionChangeStops), ["expression"]);
});

test("the camera's frame is what it shows, and dragging it back gives the same shot", () => {
  const width = 1920;
  const height = 1080;
  // No camera: the whole stage.
  assert.deepEqual(cameraFrame({x: 0, y: 0, zoom: 1}, width, height), {left: 0, top: 0, width, height});
  // Zoomed in twice on the centre: the middle half.
  assert.deepEqual(cameraFrame({x: 0, y: 0, zoom: 2}, width, height), {left: 480, top: 270, width: 960, height: 540});
  // x = -480 at zoom 2: the scene moves left, so the camera looks right of centre.
  const right = cameraFrame({x: -480, y: 0, zoom: 2}, width, height);
  assert.equal(right.left + right.width / 2, 1200);
  for (const shot of [{x: -480, y: 120, zoom: 2}, {x: 300, y: -90, zoom: 1.5}, {x: 0, y: 0, zoom: 1}, {x: 64, y: 32, zoom: 1}]) {
    const frame = cameraFrame(shot, width, height);
    const centre = {x: frame.left + frame.width / 2, y: frame.top + frame.height / 2};
    assert.deepEqual(shotCentredOn(centre, shot.zoom, width, height), {x: shot.x, y: shot.y});
  }
  // Against the stage the Studio draws: a source point at the frame's centre lands on the screen's centre.
  const shot = {x: -480, y: 120, zoom: 2};
  const frame = cameraFrame(shot, width, height);
  const source = {x: frame.left + frame.width / 2, y: frame.top + frame.height / 2};
  const screen = {x: width / 2 + shot.zoom * (source.x - width / 2) + shot.x, y: height / 2 + shot.zoom * (source.y - height / 2) + shot.y};
  assert.deepEqual(screen, {x: width / 2, y: height / 2});
});
