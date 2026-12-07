// Copy a control's look onto others (src/lib/screens/style-copy.ts): the
// panel, text styling and, between picture buttons, the state images; the
// target ends up looking like the source while its place, words and action
// stay; pasting is one change, and pasting the same look again changes nothing.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {copyStyle, pasteStyle} from "../../src/lib/screens/style-copy.ts";
import {generateTsx} from "../../src/lib/screens/generate.ts";
import {find, n, screen} from "./helpers.ts";

test("a button's look goes onto other buttons; place, words and action stay", () => {
  const doc = screen([
    n("Button", {name: "Start", text: "Start", position: [100, 100], size: [300, 60], fontSize: 28, font: "|b",
      style: {backgroundColor: "#00000080", hoverBackgroundColor: "#FFFFFF20", cornerRadius: 12}, action: {id: "game.start", arguments: {}}}),
    n("Button", {name: "Load", text: "Load", position: [100, 200], size: [200, 40], fontSize: 16, letterSpacing: 2,
      style: {backgroundColor: "#FF0000FF"}, opacity: 0.5, action: {id: "load.open", arguments: {}}}),
    n("Text", {name: "Caption", text: "Hi", position: [100, 300], size: [200, 40], fontSize: 12}),
  ]);
  const clip = copyStyle(find(doc, "Start"));
  const next = pasteStyle(doc, [find(doc, "Load").id, find(doc, "Caption").id], clip);
  const load = find(next, "Load").props;
  assert.deepEqual(load.style, {backgroundColor: "#00000080", hoverBackgroundColor: "#FFFFFF20", cornerRadius: 12});
  assert.equal(load.fontSize, 28);
  assert.equal(load.font, "|b");
  // What the source does not set is not kept on the target.
  assert.equal(load.letterSpacing, undefined);
  assert.equal(load.opacity, undefined);
  // Place, words and action are the target's own.
  assert.deepEqual(load.position, [100, 200]);
  assert.equal(load.text, "Load");
  assert.deepEqual(load.action, {id: "load.open", arguments: {}});
  // A label takes the text styling too.
  assert.equal(find(next, "Caption").props.fontSize, 28);
  // The source is untouched; the copy does not share objects with it.
  assert.equal(find(next, "Start"), find(doc, "Start"));
  assert.notEqual(load.style, find(doc, "Start").props.style);
  // Again: nothing to change, the same document.
  assert.equal(pasteStyle(next, [find(next, "Load").id], clip), next);
  // The generated TSX carries the look as the SDK's style shorthands.
  assert.match(generateTsx(next, "HUD.studio.json").text, /<Button name="Load"[\s\S]*?style=\{\{background: "#00000080", radius: 12, hoverBackground: "#FFFFFF20"\}\}/u);
});

test("state images go only between picture buttons", () => {
  const doc = screen([
    n("TextureButton", {name: "Pretty", text: "A", position: [0, 0], size: [200, 60], normalPath: "Assets/UI/b-normal.png", hoverPath: "Assets/UI/b-hover.png", slice: [20, 20, 20, 20]}),
    n("TextureButton", {name: "Plain", text: "B", position: [0, 100], size: [200, 60], normalPath: "Assets/UI/c-normal.png"}),
    n("Button", {name: "Flat", text: "C", position: [0, 200], size: [200, 60]}),
  ]);
  const next = pasteStyle(doc, [find(doc, "Plain").id, find(doc, "Flat").id], copyStyle(find(doc, "Pretty")));
  assert.equal(find(next, "Plain").props.normalPath, "Assets/UI/b-normal.png");
  assert.equal(find(next, "Plain").props.hoverPath, "Assets/UI/b-hover.png");
  assert.deepEqual(find(next, "Plain").props.slice, [20, 20, 20, 20]);
  assert.equal(find(next, "Flat").props.normalPath, undefined);
});
