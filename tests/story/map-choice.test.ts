// Map select (prisx/map-select) in the Story editor: which choice a
// [map.open] draws, which of its options are places, and the map file's
// spots as the editor drags them.

import assert from "node:assert/strict";
import test from "node:test";
import {parseStoryText} from "../../src/lib/story/parse.ts";
import {
  choiceAfter, choiceHeadOf, choiceOptions, defaultSpotRect, labelOfTarget, mapOpenBefore, newMap, newMapLocation, parseMap, picturePath,
  serializeMap, spotFor, withSpot, withoutSpot,
} from "../../src/lib/story/map-choice.ts";

const scene = `[var 商店街開門=false]
*放學後
放學了。
[map.open map=Content/Maps/town/town.map.json]
[choice]
- 學校 -> school
- 商店街 -> shops if 商店街開門 else disabled "今天公休"
- 直接回家 -> home
[endchoice]
[choice]
- 再一次 -> school
[endchoice]
*school
回到教室。
*shops
商店街。
*home
回家。
`;

test("a [map.open] draws the next choice: its own options, with their labels, locks and conditions", () => {
  const blocks = parseStoryText(scene).blocks;
  const open = blocks.findIndex((block) => block.kind === "command" && block.name === "map.open");
  const head = choiceAfter(blocks, open);
  assert.equal(blocks[head]?.kind, "choiceHead");
  const options = choiceOptions(blocks, head);
  assert.deepEqual(options.map((option) => [option.text, option.label, option.disabled, option.conditional]),
    [["學校", "school", false, false], ["商店街", "shops", true, true], ["直接回家", "home", false, false]]);
  assert.equal(options[1]!.reason, "今天公休");
  assert.deepEqual(mapOpenBefore(blocks, head), {index: open, map: "Content/Maps/town/town.map.json"});
  // The second choice comes after the first: no map draws it.
  const second = blocks.findIndex((block, index) => index > head && block.kind === "choiceHead");
  assert.equal(mapOpenBefore(blocks, second), null);
  assert.equal(choiceHeadOf(blocks, options[2]!.index), head);
});

test("[map.close] before the choice disarms the map", () => {
  const blocks = parseStoryText("[map.open map=a.map.json]\n[map.close]\n[choice]\n- a -> x\n[endchoice]\n*x\n").blocks;
  const head = blocks.findIndex((block) => block.kind === "choiceHead");
  assert.equal(mapOpenBefore(blocks, head), null);
  assert.equal(choiceAfter(blocks, 0), -1);
});

test("labels compare as the pack compares them", () => {
  assert.equal(labelOfTarget("school"), "school");
  assert.equal(labelOfTarget("*school"), "school");
  assert.equal(labelOfTarget("day2:school"), "school");
  assert.equal(labelOfTarget("school scene=day2"), "school");
  assert.equal(labelOfTarget("scene=day2"), "");
});

test("the map file: read, places added, moved inside the picture, taken off, and written back", () => {
  const map = parseMap(JSON.stringify({format: "PrismatiXMap", picture: "town.jpg", width: 1920, height: 1080,
    title: {"zh-TW": "櫻丘町"}, spots: [{target: "school", x: 300, y: 380, width: 320, height: 260}]}))!;
  assert.ok(map);
  assert.equal(parseMap("{}"), null);
  assert.equal(parseMap("not json"), null);
  assert.equal(picturePath("Content/Maps/town/town.map.json", map), "Content/Maps/town/town.jpg");
  assert.equal(spotFor(map, "school")?.x, 300);
  const added = withSpot(map, "shops", defaultSpotRect(map, 960, 540));
  assert.deepEqual(spotFor(added, "shops"), {target: "shops", x: 800, y: 450, width: 320, height: 180});
  // Dragged past the edge: kept inside the picture.
  const moved = withSpot(added, "shops", {x: 1800, y: -40, width: 320, height: 180});
  assert.deepEqual([spotFor(moved, "shops")!.x, spotFor(moved, "shops")!.y], [1600, 0]);
  assert.equal(moved.spots.length, 2);
  assert.equal(withoutSpot(moved, "school").spots.length, 1);
  const text = serializeMap(moved);
  assert.deepEqual(parseMap(text)?.title, {"zh-TW": "櫻丘町"}, "fields the Studio does not edit stay");
  assert.ok(text.endsWith("\n"));
});

test("a new map from a picture: its own folder, a name that is free", () => {
  assert.deepEqual(newMap("town.jpg", 1920, 1080), {format: "PrismatiXMap", picture: "town.jpg", width: 1920, height: 1080, spots: []});
  const taken = new Set(["Content/Maps/town/town.map.json"]);
  assert.deepEqual(newMapLocation("Town.JPG", (rel) => taken.has(rel)), {folder: "Content/Maps/town-2", file: "Content/Maps/town-2/town-2.map.json"});
  assert.deepEqual(newMapLocation("街の地図.png", () => false), {folder: "Content/Maps/map", file: "Content/Maps/map/map.map.json"});
});
