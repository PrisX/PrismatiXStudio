// Edits to a Studio layout: move, resize, align, distribute, reorder, group,
// duplicate, paste, delete and reparent. Each takes the document and the
// resolved scene (absolute rectangles) and returns a new document.

import {canonicalLayout, freeRect, round, union, withRect, type Rect} from "./layout.ts";
import {
  acceptsChildren, cloneWithNewIds, compact, findNode, indexTree, insertNodes, mapNode, newId, nodeName, nodeSpecs,
  removeNodes, uniqueName, type JsonValue, type Props, type StudioDocument, type StudioNode,
} from "./model.ts";
import type {Box, ResolvedScene} from "./resolve.ts";

export function withNodes(document: StudioDocument, nodes: StudioNode[]): StudioDocument {
  return nodes === document.nodes ? document : {...document, nodes};
}

export function setProps(document: StudioDocument, ids: readonly string[], patch: Props | ((props: Props, node: StudioNode) => Props)): StudioDocument {
  let nodes = document.nodes;
  for (const id of ids) {
    nodes = mapNode(nodes, id, (node) => {
      const next = typeof patch === "function" ? patch(node.props, node) : {...node.props, ...patch};
      return {...node, props: compact(next)};
    });
  }
  return withNodes(document, nodes);
}

export function setEditorFlags(document: StudioDocument, ids: readonly string[], flags: Partial<NonNullable<StudioNode["editor"]>>): StudioDocument {
  let nodes = document.nodes;
  for (const id of ids) {
    nodes = mapNode(nodes, id, (node) => {
      const editor = compact({...node.editor, ...flags});
      return {...node, editor: Object.values(editor).some(Boolean) ? editor : undefined};
    });
  }
  return withNodes(document, nodes);
}

/** A free node's props after placing it at an absolute rectangle. */
export function placeAt(box: Box, rect: Rect): Props {
  const local = {x: rect.x - box.parentRect.x, y: rect.y - box.parentRect.y, w: rect.w, h: rect.h};
  return withRect(box.node.props, box.layout, local, box.parentSize.w, box.parentSize.h);
}

/** Free-layout boxes that can be moved by dragging (not roots, not flow children). */
export function movable(box: Box | undefined): box is Box {
  return !!box && box.placement === "free" && !box.locked && !box.ghost;
}

export function setRects(document: StudioDocument, scene: ResolvedScene, rects: ReadonlyMap<string, Rect>): StudioDocument {
  let nodes = document.nodes;
  for (const [id, rect] of rects) {
    const box = scene.byId.get(id);
    if (!box) continue;
    if (box.placement === "free") nodes = mapNode(nodes, id, (node) => ({...node, props: placeAt(box, rect)}));
    else if (box.placement === "flow" || box.placement === "root") {
      // Flow children and roots keep their place; only their size changes.
      nodes = mapNode(nodes, id, (node) => {
        const props: Props = {...node.props, size: [round(rect.w), round(rect.h)]};
        delete props.width;
        delete props.height;
        if (box.placement === "root" && (rect.x !== box.rect.x || rect.y !== box.rect.y)) props.position = [round(rect.x), round(rect.y)];
        return {...node, props};
      });
    }
  }
  return withNodes(document, nodes);
}

export function moveBy(document: StudioDocument, scene: ResolvedScene, ids: readonly string[], dx: number, dy: number): StudioDocument {
  const rects = new Map<string, Rect>();
  for (const id of topLevel(scene, ids)) {
    const box = scene.byId.get(id);
    if (movable(box)) rects.set(id, {...box.rect, x: box.rect.x + dx, y: box.rect.y + dy});
  }
  return setRects(document, scene, rects);
}

/** Drops ids whose ancestor is also selected. */
export function topLevel(scene: ResolvedScene, ids: readonly string[]): string[] {
  const set = new Set(ids);
  return ids.filter((id) => {
    let parent = scene.byId.get(id)?.parentId ?? null;
    while (parent) {
      if (set.has(parent)) return false;
      parent = scene.byId.get(parent)?.parentId ?? null;
    }
    return true;
  });
}

export type AlignEdge = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";

/** Aligns to the selection bounds, or to the parent when one node is selected. */
export function align(document: StudioDocument, scene: ResolvedScene, ids: readonly string[], edge: AlignEdge): StudioDocument {
  const boxes = topLevel(scene, ids).map((id) => scene.byId.get(id)).filter(movable);
  if (boxes.length === 0) return document;
  const bounds = boxes.length === 1 ? boxes[0]!.parentRect : union(boxes.map((box) => box.rect))!;
  const rects = new Map<string, Rect>();
  for (const box of boxes) {
    const r = {...box.rect};
    if (edge === "left") r.x = bounds.x;
    if (edge === "hcenter") r.x = bounds.x + (bounds.w - r.w) / 2;
    if (edge === "right") r.x = bounds.x + bounds.w - r.w;
    if (edge === "top") r.y = bounds.y;
    if (edge === "vcenter") r.y = bounds.y + (bounds.h - r.h) / 2;
    if (edge === "bottom") r.y = bounds.y + bounds.h - r.h;
    rects.set(box.id, r);
  }
  return setRects(document, scene, rects);
}

/** Equal gaps between three or more boxes along an axis. */
export function distribute(document: StudioDocument, scene: ResolvedScene, ids: readonly string[], axis: "x" | "y"): StudioDocument {
  const boxes = topLevel(scene, ids).map((id) => scene.byId.get(id)).filter(movable)
    .sort((a, b) => axis === "x" ? a.rect.x - b.rect.x : a.rect.y - b.rect.y);
  if (boxes.length < 3) return document;
  const first = boxes[0]!.rect;
  const last = boxes[boxes.length - 1]!.rect;
  const span = axis === "x" ? last.x + last.w - first.x : last.y + last.h - first.y;
  const total = boxes.reduce((sum, box) => sum + (axis === "x" ? box.rect.w : box.rect.h), 0);
  const gap = (span - total) / (boxes.length - 1);
  let cursor = axis === "x" ? first.x : first.y;
  const rects = new Map<string, Rect>();
  for (const box of boxes) {
    rects.set(box.id, axis === "x" ? {...box.rect, x: cursor} : {...box.rect, y: cursor});
    cursor += (axis === "x" ? box.rect.w : box.rect.h) + gap;
  }
  return setRects(document, scene, rects);
}

/** Same width/height as the first selected box. */
export function matchSize(document: StudioDocument, scene: ResolvedScene, ids: readonly string[], dimension: "w" | "h"): StudioDocument {
  const boxes = ids.map((id) => scene.byId.get(id)).filter((box): box is Box => !!box && !box.locked);
  if (boxes.length < 2) return document;
  const reference = boxes[0]!.rect[dimension];
  return setRects(document, scene, new Map(boxes.slice(1).map((box) => [box.id, {...box.rect, [dimension]: reference}])));
}

export type Arrange = "forward" | "backward" | "front" | "back";

/** Paint order is child order: later siblings draw on top. Unchanged order returns the same document. */
export function arrange(document: StudioDocument, ids: readonly string[], how: Arrange): StudioDocument {
  const selected = new Set(ids);
  const same = (next: StudioNode[], list: StudioNode[]) => (next.length === list.length && next.every((node, index) => node === list[index]) ? list : next);
  const reorder = (list: StudioNode[]): StudioNode[] => {
    const inside = same(list.map((node) => {
      const children = reorder(node.children);
      return children === node.children ? node : {...node, children};
    }), list);
    if (!inside.some((node) => selected.has(node.id))) return inside;
    const picked = inside.filter((node) => selected.has(node.id));
    const rest = inside.filter((node) => !selected.has(node.id));
    if (how === "front") return same([...rest, ...picked], list);
    if (how === "back") return same([...picked, ...rest], list);
    const result = [...inside];
    if (how === "forward") {
      for (let index = result.length - 2; index >= 0; index -= 1) {
        if (selected.has(result[index]!.id) && !selected.has(result[index + 1]!.id)) [result[index], result[index + 1]] = [result[index + 1]!, result[index]!];
      }
    } else {
      for (let index = 1; index < result.length; index += 1) {
        if (selected.has(result[index]!.id) && !selected.has(result[index - 1]!.id)) [result[index], result[index - 1]] = [result[index - 1]!, result[index]!];
      }
    }
    return same(result, list);
  };
  return withNodes(document, reorder(document.nodes));
}

/** Selected nodes that can change paint order: not locked, not the screen root, not item copies. */
export function arrangeable(scene: ResolvedScene, ids: readonly string[]): string[] {
  return topLevel(scene, ids).filter((id) => {
    const box = scene.byId.get(id);
    return !!box && !box.locked && !box.ghost && box.placement !== "root";
  });
}

function siblingNames(document: StudioDocument, parentId: string | null): string[] {
  const list = parentId === null ? document.nodes : findNode(document.nodes, parentId)?.children ?? [];
  return list.map(nodeName);
}

/** Renames clones so siblings stay unique (the Player finds controls by name). */
function renameClones(nodes: StudioNode[], taken: string[]): StudioNode[] {
  const names = [...taken];
  return nodes.map((node) => {
    const name = uniqueName(nodeName(node), names);
    names.push(name);
    return {...node, props: {...node.props, name}};
  });
}

/** Wraps the selection (siblings) in a new Group sized to their bounds. */
export function group(document: StudioDocument, scene: ResolvedScene, ids: readonly string[]): {document: StudioDocument; id: string | null} {
  const top = topLevel(scene, ids);
  const boxes = top.map((id) => scene.byId.get(id)).filter((box): box is Box => !!box && box.placement === "free");
  if (boxes.length === 0) return {document, id: null};
  const parentId = boxes[0]!.parentId;
  if (parentId === null || boxes.some((box) => box.parentId !== parentId)) return {document, id: null};
  const index = indexTree(document.nodes);
  const parent = scene.byId.get(parentId)!;
  const bounds = union(boxes.map((box) => box.rect))!;
  const groupId = newId();
  const positions = boxes.map((box) => index.get(box.id)!.index);
  const insertAt = Math.min(...positions);
  const groupRect = {x: bounds.x - parent.rect.x, y: bounds.y - parent.rect.y, w: bounds.w, h: bounds.h};
  const children = boxes.sort((a, b) => index.get(a.id)!.index - index.get(b.id)!.index).map((box) => {
    const local = {x: box.rect.x - bounds.x, y: box.rect.y - bounds.y, w: box.rect.w, h: box.rect.h};
    const layout = canonicalLayout(box.node.props, false, false, bounds.w, bounds.h);
    return {...box.node, props: withRect(box.node.props, {...layout, anchorX: 0, anchorY: 0}, local, bounds.w, bounds.h)};
  }).map((node) => ({...node, props: stripAnchors(node.props)}));
  const groupNode: StudioNode = {
    id: groupId, type: "Group",
    props: {name: uniqueName("Group", siblingNames(document, parentId)), position: [round(groupRect.x), round(groupRect.y)], size: [round(groupRect.w), round(groupRect.h)]},
    children,
  };
  let nodes = removeNodes(document.nodes, new Set(boxes.map((box) => box.id)));
  nodes = insertNodes(nodes, parentId, [groupNode], insertAt);
  return {document: withNodes(document, nodes), id: groupId};
}

function stripAnchors(props: Props): Props {
  const next = {...props};
  if (next.anchor !== undefined) delete next.anchor;
  if (next.fill === true) delete next.fill;
  return next;
}

/** Replaces a group with its children, keeping where they are drawn. */
export function ungroup(document: StudioDocument, scene: ResolvedScene, id: string): {document: StudioDocument; ids: string[]} {
  const box = scene.byId.get(id);
  if (!box || box.parentId === null || box.node.children.length === 0 || nodeSpecs[box.node.type].flow === "items") return {document, ids: []};
  const parent = scene.byId.get(box.parentId)!;
  if (nodeSpecs[parent.node.type].flow) return {document, ids: []};
  const index = indexTree(document.nodes).get(id)!.index;
  const children = box.node.children.map((child) => {
    const childBox = scene.byId.get(child.id);
    if (!childBox) return child;
    const local = {x: childBox.rect.x - parent.rect.x, y: childBox.rect.y - parent.rect.y, w: childBox.rect.w, h: childBox.rect.h};
    const layout = canonicalLayout(stripAnchors(child.props), false, false, parent.layout.width, parent.layout.height);
    return {...child, props: withRect(stripAnchors(child.props), layout, local, parent.layout.width, parent.layout.height)};
  });
  const renamed = renameClones(children, siblingNames(document, box.parentId).filter((name) => name !== nodeName(box.node)));
  let nodes = removeNodes(document.nodes, new Set([id]));
  nodes = insertNodes(nodes, box.parentId, renamed, index);
  return {document: withNodes(document, nodes), ids: renamed.map((node) => node.id)};
}

export function remove(document: StudioDocument, scene: ResolvedScene, ids: readonly string[]): StudioDocument {
  const removable = ids.filter((id) => {
    const box = scene.byId.get(id);
    return box && !box.locked;
  });
  return withNodes(document, removeNodes(document.nodes, new Set(removable)));
}

/** Copies placed right after their originals, offset when free. */
export function duplicate(document: StudioDocument, scene: ResolvedScene, ids: readonly string[], offset = 24): {document: StudioDocument; ids: string[]} {
  const index = indexTree(document.nodes);
  let nodes = document.nodes;
  const created: string[] = [];
  for (const id of topLevel(scene, ids)) {
    const located = index.get(id);
    const box = scene.byId.get(id);
    if (!located || !box || box.placement === "root") continue;
    let copy = cloneWithNewIds(located.node);
    const taken = (located.parent ? findNode(nodes, located.parent.id)?.children ?? [] : nodes).map(nodeName);
    copy = {...copy, props: {...copy.props, name: uniqueName(nodeName(copy), taken)}};
    if (box.placement === "free" && offset) copy = {...copy, props: placeAt({...box, node: copy}, {...box.rect, x: box.rect.x + offset, y: box.rect.y + offset})};
    const parentId = located.parent?.id ?? null;
    const position = (parentId === null ? nodes : findNode(nodes, parentId)!.children).findIndex((node) => node.id === id);
    nodes = insertNodes(nodes, parentId, [copy], position + 1);
    created.push(copy.id);
  }
  return {document: withNodes(document, nodes), ids: created};
}

/** Where pasted or inserted nodes go: into the selected container, else beside the selection, else the root. */
export function insertionParent(document: StudioDocument, scene: ResolvedScene, selection: readonly string[]): string | null {
  const selected = selection.length === 1 ? scene.byId.get(selection[0]!) : undefined;
  if (selected && acceptsChildren(selected.node) && !selected.locked) return selected.id;
  if (selected?.parentId) {
    const parent = scene.byId.get(selected.parentId);
    if (parent && acceptsChildren(parent.node)) return parent.id;
  }
  const root = document.nodes[0];
  return root && acceptsChildren(root) ? root.id : null;
}

/**
 * Adds nodes under `parentId`, placed with their top-left at `at` (absolute
 * game pixels) when given and the parent lays children out freely.
 */
export function addNodes(document: StudioDocument, scene: ResolvedScene, parentId: string | null, items: StudioNode[], at?: {x: number; y: number}, index?: number): {document: StudioDocument; ids: string[]} {
  const parent = parentId ? scene.byId.get(parentId) : undefined;
  const taken = parentId ? (findNode(document.nodes, parentId)?.children ?? []).map(nodeName) : document.nodes.map(nodeName);
  const placed = renameClones(items, taken).map((node) => {
    if (!parent || nodeSpecs[parent.node.type].flow) return node;
    const panel = parent.node.type === "Modal" ? modalPanel(parent) : null;
    const frame = panel ?? parent.rect;
    const authored = panel ? {w: panel.w, h: panel.h} : {w: parent.layout.width, h: parent.layout.height};
    const layout = canonicalLayout(node.props, false, false, authored.w, authored.h);
    const current = freeRect(layout, authored.w, authored.h);
    const target = at ? {x: at.x - frame.x, y: at.y - frame.y} : {x: current.x, y: current.y};
    if (node.props.fill === true) return node;
    return {...node, props: withRect(node.props, layout, {...current, x: target.x, y: target.y}, authored.w, authored.h)};
  });
  const nodes = insertNodes(document.nodes, parentId, placed, index);
  return {document: withNodes(document, nodes), ids: placed.map((node) => node.id)};
}

export function modalPanel(box: Box): Rect {
  const panel = box.node.props.panel as Record<string, number> | undefined;
  return {x: box.rect.x + (panel?.x ?? 0), y: box.rect.y + (panel?.y ?? 0), w: panel?.width ?? box.rect.w, h: panel?.height ?? box.rect.h};
}

/**
 * Moves nodes into another parent at `index`, keeping where free nodes are
 * drawn (their absolute rectangle) when both parents place freely.
 */
export function reparent(document: StudioDocument, scene: ResolvedScene, ids: readonly string[], parentId: string | null, index?: number): StudioDocument {
  const moving = topLevel(scene, ids).filter((id) => {
    // Never into itself or a descendant.
    let cursor: string | null = parentId;
    while (cursor) {
      if (cursor === id) return false;
      cursor = scene.byId.get(cursor)?.parentId ?? null;
    }
    return !scene.byId.get(id)?.locked;
  });
  if (moving.length === 0) return document;
  const parent = parentId ? scene.byId.get(parentId) : undefined;
  if (parentId && (!parent || !nodeSpecs[parent.node.type].container)) return document;
  const located = indexTree(document.nodes);
  const nodes: StudioNode[] = moving.map((id) => {
    const box = scene.byId.get(id)!;
    const node = located.get(id)!.node;
    if (!parent || nodeSpecs[parent.node.type].flow) {
      // Into a flowing parent the position is the container's to decide.
      return node;
    }
    const frame = parent.node.type === "Modal" ? modalPanel(parent) : parent.rect;
    const authored = parent.node.type === "Modal" ? {w: frame.w, h: frame.h} : {w: parent.layout.width, h: parent.layout.height};
    const layout = canonicalLayout(stripAnchors(node.props), false, false, authored.w, authored.h);
    return {...node, props: withRect(stripAnchors(node.props), layout, {x: box.rect.x - frame.x, y: box.rect.y - frame.y, w: box.rect.w, h: box.rect.h}, authored.w, authored.h)};
  });
  // Adjust the index for nodes removed before it in the same parent.
  let target = index;
  if (target !== undefined) {
    const siblings = parentId === null ? document.nodes : located.get(parentId)!.node.children;
    target -= siblings.slice(0, target).filter((node) => moving.includes(node.id)).length;
  }
  const without = removeNodes(document.nodes, new Set(moving));
  const taken = (parentId === null ? without : findNode(without, parentId)?.children ?? []).map(nodeName);
  return withNodes(document, insertNodes(without, parentId, renameClones(nodes, taken), target));
}

/** Changes a node's anchor preset without moving it on screen. */
export function setAnchor(document: StudioDocument, scene: ResolvedScene, id: string, preset: string | null): StudioDocument {
  const box = scene.byId.get(id);
  if (!box || box.placement !== "free") return document;
  return setProps(document, [id], (props) => {
    const next: Props = {...props};
    delete next.fill;
    delete next.anchor;
    if (preset === "fill") next.fill = true;
    else if (preset && preset !== "top-left") next.anchor = preset;
    const layout = canonicalLayout(next, false, false, box.parentSize.w, box.parentSize.h);
    return withRect(next, layout, {x: box.rect.x - box.parentRect.x, y: box.rect.y - box.parentRect.y, w: box.rect.w, h: box.rect.h}, box.parentSize.w, box.parentSize.h);
  });
}

export function nodeLabelValue(value: JsonValue | undefined): string {
  return typeof value === "string" ? value : value === undefined ? "" : JSON.stringify(value);
}
