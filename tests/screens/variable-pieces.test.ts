// Variables on screens and menu rows without hand-placing (lib/screens/variable-pieces.ts,
// binding-checks.ts, menu-row.ts): pieces come wired to a variable, a binding to a
// variable the Story lacks (or a bare word) is found while editing, a new piece goes
// where nothing is, and a row of buttons is reordered, grown and shrunk with even
// spacing so no two overlap.

import assert from "node:assert/strict";
import {test} from "node:test";
import {createVariablePiece, freeSpot, inventoryNode, statusPanelNode} from "../../src/lib/screens/variable-pieces.ts";
import {bindingChecks} from "../../src/lib/screens/binding-checks.ts";
import {addRowButton, findMenuRow, layoutRow, menuRowOf, moveRowButton, removeRowButton} from "../../src/lib/screens/menu-row.ts";
import {walk, type StudioDocument, type StudioNode} from "../../src/lib/screens/model.ts";
import {variablePath} from "../../src/lib/variables/paths.ts";

const doc = (nodes: StudioNode[]): StudioDocument => ({format: "PrismatiXStudioLayout", schemaRevision: 1, scene: {kind: "scene", name: "HUD", width: 1920, height: 1080}, nodes});
const button = (name: string, x: number, y: number, action: string, w = 100): StudioNode => ({id: name, type: "Button", props: {name, position: [x, y], size: [w, 40], text: name, action: {id: action, arguments: {}}}, children: []});

test("pieces come wired to the first variable of their kind, keeping the author's names", () => {
  const vars = {numbers: ["學力", "體力"], texts: ["日期"], lists: ["背包"], ranged: ["學力"], portrait: "Assets/Characters/shirone/normal.png"};
  const meter = createVariablePiece("meter", vars, "zh-TW");
  assert.equal(meter.props.runtimeType, "ProgressBar");
  // The engine's own data: where the variable sits in its range, on a bar spanning 0 to 1.
  assert.deepEqual(meter.props.bind, {value: "vars.學力", minimum: "vars.學力.minimum", maximum: "vars.學力.maximum"});
  assert.equal(meter.props.runtimeProperties, undefined, "its ends are the variable's range");
  assert.equal(meter.editor?.meter, "學力");
  // A text with variables is the label's own template, filled in by the engine.
  const text = createVariablePiece("varText", vars, "zh-TW");
  assert.equal(text.props.template, "日期：{日期}");
  assert.equal(text.props.bind, undefined);
  assert.equal(text.editor, undefined);
  const inventory = inventoryNode("背包", "zh-TW");
  const paths: string[] = [];
  walk([inventory], (node) => {
    const items = (node.props.items as {path?: string} | undefined)?.path;
    if (items) paths.push(items);
    if (typeof node.props.visibleWhen === "string") paths.push(node.props.visibleWhen);
  });
  assert.deepEqual(paths, [variablePath("背包", "items"), "item.hasPicture", variablePath("背包", "empty")]);
  const status = statusPanelNode(vars, "en");
  const names: string[] = [];
  walk([status], (node) => void names.push(String(node.props.name)));
  assert.ok(names.includes("Portrait") && names.includes("Back") && names.includes("StatMeter1") && names.includes("StatMeter2"));
  assert.equal(new Set(names).size, names.length, "every control has its own name (PXBUILD1107)");
});

test("a binding the game would not find is reported with the control's name, a bare variable name with its fix", () => {
  const screen = doc([{id: "root", type: "Group", props: {name: "Root"}, children: [
    {id: "a", type: "Slider", props: {name: "體力條", bind: {value: "stamina"}}, children: []},
    {id: "b", type: "Text", props: {name: "日期", bind: {text: variablePath("日期", "text")}}, children: []},
    {id: "c", type: "Text", props: {name: "Gone", bind: {text: variablePath("刪掉的", "text")}}, children: []},
    {id: "d", type: "Text", props: {name: "Ok", bind: {text: "dialogue.speaker"}, visibleWhen: "!dialogue.hasSpeaker"}, children: []},
    {id: "e", type: "Text", props: {name: "Wrong", bind: {text: variablePath("日期", "percent")}}, children: []},
  ]}]);
  const issues = bindingChecks(screen, new Map([["stamina", "integer"], ["日期", "string"]]));
  assert.deepEqual(issues.map((issue) => [issue.name, issue.kind]), [["體力條", "missingPath"], ["Gone", "missingVariable"], ["Wrong", "missingVariable"]]);
  assert.deepEqual(issues[0]!.fix, {key: "value", path: "vars.stamina"});
});

test("a template naming a variable the Story lacks, and a path of the old helper extension, are reported", () => {
  const screen = doc([{id: "root", type: "Group", props: {name: "Root"}, children: [
    {id: "a", type: "Text", props: {name: "Date", template: "{日期} · {天氣} · {學力:,}"}, children: []},
    {id: "b", type: "Control", props: {name: "Bar", runtimeType: "ProgressBar", bind: {value: "ext.vars.v0.percent"}}, children: []},
  ]}]);
  const issues = bindingChecks(screen, new Map([["日期", "string"], ["學力", "integer"]]));
  assert.deepEqual(issues.map((issue) => [issue.name, issue.kind, issue.key]), [["Date", "missingVariable", "template"], ["Bar", "missingPath", "value"]]);
  assert.equal(issues[0]!.variable, "天氣");
});

test("a new piece goes where nothing is, never over a control", () => {
  const frame = {x: 0, y: 0, w: 1920, h: 1080};
  const taken = [{x: 0, y: 0, w: 1920, h: 1080}, {x: 24, y: 24, w: 400, h: 60}, {x: 1500, y: 980, w: 400, h: 60}];
  const spot = freeSpot(taken, {w: 360, h: 18}, frame)!;
  assert.ok(spot);
  const overlaps = taken.slice(1).some((rect) => spot.x < rect.x + rect.w && spot.x + 360 > rect.x && spot.y < rect.y + rect.h && spot.y + 18 > rect.y);
  assert.equal(overlaps, false, JSON.stringify(spot));
});

test("a menu row is found from a button, reordered, grown and shrunk with even spacing", () => {
  const hud = doc([{id: "root", type: "Group", props: {name: "Root"}, children: [
    button("Auto", 1000, 1000, "mode.auto"), button("Skip", 1110, 1000, "mode.skip"), button("Save", 1215, 1000, "save.open", 120), button("Config", 1350, 1000, "settings.open"),
    button("Lonely", 200, 200, "game.start"),
  ]}]);
  const row = findMenuRow(hud, "quick")!;
  assert.deepEqual(row.ids, ["Auto", "Skip", "Save", "Config"]);
  assert.equal(menuRowOf(hud, "Lonely"), null);
  const positions = (document: StudioDocument, ids: string[]) => ids.map((id) => {
    let found: number[] = [];
    walk(document.nodes, (node) => void (node.id === id && (found = node.props.position as number[])));
    return found[0]!;
  });
  const spaced = layoutRow(hud, row);
  const xs = positions(spaced, row.ids);
  // Each takes the widest button's width (120); the smallest gap the row had (5) is raised to 8: none overlaps.
  assert.deepEqual(xs, [1000, 1128, 1256, 1384]);
});

test("adding, removing and moving a button keeps the row evenly spaced", () => {
  const hud = doc([{id: "root", type: "Group", props: {name: "Root"}, children: [
    button("Auto", 1000, 1000, "mode.auto"), button("Skip", 1120, 1000, "mode.skip"), button("Config", 1240, 1000, "settings.open"),
  ]}]);
  const row = findMenuRow(hud, "quick")!;
  const added = addRowButton(hud, row, "狀態", {id: "screen.open", arguments: {argument: "status"}});
  const grown = menuRowOf(added.document, added.id)!;
  assert.equal(grown.ids.length, 4);
  const removed = removeRowButton(added.document, grown, "Skip");
  const shrunk = menuRowOf(removed, "Auto")!;
  assert.deepEqual(shrunk.ids, ["Auto", "Config", added.id]);
  const moved = moveRowButton(removed, shrunk, added.id, 0);
  assert.deepEqual(menuRowOf(moved, "Auto")!.ids, [added.id, "Auto", "Config"]);
});

test("開始場景 and 跳到標籤 name the labels the compiler gives a scene's start and its labels", async () => {
  const {fnv1a64, readStoryEntry, sceneEntryTarget, sceneLabelTarget} = await import("../../src/lib/story/scene-targets.ts");
  // The engine's own bytes (authoring-sdk fnv1a64): a known value and the label the compiled 番外篇 scene carries.
  assert.equal(fnv1a64("abc"), "e71fa2190541574b");
  assert.equal(sceneLabelTarget("番外篇", "top"), "pxscene.label.ac0830a086a73fdd");
  const scenes = new Map([["main", ["start", "end"]], ["番外篇", ["top"]]]);
  assert.deepEqual(readStoryEntry(sceneEntryTarget("番外篇"), scenes), {scene: "番外篇"});
  assert.deepEqual(readStoryEntry(sceneLabelTarget("main", "end"), scenes), {scene: "main", label: "end"});
  assert.deepEqual(readStoryEntry("main:start", scenes), {scene: "main", label: "start"}, "the Player's older spelling reads too");
  assert.equal(readStoryEntry("elsewhere", scenes), null);
});
