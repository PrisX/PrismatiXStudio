// A control's hover, pressed and disabled looks as the Player draws them
// (lib/screens/control-states.ts, after the engine's Control::Draw and its
// button adapter), which the sketch draws and the Inspector edits; and the
// TSX a layout writes for them (lib/screens/generate.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {dimmed, pressedShade, stateLook} from "../../src/lib/screens/control-states.ts";
import {generateTsx} from "../../src/lib/screens/generate.ts";
import type {StudioDocument} from "../../src/lib/screens/model.ts";

const button = {backgroundColor: "#FFFFFF14", hoverBackgroundColor: "#FFFFFF29", borderColor: "#FFFFFF33", hoverBorderColor: "#FFFFFF80",
  textColor: "#FFFFFFE6", hoverTextColor: "#FFFFFFFF", borderWidth: 1};

test("pressed without a colour of its own: the hover fill a shade denser and darker, as BoxDecoration::PressedShade", () => {
  // 255 * 222 / 255 rounds to 222; alpha 0x29 = 41 → 41 + 32 + 4 = 77.
  assert.equal(pressedShade("#FFFFFF29"), "#DEDEDE4D");
  assert.equal(pressedShade("#808080"), "#6F6F6FFF");
  assert.equal(pressedShade("nope"), undefined);
  assert.deepEqual(stateLook(button, "pressed"), {fill: "#DEDEDE4D", gradient: undefined, border: "#FFFFFF80", text: "#FFFFFFFF", shadow: undefined});
});

test("a state's own colours win", () => {
  const style = {...button, pressedBackgroundColor: "#3366FFFF", pressedBorderColor: "#FFFFFFFF", pressedTextColor: "#000000FF",
    disabledBackgroundColor: "#222222FF", disabledBorderColor: "#444444FF", disabledTextColor: "#777777FF"};
  assert.deepEqual(stateLook(style, "pressed"), {fill: "#3366FFFF", gradient: undefined, border: "#FFFFFFFF", text: "#000000FF", shadow: undefined});
  const disabled = stateLook(style, "disabled");
  assert.equal(disabled.fill, "#222222FF");
  assert.equal(disabled.border, "#444444FF");
  assert.equal(disabled.text, "#777777FF");
});

test("disabled without colours of its own: the control's own at disabledOpacity (0.5 unless set)", () => {
  assert.equal(dimmed("#FFFFFFE6", 0.5), "#FFFFFF73");
  const look = stateLook(button, "disabled");
  assert.equal(look.fill, "#FFFFFF0A");
  assert.equal(look.text, "#FFFFFF73");
  assert.equal(stateLook({...button, disabledOpacity: 0.25}, "disabled").border, "#FFFFFF0C");
});

test("hover keeps the normal look where it has no colour; a gradient gives way to a state's fill", () => {
  assert.deepEqual(stateLook({backgroundColor: "#000000FF", textColor: "#FFFFFFFF"}, "hover"),
    {fill: "#000000FF", gradient: undefined, border: undefined, text: "#FFFFFFFF", shadow: undefined});
  const gradient = {backgroundColor: "#000000FF", gradientColor: "#FFFFFFFF", hoverBackgroundColor: "#FF0000FF"};
  assert.equal(stateLook(gradient, "normal").gradient, "#FFFFFFFF");
  assert.equal(stateLook(gradient, "hover").gradient, undefined);
  assert.equal(stateLook({backgroundColor: "#000000FF", gradientColor: "#FFFFFFFF"}, "pressed").gradient, "#FFFFFFFF", "nothing to press with: as it is");
});

test("the TSX a layout writes names the pressed and disabled looks", () => {
  const doc = {
    format: "PrismatiXStudioScreen", version: 1, scene: {width: 1920, height: 1080},
    nodes: [{id: "b", type: "Button", props: {name: "Start", position: [0, 0], size: [200, 60], text: "Start",
      style: {...button, pressedBackgroundColor: "#3366FFFF", pressedTextColor: "#000000FF", disabledBackgroundColor: "#222222FF", disabledTextColor: "#777777FF"}}, children: []}],
  } as unknown as StudioDocument;
  const {text} = generateTsx(doc, "start.studio.json");
  assert.match(text, /pressedBackground: "#3366FFFF"/u);
  assert.match(text, /pressedTextColor: "#000000FF"/u);
  assert.match(text, /disabledBackground: "#222222FF"/u);
  assert.match(text, /disabledTextColor: "#777777FF"/u);
});
