// The window on a small screen and in the taskbar: side panels give way
// before the editor (src/lib/use-width.ts), and the title names the project
// (src/lib/host/window-frame.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {fitSides} from "../../src/lib/use-width.ts";
import {windowTitle} from "../../src/lib/host/window-frame.ts";

test("side panels keep their widths while the middle has room", () => {
  assert.deepEqual(fitSides(1600, [280, 300], [200, 220], 480), [280, 300]);
});

test("on a small window they shrink in proportion, never below their floors", () => {
  // A 1366×768 laptop at 125 % leaves about 880 px for the Story panels.
  const [nav, inspector] = fitSides(880, [280, 300], [200, 220], 480);
  assert.ok(nav! >= 200 && inspector! >= 220);
  assert.ok(nav! + inspector! <= 880 - 480 + 20, "the editor keeps (about) its minimum");
  assert.deepEqual(fitSides(0, [280, 300], [200, 220], 480), [280, 300], "not measured yet: unchanged");
});

test("the window title names the project", () => {
  assert.equal(windowTitle("My Game"), "My Game — PrismatiX Studio");
  assert.equal(windowTitle(null), "PrismatiX Studio");
  assert.equal(windowTitle("  "), "PrismatiX Studio");
});
