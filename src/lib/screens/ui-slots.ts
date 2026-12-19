// UI slots (engine 81876838, docs/ui-reference.md "UI slots"): named places
// on a screen where the project or an extension adds controls without
// replacing the screen. A place is a node named `slot:<place>` (an HBox or
// VBox) on the screen of `<route>`; the controls are a small screen of their
// own whose top-level nodes go into the place, listed in prismatix.json
// `uiSlots` ({slot: "hud.corner", screen: "Content/UI/Slots/HudCorner.tsx"}).
// The stock screens have four places (stockUiSlots); a screen the Studio
// made from a preset gets the same places, and any screen may mark its own.
//
// No React or app imports: node tests run it.

import {stockUiSlots, uiSlotPattern, type StockUiSlot} from "../story/sdk/ui-slots.js";
import type {ProjectManifest} from "../project/types.ts";
import {allNames, emptyDocument, mapNode, newId, pair, record, uniqueName, walk, type JsonValue, type StudioDocument, type StudioNode} from "./model.ts";
import {findMenuRow} from "./menu-row.ts";
import {bandIssues} from "./layer-roles.ts";

export {stockUiSlots, uiSlotPattern, type StockUiSlot};

export type SlotLocale = "zh-TW" | "zh-CN" | "ja" | "en";

/** The Studio's language as a place label's language. */
export function slotLocale(locale: string): SlotLocale {
  return locale === "zh-CN" || locale === "ja" || locale === "en" ? locale : "zh-TW";
}

/** A place's own name, the part after the route: lower-case words joined by "-". */
export const placePattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

const containerPrefix = "slot:";

/** "slot:corner" -> "corner"; null for any other name. */
export function placeOfName(name: unknown): string | null {
  if (typeof name !== "string" || !name.startsWith(containerPrefix)) return null;
  const place = name.slice(containerPrefix.length);
  return placePattern.test(place) ? place : null;
}

export function containerName(place: string): string {
  return `${containerPrefix}${place}`;
}

/** "hud.corner" -> {route: "hud", place: "corner"}. */
export function splitSlot(slot: string): {route: string; place: string} | null {
  if (!uiSlotPattern.test(slot)) return null;
  const at = slot.lastIndexOf(".");
  return {route: slot.slice(0, at), place: slot.slice(at + 1)};
}

export function stockSlot(slot: string): StockUiSlot | undefined {
  return stockUiSlots.find((item) => item.id === slot);
}

/** A place on a screen: a stock one (labelled by the engine) or one the screen marks itself. */
export interface SlotPlace {
  slot: string;
  route: string;
  place: string;
  stock?: StockUiSlot;
  /** The screen has the `slot:<place>` node (a stock screen always has its own). */
  marked: boolean;
  /** The `slot:<place>` node, when the screen has one. */
  nodeId?: string;
  direction: "row" | "column";
}

/** The places a screen offers: the stock ones of its route, then the ones it marks (`slot:<place>` nodes). */
export function placesOf(route: string, doc: StudioDocument | null): SlotPlace[] {
  const marked = new Map<string, StudioNode>();
  if (doc) walk(doc.nodes, (node) => {
    const place = placeOfName(node.props.name);
    if (place && !marked.has(place)) marked.set(place, node);
  });
  const places: SlotPlace[] = stockUiSlots.filter((item) => item.route === route).map((stock) => {
    const place = stock.id.slice(route.length + 1);
    return {slot: stock.id, route, place, stock, marked: !doc || marked.has(place), nodeId: marked.get(place)?.id, direction: stock.direction};
  });
  for (const [place, node] of marked) {
    if (places.some((item) => item.place === place)) continue;
    const slot = `${route}.${place}`;
    if (!uiSlotPattern.test(slot)) continue;
    places.push({slot, route, place, marked: true, nodeId: node.id, direction: node.type === "VBox" ? "column" : "row"});
  }
  return places;
}

/** A place's name for people: the engine's label for a stock place, the author's for their own, else the place's words. */
export function placeLabel(slot: string, locale: SlotLocale, names: Readonly<Record<string, unknown>> = {}): string {
  const own = names[slot];
  if (typeof own === "string" && own.trim()) return own.trim();
  const stock = stockSlot(slot);
  if (stock) return stock.labels[locale];
  return splitSlot(slot)?.place.replaceAll("-", " ") ?? slot;
}

export function placeDescription(slot: string, locale: SlotLocale): string | undefined {
  return stockSlot(slot)?.descriptions[locale];
}

/** The display names the author gave their own places (settings["studio.placeNames"]). */
export function placeNames(manifest: ProjectManifest | null | undefined): Record<string, string> {
  const value = manifest?.settings?.["studio.placeNames"];
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
}

export interface SlotEntry {
  slot: string;
  screen: string;
}

type RawSlotEntry = NonNullable<ProjectManifest["uiSlots"]>[number];

/** Every uiSlots entry as written: the project's screens and the switched-off extension places. */
function rawSlots(manifest: ProjectManifest | null | undefined): RawSlotEntry[] {
  const list = manifest?.uiSlots;
  return Array.isArray(list) ? list.filter((item) => !!item && typeof item === "object") : [];
}

function withRawSlots(manifest: ProjectManifest, list: RawSlotEntry[]): ProjectManifest {
  const next: ProjectManifest = {...manifest};
  if (list.length > 0) next.uiSlots = list;
  else delete next.uiSlots;
  return next;
}

/** The project's own slot screens (prismatix.json `uiSlots`). */
export function projectSlots(manifest: ProjectManifest | null | undefined): SlotEntry[] {
  return rawSlots(manifest).filter((item): item is SlotEntry => typeof (item as SlotEntry).slot === "string" && typeof (item as SlotEntry).screen === "string");
}

export function withSlotEntry(manifest: ProjectManifest, entry: SlotEntry): ProjectManifest {
  if (projectSlots(manifest).some((item) => item.slot === entry.slot && item.screen === entry.screen)) return manifest;
  return withRawSlots(manifest, [...rawSlots(manifest), entry]);
}

export function withoutSlotEntry(manifest: ProjectManifest, entry: SlotEntry): ProjectManifest {
  return withRawSlots(manifest, rawSlots(manifest).filter((item) => !("screen" in item && item.slot === entry.slot && item.screen === entry.screen)));
}

/** Whether the project switched off what `extension` (its manifest id) puts in `slot`. */
export function slotSwitchedOff(manifest: ProjectManifest | null | undefined, slot: string, extension: string): boolean {
  return rawSlots(manifest).some((item) => "off" in item && item.off === true && item.slot === slot && item.extension === extension);
}

/** Switches what `extension` puts in `slot` on or off for this project (a uiSlots `{slot, extension, off: true}` entry). */
export function withSlotSwitched(manifest: ProjectManifest, slot: string, extension: string, on: boolean): ProjectManifest {
  const rest = rawSlots(manifest).filter((item) => !("off" in item && item.slot === slot && item.extension === extension));
  return withRawSlots(manifest, on ? rest : [...rest, {slot, extension, off: true}]);
}

/** What an extension's manifest puts in places (`slots`). */
export function extensionSlots(manifest: unknown): SlotEntry[] {
  const slots = record(manifest)?.slots;
  if (!Array.isArray(slots)) return [];
  return slots.map((item) => record(item)).filter((item): item is Record<string, JsonValue> => !!item && typeof item.slot === "string" && typeof item.screen === "string")
    .map((item) => ({slot: item.slot as string, screen: item.screen as string}));
}

/** Where the Studio keeps a place's controls: Content/UI/Slots/HudCorner.tsx for hud.corner. */
export function slotScreenSource(slot: string): string {
  const stem = slot.split(/[.\-_]/u).filter(Boolean).map((word) => word[0]!.toUpperCase() + word.slice(1)).join("");
  return `Content/UI/Slots/${stem}.tsx`;
}

/** A new screen for a place's controls: no root group, its top-level nodes are what goes into the place. */
export function slotScreenDocument(slot: string, width: number, height: number): StudioDocument {
  const doc = emptyDocument(slotScreenSource(slot).split("/").pop()!.replace(/\.tsx$/u, ""), width, height);
  return {...doc, nodes: []};
}

/**
 * The document with `node` added to a place's controls: after the last one,
 * in a row (a column for a column place), so they also read in order on the
 * Studio's canvas; the place lays them out in the game.
 */
export function addSlotControl(doc: StudioDocument, node: StudioNode, direction: "row" | "column", gap = 16): StudioDocument {
  const name = uniqueName(String(node.props.name ?? node.type), allNames(doc.nodes));
  let along = 0;
  for (const item of doc.nodes) {
    const at = pair(item.props.position) ?? [0, 0];
    const size = pair(item.props.size) ?? [0, 0];
    along = Math.max(along, direction === "row" ? at[0] + size[0] + gap : at[1] + size[1] + gap);
  }
  const position: [number, number] = direction === "row" ? [along, 0] : [0, along];
  return {...doc, nodes: [...doc.nodes, {...node, props: {...node.props, name, position}}]};
}

// A stock place on a screen the Studio made ------------------------------------------

function box(place: string, direction: "row" | "column", position: [number, number], size: [number, number], scale: number, alignEnd: boolean): StudioNode {
  return {
    id: newId(), type: direction === "row" ? "HBox" : "VBox", children: [],
    props: {
      name: containerName(place), position: [Math.round(position[0]), Math.round(position[1])], size: [Math.round(size[0]), Math.round(size[1])],
      mouseFilter: "Ignore",
      runtimeProperties: {separation: Math.round(12 * scale), ...(alignEnd ? {contentAlignment: "End"} : {})},
    },
  };
}

function rootGroup(doc: StudioDocument): StudioNode | undefined {
  return doc.nodes.length === 1 && doc.nodes[0]!.type === "Group" ? doc.nodes[0] : undefined;
}

function insertAfter(doc: StudioDocument, parentId: string | null, afterId: string | null, node: StudioNode): StudioDocument {
  const place = (children: StudioNode[]) => {
    const at = afterId ? children.findIndex((item) => item.id === afterId) : -1;
    return at < 0 ? [...children, node] : [...children.slice(0, at + 1), node, ...children.slice(at + 1)];
  };
  if (parentId === null) return {...doc, nodes: place(doc.nodes)};
  return {...doc, nodes: mapNode(doc.nodes, parentId, (parent) => ({...parent, children: place(parent.children)}))};
}

function parentIdOf(doc: StudioDocument, id: string): string | null | undefined {
  let found: string | null | undefined;
  walk(doc.nodes, (node, parent) => {
    if (node.id === id) found = parent?.id ?? null;
  });
  return found;
}

/** A menu row's extent where it sits: the box holding exactly its buttons, else the buttons themselves. */
function rowExtent(doc: StudioDocument, kind: "quick" | "title"): {parentId: string | null; afterId: string; x: number; y: number; w: number; h: number} | null {
  const row = findMenuRow(doc, kind);
  if (!row) return null;
  let holder: StudioNode | undefined;
  walk(doc.nodes, (node) => {
    if (node.id === row.parentId) holder = node;
  });
  if (holder && holder.children.length > 0 && holder.children.every((child) => row.ids.includes(child.id)) && pair(holder.props.position) && pair(holder.props.size)) {
    const [x, y] = pair(holder.props.position)!;
    const [w, h] = pair(holder.props.size)!;
    const parentId = parentIdOf(doc, holder.id);
    if (parentId !== undefined) return {parentId, afterId: holder.id, x, y, w, h};
  }
  const buttons = (holder?.children ?? doc.nodes).filter((node) => row.ids.includes(node.id));
  if (buttons.length === 0) return null;
  const rects = buttons.map((node) => [...(pair(node.props.position) ?? [0, 0]), ...(pair(node.props.size) ?? [0, 0])] as [number, number, number, number]);
  const x = Math.min(...rects.map((rect) => rect[0]));
  const y = Math.min(...rects.map((rect) => rect[1]));
  return {parentId: row.parentId, afterId: buttons.at(-1)!.id, x, y, w: Math.max(...rects.map((rect) => rect[0] + rect[2])) - x, h: Math.max(...rects.map((rect) => rect[1] + rect[3])) - y};
}

/** Where a stock place goes on a screen without it: beside what the engine's own screen puts it next to. */
function stockPlaceNode(doc: StudioDocument, stock: StockUiSlot): {parentId: string | null; afterId: string | null; node: StudioNode; doc?: StudioDocument} {
  const width = doc.scene.width;
  const height = doc.scene.height;
  const scale = Math.min(width / 1920, height / 1080);
  const gap = Math.round(16 * scale);
  const root = rootGroup(doc);
  const rootId = root?.id ?? null;
  const place = stock.id.slice(stock.route.length + 1);
  if (stock.id === "hud.quick-menu") {
    // Left of the quick menu, as tall as it, growing to the left.
    const row = rowExtent(doc, "quick");
    if (row) {
      const w = Math.round(260 * scale);
      return {parentId: row.parentId, afterId: row.afterId, node: box(place, "row", [row.x - gap - w, row.y], [w, row.h], scale, true)};
    }
  }
  if (stock.id === "title.menu") {
    // Under the menu, as wide as it.
    const row = rowExtent(doc, "title");
    const menu = findMenuRow(doc, "title");
    if (row && menu && menu.direction === "down") {
      // A column menu goes on: the place continues it, one button further down, spaced as its buttons are.
      const buttons: StudioNode[] = [];
      walk(doc.nodes, (node) => {
        if (menu.ids.includes(node.id)) buttons.push(node);
      });
      const tops = buttons.map((node) => pair(node.props.position)?.[1] ?? 0).sort((a, b) => a - b);
      const itemH = pair(buttons[0]?.props.size)?.[1] ?? Math.round(64 * scale);
      const sep = tops.length > 1 ? Math.max(0, tops[1]! - tops[0]! - itemH) : gap;
      const margin = Math.round(24 * scale);
      // Room for one more button on screen: the menu moves up when it has none.
      const need = row.y + row.h + sep + itemH + margin - height;
      let moved = doc;
      let y = row.y + row.h + sep;
      if (need > 0) {
        const holder = row.afterId !== buttons.at(-1)?.id ? row.afterId : null;
        const shift = (node: StudioNode): StudioNode => {
          const at = pair(node.props.position);
          return at ? {...node, props: {...node.props, position: [at[0], at[1] - need]}} : node;
        };
        moved = holder ? {...doc, nodes: mapNode(doc.nodes, holder, shift)} : buttons.reduce((next, button) => ({...next, nodes: mapNode(next.nodes, button.id, shift)}), doc);
        y -= need;
      }
      const node = box(place, "column", [row.x, y], [row.w, itemH * 2 + sep], scale, false);
      node.props.runtimeProperties = {separation: sep};
      return {parentId: row.parentId, afterId: row.afterId, node, doc: moved};
    }
    if (row) {
      const across = row.w > row.h * 2.5;
      const h = Math.round((across ? row.h : Math.min(row.h, 64 * scale)) * 2 + gap);
      const w = across ? Math.round(Math.min(row.w, 480 * scale)) : row.w;
      const x = across ? Math.round(row.x + (row.w - w) / 2) : row.x;
      return {parentId: row.parentId, afterId: row.afterId, node: box(place, "column", [x, row.y + row.h + gap], [w, h], scale, false)};
    }
  }
  if (stock.id === "settings.extra") {
    // Under the sliders on the left.
    const left: StudioNode[] = [];
    let parentId: string | null | undefined;
    walk(doc.nodes, (node, parent) => {
      const at = pair(node.props.position);
      if (node.type === "Slider" && at && at[0] < width / 2 && (parentId === undefined || parentId === (parent?.id ?? null))) {
        parentId = parent?.id ?? null;
        left.push(node);
      }
    });
    if (left.length > 0 && parentId !== undefined) {
      const siblings = parentId === null ? doc.nodes : (() => {
        let found: StudioNode[] = [];
        walk(doc.nodes, (node) => {
          if (node.id === parentId) found = node.children;
        });
        return found;
      })();
      const bottom = Math.max(...left.map((node) => pair(node.props.position)![1] + (pair(node.props.size)?.[1] ?? 0)));
      const top = Math.min(...left.map((node) => pair(node.props.position)![1]));
      const right = Math.max(...left.map((node) => pair(node.props.position)![0] + (pair(node.props.size)?.[0] ?? 0)));
      // The labels in front of the sliders start the column.
      const x = Math.min(...siblings.filter((node) => {
        const at = pair(node.props.position);
        return at && at[0] < width / 2 && at[1] >= top - 1 && at[1] <= bottom;
      }).map((node) => pair(node.props.position)![0]));
      return {parentId, afterId: left.at(-1)!.id, node: box(place, "column", [x, bottom + gap * 2], [right - x, Math.round(180 * scale)], scale, false)};
    }
    return {parentId: rootId, afterId: null, node: box(place, "column", [Math.round(150 * scale), Math.round(height * 0.55)], [Math.round(760 * scale), Math.round(180 * scale)], scale, false)};
  }
  if (stock.id === "hud.corner" || stock.direction === "row") {
    const w = Math.round(560 * scale);
    const h = Math.round(56 * scale);
    // Over everything else on the HUD (a later layer), out of the way of the message window.
    return {parentId: rootId, afterId: null, node: box(place, "row", [width - Math.round(40 * scale) - w, Math.round(32 * scale)], [w, h], scale, true)};
  }
  return {parentId: rootId, afterId: null, node: box(place, stock.direction, [Math.round(width / 2 - 240 * scale), Math.round(height / 2)], [Math.round(480 * scale), Math.round(180 * scale)], scale, false)};
}

/** The screen with the place `slot` marked (a no-op when it has it); null for a place the Studio cannot place. */
/** What a control added to a place looks like on its screen: a button of the row it joins (the quick menu, the title menu), else the screen's first button. */
const lookSkip = new Set(["name", "position", "text", "textKey", "action", "accessibilityLabel", "accessibilityDescription", "accessibilityFocusOrder",
  "visibleWhen", "enabledWhen", "bindings", "anchor", "id"]);
export function placeLook(doc: StudioDocument, slot: string): {type: StudioNode["type"]; props: Record<string, JsonValue>} | null {
  const parts = splitSlot(slot);
  if (!parts) return null;
  const row = parts.route === "title" ? findMenuRow(doc, "title") : parts.route === "hud" ? findMenuRow(doc, "quick") : null;
  let sample: StudioNode | undefined;
  walk(doc.nodes, (node) => {
    if (sample || (node.type !== "Button" && node.type !== "TextureButton")) return;
    if (!row || row.ids.includes(node.id)) sample = node;
  });
  if (!sample) return null;
  return {type: sample.type, props: Object.fromEntries(Object.entries(sample.props).filter((entry): entry is [string, JsonValue] => !lookSkip.has(entry[0]) && entry[1] !== undefined))};
}

export function withPlace(doc: StudioDocument, slot: string): {document: StudioDocument; id: string} | null {
  const parts = splitSlot(slot);
  if (!parts) return null;
  let existing: string | undefined;
  walk(doc.nodes, (node) => {
    if (placeOfName(node.props.name) === parts.place) existing = node.id;
  });
  if (existing) return {document: doc, id: existing};
  const stock = stockSlot(slot);
  if (!stock) return null;
  const {parentId, afterId, node, doc: moved} = stockPlaceNode(doc, stock);
  let document = insertAfter(moved ?? doc, parentId, afterId, node);
  // A top-level place stays in its band: under the modal layers (a dialog covers it, as it covers the quick menu).
  if (parentId === null || parentId === rootGroup(doc)?.id) {
    const base = moved ?? doc;
    const before = bandIssues(base).length;
    const siblings = parentId === null ? base.nodes : rootGroup(base)!.children;
    const at = (index: number): StudioDocument => {
      const place = (children: StudioNode[]) => [...children.slice(0, index), node, ...children.slice(index)];
      return parentId === null ? {...base, nodes: place(base.nodes)} : {...base, nodes: mapNode(base.nodes, parentId, (parent) => ({...parent, children: place(parent.children)}))};
    };
    for (let index = siblings.length; index >= 0 && bandIssues(document).length > before; index -= 1) document = at(index);
  }
  return {document, id: node.id};
}

/** A screen made from a preset, with the places the engine's own screen of that route has. */
export function withStockPlaces(doc: StudioDocument, route: string | null | undefined): StudioDocument {
  if (!route) return doc;
  let next = doc;
  for (const stock of stockUiSlots.filter((item) => item.route === route)) next = withPlace(next, stock.id)?.document ?? next;
  return next;
}

/** A new place of the author's own on a screen ("place-1", "place-2"…), a row at `position`. */
export function newPlaceNode(doc: StudioDocument, position: [number, number], direction: "row" | "column" = "row"): StudioNode {
  const taken = new Set<string>();
  walk(doc.nodes, (node) => {
    const place = placeOfName(node.props.name);
    if (place) taken.add(place);
  });
  let index = 1;
  while (taken.has(`place-${index}`)) index += 1;
  const scale = Math.min(doc.scene.width / 1920, doc.scene.height / 1080);
  return box(`place-${index}`, direction, position, direction === "row" ? [Math.round(480 * scale), Math.round(64 * scale)] : [Math.round(320 * scale), Math.round(240 * scale)], scale, false);
}

/** A place's controls to draw on its host screen: the top-level nodes of the project's screen for `slot`. */
export interface PlaceContent {
  slot: string;
  nodes: readonly StudioNode[];
}

/** Id prefix of a place's controls drawn on the host screen (never stored; locked on the canvas). */
export const placedPrefix = "placed:";

function placedCopy(node: StudioNode, prefix: string): StudioNode {
  return {...node, id: `${prefix}${node.id}`, editor: {...node.editor, locked: true}, children: node.children.map((child) => placedCopy(child, prefix))};
}

/**
 * The host screen as the game shows it: each place of `route` with the
 * project's controls for it inside (as the engine puts a slot screen's
 * top-level nodes into the place). For drawing only: the copies are locked
 * and their ids start with placedPrefix, so the canvas never selects them.
 */
export function withPlaceContent(doc: StudioDocument, route: string | null | undefined, contents: readonly PlaceContent[]): StudioDocument {
  if (!route) return doc;
  let nodes = doc.nodes;
  let changed = false;
  for (const [index, content] of contents.entries()) {
    const parts = splitSlot(content.slot);
    if (!parts || parts.route !== route || content.nodes.length === 0) continue;
    let target: string | undefined;
    walk(nodes, (node) => {
      if (!target && placeOfName(node.props.name) === parts.place) target = node.id;
    });
    if (!target) continue;
    const prefix = `${placedPrefix}${index}:`;
    nodes = mapNode(nodes, target, (place) => ({...place, children: [...place.children, ...content.nodes.map((node) => placedCopy(node, prefix))]}));
    changed = true;
  }
  return changed ? {...doc, nodes} : doc;
}
