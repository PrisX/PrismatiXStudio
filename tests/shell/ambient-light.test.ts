// The ambient light's drift and drawing (src/lib/ambient-light.ts) and the
// page activity that gates continuous work (src/lib/page-activity.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {beamCanvasSize, beamScale, beamStops, drawBeam, swayAllowed, swayAmplitude, swayDegrees, swaySeconds, type SwayConditions} from "../../src/lib/ambient-light.ts";
import {idleAfterMs, idleCheckDelay, isAttended, nextActivity, type PageActivity} from "../../src/lib/page-activity.ts";

test("the drift starts at -2.5°, reaches +2.5° after 40 s and comes back, eased at both ends", () => {
  assert.equal(swayDegrees(0), -swayAmplitude);
  assert.ok(Math.abs(swayDegrees(swaySeconds) - swayAmplitude) < 1e-9);
  assert.ok(Math.abs(swayDegrees(swaySeconds * 2) + swayAmplitude) < 1e-9);
  assert.ok(Math.abs(swayDegrees(swaySeconds / 2)) < 1e-9);
  // One step a second never moves it by more than a fifth of a degree.
  for (let second = 0; second < swaySeconds * 2; second += 1) {
    assert.ok(Math.abs(swayDegrees(second + 1) - swayDegrees(second)) < 0.2);
  }
});

test("the drift runs only for a lit, visible, focused window in use, without reduced motion, on mains power", () => {
  const running: SwayConditions = {ambient: true, visible: true, focused: true, idle: false, reducedMotion: false, onBattery: false};
  assert.equal(swayAllowed(running), true);
  assert.equal(swayAllowed({...running, ambient: false}), false);
  assert.equal(swayAllowed({...running, visible: false}), false);
  assert.equal(swayAllowed({...running, focused: false}), false);
  assert.equal(swayAllowed({...running, idle: true}), false);
  assert.equal(swayAllowed({...running, reducedMotion: true}), false);
  assert.equal(swayAllowed({...running, onBattery: true}), false);
});

test("the beam is drawn at a quarter size as the CSS conic gradient, blurred, fading in its own colour", () => {
  assert.deepEqual(beamCanvasSize(1440, 900), {width: 432, height: 360});
  assert.deepEqual(beamCanvasSize(0, 0), {width: 1, height: 1});
  const calls: string[] = [];
  const stops: [number, string][] = [];
  const context = {
    canvas: {width: 0, height: 0},
    filter: "none",
    fillStyle: null as unknown,
    clearRect: () => calls.push("clear"),
    fillRect: (x: number, y: number, width: number, height: number) => calls.push(`fill ${x} ${y} ${width} ${height} ${context.filter}`),
    createConicGradient: (angle: number, x: number, y: number) => {
      calls.push(`conic ${(angle * 180 / Math.PI).toFixed(3)} ${x} ${y}`);
      return {addColorStop: (offset: number, color: string) => stops.push([offset, color])};
    },
  };
  drawBeam(context, 1440, 900);
  assert.deepEqual(context.canvas, {width: 432, height: 360});
  // CSS `from 128deg` (twelve o'clock) is 38° from three o'clock; the apex at 30% 30%.
  assert.deepEqual(calls, ["clear", `conic 38.000 ${432 * 0.3} ${360 * 0.3}`, `fill 0 0 432 360 blur(${28 * beamScale}px)`]);
  assert.equal(context.filter, "none");
  assert.equal(stops.length, beamStops.length);
  assert.ok(stops.every(([, color]) => color.startsWith("rgba(225, 232, 255,")), "no stop fades through black");
  assert.deepEqual(stops.map(([offset]) => Math.round(offset * 360)), [0, 10, 17, 26, 36, 360]);
});

const active: PageActivity = {visible: true, focused: true, idle: false};

test("page activity follows visibility, focus and input, and keeps its object when nothing changes", () => {
  assert.equal(nextActivity(active, {type: "visibility", visible: true}), active);
  assert.equal(nextActivity(active, {type: "focus", focused: true}), active);
  assert.equal(nextActivity(active, {type: "input"}), active);
  const hidden = nextActivity(active, {type: "visibility", visible: false});
  assert.deepEqual(hidden, {visible: false, focused: true, idle: false});
  assert.equal(isAttended(hidden), false);
  const blurred = nextActivity(active, {type: "focus", focused: false});
  assert.equal(isAttended(blurred), false);
  const idle = nextActivity(active, {type: "idle"});
  assert.deepEqual(idle, {visible: true, focused: true, idle: true});
  assert.equal(nextActivity(idle, {type: "idle"}), idle);
  assert.deepEqual(nextActivity(idle, {type: "input"}), active);
  assert.equal(isAttended(active), true);
});

test("the idle check waits for the rest of the minute after the last input", () => {
  assert.equal(idleCheckDelay(1_000, 1_000), idleAfterMs);
  assert.equal(idleCheckDelay(31_000, 1_000), idleAfterMs - 30_000);
  assert.equal(idleCheckDelay(1_000 + idleAfterMs, 1_000), 0);
  assert.equal(idleCheckDelay(1_000 + idleAfterMs * 3, 1_000), 0);
});
