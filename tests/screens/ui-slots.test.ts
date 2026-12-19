// Places for controls without code (src/lib/screens/ui-slots.ts): every
// library preset gets the engine's stock places (engine 81876838,
// docs/ui-reference.md "UI slots") where they can be seen and clicked, the
// project's uiSlots list is kept for the author, and an added control looks
// like the row it joins. Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {makeCtx} from "../../src/lib/library/kit.ts";
import {hudNocturneCinema, hudNocturneFrame, hudPastelBalloon, hudPastelCard, hudWashiBand, hudWashiLetter} from "../../src/lib/library/hud.ts";
import {titleNocturneCrest, titleNocturneMoon, titlePastelRow, titlePastelSky, titleWashiBand, titleWashiScroll} from "../../src/lib/library/title.ts";
import {settings} from "../../src/lib/library/menus.ts";
import {generateTsx} from "../../src/lib/screens/generate.ts";
import {hudChecks} from "../../src/lib/screens/hud-checks.ts";
import {defaultMock} from "../../src/lib/screens/mock.ts";
import {pair, walk, type StudioDocument, type StudioNode} from "../../src/lib/screens/model.ts";
import {addSlotControl, newPlaceNode, placeLabel, placeLook, placesOf, projectSlots, slotScreenDocument, withPlace, slotSwitchedOff, withPlaceContent, withSlotEntry, withSlotSwitched, withStockPlaces, withoutSlotEntry} from "../../src/lib/screens/ui-slots.ts";
import type {ProjectManifest} from "../../src/lib/project/types.ts";
import {n} from "./helpers.ts";

/** Where a node is on screen: its position plus its parents'. */
function rect(doc: StudioDocument, id: string): [number, number, number, number] | null {
  let found: [number, number, number, number] | null = null;
  const visit = (nodes: readonly StudioNode[], x: number, y: number) => {
    for (const node of nodes) {
      const at = pair(node.props.position) ?? [0, 0];
      const size = pair(node.props.size) ?? [doc.scene.width, doc.scene.height];
      if (node.id === id) found = [x + at[0], y + at[1], size[0], size[1]];
      visit(node.children, x + at[0], y + at[1]);
    }
  };
  visit(doc.nodes, 0, 0);
  return found;
}

const presets: [string, (ctx: ReturnType<typeof makeCtx>) => StudioDocument][] = [
  ["hud", hudWashiLetter], ["hud", hudWashiBand], ["hud", hudPastelCard], ["hud", hudPastelBalloon], ["hud", hudNocturneFrame], ["hud", hudNocturneCinema],
  ["title", titleWashiScroll], ["title", titleWashiBand], ["title", titlePastelSky], ["title", titlePastelRow], ["title", titleNocturneCrest], ["title", titleNocturneMoon],
  ["settings", (ctx) => settings(ctx, "washi")], ["settings", (ctx) => settings(ctx, "pastel")], ["settings", (ctx) => settings(ctx, "nocturne")],
];

test("every library preset gets the stock places of its route, on screen, once", () => {
  for (const [width, height] of [[1920, 1080], [1280, 720]] as const) {
    for (const [route, build] of presets) {
      const doc = withStockPlaces(build(makeCtx(width, height, "en", "Test")), route);
      const places = placesOf(route, doc);
      const expected = {hud: ["hud.quick-menu", "hud.corner"], title: ["title.menu"], settings: ["settings.extra"]}[route]!;
      for (const slot of expected) {
        const place = places.find((item) => item.slot === slot);
        assert.ok(place?.nodeId, `${build.name} ${width} ${slot}`);
        const at = rect(doc, place.nodeId!)!;
        // The first control it gets is on screen.
        assert.ok(at[0] >= 0 && at[1] >= 0 && at[0] + Math.min(at[2], 84) <= width && at[1] + Math.min(at[3], 40 * (width / 1920)) <= height, `${build.name} ${width} ${slot} at ${at.join(",")}`);
      }
      // Marking again changes nothing.
      assert.equal(withStockPlaces(doc, route), doc, build.name);
    }
  }
});

test("the places on a HUD take no clicks: the library HUDs still pass their click checks", () => {
  for (const [route, build] of presets.filter(([route]) => route === "hud")) {
    const doc = withStockPlaces(build(makeCtx(1920, 1080, "en", "Test")), route);
    assert.deepEqual(hudChecks(doc, {route, base: defaultMock("en"), locale: "en"}).map((issue) => `${issue.kind} ${issue.names.join(",")}`), [], build.name);
  }
});

test("a column title menu goes on: the place sits under its last button, and an added button is one of the menu's own", () => {
  const doc = titleWashiScroll(makeCtx(1920, 1080, "en", "Test"));
  const placed = withPlace(doc, "title.menu")!;
  const box = rect(placed.document, placed.id)!;
  const look = placeLook(placed.document, "title.menu")!;
  // An added button is one of the menu's own kind, without its words, action or place in the focus order.
  assert.equal(look.type, "TextureButton");
  for (const key of ["text", "action", "position", "name", "accessibilityFocusOrder"]) assert.equal(look.props[key], undefined, key);
  const itemHeight = pair(look.props.size)![1];
  assert.ok(box[1] + itemHeight <= 1080, `${box.join(",")}`);
});

test("the project's uiSlots are kept for the author: one entry per place screen, removed on request", () => {
  const manifest = {name: "Test", uiSlots: [{slot: "hud.corner", screen: "Content/UI/Gold.tsx"}]} as unknown as ProjectManifest;
  const entry = {slot: "title.menu", screen: "Content/UI/Slots/TitleMenu.tsx"};
  const added = withSlotEntry(manifest, entry);
  assert.deepEqual(projectSlots(added), [{slot: "hud.corner", screen: "Content/UI/Gold.tsx"}, entry]);
  assert.deepEqual(projectSlots(withSlotEntry(added, entry)), projectSlots(added));
  assert.deepEqual(projectSlots(withoutSlotEntry(added, entry)), [{slot: "hud.corner", screen: "Content/UI/Gold.tsx"}]);
  assert.equal("uiSlots" in withoutSlotEntry(withoutSlotEntry(added, entry), {slot: "hud.corner", screen: "Content/UI/Gold.tsx"}), false);
});

test("a place's screen lists its controls at the top, in a row with unique names, and compiles to top-level TSX", () => {
  let doc = slotScreenDocument("hud.corner", 1920, 1080);
  doc = addSlotControl(doc, n("Button", {name: "Button", size: [150, 44], text: "Map"}), "row", 12);
  doc = addSlotControl(doc, n("Button", {name: "Button", size: [150, 44], text: "Phone"}), "row", 12);
  assert.deepEqual(doc.nodes.map((node) => [node.props.name, node.props.position]), [["Button", [0, 0]], ["Button2", [162, 0]]]);
  const {text} = generateTsx(doc, "HudCorner.studio.json");
  assert.match(text, /<Scene name="HudCorner"[^>]*>\s*<Button name="Button"/u);
  assert.match(text, /<Button name="Button2"/u);
});

test("places have names, not ids: the engine's for stock places, the author's for their own", () => {
  assert.equal(placeLabel("hud.corner", "zh-TW"), "畫面右上角");
  assert.equal(placeLabel("hud.quick-menu", "en"), "Quick menu");
  assert.equal(placeLabel("status.place-1", "zh-TW", {"status.place-1": "金幣欄"}), "金幣欄");
  // A custom screen marks a place of its own; the next one gets the next number.
  const doc = {...slotScreenDocument("status.x", 1920, 1080), nodes: [n("HBox", {name: "slot:place-1"})]};
  assert.equal(newPlaceNode(doc, [0, 0]).props.name, "slot:place-2");
  assert.deepEqual(placesOf("status", doc).map((place) => place.slot), ["status.place-1"]);
});

test("a project switches an extension's place content off and on, and its own place screens keep their entries", () => {
  const start = {name: "x", uiSlots: [{slot: "hud.corner", screen: "Content/UI/Slots/HudCorner.tsx"}]} as unknown as ProjectManifest;
  const off = withSlotSwitched(start, "hud.quick-menu", "prisx.tips", false);
  assert.deepEqual(off.uiSlots, [{slot: "hud.corner", screen: "Content/UI/Slots/HudCorner.tsx"}, {slot: "hud.quick-menu", extension: "prisx.tips", off: true}]);
  assert.equal(slotSwitchedOff(off, "hud.quick-menu", "prisx.tips"), true);
  assert.equal(slotSwitchedOff(off, "hud.corner", "prisx.tips"), false);
  // Adding or removing the project's own place screen keeps the switched-off entry.
  const added = withSlotEntry(off, {slot: "title.menu", screen: "Content/UI/Slots/TitleMenu.tsx"});
  assert.equal(added.uiSlots?.length, 3);
  const removed = withoutSlotEntry(added, {slot: "hud.corner", screen: "Content/UI/Slots/HudCorner.tsx"});
  assert.deepEqual(removed.uiSlots, [{slot: "hud.quick-menu", extension: "prisx.tips", off: true}, {slot: "title.menu", screen: "Content/UI/Slots/TitleMenu.tsx"}]);
  assert.deepEqual(projectSlots(removed), [{slot: "title.menu", screen: "Content/UI/Slots/TitleMenu.tsx"}]);
  const on = withSlotSwitched(removed, "hud.quick-menu", "prisx.tips", true);
  assert.deepEqual(on.uiSlots, [{slot: "title.menu", screen: "Content/UI/Slots/TitleMenu.tsx"}]);
  assert.equal(withSlotSwitched(withSlotSwitched(start, "hud.quick-menu", "prisx.tips", false), "hud.quick-menu", "prisx.tips", false).uiSlots?.length, 2, "switching off twice writes one entry");
});

test("a host screen draws its places with the project's controls inside, locked and never under their own ids", () => {
  const place: StudioNode = {id: "p", type: "HBox", children: [], props: {name: "slot:corner", position: [10, 10], size: [300, 60]}};
  const host = {...slotScreenDocument("hud.corner", 1920, 1080), nodes: [place]} as StudioDocument;
  const label: StudioNode = {id: "a", type: "Text", children: [], props: {name: "Gold", text: "Gold"}};
  const shown = withPlaceContent(host, "hud", [{slot: "hud.corner", nodes: [label]}, {slot: "title.menu", nodes: [label]}]);
  const children = shown.nodes[0]!.children;
  assert.equal(children.length, 1, "only the hud's place is filled");
  assert.ok(children[0]!.id.startsWith("placed:") && children[0]!.id !== "a");
  assert.equal(children[0]!.editor?.locked, true);
  assert.equal(host.nodes[0]!.children.length, 0, "the stored layout is not changed");
  assert.equal(withPlaceContent(host, "title", [{slot: "hud.corner", nodes: [label]}]), host, "another route: the same document");
});
