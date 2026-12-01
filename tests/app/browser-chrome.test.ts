// The desktop window keeps the WebView's browser features out of the way
// (src/lib/host/browser-chrome.ts): reload, print and find keys do nothing
// unless a Studio command uses them, and the WebView's own context menu only
// shows on editable text.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {isBrowserKey, keepsNativeMenu} from "../../src/lib/host/browser-chrome.ts";

test("reload, print, find and back are the browser's keys", () => {
  for (const combo of ["f5", "mod+r", "mod+shift+r", "shift+f5", "mod+p", "mod+f", "f12"]) {
    assert.equal(isBrowserKey(combo, false), true, combo);
  }
  for (const combo of ["mod+z", "mod+c", "mod+v", "mod+x", "mod+a", "f1", "mod+k", "a"]) {
    assert.equal(isBrowserKey(combo, false), false, combo);
  }
});

test("a development run keeps reload and the inspector, not print", () => {
  assert.equal(isBrowserKey("mod+r", true), false);
  assert.equal(isBrowserKey("f5", true), false);
  assert.equal(isBrowserKey("mod+shift+i", true), false);
  assert.equal(isBrowserKey("mod+p", true), true);
});

/** An element stand-in: `matches` lists the selectors it (or an ancestor) matches. */
const element = (matches: string[], editable = false) => ({
  isContentEditable: editable,
  closest: (selector: string) => (selector.split(",").some((part) => matches.includes(part.trim())) ? {} : null),
});

test("text fields keep cut, copy and paste", () => {
  assert.equal(keepsNativeMenu(element(["input"]), ""), true);
  assert.equal(keepsNativeMenu(element(["textarea"]), ""), true);
  assert.equal(keepsNativeMenu(element([".cm-editor"]), ""), true);
  assert.equal(keepsNativeMenu(element([], true), ""), true);
});

test("selected text in a selectable area can be copied; anything else gets no browser menu", () => {
  assert.equal(keepsNativeMenu(element([".selectable"]), "C:/path"), true);
  assert.equal(keepsNativeMenu(element([".selectable"]), "  "), false);
  assert.equal(keepsNativeMenu(element(["div"]), "selected"), false);
  assert.equal(keepsNativeMenu(element([]), ""), false);
  assert.equal(keepsNativeMenu(null, ""), false);
});

test("Alt+Left/Right: back and forward on Windows and Linux, word movement on macOS and in any text field", () => {
  assert.equal(isBrowserKey("alt+arrowleft", false, {platform: "windows"}), true);
  assert.equal(isBrowserKey("alt+arrowright", false, {platform: "linux"}), true);
  assert.equal(isBrowserKey("alt+arrowleft", false, {platform: "macos"}), false);
  assert.equal(isBrowserKey("alt+arrowleft", false, {platform: "windows", editable: true}), false);
});

test("extension frames block the WebView's menu and reload keys before the extension runs", async () => {
  const {frameGuard} = await import("../../src/lib/extensions/studio/frame-guard.ts");
  const {readFileSync} = await import("node:fs");
  const sandbox = readFileSync(new URL("../../src/lib/extensions/studio/sandbox.ts", import.meta.url), "utf8");
  assert.ok(sandbox.indexOf("<script>${frameGuard}</script>") > 0);
  assert.ok(sandbox.indexOf("<script>${frameGuard}</script>") < sandbox.indexOf("<script>window.__prismatixImport"), "the guard comes first");
  assert.match(frameGuard, /contextmenu/u);
  // It is valid script.
  assert.doesNotThrow(() => new Function(frameGuard));
});
