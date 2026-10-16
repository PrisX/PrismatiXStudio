// Layout as the Authoring SDK lowers it (jsx-ui.ts nodeLayout) and as the
// engine places it (UiAdapter: anchors plus offsets, containers stack their
// children). The Studio uses the same arithmetic so a box on the canvas is
// where the Player draws it.

import {num, pair, record, type JsonValue, type Props, type StudioNode} from "./model.ts";

export type Alignment = "start" | "center" | "end" | "fill";
export type SizeRule = "fixed" | "fill" | "content";

export interface CanonicalLayout {
  mode: "free" | "container";
  x: number;
  y: number;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  anchorRight: number;
  anchorBottom: number;
  pivotX: number;
  pivotY: number;
  margin: number;
  alignment: Alignment;
  sizeRule: SizeRule;
}

export const layoutKeys = ["mode", "x", "y", "width", "height", "anchorX", "anchorY", "anchorRight", "anchorBottom",
  "pivotX", "pivotY", "margin", "alignment", "sizeRule"] as const;

export const anchorPresets = {
  "top-left": [0, 0, 0, 0], top: [0.5, 0, 0.5, 0], "top-right": [1, 0, 1, 0],
  left: [0, 0.5, 0, 0.5], center: [0.5, 0.5, 0.5, 0.5], right: [1, 0.5, 1, 0.5],
  "bottom-left": [0, 1, 0, 1], bottom: [0.5, 1, 0.5, 1],
  "bottom-right": [1, 1, 1, 1], fill: [0, 0, 1, 1],
} as const;
export type AnchorPreset = keyof typeof anchorPresets;

/** The canonical layout the SDK writes for these props (nodeLayout). */
export function canonicalLayout(props: Props, containerOwned: boolean, root: boolean, parentWidth: number, parentHeight: number): CanonicalLayout {
  const position = pair(props.position);
  const size = pair(props.size);
  const pivot = pair(props.pivot);
  const anchor = typeof props.anchor === "string" ? anchorPresets[props.anchor as AnchorPreset] : undefined;
  const authored = (record(props.layout) ?? {}) as Partial<Record<(typeof layoutKeys)[number], JsonValue>>;
  const input: Partial<CanonicalLayout> = {
    ...(props.fill === true ? {anchorX: 0, anchorY: 0, anchorRight: 1, anchorBottom: 1, alignment: "fill" as const, sizeRule: "fill" as const} : {}),
    ...(anchor ? {anchorX: anchor[0], anchorY: anchor[1], anchorRight: anchor[2], anchorBottom: anchor[3]} : {}),
    ...(authored as Partial<CanonicalLayout>),
    ...(position ? {x: position[0], y: position[1]} : {}),
    ...(size ? {width: size[0], height: size[1]} : {}),
    ...(pivot ? {pivotX: pivot[0], pivotY: pivot[1]} : {}),
    ...(typeof props.x === "number" ? {x: props.x} : {}),
    ...(typeof props.y === "number" ? {y: props.y} : {}),
    ...(typeof props.width === "number" ? {width: props.width} : {}),
    ...(typeof props.height === "number" ? {height: props.height} : {}),
    ...(typeof props.margin === "number" ? {margin: props.margin} : {}),
    ...(typeof props.align === "string" ? {alignment: props.align as Alignment} : {}),
  };
  return {
    mode: containerOwned ? "container" : input.mode ?? "free",
    x: input.x ?? 0,
    y: input.y ?? 0,
    width: input.width ?? (root || input.sizeRule === "fill" || (input.anchorRight ?? 0) > (input.anchorX ?? 0) ? parentWidth : 1),
    height: input.height ?? (root || input.sizeRule === "fill" || (input.anchorBottom ?? 0) > (input.anchorY ?? 0) ? parentHeight : 1),
    anchorX: input.anchorX ?? 0,
    anchorY: input.anchorY ?? 0,
    anchorRight: input.anchorRight ?? (root ? 1 : 0),
    anchorBottom: input.anchorBottom ?? (root ? 1 : 0),
    pivotX: input.pivotX ?? 0,
    pivotY: input.pivotY ?? 0,
    margin: input.margin ?? 0,
    alignment: input.alignment ?? (root ? "fill" : "start"),
    sizeRule: input.sizeRule ?? (root ? "fill" : !containerOwned && input.width !== undefined && input.height !== undefined ? "fixed" : "content"),
  };
}

export function sameLayout(a: CanonicalLayout, b: CanonicalLayout): boolean {
  return layoutKeys.every((key) => a[key] === b[key]);
}

/**
 * The shortest geometry props that lower to `target`: nothing, `fill`, an
 * anchor preset, position/size, then `pivot`/`margin`/`align`, and a `layout`
 * object only for what none of those can say.
 */
export function geometryProps(target: CanonicalLayout, containerOwned: boolean, root: boolean, parentWidth: number, parentHeight: number): Props {
  const matches = (props: Props) => sameLayout(canonicalLayout(props, containerOwned, root, parentWidth, parentHeight), target);
  if (matches({})) return {};
  if (matches({fill: true})) return {fill: true};
  const props: Props = {};
  const anchors = [target.anchorX, target.anchorY, target.anchorRight, target.anchorBottom];
  const preset = (Object.entries(anchorPresets) as [AnchorPreset, readonly number[]][])
    .find(([, values]) => values.every((value, index) => value === anchors[index]))?.[0];
  if (preset === "fill" && target.alignment === "fill" && target.sizeRule === "fill") props.fill = true;
  else if (preset && preset !== "top-left") props.anchor = preset;
  else if (!preset) props.layout = {anchorX: target.anchorX, anchorY: target.anchorY, anchorRight: target.anchorRight, anchorBottom: target.anchorBottom};
  else if (root) props.layout = {anchorX: 0, anchorY: 0, anchorRight: 0, anchorBottom: 0};
  const withPosition: Props = {...props, position: [target.x, target.y], size: [target.width, target.height]};
  let attempt: Props = target.x === 0 && target.y === 0 ? {...props, size: [target.width, target.height]} : withPosition;
  if (matches(attempt)) return attempt;
  if (matches({...props, position: [target.x, target.y]})) return {...props, position: [target.x, target.y]};
  attempt = withPosition;
  const current = canonicalLayout(attempt, containerOwned, root, parentWidth, parentHeight);
  if (current.pivotX !== target.pivotX || current.pivotY !== target.pivotY) attempt.pivot = [target.pivotX, target.pivotY];
  if (current.margin !== target.margin) attempt.margin = target.margin;
  if (current.alignment !== target.alignment) attempt.align = target.alignment;
  const after = canonicalLayout(attempt, containerOwned, root, parentWidth, parentHeight);
  const rest: Record<string, JsonValue> = {...(record(attempt.layout) ?? {})};
  for (const key of ["mode", "sizeRule", "anchorX", "anchorY", "anchorRight", "anchorBottom"] as const) {
    if (after[key] !== target[key]) rest[key] = target[key];
  }
  if (Object.keys(rest).length > 0) attempt.layout = rest;
  if (matches(attempt)) return attempt;
  // Anything else: the whole canonical layout.
  return {layout: {...target}};
}

// Geometry on the canvas ------------------------------------------------------------

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a free-layout node sits inside its parent at the authored parent size. */
export function freeRect(layout: CanonicalLayout, parentWidth: number, parentHeight: number): Rect {
  return {
    x: parentWidth * layout.anchorX + layout.x,
    y: parentHeight * layout.anchorY + layout.y,
    w: layout.width,
    h: layout.height,
  };
}

/** Props after moving/resizing a free node to `rect` (parent-local, authored parent size). */
export function withRect(props: Props, layout: CanonicalLayout, rect: Rect, parentWidth: number, parentHeight: number): Props {
  const next: Props = {...props};
  delete next.x;
  delete next.y;
  delete next.width;
  delete next.height;
  const authored = record(next.layout);
  if (authored) {
    const {x: _x, y: _y, width: _w, height: _h, ...rest} = authored;
    if (Object.keys(rest).length > 0) next.layout = rest;
    else delete next.layout;
  }
  const x = round(rect.x - parentWidth * layout.anchorX);
  const y = round(rect.y - parentHeight * layout.anchorY);
  next.position = [x, y];
  next.size = [round(Math.max(1, rect.w)), round(Math.max(1, rect.h))];
  return next;
}

export function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function union(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of rects) {
    left = Math.min(left, rect.x);
    top = Math.min(top, rect.y);
    right = Math.max(right, rect.x + rect.w);
    bottom = Math.max(bottom, rect.y + rect.h);
  }
  return {x: left, y: top, w: right - left, h: bottom - top};
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function contains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

/** Separation a VBox/HBox puts between children (engine default 10). */
export function separation(node: StudioNode): number {
  return num(record(node.props.runtimeProperties)?.separation, 10);
}
