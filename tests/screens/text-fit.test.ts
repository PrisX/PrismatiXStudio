// Text that fits its box (engine dff69300): the editor's checks and canvas
// follow minFontSize, textOverflow and maxLines; the TSX writes them and a
// compiled screen reads them back; every library look sets them.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {fitText} from "../../src/lib/screens/text-fit.ts";
import {estimateText} from "../../src/lib/screens/resolve.ts";
import {generateTsx} from "../../src/lib/screens/generate.ts";
import {makeCtx} from "../../src/lib/library/kit.ts";
import * as hud from "../../src/lib/library/hud.ts";
import * as menus from "../../src/lib/library/menus.ts";
import {walk, type StudioDocument, type StudioNode} from "../../src/lib/screens/model.ts";

const long = "Shirone Alexandrine von Hohenzollern";

test("a long caption shrinks to its smallest size, then is cut; one with an ellipsis says so", () => {
  // 36 letters at 28 px are about 565 px: too long for 300.
  assert.deepEqual(fitText("Text", {fontSize: 28}, long, 300, 40, estimateText), {fontSize: 28, cut: true, wraps: false, maxLines: 0, textOverflow: "clip"});
  const shrunk = fitText("Text", {fontSize: 28, minFontSize: 12}, long, 300, 40, estimateText);
  assert.equal(shrunk.cut, false);
  assert.ok(shrunk.fontSize < 28 && shrunk.fontSize >= 12);
  const ended = fitText("Text", {fontSize: 28, minFontSize: 24, textOverflow: "ellipsis"}, long, 300, 40, estimateText);
  assert.deepEqual([ended.fontSize, ended.cut, ended.textOverflow], [24, true, "ellipsis"]);
  // Short enough: kept at its size.
  assert.equal(fitText("Text", {fontSize: 28, minFontSize: 12}, "Shirone", 300, 40, estimateText).fontSize, 28);
});

test("wrapped text fits its lines and maxLines; a button with a policy wraps unless it keeps one line", () => {
  const title = "Chapter One: The Day Before the Midterms, Between the Library and the Shopping Street";
  const two = fitText("Text", {fontSize: 40, wrap: true, minFontSize: 20, maxLines: 2}, title, 640, 120, estimateText);
  assert.equal(two.cut, false);
  assert.ok(two.fontSize < 40);
  assert.equal(fitText("Button", {fontSize: 20, minFontSize: 14}, long, 200, 60, estimateText).wraps, true);
  assert.equal(fitText("Button", {fontSize: 20, minFontSize: 14, maxLines: 1}, long, 200, 60, estimateText).wraps, false);
  assert.equal(fitText("Button", {fontSize: 20}, long, 200, 60, estimateText).wraps, false);
});

test("the TSX writes the fit and the library's looks set it on labels and captions, never on the Story's lines", () => {
  const doc: StudioDocument = {format: "PrismatiXStudioLayout", schemaRevision: 1, scene: {kind: "scene", name: "T", width: 1280, height: 720},
    nodes: [{id: "t", type: "Text", props: {name: "Name", size: [200, 40], text: "Hi", fontSize: 24, minFontSize: 16, textOverflow: "ellipsis", maxLines: 1}, children: []}]};
  assert.match(generateTsx(doc, "T.studio.json").text, /minFontSize=\{16\} textOverflow="ellipsis" maxLines=\{1\}/u);

  const ctx = makeCtx(1280, 720, "en", "Test");
  const docs = [hud.hudPastelCard(ctx), hud.hudWashiLetter(ctx), menus.chapterCard(ctx, "pastel"), menus.saveLoad(ctx, "nocturne", "save"), menus.settings(ctx, "washi")];
  const named = (name: string) => {
    let found: StudioNode | undefined;
    for (const item of docs) walk(item.nodes, (node) => void (node.props.name === name && (found ??= node)));
    return found!;
  };
  for (const name of ["Speaker", "ChapterTitle"]) {
    const props = named(name).props;
    assert.equal(props.textOverflow, "ellipsis", name);
    assert.ok(typeof props.minFontSize === "number" && props.minFontSize >= 12 && props.minFontSize < (props.fontSize as number), name);
  }
  assert.equal(named("Dialogue").props.minFontSize, undefined);
  assert.equal(named("Dialogue").props.textOverflow, undefined);
  let buttons = 0;
  for (const item of docs) walk(item.nodes, (node) => {
    if ((node.type === "Button" || node.type === "TextureButton") && typeof node.props.text === "string" && node.props.text !== "") {
      buttons += 1;
      assert.equal(node.props.maxLines, 1, String(node.props.name));
    }
  });
  assert.ok(buttons > 5);
});
