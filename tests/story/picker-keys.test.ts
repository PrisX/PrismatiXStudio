// The keys of the block editor's parameter pickers (src/lib/story/picker-keys.ts)
// and the editor column's width and density (src/lib/story/editor-view.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  durationChoices, durationMs, hexToRgba, moveHighlight, normalizeHex, numberProblem, positionOf, rgbaToHex, stepNumber, toggleBoolean,
} from "../../src/lib/story/picker-keys.ts";
import {clampWidth, defaultView, dragWidth, maxWidth, minWidth, presetOf, readView, stepWidth, widthPresets} from "../../src/lib/story/editor-view.ts";

test("arrow keys step a number within its range; Shift steps ten times as far", () => {
  assert.equal(stepNumber("0.5", {min: 0, max: 1, step: 0.05}, 1), "0.55");
  assert.equal(stepNumber("0.5", {min: 0, max: 1, step: 0.05}, 1, true), "1");
  assert.equal(stepNumber("0.98", {min: 0, max: 1, step: 0.05}, 1), "1");
  assert.equal(stepNumber("3", {min: 1, max: 64, integer: true}, -1, true), "1");
  assert.equal(stepNumber("", {min: 0, max: 255, integer: true, start: "64"}, 1), "65");
  assert.equal(stepNumber(undefined, {step: 1}, -1), "-1");
  assert.equal(stepNumber("12.5", {step: 1}, 1), "13.5");
  assert.equal(stepNumber("abc", {min: 2, step: 1}, 1), "3");
});

test("a typed number is checked against its range", () => {
  assert.equal(numberProblem("", {min: 0}), null);
  assert.equal(numberProblem("x", {}), "notNumber");
  assert.equal(numberProblem("1.5", {integer: true}), "notInteger");
  assert.equal(numberProblem("-1", {min: 0}), "belowMin");
  assert.equal(numberProblem("300", {max: 255}), "aboveMax");
  assert.equal(numberProblem("12", {min: 0, max: 255}), null);
});

test("Space flips a boolean, from its default when empty", () => {
  assert.equal(toggleBoolean("true"), "false");
  assert.equal(toggleBoolean("false"), "true");
  assert.equal(toggleBoolean("", "true"), "false");
  assert.equal(toggleBoolean(undefined), "true");
});

test("a duration picker reads a bare number as ms and as seconds, then lists the presets", () => {
  assert.deepEqual(durationChoices("", [300, 600, 1000]), ["300ms", "600ms", "1s"]);
  assert.deepEqual(durationChoices("8", [300, 1000]), ["8ms", "8s", "300ms", "1s"]);
  assert.deepEqual(durationChoices("1.5", [1000]), ["1.5s", "1s"]);
  assert.deepEqual(durationChoices("800ms", [800]), ["800ms"]);
  assert.deepEqual(durationChoices("20", [], {maxMs: 10000}), ["20ms"]);
  assert.deepEqual(durationChoices("abc", [500]), ["500ms"]);
  assert.equal(durationMs("1.5s"), 1500);
  assert.equal(durationMs("400"), 400);
  assert.equal(durationMs("fast"), undefined);
});

test("a typed colour becomes #RRGGBB(AA)", () => {
  assert.equal(normalizeHex("fff"), "#FFFFFF");
  assert.equal(normalizeHex("#e0688a"), "#E0688A");
  assert.equal(normalizeHex("ffcc0080"), "#FFCC0080");
  assert.equal(normalizeHex("ffcc0080", false), null);
  assert.equal(normalizeHex("#12"), null);
  assert.equal(normalizeHex("red"), null);
});

test("an extension's colour goes in and out as [r,g,b,a]", () => {
  assert.equal(hexToRgba("#FFCC00"), "[255,204,0,255]");
  assert.equal(hexToRgba("0008"), "[0,0,0,136]");
  assert.equal(hexToRgba("nope"), null);
  assert.equal(rgbaToHex("[255,204,0,255]"), "#FFCC00");
  assert.equal(rgbaToHex("[0, 0, 0, 128]"), "#00000080");
  assert.equal(rgbaToHex("[300,0,0,1]"), null);
  assert.equal(rgbaToHex("#FFCC00"), null);
});

test("the highlight moves through a list (wrapping) and a grid (stopping at its edges)", () => {
  assert.equal(moveHighlight(-1, "ArrowDown", 5), 0);
  assert.equal(moveHighlight(-1, "ArrowUp", 5), 4);
  assert.equal(moveHighlight(4, "ArrowDown", 5), 0);
  assert.equal(moveHighlight(0, "ArrowUp", 5), 4);
  assert.equal(moveHighlight(2, "ArrowRight", 5), 2);
  assert.equal(moveHighlight(-1, "ArrowRight", 9, 3), 0);
  assert.equal(moveHighlight(0, "ArrowDown", 9, 3), 3);
  assert.equal(moveHighlight(7, "ArrowDown", 9, 3), 7);
  assert.equal(moveHighlight(3, "ArrowLeft", 9, 3), 2);
  assert.equal(moveHighlight(0, "ArrowLeft", 9, 3), 0);
  assert.equal(moveHighlight(0, "ArrowDown", 0), -1);
});

test("positions read the slot words and their number keys", () => {
  assert.equal(positionOf("1"), "left");
  assert.equal(positionOf("Centre"), "center");
  assert.equal(positionOf("r"), "right");
  assert.equal(positionOf("4"), undefined);
});

test("the editor column: presets, steps, drags and the stored preference", () => {
  assert.equal(presetOf(null), "full");
  assert.equal(presetOf(widthPresets.wide), "wide");
  assert.equal(presetOf(1000), "custom");
  assert.equal(stepWidth(widthPresets.narrow, 1), widthPresets.medium);
  assert.equal(stepWidth(widthPresets.wide, 1), null);
  assert.equal(stepWidth(null, 1), undefined);
  assert.equal(stepWidth(null, -1), widthPresets.wide);
  assert.equal(stepWidth(1000, -1), widthPresets.medium);
  assert.equal(stepWidth(widthPresets.narrow, -1), undefined);
  assert.equal(dragWidth(900, 50, "right", 2000), 1000);
  assert.equal(dragWidth(900, 50, "left", 2000), 800);
  assert.equal(dragWidth(900, -400, "right", 2000), minWidth);
  assert.equal(dragWidth(900, 600, "right", 2000), null);
  assert.equal(clampWidth(99999), maxWidth);
  assert.deepEqual(readView(undefined), defaultView);
  assert.deepEqual(readView({width: null, density: "compact"}), {width: null, density: "compact"});
  assert.deepEqual(readView({width: 100, density: "huge"}), {width: minWidth, density: "comfortable"});
});
