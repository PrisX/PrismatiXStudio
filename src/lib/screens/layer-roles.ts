// What each top-level layer of a HUD is for, and when it shows.
//
// A HUD stacks layers the Player shows at different times (hud-states.ts):
// the ADV message window, the NVL page, the choices, the [input] panel, the
// confirmation, the mode label. Each top-level layer has a role:
//
//   base     底層     always there; a click on nothing advances the dialogue
//   overlay  浮層     over the story; only its own buttons take clicks
//   modal    互動視窗 blocks what is below (modalCapture), a backdrop, focus,
//                     and a way out
//   swap     替換     shown instead of another (the NVL page for the ADV window)
//
// The role is derived from the node (a Modal or modalCapture is a modal; a
// condition on Player data is an overlay, or a swap when a sibling shows on
// the opposite one) unless the author set one, which the layout keeps in
// the node's editor flags (Studio only). Choosing a role applies the props it
// implies; the TSX gets those props, never the role.
//
// Roles also order the stack (bands): base and swap < overlay < modal < the
// system confirmation, which the Player shows over everything.
//
// No React or app imports, so node can run it in tests.

import {defaultMouseFilter, mouseFilterOf} from "./hit-test.ts";
import type {HudState} from "./hud-states.ts";
import {namedVisibility} from "./mock.ts";
import {
  compact, nodeName, nodeSpecs, record, str, type JsonValue, type LayerRole, type Props, type StudioDocument, type StudioNode,
} from "./model.ts";

export type {LayerRole};
export const layerRoles: readonly LayerRole[] = ["base", "overlay", "modal", "swap"];

/** When a layer shows, as the layers panel groups them. */
export type LayerSection = "always" | "adv" | "nvl" | "choices" | "input" | "confirm" | "mode" | "notice" | "other";
export const layerSections: readonly LayerSection[] = ["always", "adv", "nvl", "choices", "input", "confirm", "mode", "notice", "other"];

/** The state the canvas previews for a section (null: any state shows it). */
export const sectionStates: Record<LayerSection, HudState | null> = {
  always: null,
  adv: {mode: "adv", overlays: []},
  nvl: {mode: "nvl", overlays: []},
  choices: {mode: "adv", overlays: ["choices"]},
  input: {mode: "adv", overlays: ["input"]},
  confirm: {mode: "adv", overlays: ["confirm"]},
  mode: {mode: "adv", overlays: ["auto"]},
  notice: null,
  other: null,
};

// Layers ---------------------------------------------------------------------------

/** The group whose children are the screen's layers: its single root, or null (the scene). */
export function layerRoot(doc: StudioDocument): StudioNode | null {
  const root = doc.nodes.length === 1 ? doc.nodes[0]! : null;
  return root && nodeSpecs[root.type].container && !nodeSpecs[root.type].template ? root : null;
}

/** The screen's top-level layers, in paint order (last on top). */
export function topLayers(doc: StudioDocument): StudioNode[] {
  return layerRoot(doc)?.children ?? doc.nodes;
}

export function isTopLayer(doc: StudioDocument, id: string): boolean {
  return topLayers(doc).some((node) => node.id === id);
}

/** The top-level layer `id` is in (itself when it is one). */
export function layerOf(doc: StudioDocument, id: string): StudioNode | null {
  const contains = (node: StudioNode): boolean => node.id === id || node.children.some(contains);
  return topLayers(doc).find(contains) ?? null;
}

function hasNamed(nodes: readonly StudioNode[], name: string): boolean {
  return nodes.some((node) => node.props.name === name || hasNamed(node.children, name));
}

/** Without an ADVPanel the Player switches these itself for NVL (resolve.ts advFallback). */
const advFallback: Record<string, string> = {MessageWindow: "!dialogue.nvl", Dialogue: "!dialogue.nvl", Speaker: "!dialogue.nvl"};

/** What a layer's visibility follows: its condition, or what the Player does with its name. */
export function layerCondition(node: StudioNode, doc?: StudioDocument): string | undefined {
  const bound = record(node.props.bind)?.visible;
  const authored = str(node.props.visibleWhen) ?? (typeof bound === "string" ? bound : undefined);
  if (authored) return authored;
  const name = nodeName(node);
  return namedVisibility[name] ?? (doc && !hasNamed(doc.nodes, "ADVPanel") ? advFallback[name] : undefined);
}

/** The list a layer shows (its items, or a Player-filled list it is named for). */
function listOf(node: StudioNode): string | undefined {
  return str(record(node.props.items)?.path) ?? (nodeName(node) === "Choices" ? "dialogue.choices" : undefined);
}

const negate = (path: string) => (path.startsWith("!") ? path.slice(1) : `!${path}`);
const systemConfirms = new Set(["ConfirmDialog", "SystemConfirm", "TitleConfirm"]);

/** When a top-level layer shows. */
export function layerSection(node: StudioNode, doc?: StudioDocument): LayerSection {
  const name = nodeName(node);
  if (listOf(node) === "dialogue.choices") return "choices";
  if (name === "ModeState" || str(record(node.props.bind)?.text) === "hud.modeState") return "mode";
  if (name === "NoticePanel" || name === "ChapterNotice" || name === "MusicNotice") return "notice";
  const condition = layerCondition(node, doc);
  if (!condition) return node.props.visible === false ? "other" : name === "ConfirmDialog" ? "confirm" : "always";
  const negated = condition.startsWith("!");
  const path = condition.replace(/^!/u, "");
  if (path === "dialogue.nvl") return negated ? "adv" : "nvl";
  if (negated) return "other";
  if (path === "dialog.visible" || /\.confirm\.visible$/u.test(path)) return "confirm";
  if (path === "input.visible") return "input";
  if (path.startsWith("dialogue.")) return "adv";
  if (/^hud\.(auto|skip|modeState)$/u.test(path)) return "mode";
  if (path === "chapter.title" || path === "music.title") return "notice";
  return "other";
}

/** The role a layer has from its props alone. */
export function derivedRole(node: StudioNode, doc?: StudioDocument): LayerRole {
  if (node.type === "Modal" || node.props.modalCapture === true) return "modal";
  const condition = layerCondition(node, doc);
  if (condition) {
    if (condition.replace(/^!/u, "") === "dialogue.nvl") return "swap";
    const siblings = doc ? topLayers(doc) : [];
    if (siblings.some((other) => other !== node && layerCondition(other, doc) === negate(condition))) return "swap";
    // Shown by a Story variable (a badge once a flag is set, a counter while it is above 0): part of the HUD, as a meter is.
    if (condition.replace(/^!/u, "").startsWith("vars.")) return "base";
    return "overlay";
  }
  const section = layerSection(node, doc);
  if (section === "choices" || section === "mode" || section === "notice") return "overlay";
  return "base";
}

export interface RoleInfo {
  role: LayerRole;
  /** Set by the author (kept in the layout), not derived. */
  explicit: boolean;
}

export function layerRole(node: StudioNode, doc?: StudioDocument): RoleInfo {
  const set = node.editor?.role;
  if (set && layerRoles.includes(set)) return {role: set, explicit: true};
  return {role: derivedRole(node, doc), explicit: false};
}

/** Roles a node can take: a Modal always captures. */
export function allowedRoles(node: StudioNode): readonly LayerRole[] {
  return node.type === "Modal" ? ["modal"] : layerRoles;
}

/** The sibling a swap layer is shown instead of. */
export function swapPartner(node: StudioNode, doc: StudioDocument): StudioNode | null {
  const condition = layerCondition(node, doc);
  if (!condition) return null;
  return topLayers(doc).find((other) => other !== node && layerCondition(other, doc) === negate(condition)) ?? null;
}

// Bands --------------------------------------------------------------------------------

/** Where a layer belongs in the stack: higher bands paint over lower ones. */
export function roleBand(role: LayerRole, node: StudioNode, doc?: StudioDocument): number {
  if (role === "base" || role === "swap") return 0;
  if (role === "overlay") return 1;
  // The Player's own confirmation goes over every other dialog.
  return systemConfirms.has(nodeName(node)) || layerCondition(node, doc) === "dialog.visible" ? 3 : 2;
}

export function layerBand(node: StudioNode, doc?: StudioDocument): number {
  return roleBand(layerRole(node, doc).role, node, doc);
}

export interface BandIssue {
  nodeId: string;
  name: string;
  role: LayerRole;
  band: number;
  /** Layers painted above it that belong lower in the stack. */
  over: {nodeId: string; name: string; role: LayerRole}[];
}

/**
 * Layers out of their band. Each conflict (a higher band painted under a
 * lower one) is put on the layer in the most conflicts, so a layer dragged
 * to the wrong place is the one reported, not everything it passed.
 */
export function bandIssues(doc: StudioDocument): BandIssue[] {
  const layers = topLayers(doc);
  const bands = layers.map((node) => layerBand(node, doc));
  const pairs: [number, number][] = [];
  for (let low = 0; low < layers.length; low += 1) {
    for (let high = low + 1; high < layers.length; high += 1) if (bands[low]! > bands[high]!) pairs.push([low, high]);
  }
  const blamed = new Map<number, Set<number>>();
  let open = pairs;
  while (open.length > 0) {
    const counts = new Map<number, number>();
    for (const [a, b] of open) {
      counts.set(a, (counts.get(a) ?? 0) + 1);
      counts.set(b, (counts.get(b) ?? 0) + 1);
    }
    // Most conflicts first; on a tie the higher band (a dialog under the window, not the window over it).
    const [worst] = [...counts.entries()].sort((x, y) => y[1] - x[1] || bands[y[0]]! - bands[x[0]]! || x[0] - y[0])[0]!;
    const others = new Set(open.filter(([a, b]) => a === worst || b === worst).map(([a, b]) => (a === worst ? b : a)));
    blamed.set(worst, others);
    open = open.filter(([a, b]) => a !== worst && b !== worst);
  }
  return [...blamed.entries()].sort((a, b) => a[0] - b[0]).map(([index, others]) => {
    const node = layers[index]!;
    return {
      nodeId: node.id, name: nodeName(node), role: layerRole(node, doc).role, band: bands[index]!,
      over: [...others].sort((a, b) => a - b).map((other) => ({nodeId: layers[other]!.id, name: nodeName(layers[other]!), role: layerRole(layers[other]!, doc).role})),
    };
  });
}

/** The paint index (among the other layers) closest to where `id` is that fits its band. */
export function bandPlace(doc: StudioDocument, id: string): number | null {
  const layers = topLayers(doc);
  const at = layers.findIndex((node) => node.id === id);
  if (at < 0) return null;
  const band = layerBand(layers[at]!, doc);
  const others = layers.filter((node) => node.id !== id).map((node) => layerBand(node, doc));
  let best = at;
  let bestCost = Infinity;
  for (let place = 0; place <= others.length; place += 1) {
    const cost = others.slice(0, place).filter((other) => other > band).length + others.slice(place).filter((other) => other < band).length;
    if (cost < bestCost || (cost === bestCost && Math.abs(place - at) < Math.abs(best - at))) {
      best = place;
      bestCost = cost;
    }
  }
  return best;
}

/** Moves layer `id` back into its band (one step; the document unchanged when it fits). */
export function putInBand(doc: StudioDocument, id: string): StudioDocument {
  const place = bandPlace(doc, id);
  const layers = topLayers(doc);
  const at = layers.findIndex((node) => node.id === id);
  if (place === null) return doc;
  const moved = layers[at]!;
  const rest = layers.filter((node) => node.id !== id);
  let next = place === at ? layers : [...rest.slice(0, place), moved, ...rest.slice(place)];
  // Other layers out of their band would leave this one blamed (C5: the warning stayed after 放回層級):
  // every layer goes into its band, keeping their order within it.
  const bands = new Map(next.map((node) => [node.id, layerBand(node, doc)] as const));
  next = next.map((node, index) => ({node, index})).sort((a, b) => bands.get(a.node.id)! - bands.get(b.node.id)! || a.index - b.index).map((entry) => entry.node);
  if (next.every((node, index) => node === layers[index])) return doc;
  const root = layerRoot(doc);
  if (!root) return {...doc, nodes: next};
  return {...doc, nodes: [{...root, children: next}]};
}

/** Where a new layer with `band` goes: over every layer of its band or below, under the rest. */
export function bandInsertIndex(doc: StudioDocument, band: number): number {
  const layers = topLayers(doc);
  // Under the first layer of a higher band, even when a later one of a lower band is out of place (C5).
  const higher = layers.findIndex((node) => layerBand(node, doc) > band);
  if (higher >= 0) return higher;
  return layers.length;
}

// What a role implies -----------------------------------------------------------------------

/** The SDK Modal's default backdrop. */
export const defaultBackdrop = "#00000099";

function fillsScreen(node: StudioNode, doc?: StudioDocument): boolean {
  if (node.props.fill === true) return true;
  const size = node.props.size;
  return !!doc && Array.isArray(size) && size[0] === doc.scene.width && size[1] === doc.scene.height;
}

/**
 * The props a role keeps consistent on the layer's container:
 *   overlay      mouseFilter Ignore, so only its buttons take clicks
 *   base, swap   never Stop, so empty clicks advance; no modalCapture
 *   modal        modalCapture (a Modal already captures), and not Ignore
 */
export function roleProps(node: StudioNode, role: LayerRole): Props {
  const props: Props = {...node.props};
  const authored = props.mouseFilter;
  if (role === "overlay") {
    props.mouseFilter = "Ignore";
    delete props.modalCapture;
  } else if (role === "base" || role === "swap") {
    delete props.modalCapture;
    if (authored === "Stop" || (authored === undefined && defaultMouseFilter(node) === "Stop")) props.mouseFilter = defaultMouseFilter(node) === "Stop" ? "Pass" : undefined;
  } else {
    if (node.type !== "Modal") props.modalCapture = true;
    if (authored === "Ignore") delete props.mouseFilter;
  }
  return compact(props);
}

/** The props a role sets once, when it is chosen: a dim backdrop behind a full-screen dialog without one. */
function roleExtras(node: StudioNode, role: LayerRole, doc?: StudioDocument): Props {
  if (role !== "modal" || node.type === "Modal" || !fillsScreen(node, doc)) return {};
  const style = record(node.props.style) ?? {};
  if (style.backgroundColor !== undefined || style.background !== undefined) return {};
  return {style: {...style, backgroundColor: defaultBackdrop} as JsonValue};
}

/** Props of the layer that differ from what its role implies. */
export function roleDrift(node: StudioNode, role: LayerRole): string[] {
  const wanted = roleProps(node, role);
  return ["mouseFilter", "modalCapture"].filter((key) => JSON.stringify(wanted[key]) !== JSON.stringify(node.props[key]));
}

/** Whether the layer's container takes clicks that should go through (the effective filter). */
export function blocksEmptyClicks(node: StudioNode): boolean {
  return mouseFilterOf(node) === "Stop";
}

/**
 * Sets the layer's role (null: back to the derived one) and applies the
 * props it implies, in one change.
 */
export function applyRole(doc: StudioDocument, id: string, role: LayerRole | null): StudioDocument {
  const map = (nodes: StudioNode[]): StudioNode[] => {
    let changed = false;
    const next = nodes.map((node) => {
      if (node.id === id) {
        changed = true;
        const editor = compact({...node.editor, role: role ?? undefined});
        const effective = role ?? derivedRole({...node, editor: undefined}, doc);
        let props = role ? compact({...roleProps(node, effective), ...roleExtras(node, effective, doc)}) : node.props;
        // Leaving the modal role takes back the backdrop it gave.
        const style = record(props.style);
        if (role && role !== "modal" && layerRole(node, doc).role === "modal" && style?.backgroundColor === defaultBackdrop) {
          const rest = {...style};
          delete rest.backgroundColor;
          props = compact({...props, style: Object.keys(rest).length > 0 ? rest : undefined});
        }
        return {...node, props, editor: Object.values(editor).some(Boolean) ? editor : undefined};
      }
      const children = map(node.children);
      if (children !== node.children) {
        changed = true;
        return {...node, children};
      }
      return node;
    });
    return changed ? next : nodes;
  };
  const nodes = map(doc.nodes);
  return nodes === doc.nodes ? doc : {...doc, nodes};
}
