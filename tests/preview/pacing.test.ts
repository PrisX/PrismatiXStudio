// Pacing of an animated engine view (src/lib/preview/pacing.ts): full rate
// while the picture changes or the author acts, a few frames a second while
// it stays the same.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {FramePacer, idleIntervalMs, sameFrame, settleMs} from "../../src/lib/preview/pacing.ts";

test("a still picture slows down after the settle time and speeds up on a change or input", () => {
  const pacer = new FramePacer();
  pacer.wake(0);
  assert.equal(pacer.next(false, 16), 0);
  assert.equal(pacer.next(false, settleMs - 1), 0);
  assert.equal(pacer.next(false, settleMs), idleIntervalMs);
  assert.equal(pacer.next(false, settleMs + 5_000), idleIntervalMs);
  // A frame that differs: every frame again, for a while.
  assert.equal(pacer.next(true, 10_000), 0);
  assert.equal(pacer.next(false, 10_016), 0);
  assert.equal(pacer.next(false, 10_000 + settleMs), idleIntervalMs);
  pacer.wake(20_000);
  assert.equal(pacer.next(false, 20_100), 0);
});

test("a picture that keeps changing is drawn every frame", () => {
  const pacer = new FramePacer();
  for (let time = 0; time < 10_000; time += 16) assert.equal(pacer.next(true, time), 0);
});

test("frames compare pixel for pixel, aligned or not", () => {
  const a = new Uint8ClampedArray(64).fill(7);
  const b = new Uint8ClampedArray(64).fill(7);
  assert.equal(sameFrame(null, a), false);
  assert.equal(sameFrame(a, b), true);
  b[63] = 8;
  assert.equal(sameFrame(a, b), false);
  assert.equal(sameFrame(a, new Uint8ClampedArray(60).fill(7)), false);
  const heap = new Uint8Array(70).fill(7);
  assert.equal(sameFrame(a, heap.subarray(1, 65)), true);
  heap[10] = 0;
  assert.equal(sameFrame(a, heap.subarray(1, 65)), false);
});
