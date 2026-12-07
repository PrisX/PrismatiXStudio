// Checks of where clicks go, per HUD state (hud-states.ts) with the engine's
// routing (hit-test.ts):
//
//   swallow   a large layer outside any modal stops the mouse and does nothing
//             with it, so clicks there neither act nor advance the dialogue
//   covered   a button that a press can never reach while it is shown,
//             because something drawn above it takes the click
//   trap      a modal with no way out: no backdrop action and no button that
//             closes, accepts or leaves (the Player only answers Escape and a
//             right click itself for its own confirmations, and closes menu
//             routes; on the HUD a right click hides it instead)
//   noAccept  the [input] panel has no button that accepts: only Enter does,
//             so a mouse or touch player cannot finish the prompt
//   role      a layer whose role the author set no longer has the props the
//             role implies (layer-roles.ts)
//   order     a layer painted under a layer of a lower band (a dialog under
//             the message window)
//
// The checks read the layers' roles: a layer set as a modal may block what
// is below (it is checked for a way out instead), and a modal layer's own
// container is never offered "let clicks through".
//
// No React or app imports, so node can run it in tests.

import {applyHudState, checkedHudStates, hudFlags, isHudScreen, type HudState} from "./hud-states.ts";
import {buildHitTree, outcomeFor, targetAt, type ClickContext, type HitNode, type HitTree} from "./hit-test.ts";
import type {Rect} from "./layout.ts";
import type {MockState} from "./mock.ts";
import {bandIssues, isTopLayer, layerOf, layerRole, roleDrift, roleProps, topLayers, type LayerRole} from "./layer-roles.ts";
import {nodeName, record, str, type Props, type StudioDocument, type StudioNode} from "./model.ts";
import {resolveScene, type ResolveOptions, type ResolvedScene} from "./resolve.ts";

export type HudIssueKind = "swallow" | "covered" | "trap" | "noAccept" | "role" | "order";

export interface HudIssue {
  kind: HudIssueKind;
  code: string;
  severity: "error" | "warning";
  /** The control it is about (the first of `nodeIds`). */
  nodeId: string;
  nodeIds: string[];
  names: string[];
  /** States it happens in (swallow), or the states the node shows in. */
  states: HudState[];
  /** What takes the click instead (covered). */
  cover?: {nodeId: string | null; name: string};
  /** A change that fixes it: props to set, or (`band`) moving the layer back into its band. */
  fix?: {nodeId: string; props: Props; kind?: "ignore" | "role" | "band"};
  /** The layer's role (role, order). */
  role?: LayerRole;
  /** The props that left the role (role), or the layers it is under (order). */
  keys?: string[];
}

export const hudIssueCodes: Record<HudIssueKind, string> = {
  swallow: "PXSTUDIO-CLICK-SWALLOW",
  covered: "PXSTUDIO-CLICK-COVERED",
  trap: "PXSTUDIO-MODAL-TRAP",
  noAccept: "PXSTUDIO-INPUT-ACCEPT",
  role: "PXSTUDIO-LAYER-ROLE",
  order: "PXSTUDIO-LAYER-ORDER",
};

export interface HudCheckOptions {
  route?: string;
  /** The screen's base preview data (defaultMock with the game's uiData). */
  base: MockState;
  /** The sample language (a locale id). */
  locale: string;
  strings?: ResolveOptions["strings"];
  measure?: ResolveOptions["measure"];
  /** Whether an action id is one of the Player's own (others may close anything). */
  isPlayerAction?: (id: string) => boolean;
}

/** A layer covering at least this share of the screen is "large". */
export const largeShare = 0.5;

/** Player data whose modal the Player itself closes on Escape and a right click. */
const playerDismissed = new Set([
  "dialog.visible", "system.confirm.visible", "title.confirm.visible", "saveLoad.confirm.visible", "saveLoad.error.visible",
  "saveLoad.pending.visible", "saveLoad.comment.visible", "input.visible",
]);

const leaving = /^(overlay\.close|title\.open|app\.quit|game\.(start|continue)|load\.(slot|quick))$|\.(accept|cancel|close|dismiss|open)$/u;
const playerNamespaces = new Set([
  "game", "app", "overlay", "title", "save", "load", "settings", "backlog", "gallery", "extra", "replay", "music", "flowchart", "saveLoad", "choice",
  "mode", "hud", "voice", "input", "dialog", "set", "option", "cg", "system", "screen",
]);

export interface StateScene {
  state: HudState | null;
  mock: MockState;
  scene: ResolvedScene;
  tree: HitTree;
  context: ClickContext;
}

/** Resolves the screen in each state it is checked in (one, the preview data, off the HUD). */
export function stateScenes(doc: StudioDocument, options: HudCheckOptions): StateScene[] {
  const hud = isHudScreen(doc, options.route);
  const gameplay = options.route === "hud" || (!options.route && hud);
  const states: (HudState | null)[] = hud ? checkedHudStates : [null];
  return states.map((state) => {
    const mock = state ? applyHudState(options.base, state, options.locale) : options.base;
    const scene = resolveScene(doc, {mock, strings: options.strings, measure: options.measure});
    const tree = buildHitTree(scene, {mock, route: options.route});
    return {state, mock, scene, tree, context: {gameplay, ...(state ? hudFlags(state) : {})}};
  });
}

function liveInTree(node: HitNode): boolean {
  for (let cursor: HitNode | null = node; cursor; cursor = cursor.parent) if (!cursor.live) return false;
  return true;
}

function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  return right > x && bottom > y ? {x, y, w: right - x, h: bottom - y} : null;
}

/** Where a node can be pressed at all: its rectangle inside clipping ancestors and the screen. */
function reachableRect(node: HitNode, tree: HitTree): Rect | null {
  let rect: Rect | null = intersect(node.rect, {x: 0, y: 0, w: tree.width, h: tree.height});
  for (let cursor = node.parent; cursor && rect; cursor = cursor.parent) if (cursor.clip) rect = intersect(rect, cursor.rect);
  return rect;
}

function samples(rect: Rect, count: number): {x: number; y: number}[] {
  const points: {x: number; y: number}[] = [];
  for (let row = 0; row < count; row += 1) {
    for (let column = 0; column < count; column += 1) points.push({x: rect.x + (column + 0.5) * rect.w / count, y: rect.y + (row + 0.5) * rect.h / count});
  }
  return points;
}

function walkHit(node: HitNode, visit: (node: HitNode) => void) {
  visit(node);
  for (const child of node.children) walkHit(child, visit);
}

function within(node: HitNode | null, ancestor: HitNode): boolean {
  for (let cursor = node; cursor; cursor = cursor.parent) if (cursor === ancestor) return true;
  return false;
}

function boundVisibility(node: StudioNode): string | undefined {
  const bound = record(node.props.bind)?.visible;
  return str(node.props.visibleWhen) ?? (typeof bound === "string" ? bound : undefined);
}

function descendants(node: StudioNode, visit: (node: StudioNode) => void) {
  for (const child of node.children) {
    visit(child);
    descendants(child, visit);
  }
}

const defaultIsPlayer = (id: string) => playerNamespaces.has(id.slice(0, id.indexOf(".") >>> 0));

/**
 * Whether a modal lets the player leave: a backdrop action, data the Player
 * closes itself (its confirmations, [input]), or a button that closes,
 * accepts, leaves or runs a game's own action.
 */
export function hasWayOut(node: StudioNode, isPlayerAction: (id: string) => boolean = defaultIsPlayer): boolean {
  if (playerDismissed.has(boundVisibility(node) ?? "")) return true;
  if (node.type === "Modal" && record(node.props.backdropAction)) return true;
  let exit = false;
  descendants(node, (child) => {
    const id = str(record(child.props.action)?.id);
    if (id && (leaving.test(id) || !isPlayerAction(id))) exit = true;
  });
  return exit;
}

export function hudChecks(doc: StudioDocument, options: HudCheckOptions): HudIssue[] {
  const issues: HudIssue[] = [];
  const scenes = stateScenes(doc, options);
  const screenArea = doc.scene.width * doc.scene.height;
  const isPlayer = options.isPlayerAction ?? defaultIsPlayer;
  const hud = isHudScreen(doc, options.route);
  // Layers the author set as modals: blocking what is below is what they are for.
  const blocking = new Set(hud ? topLayers(doc).filter((layer) => layer.editor?.role === "modal").map((layer) => layer.id) : []);
  const inBlocking = (id: string) => {
    const layer = blocking.size > 0 ? layerOf(doc, id) : null;
    return !!layer && blocking.has(layer.id);
  };

  // Large layers that eat clicks (the HUD only: elsewhere a click on nothing does nothing anyway).
  const swallowing = new Map<string, {name: string; states: HudState[]}>();
  for (const {state, tree, context} of scenes) {
    if (!context.gameplay || !state) continue;
    walkHit(tree.root, (node) => {
      if (!node.box || node.part || node.box.ghost || node.filter !== "Stop" || !liveInTree(node)) return;
      const rect = reachableRect(node, tree);
      if (!rect || rect.w * rect.h < screenArea * largeShare) return;
      if (outcomeFor(node, context).kind !== "swallow" || inBlocking(node.box.id)) return;
      if (!samples(rect, 12).some((point) => targetAt(tree, point.x, point.y) === node)) return;
      const entry = swallowing.get(node.box.id) ?? {name: node.name, states: []};
      entry.states.push(state);
      swallowing.set(node.box.id, entry);
    });
  }
  for (const [nodeId, entry] of swallowing) {
    // Advancing a line is what the HUD is for: blocking it there breaks the game.
    const breaks = entry.states.some((state) => state.overlays.length === 0);
    issues.push({kind: "swallow", code: hudIssueCodes.swallow, severity: breaks ? "error" : "warning", nodeId, nodeIds: [nodeId], names: [entry.name], states: entry.states, fix: {nodeId, props: {mouseFilter: "Ignore"}}});
  }

  // Buttons nothing can press.
  const buttons = new Map<string, {name: string; shown: HudState[]; visible: number; reached: boolean; cover: HitNode | null}>();
  for (const {state, tree, context} of scenes) {
    for (const [box, node] of tree.byBox) {
      if (box.ghost || !node.action || node.action.prop !== "action" || !liveInTree(node)) continue;
      const rect = reachableRect(node, tree);
      const entry = buttons.get(box.id) ?? {name: node.name, shown: [], visible: 0, reached: false, cover: null};
      buttons.set(box.id, entry);
      if (!rect) continue;
      entry.visible += 1;
      if (state) entry.shown.push(state);
      if (entry.reached) continue;
      const hits = samples(rect, 5).map((point) => targetAt(tree, point.x, point.y));
      if (hits.some((hit) => within(hit, node) && outcomeFor(hit, context).kind === "action")) entry.reached = true;
      else if (!entry.cover) entry.cover = targetAt(tree, rect.x + rect.w / 2, rect.y + rect.h / 2);
    }
  }
  // One issue per cover: a layer over a whole quick menu is one mistake.
  const covered = new Map<string, HudIssue>();
  for (const [nodeId, entry] of buttons) {
    if (entry.reached || entry.visible === 0) continue;
    const cover = entry.cover;
    const coverId = cover?.box?.id ?? null;
    const key = coverId ?? cover?.name ?? "";
    const known = covered.get(key);
    if (known) {
      known.nodeIds.push(nodeId);
      known.names.push(entry.name);
      for (const state of entry.shown) if (!known.states.includes(state)) known.states.push(state);
      continue;
    }
    // A layer with nothing to do can let clicks through to what is under it.
    const passive = cover && cover.box && !cover.part && !cover.action && !cover.control && !cover.player && !cover.modal &&
      // A modal layer's own container is meant to take the clicks.
      !(hud && isTopLayer(doc, cover.box.id) && layerRole(cover.box.node, doc).role === "modal");
    covered.set(key, {
      kind: "covered", code: hudIssueCodes.covered, severity: "warning", nodeId, nodeIds: [nodeId], names: [entry.name], states: [...entry.shown],
      cover: {nodeId: coverId, name: cover?.name ?? "Scene"},
      ...(passive && coverId ? {fix: {nodeId: coverId, props: {mouseFilter: "Ignore"}}} : {}),
    });
  }
  issues.push(...covered.values());

  // Modals with no way out. Menu routes close on Escape and a right click (overlay.close).
  const modalRoute = options.route !== undefined && options.route !== "hud" && options.route !== "title";
  const shownSomewhere = (id: string) => scenes.some(({scene}) => scene.byId.get(id)?.shown);
  const visitModals = (nodes: readonly StudioNode[]) => {
    for (const node of nodes) {
      visitModals(node.children);
      if (node.type !== "Modal" && node.props.modalCapture !== true && !blocking.has(node.id)) continue;
      if (modalRoute || !shownSomewhere(node.id)) continue;
      if (!hasWayOut(node, isPlayer)) issues.push({kind: "trap", code: hudIssueCodes.trap, severity: "warning", nodeId: node.id, nodeIds: [node.id], names: [nodeName(node)], states: statesShowing(node.id)});
    }
  };
  const statesShowing = (id: string) => scenes.filter(({state, scene}) => state && scene.byId.get(id)?.shown).map(({state}) => state!);
  visitModals(doc.nodes);

  // The [input] prompt's panel needs a button that accepts.
  if (!modalRoute) {
    const trail: StudioNode[] = [];
    const find = (nodes: readonly StudioNode[]) => {
      for (const node of nodes) {
        if (node.type === "TextField" && node.props.name === "TextInput") {
          const panel = [...trail].reverse().find((item) => boundVisibility(item) === "input.visible")
            ?? [...trail].reverse().find((item) => item.type === "Modal" || item.props.modalCapture === true)
            ?? trail[trail.length - 1];
          let accepts = false;
          if (panel) descendants(panel, (child) => {
            if (str(record(child.props.action)?.id) === "input.accept") accepts = true;
          });
          if (panel && !accepts) issues.push({kind: "noAccept", code: hudIssueCodes.noAccept, severity: "warning", nodeId: panel.id, nodeIds: [panel.id], names: [nodeName(panel)], states: statesShowing(panel.id)});
        }
        trail.push(node);
        find(node.children);
        trail.pop();
      }
    };
    find(doc.nodes);
  }

  // Layers whose role the author set keep its props; every layer stays in its band.
  if (hud) {
    for (const layer of topLayers(doc)) {
      const role = layer.editor?.role;
      if (!role) continue;
      const keys = roleDrift(layer, role);
      if (keys.length === 0) continue;
      const wanted = roleProps(layer, role);
      issues.push({
        kind: "role", code: hudIssueCodes.role, severity: "warning", nodeId: layer.id, nodeIds: [layer.id], names: [nodeName(layer)], states: statesShowing(layer.id),
        role, keys, fix: {nodeId: layer.id, props: Object.fromEntries(keys.map((key) => [key, wanted[key]])), kind: "role"},
      });
    }
    for (const issue of bandIssues(doc)) {
      issues.push({
        kind: "order", code: hudIssueCodes.order, severity: "warning", nodeId: issue.nodeId, nodeIds: [issue.nodeId], names: [issue.name], states: statesShowing(issue.nodeId),
        role: issue.role, keys: issue.over.map((item) => item.name), fix: {nodeId: issue.nodeId, props: {}, kind: "band"},
      });
    }
  }
  return issues;
}
