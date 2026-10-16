import type {Bezier, MotionCurve} from "./easing.ts";

// The .pxmotion document (Contracts/motion.schema.json) as the editor holds
// it. Fields the author left out stay out; the sampler applies the same
// defaults as defineMotion. Times are in authored units: seconds, or ticks
// when the document has a tickRate.

export type MotionProperty = "x" | "y" | "scaleX" | "scaleY" | "rotation" | "opacity" | "visible" | "frame" | "tint";
export type BlendMode = "normal" | "additive" | "multiply";

export interface Tint {
  r: number;
  g: number;
  b: number;
}

export type KeyValue = number | boolean | Tint;

export interface MotionKey {
  time: number;
  value: KeyValue;
  curve: MotionCurve;
  bezier?: Bezier;
}

export interface MotionTrack {
  layer: string;
  property: MotionProperty;
  keys: MotionKey[];
}

export interface MotionFrame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MotionLayer {
  id: string;
  kind?: "image" | "group";
  parent?: string;
  z?: number;
  image?: string;
  frames?: MotionFrame[];
  mask?: string;
  blendMode?: BlendMode;
  width?: number;
  height?: number;
  anchorX?: number;
  anchorY?: number;
  x?: number;
  y?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  timeOffset?: number;
  timeScale?: number;
  opacity?: number;
  inheritRotation?: boolean;
  inheritScale?: boolean;
  tint?: Tint;
  visible?: boolean;
}

export interface MotionMarker {
  id: string;
  time: number;
  audio: string;
  bus: "se" | "voice";
}

export interface MotionDoc {
  format: "PrismatiXMotion";
  schemaRevision: 1;
  id: string;
  canvas: {width: number; height: number};
  duration: number;
  tickRate?: number;
  loop: boolean;
  scaleMode?: "fit" | "fill" | "stretch";
  layers: MotionLayer[];
  tracks: MotionTrack[];
  markers?: MotionMarker[];
}

export const transformProperties = ["x", "y", "scaleX", "scaleY", "rotation", "opacity"] as const;
export const allProperties: MotionProperty[] = ["x", "y", "scaleX", "scaleY", "rotation", "opacity", "visible", "tint", "frame"];

export function isGroup(layer: MotionLayer): boolean {
  return layer.kind === "group";
}

/** Properties a layer can key, in display order. */
export function layerProperties(layer: MotionLayer): MotionProperty[] {
  const base: MotionProperty[] = ["x", "y", "scaleX", "scaleY", "rotation", "opacity", "visible", "tint"];
  return !isGroup(layer) && (layer.frames?.length ?? 0) > 0 ? [...base, "frame"] : base;
}

export function isDiscrete(property: MotionProperty): boolean {
  return property === "visible" || property === "frame";
}

/** The layer's own (unkeyed) value of a property, with defineMotion defaults. */
export function baseValue(layer: MotionLayer, property: MotionProperty): KeyValue {
  switch (property) {
    case "x": return layer.x ?? 0;
    case "y": return layer.y ?? 0;
    case "scaleX": return layer.scaleX ?? 1;
    case "scaleY": return layer.scaleY ?? 1;
    case "rotation": return layer.rotation ?? 0;
    case "opacity": return layer.opacity ?? 1;
    case "visible": return layer.visible ?? true;
    case "frame": return 0;
    case "tint": return layer.tint ?? {r: 1, g: 1, b: 1};
  }
}

export function propertyRange(property: MotionProperty): [number, number] {
  switch (property) {
    case "opacity": return [0, 1];
    case "scaleX":
    case "scaleY": return [-1000, 1000];
    case "frame": return [0, 4095];
    default: return [-1_000_000, 1_000_000];
  }
}

export function defaultCurve(property: MotionProperty): MotionCurve {
  return isDiscrete(property) ? "step" : "linear";
}

export const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

/** A free layer/marker id derived from `base`. */
export function uniqueId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const clean = base.replace(/[^A-Za-z0-9._-]+/gu, "-").replace(/^[^A-Za-z0-9]+/u, "") || "layer";
  if (!used.has(clean)) return clean;
  for (let index = 2; ; index += 1) {
    const candidate = `${clean}-${index}`;
    if (!used.has(candidate)) return candidate;
  }
}

// Reading -----------------------------------------------------------------------

export interface ParsedMotion {
  doc: MotionDoc | null;
  error?: string;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** Reads a .pxmotion text leniently: structure errors are reported, values are kept as written. */
export function parseMotion(text: string): ParsedMotion {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {doc: null, error: (error as Error).message};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {doc: null, error: "not-an-object"};
  const source = raw as Record<string, unknown>;
  const canvas = (source.canvas ?? {}) as Record<string, unknown>;
  const doc: MotionDoc = {
    ...(source as object),
    format: "PrismatiXMotion",
    schemaRevision: 1,
    id: typeof source.id === "string" ? source.id : "motion",
    canvas: {width: num(canvas.width) ?? 1920, height: num(canvas.height) ?? 1080},
    duration: num(source.duration) ?? 1,
    loop: source.loop === true,
    layers: Array.isArray(source.layers) ? (source.layers as MotionLayer[]).filter((layer) => layer && typeof layer === "object") : [],
    tracks: Array.isArray(source.tracks)
      ? (source.tracks as MotionTrack[]).filter((track) => track && typeof track === "object").map((track) => ({
        ...track,
        keys: Array.isArray(track.keys) ? track.keys.map((key) => ({...key, curve: key.curve ?? defaultCurve(track.property)})) : [],
      }))
      : [],
  };
  if (source.tickRate === undefined) delete doc.tickRate;
  if (Array.isArray(source.markers)) doc.markers = source.markers as MotionMarker[];
  return {doc};
}

// Writing -----------------------------------------------------------------------

const docOrder = ["format", "schemaRevision", "id", "canvas", "duration", "tickRate", "loop", "scaleMode", "layers", "tracks", "markers"];
const layerOrder = ["id", "kind", "parent", "image", "frames", "mask", "blendMode", "z", "x", "y", "width", "height", "anchorX", "anchorY",
  "scaleX", "scaleY", "rotation", "opacity", "visible", "tint", "timeOffset", "timeScale", "inheritRotation", "inheritScale"];
const trackOrder = ["layer", "property", "keys"];
const keyOrder = ["time", "value", "curve", "bezier"];

function ordered<T extends object>(value: T, order: string[]): T {
  const result: Record<string, unknown> = {};
  const source = value as Record<string, unknown>;
  for (const key of order) if (source[key] !== undefined) result[key] = source[key];
  for (const key of Object.keys(source)) if (!(key in result) && source[key] !== undefined) result[key] = source[key];
  return result as T;
}

export function isLeaf(value: unknown): boolean {
  if (value === null || typeof value !== "object") return true;
  if (Array.isArray(value)) return value.every((item) => item === null || typeof item !== "object");
  return Object.values(value as object).every((item) => item === null || typeof item !== "object" ||
    Object.values(item as object).every((inner) => inner === null || typeof inner !== "object"));
}

function inlineJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(inlineJson).join(", ")}]`;
  const entries = Object.entries(value as object).filter(([, item]) => item !== undefined);
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}: ${inlineJson(item)}`).join(", ")}}`;
}

/** JSON with small records (keys, frames, colours) kept on one line, so long clips stay readable. */
export function prettyJson(value: unknown, indent = ""): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const inner = `${indent}  `;
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    if (value.every((item) => item === null || typeof item !== "object")) return JSON.stringify(value);
    return `[\n${value.map((item) => `${inner}${prettyJson(item, inner)}`).join(",\n")}\n${indent}]`;
  }
  const entries = Object.entries(value as object).filter(([, item]) => item !== undefined);
  if (entries.length === 0) return "{}";
  if (isLeaf(value)) {
    const line = inlineJson(value);
    if (line.length + indent.length <= 120) return line;
  }
  return `{\n${entries.map(([key, item]) => `${inner}${JSON.stringify(key)}: ${prettyJson(item, inner)}`).join(",\n")}\n${indent}}`;
}

export function serializeMotion(doc: MotionDoc): string {
  const clean: MotionDoc = ordered({
    ...doc,
    layers: doc.layers.map((layer) => ordered(layer, layerOrder)),
    tracks: doc.tracks.map((track) => ordered({...track, keys: track.keys.map((key) => ordered(key, keyOrder))}, trackOrder)),
    ...(doc.markers && doc.markers.length > 0 ? {markers: doc.markers} : {markers: undefined}),
  }, docOrder);
  return `${prettyJson(clean)}\n`;
}

// Time ---------------------------------------------------------------------------

export function rate(doc: MotionDoc): number {
  return doc.tickRate && doc.tickRate > 0 ? doc.tickRate : 1;
}

export function toSeconds(doc: MotionDoc, authored: number): number {
  return authored / rate(doc);
}

export function toAuthored(doc: MotionDoc, seconds: number): number {
  return seconds * rate(doc);
}

export function durationSeconds(doc: MotionDoc): number {
  return Math.max(0.000001, doc.duration / rate(doc));
}

/** Converts every time in the clip between seconds and ticks so playback is unchanged. */
export function retime(doc: MotionDoc, nextRate: number | undefined): MotionDoc {
  const from = rate(doc);
  const to = nextRate && nextRate > 0 ? nextRate : 1;
  const factor = to / from;
  const round = (value: number) => (nextRate ? Math.round(value * factor * 1000) / 1000 : Number((value * factor).toFixed(6)));
  const next: MotionDoc = {
    ...doc,
    duration: round(doc.duration),
    layers: doc.layers.map((layer) => (layer.timeOffset === undefined ? layer : {...layer, timeOffset: round(layer.timeOffset)})),
    tracks: doc.tracks.map((track) => ({...track, keys: track.keys.map((key) => ({...key, time: round(key.time)}))})),
    ...(doc.markers ? {markers: doc.markers.map((marker) => ({...marker, time: round(marker.time)}))} : {}),
  };
  if (nextRate) next.tickRate = nextRate;
  else delete next.tickRate;
  return next;
}

// Editing helpers -------------------------------------------------------------------

export function findTrack(doc: MotionDoc, layer: string, property: MotionProperty): MotionTrack | undefined {
  return doc.tracks.find((track) => track.layer === layer && track.property === property);
}

export const timeEpsilon = 1e-6;

export function sameTime(a: number, b: number): boolean {
  return Math.abs(a - b) < timeEpsilon * Math.max(1, Math.abs(a));
}

/** Adds or replaces the key at `time` (keeping its curve), creating the track when needed. */
export function setKey(doc: MotionDoc, layer: string, property: MotionProperty, time: number, value: KeyValue, curve?: MotionCurve): MotionDoc {
  const existing = findTrack(doc, layer, property);
  if (!existing) {
    return {...doc, tracks: [...doc.tracks, {layer, property, keys: [{time, value, curve: curve ?? defaultCurve(property)}]}]};
  }
  const keys = [...existing.keys];
  const index = keys.findIndex((key) => sameTime(key.time, time));
  if (index >= 0) keys[index] = {...keys[index]!, value, ...(curve ? {curve} : {})};
  else {
    // A new key between two keys inherits the interval's curve, so the shape stays.
    const before = [...keys].reverse().find((key) => key.time < time);
    const inherited: Partial<MotionKey> = curve ? {curve} : before ? {curve: before.curve, ...(before.bezier ? {bezier: before.bezier} : {})} : {curve: defaultCurve(property)};
    keys.push({time, value, curve: inherited.curve ?? defaultCurve(property), ...(inherited.bezier ? {bezier: inherited.bezier} : {})});
    keys.sort((a, b) => a.time - b.time);
  }
  return {...doc, tracks: doc.tracks.map((track) => (track === existing ? {...track, keys} : track))};
}

export function updateLayer(doc: MotionDoc, id: string, patch: Partial<MotionLayer>): MotionDoc {
  return {
    ...doc,
    layers: doc.layers.map((layer) => {
      if (layer.id !== id) return layer;
      const next: MotionLayer = {...layer, ...patch};
      for (const key of Object.keys(patch) as (keyof MotionLayer)[]) if (patch[key] === undefined) delete next[key];
      return next;
    }),
  };
}

/** Renames a layer everywhere it is referenced (parents, masks, tracks). */
export function renameLayer(doc: MotionDoc, from: string, to: string): MotionDoc {
  if (from === to) return doc;
  return {
    ...doc,
    layers: doc.layers.map((layer) => ({
      ...layer,
      id: layer.id === from ? to : layer.id,
      ...(layer.parent === from ? {parent: to} : {}),
      ...(layer.mask === from ? {mask: to} : {}),
    })),
    tracks: doc.tracks.map((track) => (track.layer === from ? {...track, layer: to} : track)),
  };
}

/** Removes a layer, its tracks, and references to it; children move to its parent. */
export function removeLayer(doc: MotionDoc, id: string): MotionDoc {
  const removed = doc.layers.find((layer) => layer.id === id);
  return {
    ...doc,
    layers: doc.layers.filter((layer) => layer.id !== id).map((layer) => {
      const next = {...layer};
      if (next.parent === id) {
        if (removed?.parent) next.parent = removed.parent;
        else delete next.parent;
      }
      if (next.mask === id) delete next.mask;
      return next;
    }),
    tracks: doc.tracks.filter((track) => track.layer !== id),
  };
}

export function duplicateLayer(doc: MotionDoc, id: string): {doc: MotionDoc; id: string} {
  const source = doc.layers.find((layer) => layer.id === id);
  if (!source) return {doc, id};
  const copyId = uniqueId(`${id}-copy`, doc.layers.map((layer) => layer.id));
  const index = doc.layers.indexOf(source);
  const layers = [...doc.layers];
  layers.splice(index + 1, 0, {...structuredClone(source), id: copyId});
  const tracks = [...doc.tracks, ...doc.tracks.filter((track) => track.layer === id).map((track) => ({...structuredClone(track), layer: copyId}))];
  return {doc: {...doc, layers, tracks}, id: copyId};
}

/** Layer ids that descend from `id` (excluded as parents to avoid cycles). */
export function descendants(doc: MotionDoc, id: string): Set<string> {
  const result = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const layer of doc.layers) {
      if (layer.parent && (layer.parent === id || result.has(layer.parent)) && !result.has(layer.id)) {
        result.add(layer.id);
        changed = true;
      }
    }
  }
  return result;
}

/** Layers in tree order (parents first, children indented under them). */
export function layerTree(doc: MotionDoc): {layer: MotionLayer; depth: number}[] {
  const ids = new Set(doc.layers.map((layer) => layer.id));
  const children = new Map<string | undefined, MotionLayer[]>();
  for (const layer of doc.layers) {
    const parent = layer.parent && ids.has(layer.parent) && layer.parent !== layer.id ? layer.parent : undefined;
    children.set(parent, [...(children.get(parent) ?? []), layer]);
  }
  const result: {layer: MotionLayer; depth: number}[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | undefined, depth: number) => {
    // Front-most (highest z) first, like a layer stack.
    const list = [...(children.get(parent) ?? [])].sort((a, b) => (b.z ?? 0) - (a.z ?? 0));
    for (const layer of list) {
      if (seen.has(layer.id)) continue;
      seen.add(layer.id);
      result.push({layer, depth});
      walk(layer.id, depth + 1);
    }
  };
  walk(undefined, 0);
  for (const layer of doc.layers) if (!seen.has(layer.id)) result.push({layer, depth: 0});
  return result;
}

export function tintToHex(tint: Tint | undefined): string {
  const value = tint ?? {r: 1, g: 1, b: 1};
  const channel = (amount: number) => Math.round(Math.min(1, Math.max(0, amount)) * 255).toString(16).padStart(2, "0").toUpperCase();
  return `#${channel(value.r)}${channel(value.g)}${channel(value.b)}`;
}

export function hexToTint(hex: string | undefined): Tint | undefined {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/iu.exec(hex ?? "");
  if (!match) return undefined;
  const channel = (part: string) => Math.round((parseInt(part, 16) / 255) * 1000) / 1000;
  return {r: channel(match[1]!), g: channel(match[2]!), b: channel(match[3]!)};
}

export function emptyMotion(id: string, width: number, height: number): MotionDoc {
  return {format: "PrismatiXMotion", schemaRevision: 1, id, canvas: {width, height}, duration: 2, loop: false, layers: [], tracks: []};
}
