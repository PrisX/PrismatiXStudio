// A row of menu buttons (the HUD's quick menu, the title menu) as one thing
// to edit (C8): its buttons in order, reordered, added and removed, each
// with its action, and laid out again with even spacing so no two overlap.
// A row is found from any of its buttons: siblings of the same kind that
// line up across (same top) or down (same left). Buttons placed by a box
// (HBox/VBox) are reordered as children; free ones get new positions.
//
// No React or app imports: node tests run it.

import {mapNode, newId, nodeName, pair, record, uniqueName, allNames, type JsonValue, type StudioDocument, type StudioNode} from "./model.ts";
import {estimateText} from "./resolve.ts";

export interface MenuRow {
  /** The node holding the buttons. */
  parentId: string | null;
  /** The buttons in their order on screen. */
  ids: string[];
  direction: "across" | "down";
  /** Placed by an HBox/VBox (reorder children) rather than by position. */
  flow: boolean;
}

const buttonTypes = new Set(["Button", "TextureButton"]);

function children(doc: StudioDocument, parentId: string | null): StudioNode[] {
  if (parentId === null) return doc.nodes;
  let found: StudioNode[] = [];
  const visit = (nodes: readonly StudioNode[]) => {
    for (const node of nodes) {
      if (node.id === parentId) found = node.children;
      else visit(node.children);
    }
  };
  visit(doc.nodes);
  return found;
}

function parentOf(doc: StudioDocument, id: string): StudioNode | null | undefined {
  let found: StudioNode | null | undefined;
  const visit = (nodes: readonly StudioNode[], parent: StudioNode | null) => {
    for (const node of nodes) {
      if (node.id === id) found = parent;
      else visit(node.children, node);
    }
  };
  visit(doc.nodes, null);
  return found;
}

const position = (node: StudioNode) => pair(node.props.position) ?? [0, 0];
const size = (node: StudioNode) => pair(node.props.size) ?? [100, 40];

/** The menu row `id` belongs to (null: a lone button). */
export function menuRowOf(doc: StudioDocument, id: string): MenuRow | null {
  const parent = parentOf(doc, id);
  if (parent === undefined) return null;
  const siblings = children(doc, parent?.id ?? null);
  const self = siblings.find((node) => node.id === id);
  if (!self || !buttonTypes.has(self.type)) return null;
  const flowType = parent?.type === "HBox" ? "across" : parent?.type === "VBox" ? "down" : null;
  // A picture button and a captioned one added beside it are one row.
  const buttons = siblings.filter((node) => buttonTypes.has(node.type));
  if (flowType) return buttons.length >= 2 ? {parentId: parent!.id, ids: buttons.map((node) => node.id), direction: flowType, flow: true} : null;
  const [x, y] = position(self);
  const [, h] = size(self);
  const across = buttons.filter((node) => Math.abs(position(node)[1] - y) <= Math.max(4, h * 0.25));
  const down = buttons.filter((node) => Math.abs(position(node)[0] - x) <= 4);
  const row = across.length >= down.length ? across : down;
  if (row.length < 2) return null;
  const direction = row === across ? "across" : "down";
  const sorted = [...row].sort((a, b) => (direction === "across" ? position(a)[0] - position(b)[0] : position(a)[1] - position(b)[1]));
  return {parentId: parent?.id ?? null, ids: sorted.map((node) => node.id), direction, flow: false};
}

function withChildren(doc: StudioDocument, parentId: string | null, update: (nodes: StudioNode[]) => StudioNode[]): StudioDocument {
  if (parentId === null) return {...doc, nodes: update(doc.nodes)};
  return {...doc, nodes: mapNode(doc.nodes, parentId, (node) => ({...node, children: update(node.children)}))};
}

/** Where a node is on screen: its position plus its parents'. */
function screenAt(doc: StudioDocument, id: string): [number, number] | null {
  let found: [number, number] | null = null;
  const visit = (nodes: readonly StudioNode[], x: number, y: number) => {
    for (const node of nodes) {
      const [dx, dy] = node.props.fill === true ? [0, 0] : position(node);
      if (node.id === id) found = [x + dx, y + dy];
      else visit(node.children, x + dx, y + dy);
    }
  };
  visit(doc.nodes, 0, 0);
  return found;
}

/**
 * The row's buttons laid out again in `order`: from where the first one
 * starts, each the width (or height) of the widest, with at least `gap`
 * between them, so none overlaps another. Buttons set edge to edge (a strip
 * of words) stay so. A row in the right (or lower) half of the screen keeps
 * its end when a button is added or taken away: it grows toward the left
 * (or up), and what sat just before it moves along.
 */
export function layoutRow(doc: StudioDocument, row: MenuRow, order: readonly string[] = row.ids, gap?: number, keepEnd?: number): StudioDocument {
  const siblings = children(doc, row.parentId);
  const byId = new Map(siblings.map((node) => [node.id, node] as const));
  const buttons = order.map((id) => byId.get(id)).filter((node): node is StudioNode => !!node);
  if (row.flow) {
    // A box places them: only the order changes.
    return withChildren(doc, row.parentId, (nodes) => {
      const rest = nodes.filter((node) => !order.includes(node.id));
      const firstAt = nodes.findIndex((node) => order.includes(node.id));
      const at = firstAt < 0 ? rest.length : Math.min(firstAt, rest.length);
      return [...rest.slice(0, at), ...buttons, ...rest.slice(at)];
    });
  }
  const original = row.ids.map((id) => byId.get(id)).filter((node): node is StudioNode => !!node);
  if (buttons.length === 0) return doc;
  const start = original.length > 0 ? Math.min(...original.map((node) => position(node)[row.direction === "across" ? 0 : 1])) : position(buttons[0]!)[row.direction === "across" ? 0 : 1];
  const cross = position(original[0] ?? buttons[0]!)[row.direction === "across" ? 1 : 0];
  const extent = Math.max(...buttons.map((node) => size(node)[row.direction === "across" ? 0 : 1]));
  // The gap the row had (its smallest), else a fifth of a button, never less than 8.
  let spacing = gap;
  if (spacing === undefined) {
    const sorted = [...original].sort((a, b) => position(a)[row.direction === "across" ? 0 : 1] - position(b)[row.direction === "across" ? 0 : 1]);
    const gaps = sorted.slice(1).map((node, index) => {
      const previous = sorted[index]!;
      const axis = row.direction === "across" ? 0 : 1;
      return position(node)[axis] - (position(previous)[axis] + size(previous)[axis]);
    }).filter((value) => value >= 0);
    spacing = gaps.length > 0 ? Math.min(...gaps) : Math.round(extent / 5);
  }
  spacing = spacing === 0 && original.length > 1 ? 0 : Math.max(8, spacing);
  const axis = row.direction === "across" ? 0 : 1;
  let first = start;
  const span = buttons.length * extent + (buttons.length - 1) * spacing;
  const parentAt = row.parentId ? screenAt(doc, row.parentId) : [0, 0] as [number, number];
  // A button added or taken away (keepEnd: where the row ended before) in a row in the far half of the screen: it keeps its end.
  if (keepEnd !== undefined && (parentAt?.[axis] ?? 0) + keepEnd > (axis === 0 ? doc.scene.width : doc.scene.height) / 2) first = keepEnd - span;
  const placed = new Map<string, [number, number]>();
  buttons.forEach((node, index) => {
    const along = Math.round(first + index * (extent + spacing!));
    placed.set(node.id, row.direction === "across" ? [along, cross] : [cross, along]);
  });
  const laid = withChildren(doc, row.parentId, (nodes) => nodes.map((node) => {
    const at = placed.get(node.id);
    if (!at) return node;
    const [w, h] = size(node);
    return {...node, props: {...node.props, position: at, size: row.direction === "across" ? [extent, h] : [w, extent]}};
  }));
  // A group holding the row grows to hold every button, so the last one is not outside it (and clipped or unclickable).
  if (row.parentId === null) return first < start ? moveBefore(laid, null, row.ids, start, first, axis) : laid;
  const end = Math.round(first + span);
  const before = Math.min(0, Math.round(first));
  let grownDoc: StudioDocument = {...laid, nodes: mapNode(laid.nodes, row.parentId, (parent) => {
    const box = pair(parent.props.size);
    if (!box || parent.props.fill === true) return parent;
    if (box[axis] >= end && before === 0) return parent;
    // Grown toward the start: the group starts earlier by as much, its buttons stay where they are on screen.
    const length = Math.max(box[axis], end) - before;
    const grown: [number, number] = axis === 0 ? [length, box[1]] : [box[0], length];
    if (before === 0) return {...parent, props: {...parent.props, size: grown}};
    const at = position(parent);
    const moved: [number, number] = axis === 0 ? [at[0] + before, at[1]] : [at[0], at[1] + before];
    return {...parent, props: {...parent.props, size: grown, position: moved}, children: parent.children.map((child) => {
      const p = pair(child.props.position);
      if (!p || child.props.fill === true) return child;
      return {...child, props: {...child.props, position: axis === 0 ? [p[0] - before, p[1]] : [p[0], p[1] - before]}};
    })};
  })};
  if (before < 0) {
    const holder = parentOf(grownDoc, row.parentId);
    if (holder !== undefined) {
      const parent = children(grownDoc, holder?.id ?? null).find((node) => node.id === row.parentId)!;
      const parentStart = position(parent)[axis] - before;
      grownDoc = moveBefore(grownDoc, holder?.id ?? null, [row.parentId], parentStart, parentStart + before, axis);
    }
  }
  return grownDoc;
}

/**
 * What sits just before a row that grew toward its start (a place for an
 * extension's buttons beside the quick menu) moves along by as much, so the
 * row does not come over it: siblings in the same band, wholly before where
 * the row started and now overlapping it.
 */
function moveBefore(doc: StudioDocument, parentId: string | null, rowIds: readonly string[], oldStart: number, newStart: number, axis: 0 | 1): StudioDocument {
  const delta = newStart - oldStart;
  if (delta >= 0) return doc;
  const siblings = children(doc, parentId);
  const row = siblings.filter((node) => rowIds.includes(node.id));
  if (row.length === 0) return doc;
  const cross = 1 - axis;
  const top = Math.min(...row.map((node) => position(node)[cross]));
  const bottom = Math.max(...row.map((node) => position(node)[cross] + size(node)[cross]));
  const moving = new Set(siblings.filter((node) => {
    if (rowIds.includes(node.id) || node.props.fill === true || !pair(node.props.position) || !pair(node.props.size)) return false;
    const at = position(node);
    const extent = size(node);
    const inBand = at[cross] < bottom && at[cross] + extent[cross] > top;
    const end = at[axis] + extent[axis];
    return inBand && end <= oldStart && end > newStart;
  }).map((node) => node.id));
  if (moving.size === 0) return doc;
  return withChildren(doc, parentId, (nodes) => nodes.map((node) => {
    if (!moving.has(node.id)) return node;
    const at = position(node);
    return {...node, props: {...node.props, position: axis === 0 ? [at[0] + delta, at[1]] : [at[0], at[1] + delta]}};
  }));
}

/** The row with a new button (a copy of the last one's look) running `action`, laid out again. */
export function addRowButton(doc: StudioDocument, row: MenuRow, text: string, action: {id: string; arguments?: Record<string, JsonValue>}): {document: StudioDocument; id: string} {
  const siblings = children(doc, row.parentId);
  const last = siblings.find((node) => node.id === row.ids.at(-1));
  if (!last) return {document: doc, id: ""};
  // Named for what it is, not after the button it copies (a copy of QuickHide that opens a screen is no QuickHide).
  const base = action.id === "screen.open" && typeof action.arguments?.argument === "string" && /^[A-Za-z][A-Za-z0-9_-]*$/u.test(action.arguments.argument)
    ? `Open${action.arguments.argument[0]!.toUpperCase()}${action.arguments.argument.slice(1).replace(/[-_]+(\w)/gu, (_m, char: string) => char.toUpperCase())}`
    : "MenuButton";
  const name = uniqueName(base, allNames(doc.nodes));
  const actionValue = {id: action.id, arguments: action.arguments ?? {}};
  // A row of picture-only buttons (a quick menu of icons) cannot show a caption on a copy of another button's
  // icon: the new one is a round button with its words in the row's size, so it reads as what it opens.
  const iconOnly = last.type === "TextureButton" && !(typeof last.props.text === "string" && last.props.text.trim());
  const [w, h] = size(last);
  const copy: StudioNode = iconOnly
    ? {id: newId(), type: "Button", children: [], props: {
      name, position: last.props.position, size: [w, h], text, action: actionValue, focusMode: "All",
      fontSize: Math.max(12, Math.round(Math.min(h * 0.34, (w * 0.8) / Math.max(1, [...text].length)))),
      ...(typeof last.props.hoverScale === "number" ? {hoverScale: last.props.hoverScale} : {}),
      style: {backgroundColor: "#FFFFFFE6", hoverBackgroundColor: "#FFFFFFFF", cornerRadius: Math.round(Math.min(w, h) / 2), textColor: "#4A3A44FF", hoverTextColor: "#000000FF", borderWidth: 1, borderColor: "#0000001A"},
    }}
    : {...structuredClone(last), id: newId(), children: [], props: {...structuredClone(last.props), name, text, action: actionValue}};
  // Words longer than the button they copy are set smaller to fit it (never under 12 px).
  if (!iconOnly && typeof copy.props.fontSize === "number") {
    const room = w - 8;
    const font = copy.props.fontSize;
    if (estimateText(text, font).w - 4 > room) copy.props.fontSize = Math.max(12, Math.floor((font * room) / Math.max(1, estimateText(text, font).w - 4)));
  }
  delete copy.props.textKey;
  delete copy.props.accessibilityLabel;
  copy.props.accessibilityLabel = text;
  const inserted = withChildren(doc, row.parentId, (nodes) => {
    const at = nodes.findIndex((node) => node.id === last.id);
    return [...nodes.slice(0, at + 1), copy, ...nodes.slice(at + 1)];
  });
  const grown = {...row, ids: [...row.ids, copy.id]};
  return {document: layoutRow(inserted, grown, grown.ids, undefined, rowEnd(doc, row)), id: copy.id};
}

/** The row without one button, the rest closed up. */
export function removeRowButton(doc: StudioDocument, row: MenuRow, id: string): StudioDocument {
  const removed = withChildren(doc, row.parentId, (nodes) => nodes.filter((node) => node.id !== id));
  const shrunk = {...row, ids: row.ids.filter((item) => item !== id)};
  return layoutRow(removed, shrunk, shrunk.ids, undefined, rowEnd(doc, row));
}

/** Where the row's last button ends along it, in its holder's coordinates. */
function rowEnd(doc: StudioDocument, row: MenuRow): number | undefined {
  const axis = row.direction === "across" ? 0 : 1;
  const nodes = children(doc, row.parentId).filter((node) => row.ids.includes(node.id));
  return row.flow || nodes.length === 0 ? undefined : Math.max(...nodes.map((node) => position(node)[axis] + size(node)[axis]));
}

/** The row with one button moved to `index`. */
export function moveRowButton(doc: StudioDocument, row: MenuRow, id: string, index: number): StudioDocument {
  const order = row.ids.filter((item) => item !== id);
  order.splice(Math.max(0, Math.min(order.length, index)), 0, id);
  return layoutRow(doc, row, order);
}

/** A button's caption and action, for listing the row. */
export function rowButton(doc: StudioDocument, row: MenuRow, id: string): {id: string; name: string; text: string; action: string | undefined} | null {
  const node = children(doc, row.parentId).find((item) => item.id === id);
  if (!node) return null;
  return {id, name: nodeName(node), text: typeof node.props.text === "string" ? node.props.text : "", action: typeof record(node.props.action)?.id === "string" ? record(node.props.action)!.id as string : typeof node.props.action === "string" ? node.props.action : undefined};
}

/** The quick menu of a HUD or the title's menu: the row with the most buttons whose actions are menu actions. */
export function findMenuRow(doc: StudioDocument, kind: "quick" | "title"): MenuRow | null {
  const wanted = kind === "quick"
    ? new Set(["mode.auto", "mode.skip", "backlog.open", "save.open", "load.open", "save.quick", "load.quick", "settings.open", "title.open", "hud.hide"])
    : new Set(["game.start", "game.continue", "load.open", "settings.open", "app.quit", "extra.open", "gallery.open"]);
  let best: MenuRow | null = null;
  const seen = new Set<string>();
  const visit = (nodes: readonly StudioNode[]) => {
    for (const node of nodes) {
      const action = record(node.props.action)?.id ?? node.props.action;
      if (buttonTypes.has(node.type) && typeof action === "string" && wanted.has(action) && !seen.has(node.id)) {
        const row = menuRowOf(doc, node.id);
        if (row) {
          row.ids.forEach((id) => seen.add(id));
          if (!best || row.ids.length > best.ids.length) best = row;
        }
      }
      visit(node.children);
    }
  };
  visit(doc.nodes);
  return best;
}

