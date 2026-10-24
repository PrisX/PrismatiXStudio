// Text effects on Text and RichTextLabel (src/lib/screens/text-effects.ts):
// the TSX the Studio writes and the layout it reads back from the lowered
// screen. Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import type {CanonicalDocument, CanonicalNode} from "../../src/lib/screens/canonical.ts";
import {generateTsx} from "../../src/lib/screens/generate.ts";
import {importCanonical} from "../../src/lib/screens/import.ts";
import {canonicalLayout} from "../../src/lib/screens/layout.ts";
import type {JsonValue, Props, StudioNode} from "../../src/lib/screens/model.ts";
import {darker, fauxBoldPx, fauxItalicDegrees, textGradientOf, textShadowOf} from "../../src/lib/screens/text-effects.ts";
import {find, n, screen} from "./helpers.ts";

const color = (value: string) => ({type: "color", value});

/**
 * The SDK's lowering of the four props (spec: jsx-ui.ts TextProps), so the
 * round trip can run without the engine: flat runtime properties, colours as
 * {type: "color"} values like outlineColor, `true` kept for the Player.
 */
function lower(props: Props): Record<string, JsonValue> {
  const rp: Record<string, JsonValue> = {};
  const shadow = props.textShadow as Record<string, JsonValue> | undefined;
  if (shadow) {
    rp.textShadowColor = color(shadow.color as string);
    if (shadow.x !== undefined) rp.textShadowOffsetX = shadow.x;
    if (shadow.y !== undefined) rp.textShadowOffsetY = shadow.y;
    if (shadow.blur !== undefined) rp.textShadowBlur = shadow.blur;
  }
  const gradient = props.textGradient as string[] | undefined;
  if (gradient) {
    rp.textGradientFrom = color(gradient[0]!);
    rp.textGradientTo = color(gradient[1]!);
    if (gradient[2]) rp.textGradientDirection = gradient[2];
  }
  // As jsx-ui.ts lowers them: bold true is -1 (follow the font size), italic true is 12°.
  if (props.bold !== undefined) rp.fauxBold = props.bold === true ? -1 : props.bold === false ? 0 : props.bold;
  if (props.italic !== undefined) rp.fauxItalic = props.italic === true ? 12 : props.italic === false ? 0 : props.italic;
  if (typeof props.outlineSize === "number") rp.outlineSize = props.outlineSize;
  if (typeof props.outlineColor === "string") rp.outlineColor = color(props.outlineColor);
  if (typeof props.fontSize === "number") rp.fontSize = props.fontSize;
  return rp;
}

function canonical(nodes: StudioNode[]): CanonicalDocument {
  const root: CanonicalNode = {
    id: "root", parentId: null, order: 0, kind: "group", runtimeType: "Control", name: "Root", visible: true, locked: false,
    layout: canonicalLayout({fill: true}, false, true, 1920, 1080), runtimeProperties: {}, bindings: {},
  };
  const children = nodes.map((node, order): CanonicalNode => ({
    id: node.id, parentId: "root", order, kind: "label", runtimeType: node.type === "Text" ? "Label" : "RichTextLabel",
    name: node.props.name as string, visible: true, locked: false, text: node.props.text as string,
    layout: canonicalLayout(node.props, false, false, 1920, 1080), runtimeProperties: lower(node.props), bindings: {},
  }));
  return {format: "PrismatiXUIScene", schemaRevision: 1, id: "hud", revision: 1, name: "HUD", width: 1920, height: 1080, rootId: "root", nodes: [root, ...children], theme: []};
}

const effects: Props = {
  textShadow: {color: "#00000080", x: 3, y: 4, blur: 2},
  textGradient: ["#FFFFFFFF", "#FFC6D6FF", "horizontal"],
  bold: true,
  italic: 8,
};

test("the TSX writes the effects in their SDK forms, after the font and outline", () => {
  const doc = screen([n("Text", {name: "Title", position: [100, 80], size: [600, 80], text: "Hello", fontSize: 48, outlineSize: 3, outlineColor: "#000000FF", ...effects})]);
  const {text} = generateTsx(doc, "HUD.studio.json");
  assert.match(text, /\n {8}textShadow=\{\{color: "#00000080", x: 3, y: 4, blur: 2\}\}\n {8}textGradient=\{\["#FFFFFFFF", "#FFC6D6FF", "horizontal"\]\} bold italic=\{8\} \/>\n/u);
  assert.match(text, /fontSize=\{48\} outlineSize=\{3\} outlineColor="#000000FF"/u);
});

test("effects round-trip through the lowered screen unchanged", () => {
  const cases: Props[] = [
    effects,
    {textShadow: {color: "#000000FF"}, textGradient: ["#E0688AFF", "#9C3D5CFF"], bold: 1.5, italic: true},
    // bold={0} and bold={false} lower alike (0) and come back as false.
    {textShadow: {color: "#202020CC", blur: 6}, bold: false, italic: -12},
  ];
  for (const extra of cases) {
    const text = n("Text", {name: "Name", position: [120, 40], size: [480, 64], text: "白音", fontSize: 32, outlineSize: 12, outlineColor: "#4E3A52FF", ...extra});
    const rich = n("RichTextLabel", {name: "Line", position: [120, 140], size: [900, 200], text: "line", fontSize: 30, ...extra});
    const imported = importCanonical(canonical([text, rich])).document;
    for (const original of [text, rich]) {
      const back = find(imported, original.props.name as string);
      for (const key of ["textShadow", "textGradient", "bold", "italic", "outlineSize", "outlineColor"])
        assert.deepEqual(back.props[key], original.props[key], `${original.type}.${key} of ${JSON.stringify(extra)}`);
      assert.equal(back.props.runtimeProperties, undefined, "nothing left over");
    }
  }
});

test("the runtime properties import as typed props", () => {
  const node = n("Text", {name: "Name", position: [0, 0], size: [400, 60], text: "x"});
  const doc = canonical([node]);
  doc.nodes[1]!.runtimeProperties = {
    textShadowColor: "#112233", textShadowOffsetX: 2, textGradientFrom: color("#FFFFFF"), textGradientTo: color("#000000"),
    textGradientDirection: "vertical", fauxBold: 2, fauxItalic: 12,
  };
  const props = find(importCanonical(doc).document, "Name").props;
  assert.deepEqual(props.textShadow, {color: "#112233", x: 2});
  assert.deepEqual(props.textGradient, ["#FFFFFF", "#000000", "vertical"]);
  assert.equal(props.bold, 2);
  assert.equal(props.italic, true, "12° is what italic (true) lowers to");
  // The SDK's "follow the font size" marker comes back as bold.
  doc.nodes[1]!.runtimeProperties = {fauxBold: -1};
  assert.equal(find(importCanonical(doc).document, "Name").props.bold, true);
  // A direction the SDK does not know stays a runtime property.
  doc.nodes[1]!.runtimeProperties = {textGradientFrom: color("#FFFFFF"), textGradientTo: color("#000000"), textGradientDirection: "diagonal"};
  const kept = find(importCanonical(doc).document, "Name").props;
  assert.equal(kept.textGradient, undefined);
  assert.deepEqual(Object.keys(kept.runtimeProperties as object).sort(), ["textGradientDirection", "textGradientFrom", "textGradientTo"]);
});

test("effect values resolve as the Player draws them", () => {
  assert.deepEqual(textShadowOf({color: "#00000080"}), {color: "#00000080", x: 2, y: 2, blur: 0});
  assert.equal(textShadowOf({color: "black"}), undefined);
  assert.equal(textShadowOf({color: "#000000", blur: 20})!.blur, 8);
  assert.deepEqual(textGradientOf(["#FFFFFF", "#000000"]), {from: "#FFFFFF", to: "#000000", direction: "vertical"});
  assert.equal(textGradientOf(["#FFFFFF"]), undefined);
  assert.equal(fauxBoldPx(true, 48), 48 * 0.04);
  assert.equal(fauxBoldPx(true, 12), 1);
  assert.equal(fauxBoldPx(9, 30), 4);
  assert.equal(fauxBoldPx(false, 30), 0);
  assert.equal(fauxItalicDegrees(true), 12);
  assert.equal(fauxItalicDegrees(-40), -20);
  assert.equal(fauxItalicDegrees(undefined), 0);
  assert.equal(darker("#FFFFFF80"), "#B8B8B880");
});
