// Where every node of a screen is drawn: absolute rectangles in game pixels,
// paint order, clipping, what is visible under the preview data, and the
// repeated copies of item templates. The canvas draws these boxes and hit-
// tests against them.

import {canonicalLayout, freeRect, separation, type CanonicalLayout, type Rect} from "./layout.ts";
import {condition, falseByDefault, lookup, namedLists, namedTextPaths, namedVisibility, type MockState} from "./mock.ts";
import {formatNumber, renderTemplate, type NumberFormat} from "../variables/format.ts";
import {nodeSpecs, num, pair, record, str, type JsonValue, type StudioDocument, type StudioNode} from "./model.ts";

export interface Box {
  id: string;
  node: StudioNode;
  parentId: string | null;
  /** The box this one was placed in (each copy of an item template has its own). */
  parent: Box | null;
  /** The copy's place in its list, for a copy of an item template. */
  itemIndex?: number;
  depth: number;
  /** Absolute rectangle in game pixels. */
  rect: Rect;
  layout: CanonicalLayout;
  /** The parent's absolute content rectangle and authored size (geometry is relative to it). */
  parentRect: Rect;
  parentSize: {w: number; h: number};
  /** free: placed by its own props; flow: placed by a box/grid/list parent; root: a Scene child. */
  placement: "free" | "flow" | "root";
  /** Shown in the current preview (authored `visible` and, with data, its conditions). */
  shown: boolean;
  /** Not shown when the screen opens (visible={false}, a condition the Player turns on later, or inside such a layer); drawn faintly while designing. */
  startsHidden: boolean;
  /** Hidden in the Studio only. */
  editorHidden: boolean;
  locked: boolean;
  clip: Rect | null;
  /** Repeated item copies are drawn but cannot be selected. */
  ghost: boolean;
  item?: Record<string, JsonValue>;
  /** Text to draw (resolved bindings / Player-filled names). */
  text?: string;
  /** Text came from a binding placeholder (dimmed). */
  placeholder?: boolean;
  /** Player-populated cells to draw for a named list. */
  cells?: {rect: Rect; item: Record<string, JsonValue>; kind: "slots" | "entries" | "choices" | "gallery"}[];
  /** Index of this box's own children range in paint order. */
  order: number;
}

export interface ResolveOptions {
  /** Preview data; null draws the design view (every node, no conditions). */
  mock: MockState | null;
  /** Locale strings for textKey. */
  strings?: Record<string, string>;
  /** Content size of text for nodes sized by their content. */
  measure?: (text: string, fontSize: number) => {w: number; h: number};
}

export interface ResolvedScene {
  boxes: Box[];
  byId: Map<string, Box>;
  width: number;
  height: number;
}

export const defaultFontSize = 18;

export function estimateText(text: string, fontSize: number) {
  let width = 0;
  let longest = 0;
  let lines = 1;
  for (const character of text) {
    if (character === "\n") {
      longest = Math.max(longest, width);
      width = 0;
      lines += 1;
      continue;
    }
    width += /[⺀-￿]/u.test(character) ? fontSize : fontSize * 0.56;
  }
  return {w: Math.max(longest, width) + 4, h: lines * fontSize * 1.35};
}

function textOf(node: StudioNode, options: ResolveOptions, item?: Record<string, JsonValue>): {text?: string; placeholder?: boolean} {
  const props = node.props;
  const bind = record(props.bind);
  const textBinding = bind?.text;
  const bindingPath = typeof textBinding === "string" ? textBinding : str(record(textBinding)?.path);
  const textKey = str(props.textKey);
  const authored = str(props.text) ?? str(props.markup) ?? str(props.placeholder);
  const mock = options.mock;
  // A label's template (engine e682a3a6): its words with the values filled in, as the Player shows them.
  const template = str(props.template);
  if (template !== undefined) {
    const shown = textKey ? options.strings?.[textKey] ?? template : template;
    if (!mock) return {text: shown, placeholder: true};
    const locale = str(lookup(mock, "ui.locale")) ?? "zh-TW";
    return {text: renderTemplate(shown, (path) => lookup(mock, path, item), locale)};
  }
  if (textKey) {
    const localized = options.strings?.[textKey];
    if (localized !== undefined) return {text: localized};
    return authored !== undefined ? {text: authored} : {text: `{${textKey}}`, placeholder: true};
  }
  if (bindingPath) {
    if (mock) {
      const value = lookup(mock, bindingPath, item);
      // A number shown with its binding's format (engine e682a3a6): 1,234 · 12.5 · 75%.
      const format = record(textBinding)?.format;
      if (typeof value === "number" && format && typeof format === "object" && !Array.isArray(format)) return {text: formatNumber(value, format as NumberFormat, str(lookup(mock, "ui.locale")) ?? "zh-TW")};
      if (value !== undefined && value !== null) return {text: String(value)};
    }
    return authored !== undefined && authored !== "" ? {text: authored} : {text: `{${bindingPath}}`, placeholder: true};
  }
  const named = namedTextPaths[str(props.name) ?? ""];
  if (named && mock) {
    const value = lookup(mock, named);
    if (value !== undefined && value !== null) return {text: String(value)};
  }
  if (named && !authored) return {text: `{${named}}`, placeholder: true};
  if (node.type === "KeyBindingButton") return {text: mock ? "F8" : str(props.bindingAction) ?? authored};
  if (node.type === "WheelBindingButton") return {text: mock ? str(props.wheelUpText) ?? "↑" : str(props.bindingAction) ?? authored};
  return {text: authored};
}

/**
 * A HUD without an ADVPanel group has the Player switch its message window,
 * line and name themselves for NVL (GalgameUI::RefreshHUD).
 */
const advFallback: Record<string, string> = {MessageWindow: "!dialogue.nvl", Dialogue: "!dialogue.nvl", Speaker: "!dialogue.nvl"};

function shownUnder(node: StudioNode, mock: MockState | null, item: Record<string, JsonValue> | undefined, noAdvPanel: boolean): boolean {
  if (node.props.visible === false && !mock) return true;
  if (!mock) return true;
  // The sample is the screen as it opens: a notice the Player reveals later is not on it.
  if (revealedLater(node)) return false;
  const props = node.props;
  const bind = record(props.bind);
  const visibleBinding = bind?.visible;
  const visibleWhen = str(props.visibleWhen) ?? (typeof visibleBinding === "string" ? visibleBinding : undefined);
  if (visibleWhen) return condition(mock, visibleWhen, item);
  const name = str(props.name) ?? "";
  const named = namedVisibility[name] ?? (noAdvPanel ? advFallback[name] : undefined);
  if (named) return condition(mock, named, item);
  return props.visible !== false;
}

/** An edge reveal (a chapter or save notice) that fades in when the Player reveals it: out of sight until then, unless pinned. */
function revealedLater(node: StudioNode): boolean {
  const props = node.props;
  const runtime = record(props.runtimeProperties);
  return str(props.runtimeType) === "EdgeRevealContainer" &&
    (runtime?.pinned ?? props.pinned) !== true && (runtime?.fadeWithReveal ?? props.fadeWithReveal) === true;
}

/**
 * Whether a layer is not on screen when the screen opens: `visible={false}`,
 * or shown only while something the Player turns on later holds (a
 * confirmation's `dialog.visible`, the name input's `input.visible`, the NVL
 * panel's `dialogue.nvl`), or an edge reveal that fades in when the Player
 * reveals it. Designing draws such layers faintly instead of over
 * the rest: drawn in full, a dialog's backdrop darkens the whole sketch,
 * which the engine's frame of the same screen never shows.
 */
function hiddenAtStart(node: StudioNode, noAdvPanel: boolean): boolean {
  const props = node.props;
  if (props.visible === false) return true;
  if (revealedLater(node)) return true;
  const visibleBinding = record(props.bind)?.visible;
  const expression = str(props.visibleWhen) ?? (typeof visibleBinding === "string" ? visibleBinding : undefined)
    ?? namedVisibility[str(props.name) ?? ""] ?? (noAdvPanel ? advFallback[str(props.name) ?? ""] : undefined);
  return expression !== undefined && falseByDefault.includes(expression.trim());
}

function hasNamed(nodes: readonly StudioNode[], name: string): boolean {
  return nodes.some((node) => node.props.name === name || hasNamed(node.children, name));
}

/** Item rectangles of an ItemsGrid / ItemsList / ItemsPlaced, local to the view. */
export function itemSlots(node: StudioNode, items: Record<string, JsonValue>[], template: Rect | null, width: number): {rect: Rect; item: Record<string, JsonValue>}[] {
  const props = node.props;
  const extent = pair(props.itemExtent) ?? pair(record(props.runtimeProperties)?.itemExtent);
  const gap = pair(props.gap) ?? pair(record(props.runtimeProperties)?.gap) ?? [0, 0];
  const cellW = extent?.[0] ?? template?.w ?? 200;
  const cellH = extent?.[1] ?? template?.h ?? 60;
  if (node.type === "ItemsPlaced") {
    const placement = str(record(props.items)?.placement) ?? "rect";
    const layout = record(props.choiceLayout);
    const area = Array.isArray(layout?.area) ? layout!.area as number[] : null;
    if (area) {
      const pitch = num(layout?.pitch, 0);
      const rows = record(layout?.rows);
      const count = items.length;
      const offsets = (rows?.[String(count)] as number[] | undefined) ?? Array.from({length: count}, (_, index) => index - (count - 1) / 2);
      return items.map((item, index) => ({rect: {x: area[0]!, y: area[1]! + pitch * (offsets[index] ?? 0), w: area[2]!, h: area[3]!}, item}));
    }
    return items.map((item, index) => {
      const cell = record(item[placement]);
      return {
        rect: cell
          ? {x: num(cell.x, 0), y: num(cell.y, 0), w: num(cell.width, cellW), h: num(cell.height, cellH)}
          : {x: 0, y: index * (cellH + gap[1]), w: cellW, h: cellH},
        item,
      };
    });
  }
  const columns = node.type === "ItemsGrid" || node.type === "Grid"
    ? Math.max(1, num(props.columns, num(record(props.runtimeProperties)?.columns, Math.max(1, Math.floor((width + gap[0]) / (cellW + gap[0]))))))
    : 1;
  return items.map((item, index) => ({
    rect: {x: (index % columns) * (cellW + gap[0]), y: Math.floor(index / columns) * (cellH + gap[1]), w: cellW, h: cellH},
    item,
  }));
}

export function resolveScene(document: StudioDocument, options: ResolveOptions): ResolvedScene {
  const boxes: Box[] = [];
  const byId = new Map<string, Box>();
  const width = document.scene.width;
  const height = document.scene.height;
  const sceneRect = {x: 0, y: 0, w: width, h: height};
  const measure = options.measure ?? estimateText;
  const noAdvPanel = options.mock !== null && !hasNamed(document.nodes, "ADVPanel");

  const add = (box: Box) => {
    box.order = boxes.length;
    boxes.push(box);
    if (!box.ghost) byId.set(box.id, box);
  };

  const visit = (
    node: StudioNode, parent: Box | null, depth: number, placed: Rect | null, layout: CanonicalLayout,
    parentRect: Rect, parentSize: {w: number; h: number}, placement: Box["placement"], inherited: {shown: boolean; locked: boolean; hidden: boolean; clip: Rect | null},
    ghost: boolean, item?: Record<string, JsonValue>,
  ) => {
    let rect = placed ?? {x: parentRect.x + freeRect(layout, parentSize.w, parentSize.h).x, y: parentRect.y + freeRect(layout, parentSize.w, parentSize.h).y, w: layout.width, h: layout.height};
    const textInfo = textOf(node, options, item);
    // Content-sized free nodes grow to fit their content like the native control.
    if (layout.sizeRule === "content" && layout.mode === "free" && textInfo.text && nodeSpecs[node.type].text) {
      const fontSize = num(node.props.fontSize, defaultFontSize);
      const size = measure(textInfo.text, fontSize);
      rect = {...rect, w: Math.max(rect.w, size.w), h: Math.max(rect.h, size.h)};
    }
    // Inside a layer hidden at start, everything is too.
    const startsHidden = (parent?.startsHidden ?? false) || hiddenAtStart(node, noAdvPanel);
    const shown = inherited.shown && shownUnder(node, options.mock, item, noAdvPanel);
    const box: Box = {
      id: node.id, node, parentId: parent?.id ?? null, parent, depth, rect, layout, parentRect, parentSize, placement,
      shown, startsHidden, editorHidden: inherited.hidden || !!node.editor?.hidden, locked: inherited.locked || !!node.editor?.locked,
      clip: inherited.clip, ghost, item, order: 0, ...textInfo,
    };
    add(box);
    const clip = node.props.clipContent === true || node.type === "ItemsGrid" || node.type === "ItemsList"
      ? intersectClip(inherited.clip, rect) : inherited.clip;
    const nextInherited = {shown, locked: box.locked, hidden: box.editorHidden, clip};
    const spec = nodeSpecs[node.type];

    // Player-filled lists draw sample cells.
    const named = namedLists[str(node.props.name) ?? ""];
    if (named && node.children.length === 0 && options.mock) {
      const items = options.mock.lists[named.path] ?? [];
      if (named.kind === "choices") {
        const cellH = Math.min(72, Math.max(40, rect.h / 5));
        box.cells = items.map((entry, index) => ({rect: {x: rect.x, y: rect.y + index * (cellH + separation(node)), w: rect.w, h: cellH}, item: entry, kind: named.kind}));
      } else {
        box.cells = itemSlots({...node, type: named.kind === "entries" ? "ItemsList" : "ItemsGrid"}, items, null, rect.w)
          .map((slot) => ({rect: {x: rect.x + slot.rect.x, y: rect.y + slot.rect.y, w: slot.rect.w, h: slot.rect.h}, item: slot.item, kind: named.kind}));
      }
    }

    if (node.children.length === 0) return;
    const authoredSize = {w: layout.width, h: layout.height};

    if (node.type === "Modal") {
      const panel = record(node.props.panel);
      const panelRect = {x: rect.x + num(panel?.x, 0), y: rect.y + num(panel?.y, 0), w: num(panel?.width, rect.w), h: num(panel?.height, rect.h)};
      for (const child of node.children) {
        const childLayout = canonicalLayout(child.props, false, false, panelRect.w, panelRect.h);
        visit(child, box, depth + 1, null, childLayout, panelRect, {w: panelRect.w, h: panelRect.h}, "free", nextInherited, ghost, item);
      }
      return;
    }

    if (spec.flow === "items") {
      const template = node.children[0]!;
      const templateLayout = canonicalLayout(template.props, false, false, authoredSize.w, authoredSize.h);
      const templateRect = freeRect(templateLayout, authoredSize.w, authoredSize.h);
      const source = str(record(node.props.items)?.path);
      const list = options.mock && source ? options.mock.lists[source] : undefined;
      const items = list ?? [];
      // Sample data with an empty list (no choices showing): the template is
      // still there to edit, but nothing of it is on screen.
      const itemInherited = list && list.length === 0 ? {...nextInherited, shown: false} : nextInherited;
      const slots = itemSlots(node, items.length > 0 ? items : [{}], templateRect, rect.w);
      slots.forEach((slot, index) => {
        const placedRect = {x: rect.x + slot.rect.x, y: rect.y + slot.rect.y, w: slot.rect.w, h: slot.rect.h};
        const copy = boxes.length;
        visit(template, box, depth + 1, placedRect, templateLayout, rect, authoredSize, "flow", itemInherited, ghost || index > 0, items.length > 0 ? slot.item : undefined);
        boxes[copy]!.itemIndex = index;
      });
      return;
    }

    if (spec.flow === "vbox" || spec.flow === "hbox") {
      const vertical = spec.flow === "vbox";
      const gap = separation(node);
      // contentAlignment (engine 81876838): children that do not fill the box sit at its start, centre or end.
      const alignContent = record(node.props.runtimeProperties)?.contentAlignment;
      const shownChildren = node.children.filter((child) => !(child.props.visible === false && options.mock !== null));
      const total = shownChildren.reduce((sum, child) => {
        const childLayout = canonicalLayout(child.props, true, false, authoredSize.w, authoredSize.h);
        return sum + (vertical ? childLayout.height : childLayout.width);
      }, 0) + Math.max(0, shownChildren.length - 1) * gap;
      const room = (vertical ? rect.h : rect.w) - total;
      let cursor = alignContent === "End" ? Math.max(0, room) : alignContent === "Center" ? Math.max(0, room / 2) : 0;
      for (const child of node.children) {
        const childLayout = canonicalLayout(child.props, true, false, authoredSize.w, authoredSize.h);
        const fill = childLayout.sizeRule === "fill" || childLayout.alignment === "fill";
        const along = vertical ? childLayout.height : childLayout.width;
        const acrossSize = vertical ? (fill ? rect.w : Math.min(childLayout.width, rect.w)) : (fill ? rect.h : Math.min(childLayout.height, rect.h));
        const across = vertical ? rect.w : rect.h;
        const offset = childLayout.alignment === "center" ? (across - acrossSize) / 2 : childLayout.alignment === "end" ? across - acrossSize : 0;
        const childRect = vertical
          ? {x: rect.x + offset, y: rect.y + cursor, w: acrossSize, h: along}
          : {x: rect.x + cursor, y: rect.y + offset, w: along, h: acrossSize};
        const hidden = child.props.visible === false && options.mock !== null;
        visit(child, box, depth + 1, childRect, childLayout, rect, authoredSize, "flow", nextInherited, ghost, item);
        if (!hidden) cursor += along + gap;
      }
      return;
    }

    if (spec.flow === "grid") {
      const runtime = record(node.props.runtimeProperties);
      const columns = Math.max(1, num(runtime?.columns, 2));
      const gaps = pair(runtime?.gap) ?? [10, 10];
      const layouts = node.children.map((child) => canonicalLayout(child.props, true, false, authoredSize.w, authoredSize.h));
      const extent = pair(runtime?.itemExtent);
      const colW = Array.from({length: columns}, (_, column) => extent?.[0] ?? Math.max(1, ...layouts.filter((_, index) => index % columns === column).map((item) => item.width)));
      const rows = Math.ceil(layouts.length / columns);
      const rowH = Array.from({length: rows}, (_, row) => extent?.[1] ?? Math.max(1, ...layouts.slice(row * columns, row * columns + columns).map((item) => item.height)));
      node.children.forEach((child, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = colW.slice(0, column).reduce((sum, value) => sum + value + gaps[0], 0);
        const y = rowH.slice(0, row).reduce((sum, value) => sum + value + gaps[1], 0);
        visit(child, box, depth + 1, {x: rect.x + x, y: rect.y + y, w: layouts[index]!.width, h: layouts[index]!.height}, layouts[index]!, rect, authoredSize, "flow", nextInherited, ghost, item);
      });
      return;
    }

    for (const child of node.children) {
      const childLayout = canonicalLayout(child.props, false, false, authoredSize.w, authoredSize.h);
      visit(child, box, depth + 1, null, childLayout, rect, authoredSize, "free", nextInherited, ghost, item);
    }
  };

  for (const node of document.nodes) {
    const layout = canonicalLayout(node.props, false, true, width, height);
    const rect = {x: layout.x, y: layout.y, w: layout.width, h: layout.height};
    visit(node, null, 0, rect, layout, sceneRect, {w: width, h: height}, "root", {shown: true, locked: false, hidden: false, clip: null}, false);
  }
  return {boxes, byId, width, height};
}

function intersectClip(current: Rect | null, rect: Rect): Rect {
  if (!current) return rect;
  const x = Math.max(current.x, rect.x);
  const y = Math.max(current.y, rect.y);
  const right = Math.min(current.x + current.w, rect.x + rect.w);
  const bottom = Math.min(current.y + current.h, rect.y + rect.h);
  return {x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y)};
}

/** Topmost selectable box under a point (paint order is back to front). */
export function hitTest(scene: ResolvedScene, x: number, y: number, accept: (box: Box) => boolean = () => true): Box | null {
  for (let index = scene.boxes.length - 1; index >= 0; index -= 1) {
    const box = scene.boxes[index]!;
    if (box.ghost || box.editorHidden || !accept(box)) continue;
    const {rect, clip} = box;
    if (x < rect.x || y < rect.y || x > rect.x + rect.w || y > rect.y + rect.h) continue;
    if (clip && (x < clip.x || y < clip.y || x > clip.x + clip.w || y > clip.y + clip.h)) continue;
    return box;
  }
  return null;
}
