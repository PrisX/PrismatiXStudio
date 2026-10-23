// Where a click goes in the game, mirrored from the engine's input routing
// on the scene the canvas draws (resolve.ts):
//
//   InputRouter::HitTest   a hidden or disabled control takes its subtree out;
//                          a clipping control (clipContent) takes out what is
//                          outside it, and all of it when it ignores the mouse;
//                          children are tried last-painted first, then the
//                          control itself unless its mouseFilter is Ignore.
//                          Pass and Stop both take the click there.
//   InputRouter::TargetAt  the last visible, enabled control with modalCapture
//                          (a Modal, a Group with modalCapture) owns every
//                          click: outside its controls the modal itself.
//   InputRouter::Update    the press is "consumed" only when the control it
//                          lands on stops the mouse (Stop).
//   InputRouter::Dispatch  the click bubbles from that control to its parents;
//                          the first that handles it (a button) acts.
//   PlayerApp::GameFrame   on the HUD, a press nothing consumed advances the
//                          dialogue, except while a choice, an [input] prompt
//                          or a confirmation waits; a hidden HUD comes back.
//   PlayerApp::HandleUIAction  while [input] is open only input.accept,
//                          input.cancel and app.quit run.
//
// Default mouse filters are the runtime classes' (Control.h, Widgets.h,
// Layout.h, VirtualizedView.h) for the type each Studio node lowers to
// (authoring-sdk jsx-ui.ts), with UiAdapter's rule that a JSX Group passes.
// Rotation and scale are not modelled: the canvas does not draw them either.
//
// No React or app imports, so node can run it in tests.

import type {Rect} from "./layout.ts";
import {condition, type MockState} from "./mock.ts";
import {nodeName, record, str, type JsonValue, type StudioNode} from "./model.ts";
import {playerName} from "./player-names.ts";
import type {Box, ResolvedScene} from "./resolve.ts";

export type MouseFilter = "Stop" | "Pass" | "Ignore";
export const mouseFilters: readonly MouseFilter[] = ["Stop", "Pass", "Ignore"];

/** The runtime class a node lowers to (authoring-sdk jsx-ui.ts). */
export function runtimeClassOf(node: StudioNode): string {
  switch (node.type) {
    case "Group": case "Modal": return "Control";
    case "VBox": return "VBoxContainer";
    case "HBox": return "HBoxContainer";
    case "Grid": case "ItemsGrid": return "GridView";
    case "ItemsList": return "ListView";
    case "ItemsPlaced": return "PlacedItemsView";
    case "Text": return "Label";
    case "RichTextLabel": return "RichTextLabel";
    case "Button": return "Button";
    case "TextureButton": case "KeyBindingButton": case "WheelBindingButton": case "Toggle": case "Radio": return "TextureButton";
    case "Image": return node.props.slice !== undefined ? "NinePatchRect" : "TextureRect";
    case "ColorRect": return "ColorRect";
    case "Motion": return "MotionRect";
    case "SpriteText": return "SpriteText";
    case "Slider": return "Slider";
    case "TextField": return "LineEdit";
    case "Control": return str(node.props.runtimeType) ?? "Control";
  }
}

// Classes whose constructors pass or ignore the mouse; every other Control stops it.
const passClasses = new Set([
  "Container", "BoxContainer", "HBoxContainer", "VBoxContainer", "MarginContainer", "CenterContainer", "GridContainer", "StackContainer",
  "ScrollContainer", "AspectRatioContainer", "FlowContainer", "TabContainer", "EdgeRevealContainer", "Panel",
]);
// PlacedItemsView is Ignore from engine 9651a7b2's follow-up: only its items take clicks.
const ignoreClasses = new Set(["Label", "RichTextLabel", "TextureRect", "MotionRect", "SpriteText", "ProgressBar", "ColorRect", "NinePatchRect", "Separator", "VideoRect", "PlacedItemsView"]);

/** The mouse filter a node has when it sets none. */
export function defaultMouseFilter(node: StudioNode): MouseFilter {
  const runtime = runtimeClassOf(node);
  // UiAdapter CreateControl: a group lowered to a plain Control passes clicks.
  const kind = node.type === "Group" ? "group" : node.type === "Control" ? str(node.props.kind) ?? "control" : null;
  if (kind === "group" && runtime === "Control") return "Pass";
  if (passClasses.has(runtime)) return "Pass";
  if (ignoreClasses.has(runtime)) return "Ignore";
  return "Stop";
}

export function authoredMouseFilter(node: StudioNode): MouseFilter | undefined {
  const value = node.props.mouseFilter ?? record(node.props.runtimeProperties)?.mouseFilter;
  return mouseFilters.includes(value as MouseFilter) ? value as MouseFilter : undefined;
}

/** The node's effective mouse filter. */
export function mouseFilterOf(node: StudioNode): MouseFilter {
  return authoredMouseFilter(node) ?? defaultMouseFilter(node);
}

export interface HitAction {
  id: string;
  arguments?: Record<string, JsonValue>;
  prop: "action" | "backdropAction";
}

function actionOf(value: JsonValue | undefined, prop: HitAction["prop"]): HitAction | undefined {
  const action = record(value);
  const id = str(action?.id);
  return id ? {id, arguments: record(action!.arguments), prop} : undefined;
}

/** A control as the engine builds it, with the parts a Modal lowers to. */
export interface HitNode {
  /** The Studio box it comes from; null for the scene root the Player adds. */
  box: Box | null;
  /** A Modal's backdrop button or blocking panel, or a Player-filled list cell. */
  part?: "backdrop" | "panel" | "cell";
  name: string;
  rect: Rect;
  filter: MouseFilter;
  /** Visible and enabled under the preview data. */
  live: boolean;
  clip: boolean;
  modal: boolean;
  /** What it runs when clicked. */
  action?: HitAction;
  /** The item copy it belongs to ($index). */
  itemIndex?: number;
  /** Takes the click itself without an action: a slider, a text field, a key binding. */
  control?: boolean;
  /** The Player wires it by name (a slot, a Player-filled choice). */
  player?: boolean;
  children: HitNode[];
  parent: HitNode | null;
}

export interface HitTree {
  root: HitNode;
  width: number;
  height: number;
  /** Nodes built from each box (a Modal's panel holds its children). */
  byBox: Map<Box, HitNode>;
}

const inside = (rect: Rect, x: number, y: number) => x >= rect.x && y >= rect.y && x < rect.x + rect.w && y < rect.y + rect.h;

function enabledUnder(node: StudioNode, mock: MockState | null, item?: Record<string, JsonValue>): boolean {
  if (!mock) return true;
  const bound = record(node.props.bind)?.enabled;
  const expression = str(node.props.enabledWhen) ?? (typeof bound === "string" ? bound : undefined);
  return expression ? condition(mock, expression, item) : true;
}

/** Builds the engine's control tree for a resolved scene. */
export function buildHitTree(scene: ResolvedScene, options: {mock: MockState | null; route?: string}): HitTree {
  const byBox = new Map<Box, HitNode>();
  const screen = {x: 0, y: 0, w: scene.width, h: scene.height};
  const roots = scene.boxes.filter((box) => box.parent === null);
  // The document's root fills the screen (UiAdapter anchors it 0..1). With
  // several Scene children, a passing root holds them.
  const wrapper: HitNode = {box: null, name: "Scene", rect: screen, filter: "Pass", live: true, clip: false, modal: false, children: [], parent: null};
  const containerOf = new Map<Box, HitNode>();

  const make = (box: Box, parent: HitNode): HitNode => {
    const node = box.node;
    const props = node.props;
    const toggle = node.type === "Toggle" || node.type === "Radio";
    const action = actionOf(props.action, "action") ?? (toggle ? {id: "option.set", prop: "action" as const} : undefined);
    const name = nodeName(node);
    const buttonLike = ["Button", "TextureButton", "IconButton", "CheckBox", "RadioButton", "OptionButton"].includes(runtimeClassOf(node));
    let itemIndex: number | undefined;
    for (let cursor: Box | null = box; cursor; cursor = cursor.parent) {
      if (cursor.itemIndex !== undefined) {
        itemIndex = cursor.itemIndex;
        break;
      }
    }
    const hit: HitNode = {
      box, name, rect: box.parent === null && roots.length === 1 ? screen : box.rect,
      // A Toggle/Radio is an ignoring group around state buttons that fill it and take the authored filter.
      filter: toggle ? authoredMouseFilter(node) ?? "Stop" : mouseFilterOf(node),
      live: box.shown && enabledUnder(node, options.mock, box.item), clip: props.clipContent === true, modal: props.modalCapture === true || node.type === "Modal",
      // UiAdapter binds an action only to a Button-compatible control.
      action: buttonLike || toggle ? action : undefined, itemIndex,
      control: ["Slider", "LineEdit", "TextEdit", "SpinBox", "ScrollBar"].includes(runtimeClassOf(node)) || node.type === "KeyBindingButton" || node.type === "WheelBindingButton",
      player: buttonLike && !action && playerName(options.route, name) !== null,
      children: [], parent,
    };
    parent.children.push(hit);
    byBox.set(box, hit);
    containerOf.set(box, hit);
    if (node.type === "Modal") {
      // authoring-sdk Modal: a backdrop button over the whole modal, then a
      // panel that stops the mouse and holds the children.
      const panel = record(props.panel);
      hit.children.push({
        box, part: "backdrop", name: `${name} · ModalBackdrop`, rect: box.rect, filter: "Stop", live: true, clip: false, modal: false,
        action: actionOf(props.backdropAction, "backdropAction"), children: [], parent: hit,
      });
      const content: HitNode = {
        box, part: "panel", name: `${name} · ModalPanel`, filter: "Stop", live: true, clip: false, modal: false, children: [], parent: hit,
        rect: {x: box.rect.x + (typeof panel?.x === "number" ? panel.x : 0), y: box.rect.y + (typeof panel?.y === "number" ? panel.y : 0),
          w: typeof panel?.width === "number" ? panel.width : box.rect.w, h: typeof panel?.height === "number" ? panel.height : box.rect.h},
      };
      hit.children.push(content);
      containerOf.set(box, content);
    }
    // Player-filled named lists: the Player adds its own buttons.
    for (const [index, cell] of (box.cells ?? []).entries()) {
      hit.children.push({
        box, part: "cell", name: `${name}[${index}]`, rect: cell.rect, filter: "Stop", live: true, clip: false, modal: false, children: [], parent: hit,
        ...(cell.kind === "choices" ? {action: {id: "choice.select", arguments: {index}, prop: "action" as const}, itemIndex: index} : {player: true, itemIndex: index}),
      });
    }
    return hit;
  };

  for (const box of scene.boxes) {
    const parent = box.parent ? containerOf.get(box.parent) : wrapper;
    if (parent) make(box, parent);
  }
  const root = wrapper.children.length === 1 ? wrapper.children[0]! : wrapper;
  root.parent = null;
  return {root, width: scene.width, height: scene.height, byBox};
}

/** InputRouter::HitTest. */
function hitIn(node: HitNode, x: number, y: number): HitNode | null {
  if (!node.live) return null;
  if (node.clip && (node.filter === "Ignore" || !inside(node.rect, x, y))) return null;
  for (let index = node.children.length - 1; index >= 0; index -= 1) {
    const hit = hitIn(node.children[index]!, x, y);
    if (hit) return hit;
  }
  return node.filter !== "Ignore" && inside(node.rect, x, y) ? node : null;
}

/** InputRouter::TopmostModal: the last visible, enabled modal in paint order. */
export function topmostModal(node: HitNode): HitNode | null {
  if (!node.live) return null;
  let topmost = node.modal ? node : null;
  for (const child of node.children) topmost = topmostModal(child) ?? topmost;
  return topmost;
}

/** InputRouter::TargetAt: the control a press at (x, y) lands on. */
export function targetAt(tree: HitTree, x: number, y: number): HitNode | null {
  const modal = topmostModal(tree.root);
  if (modal) return hitIn(modal, x, y) ?? modal;
  return hitIn(tree.root, x, y);
}

export interface ClickContext {
  /** The game's HUD: a click nothing consumes advances the dialogue. */
  gameplay: boolean;
  choice?: boolean;
  input?: boolean;
  dialog?: boolean;
  hidden?: boolean;
}

export type ClickOutcome =
  /** The HUD is hidden: the click shows it again. */
  | {kind: "reveal"}
  /** A button runs its action (`blocked`: the Player drops it while [input] is open). */
  | {kind: "action"; target: HitNode; handler: HitNode; action: HitAction; itemIndex?: number; advances: boolean; blocked: boolean}
  /** A control the Player wires by name takes it. */
  | {kind: "player"; target: HitNode; handler: HitNode; advances: boolean}
  /** A slider, text field or key binding takes it. */
  | {kind: "control"; target: HitNode; handler: HitNode; advances: boolean}
  /** Nothing consumes it: the dialogue advances. */
  | {kind: "advance"; target: HitNode | null}
  /** Nothing consumes it, but nothing happens: the story waits, or this is a menu. */
  | {kind: "idle"; target: HitNode | null; reason: "choice" | "input" | "dialog" | "menu"}
  /** A modal takes it outside its controls (no backdrop action). */
  | {kind: "modal"; target: HitNode; modal: HitNode}
  /** A control that stops the mouse and does nothing with it. */
  | {kind: "swallow"; target: HitNode};

/** What a press on `target` does (the same anywhere on it). */
export function outcomeFor(target: HitNode | null, context: ClickContext): ClickOutcome {
  if (context.hidden) return {kind: "reveal"};
  const consumed = target?.filter === "Stop";
  const advances = !consumed && context.gameplay && !context.choice && !context.input && !context.dialog;
  let handler: HitNode | null = null;
  for (let cursor = target; cursor; cursor = cursor.parent) {
    if (cursor.action || cursor.control || cursor.player) {
      handler = cursor;
      break;
    }
  }
  if (handler && target) {
    if (handler.action) {
      const blocked = !!context.input && !["input.accept", "input.cancel", "app.quit"].includes(handler.action.id);
      return {kind: "action", target, handler, action: handler.action, itemIndex: handler.itemIndex, advances, blocked};
    }
    return {kind: handler.player ? "player" : "control", target, handler, advances};
  }
  if (advances) return {kind: "advance", target};
  if (!consumed) return {kind: "idle", target, reason: context.dialog ? "dialog" : context.input ? "input" : context.choice ? "choice" : "menu"};
  const modal = enclosingModal(target!);
  if (modal) return {kind: "modal", target: target!, modal};
  return {kind: "swallow", target: target!};
}

export function enclosingModal(node: HitNode): HitNode | null {
  for (let cursor: HitNode | null = node; cursor; cursor = cursor.parent) if (cursor.modal) return cursor;
  return null;
}

export function clickAt(tree: HitTree, x: number, y: number, context: ClickContext): ClickOutcome {
  if (context.hidden) return {kind: "reveal"};
  return outcomeFor(targetAt(tree, x, y), context);
}

export type Tone = "swallow" | "action" | "clear";

export function toneOf(outcome: ClickOutcome): Tone {
  if (outcome.kind === "swallow") return "swallow";
  if (outcome.kind === "action" && !outcome.blocked) return "action";
  if (outcome.kind === "control" || outcome.kind === "player") return "action";
  return "clear";
}

/** One rectangle to paint; later ones cover earlier ones. */
export interface PaintStep {
  rect: Rect;
  /** Clipping ancestors' rectangles. */
  clips: Rect[];
  tone: Tone;
}

/**
 * The click map as rectangles in paint order: painting each over the last
 * (clearing for "clear") leaves every point the tone of where a press there
 * lands, as HitTest tries the last-painted first.
 */
export function paintSteps(tree: HitTree, context: ClickContext): PaintStep[] {
  if (context.hidden) return [];
  const steps: PaintStep[] = [];
  const visit = (node: HitNode, clips: Rect[]) => {
    if (!node.live) return;
    if (node.clip && node.filter === "Ignore") return;
    if (node.filter !== "Ignore") steps.push({rect: node.rect, clips, tone: toneOf(outcomeFor(node, context))});
    const inner = node.clip ? [...clips, node.rect] : clips;
    for (const child of node.children) visit(child, inner);
  };
  const modal = topmostModal(tree.root);
  if (modal) {
    // Outside its controls, the modal itself takes every click.
    steps.push({rect: {x: 0, y: 0, w: tree.width, h: tree.height}, clips: [], tone: toneOf(outcomeFor(modal, context))});
    visit(modal, []);
  } else {
    steps.push({rect: {x: 0, y: 0, w: tree.width, h: tree.height}, clips: [], tone: toneOf(outcomeFor(null, context))});
    visit(tree.root, []);
  }
  return steps;
}

/** The Studio node a hit node belongs to (an item copy's template node). */
export function nodeIdOf(node: HitNode | null): string | null {
  for (let cursor = node; cursor; cursor = cursor.parent) if (cursor.box) return cursor.box.id;
  return null;
}
