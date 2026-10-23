// Where clicks go (src/lib/screens/hit-test.ts), against the engine's rules.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {makeCtx} from "../../src/lib/library/kit.ts";
import {hudPastelCard} from "../../src/lib/library/hud.ts";
import {applyHudState, hudFlags, toggleOverlay, type HudState} from "../../src/lib/screens/hud-states.ts";
import {buildHitTree, clickAt, defaultMouseFilter, mouseFilterOf, paintSteps, type ClickOutcome} from "../../src/lib/screens/hit-test.ts";
import {defaultMock} from "../../src/lib/screens/mock.ts";
import type {NodeType, Props, StudioDocument} from "../../src/lib/screens/model.ts";
import {resolveScene} from "../../src/lib/screens/resolve.ts";
import {find, n, screen} from "./helpers.ts";

const base = defaultMock("en");

function click(doc: StudioDocument, x: number, y: number, state: HudState | null = {mode: "adv", overlays: []}, route = "hud"): ClickOutcome {
  const mock = state ? applyHudState(base, state, "en") : base;
  const scene = resolveScene(doc, {mock});
  const tree = buildHitTree(scene, {mock, route});
  return clickAt(tree, x, y, {gameplay: route === "hud", ...(state ? hudFlags(state) : {})});
}

const describe = (outcome: ClickOutcome) => {
  switch (outcome.kind) {
    case "action": return `action ${outcome.action.id}${outcome.itemIndex !== undefined ? `#${outcome.itemIndex}` : ""}${outcome.blocked ? " blocked" : ""}${outcome.advances ? " +advance" : ""}`;
    case "advance": return `advance ${outcome.target?.name ?? "-"}`;
    case "idle": return `idle ${outcome.reason}`;
    case "modal": return `modal ${outcome.modal.name}`;
    case "swallow": return `swallow ${outcome.target.name}`;
    case "reveal": return "reveal";
    default: return `${outcome.kind} ${outcome.handler.name}`;
  }
};

test("default mouse filters follow the runtime classes", () => {
  const filter = (type: NodeType, props: Props = {}) => defaultMouseFilter(n(type, props));
  assert.equal(filter("Group"), "Pass");
  assert.equal(filter("VBox"), "Pass");
  assert.equal(filter("HBox"), "Pass");
  assert.equal(filter("ItemsPlaced"), "Ignore");
  assert.equal(filter("Grid"), "Stop");
  assert.equal(filter("ItemsGrid"), "Stop");
  assert.equal(filter("ItemsList"), "Stop");
  assert.equal(filter("Button"), "Stop");
  assert.equal(filter("TextureButton"), "Stop");
  assert.equal(filter("Slider"), "Stop");
  assert.equal(filter("TextField"), "Stop");
  assert.equal(filter("Modal"), "Stop");
  for (const type of ["Text", "RichTextLabel", "Image", "ColorRect", "Motion", "SpriteText"] as const) assert.equal(filter(type), "Ignore", type);
  assert.equal(filter("Control"), "Stop");
  assert.equal(filter("Control", {kind: "group"}), "Pass");
  assert.equal(filter("Control", {runtimeType: "ColorRect"}), "Ignore");
  assert.equal(filter("Control", {runtimeType: "EdgeRevealContainer"}), "Pass");
  assert.equal(mouseFilterOf(n("Group", {mouseFilter: "Stop"})), "Stop");
  assert.equal(mouseFilterOf(n("Control", {runtimeProperties: {mouseFilter: "Ignore"}})), "Ignore");
});

test("the After School HUD: empty space advances, choices select, the dialog takes clicks", () => {
  const doc = hudPastelCard(makeCtx(1920, 1080, "en", "Test"));
  assert.equal(describe(click(doc, 100, 100)), "advance ADVPanel");
  assert.equal(describe(click(doc, 960, 1050)), "advance MessageWindow");
  assert.equal(describe(click(doc, 100, 100, {mode: "nvl", overlays: []})), "advance NVLPanel");
  // The quick menu sits under the full-screen ChoiceList and still takes its clicks.
  const quick = find(doc, "QuickSave");
  const scene = resolveScene(doc, {mock: applyHudState(base, {mode: "adv", overlays: []}, "en")});
  const rect = scene.byId.get(quick.id)!.rect;
  assert.equal(describe(click(doc, rect.x + rect.w / 2, rect.y + rect.h / 2)), "action save.open");

  const choices: HudState = {mode: "adv", overlays: ["choices"]};
  assert.equal(describe(click(doc, 960, 432, choices)), "action choice.select#1");
  assert.equal(describe(click(doc, 100, 100, choices)), "idle choice");

  const confirm: HudState = {mode: "adv", overlays: ["confirm"]};
  assert.equal(describe(click(doc, 100, 100, confirm)), "action dialog.cancel");
  assert.equal(describe(click(doc, 960, 432, confirm)), "modal ConfirmDialog");
  // Choices and the dialog together: the dialog is drawn last and owns input.
  const both = toggleOverlay(choices, "confirm", true);
  assert.deepEqual(both.overlays, ["choices", "confirm"]);
  // The story waits on one thing at a time; waiting stops auto and skip.
  assert.deepEqual(toggleOverlay(both, "input", true).overlays, ["input", "confirm"]);
  assert.deepEqual(toggleOverlay({mode: "adv", overlays: ["auto"]}, "choices", true).overlays, ["choices"]);
  assert.equal(describe(click(doc, 960, 300, both)), "action dialog.cancel");

  assert.equal(describe(click(doc, 100, 100, {mode: "adv", overlays: ["input"]})), "idle input");
  assert.equal(describe(click(doc, 100, 100, {mode: "adv", overlays: ["hidden"]})), "reveal");
});

test("a full-screen layer that stops the mouse swallows every click", () => {
  const doc = screen([
    n("Button", {name: "Menu", position: [10, 10], size: [100, 40], action: {id: "save.open"}}),
    n("ItemsPlaced", {name: "ChoiceList", fill: true, mouseFilter: "Stop", items: {path: "dialogue.choices", key: "key"}}, [n("Group", {name: "Choice", size: [400, 60]})]),
  ]);
  assert.equal(describe(click(doc, 900, 500)), "swallow ChoiceList");
  assert.equal(describe(click(doc, 20, 20)), "swallow ChoiceList");
  // Passing still takes the click here (the menu under it is unreachable), but the line advances.
  find(doc, "ChoiceList").props.mouseFilter = "Pass";
  assert.equal(describe(click(doc, 20, 20)), "advance ChoiceList");
  find(doc, "ChoiceList").props.mouseFilter = "Ignore";
  assert.equal(describe(click(doc, 20, 20)), "action save.open");
  assert.equal(describe(click(doc, 900, 500)), "advance Root");
});

test("hidden, disabled and clipped controls", () => {
  const doc = screen([
    n("Button", {name: "Under", position: [0, 0], size: [200, 200], action: {id: "save.open"}}),
    n("Button", {name: "Off", position: [0, 0], size: [200, 200], action: {id: "load.open"}, enabledWhen: "hud.auto"}),
    n("Group", {name: "Clip", position: [300, 0], size: [100, 100], clipContent: true, mouseFilter: "Ignore"}, [
      n("Button", {name: "Clipped", position: [0, 0], size: [100, 100], action: {id: "settings.open"}}),
    ]),
    n("Group", {name: "Window", position: [500, 0], size: [100, 100], clipContent: true}, [
      n("Button", {name: "Spill", position: [50, 0], size: [200, 100], action: {id: "backlog.open"}}),
    ]),
  ]);
  // Disabled: its subtree is not hit; the button under it is.
  assert.equal(describe(click(doc, 50, 50)), "action save.open");
  assert.equal(describe(click(doc, 50, 50, {mode: "adv", overlays: ["auto"]})), "action load.open");
  // A clipping control that ignores the mouse takes its whole subtree out.
  assert.equal(describe(click(doc, 350, 50)), "advance Root");
  // Outside a clipping control its children are not hit.
  assert.equal(describe(click(doc, 580, 50)), "action backlog.open");
  assert.equal(describe(click(doc, 650, 50)), "advance Root");
});

test("modal capture owns clicks outside its panel", () => {
  const doc = screen([
    n("Button", {name: "Menu", position: [10, 10], size: [100, 40], action: {id: "save.open"}}),
    n("Group", {name: "Prompt", position: [600, 300], size: [400, 300], modalCapture: true}, [
      n("Button", {name: "Ok", position: [10, 10], size: [100, 40], action: {id: "input.accept"}}),
      n("Button", {name: "Other", position: [10, 100], size: [100, 40], action: {id: "save.open"}}),
    ]),
  ]);
  // A passing modal group: outside it the press lands on the group, not the menu, and is not consumed.
  assert.equal(describe(click(doc, 20, 20)), "advance Prompt");
  assert.equal(describe(click(doc, 20, 20, {mode: "adv", overlays: ["input"]})), "idle input");
  // While [input] is open only its own actions run.
  assert.equal(describe(click(doc, 620, 320, {mode: "adv", overlays: ["input"]})), "action input.accept");
  assert.equal(describe(click(doc, 620, 410, {mode: "adv", overlays: ["input"]})), "action save.open blocked");
});

test("a button that passes runs its action and advances too", () => {
  const doc = screen([n("Button", {name: "Soft", position: [0, 0], size: [100, 100], mouseFilter: "Pass", action: {id: "voice.replay"}})]);
  assert.equal(describe(click(doc, 50, 50)), "action voice.replay +advance");
  assert.equal(describe(click(doc, 50, 50, null, "settings")), "action voice.replay");
  assert.equal(describe(click(doc, 500, 500, null, "settings")), "idle menu");
});

test("the click map paints swallowing layers", () => {
  const doc = screen([n("Group", {name: "Blocker", position: [0, 0], size: [960, 1080], mouseFilter: "Stop"})]);
  const mock = applyHudState(base, {mode: "adv", overlays: []}, "en");
  const tree = buildHitTree(resolveScene(doc, {mock}), {mock, route: "hud"});
  const steps = paintSteps(tree, {gameplay: true});
  assert.deepEqual(steps.map((step) => step.tone), ["clear", "clear", "swallow"]);
  assert.deepEqual(steps[2]!.rect, {x: 0, y: 0, w: 960, h: 1080});
});
