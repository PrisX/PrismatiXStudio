import {motionCurve} from "./easing.ts";
import {rate, type MotionDoc, type MotionKey, type MotionLayer, type MotionTrack, type Tint} from "./model.ts";

// A port of the engine's MotionSampler (Engine/SDK/Motion.cpp): local clocks
// through the parent chain, keyed state, affine composition with anchors and
// selective rotation/scale inheritance, inherited opacity, tint and visibility.
// Draw order is a stable sort by z, as the Runtime draws.

export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export const identity: Affine = {a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0};

export function multiply(parent: Affine, child: Affine): Affine {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    tx: parent.a * child.tx + parent.c * child.ty + parent.tx,
    ty: parent.b * child.tx + parent.d * child.ty + parent.ty,
  };
}

export function invert(m: Affine): Affine | null {
  const det = m.a * m.d - m.b * m.c;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    tx: (m.c * m.ty - m.d * m.tx) / det,
    ty: (m.b * m.tx - m.a * m.ty) / det,
  };
}

export function apply(m: Affine, x: number, y: number): [number, number] {
  return [m.a * x + m.c * y + m.tx, m.b * x + m.d * y + m.ty];
}

function filterParent(parent: Affine, parentRotation: number, inheritRotation: boolean, inheritScale: boolean): Affine {
  if (inheritRotation && inheritScale) return parent;
  const filtered = {...parent};
  if (!inheritRotation && !inheritScale) {
    filtered.a = filtered.d = 1;
    filtered.b = filtered.c = 0;
    return filtered;
  }
  if (![parent.a, parent.b, parent.c, parent.d, parentRotation].every(Number.isFinite)) return parent;
  const radians = (parentRotation * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  if (inheritRotation) {
    filtered.a = cosine;
    filtered.b = sine;
    filtered.c = -sine;
    filtered.d = cosine;
  } else {
    filtered.a = cosine * parent.a + sine * parent.b;
    filtered.b = -sine * parent.a + cosine * parent.b;
    filtered.c = cosine * parent.c + sine * parent.d;
    filtered.d = -sine * parent.c + cosine * parent.d;
  }
  return filtered;
}

/** IEEE remainder, like std::remainder. */
function remainder(x: number, y: number): number {
  return x - y * Math.round(x / y);
}

export interface LayerState {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  opacity: number;
  tint: Tint;
  visible: boolean;
  frame: number;
}

export interface LayerPose {
  layer: MotionLayer;
  index: number;
  /** Local time of the layer in seconds. */
  localTime: number;
  /** Its own keyed state, before inheritance. */
  state: LayerState;
  transform: Affine;
  /** Parent transform after inheritance filtering (what `state` is relative to). */
  parentTransform: Affine;
  worldRotation: number;
  opacity: number;
  tint: Tint;
  visible: boolean;
}

export interface MotionPose {
  /** Clip position in seconds after loop/clamp. */
  position: number;
  layers: LayerPose[];
  byId: Map<string, LayerPose>;
  /** Indices into `layers`, back to front. */
  drawOrder: number[];
}

function rightIndex(keys: readonly MotionKey[], time: number, scale: number): number {
  // First key with key.time > time (upper_bound).
  let low = 0;
  let high = keys.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (time < keys[middle]!.time / scale) high = middle;
    else low = middle + 1;
  }
  return low;
}

export function sampleNumber(track: MotionTrack, time: number, scale = 1): number | undefined {
  const keys = track.keys;
  const right = rightIndex(keys, time, scale);
  if (right === 0) return undefined;
  const left = keys[right - 1]!;
  if (typeof left.value !== "number") return undefined;
  const next = keys[right];
  if (!next || left.curve === "step" || typeof next.value !== "number") return left.value;
  const fraction = (time - left.time / scale) / (next.time / scale - left.time / scale);
  return left.value + (next.value - left.value) * motionCurve(left.curve, fraction, left.bezier);
}

export function sampleTint(track: MotionTrack, time: number, scale = 1): Tint | undefined {
  const keys = track.keys;
  const right = rightIndex(keys, time, scale);
  if (right === 0) return undefined;
  const left = keys[right - 1]!;
  const from = left.value as Tint;
  if (typeof from !== "object") return undefined;
  const next = keys[right];
  if (!next || left.curve === "step" || typeof next.value !== "object") return from;
  const to = next.value as Tint;
  const fraction = (time - left.time / scale) / (next.time / scale - left.time / scale);
  const weight = motionCurve(left.curve, fraction, left.bezier);
  const channel = (a: number, b: number) => Math.min(1, Math.max(0, a + (b - a) * weight));
  return {r: channel(from.r, to.r), g: channel(from.g, to.g), b: channel(from.b, to.b)};
}

function sampleStep<T>(track: MotionTrack, time: number, scale: number): T | undefined {
  const right = rightIndex(track.keys, time, scale);
  return right === 0 ? undefined : (track.keys[right - 1]!.value as T);
}

/** Layers with parents before children; layers in a cycle or with a missing parent are roots. */
export function hierarchyOrder(layers: readonly MotionLayer[]): number[] {
  const index = new Map(layers.map((layer, position) => [layer.id, position]));
  const order: number[] = [];
  const done = new Set<number>();
  for (let position = 0; position < layers.length; position += 1) {
    const chain: number[] = [];
    const onChain = new Set<number>();
    let cursor: number | undefined = position;
    while (cursor !== undefined && !done.has(cursor) && !onChain.has(cursor)) {
      onChain.add(cursor);
      chain.push(cursor);
      const parent: string | undefined = layers[cursor]!.parent;
      cursor = parent === undefined ? undefined : index.get(parent);
    }
    for (let item = chain.length - 1; item >= 0; item -= 1) {
      order.push(chain[item]!);
      done.add(chain[item]!);
    }
  }
  return order;
}

/** Samples the clip at `seconds` (clip time, before loop wrap). */
export function sampleMotion(doc: MotionDoc, seconds: number): MotionPose {
  const scale = rate(doc);
  const duration = Math.max(0.000001, doc.duration / scale);
  const finite = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  const position = doc.loop ? finite % duration : Math.min(finite, duration);
  const layers = doc.layers;
  const index = new Map(layers.map((layer, position) => [layer.id, position]));
  const order = hierarchyOrder(layers);
  const parentOf = (layer: MotionLayer) => {
    const parent = layer.parent === undefined ? undefined : index.get(layer.parent);
    return parent !== undefined && layers[parent] !== layer ? parent : undefined;
  };

  const localTimes = new Array<number>(layers.length).fill(position);
  for (const position_ of order) {
    const layer = layers[position_]!;
    const parent = parentOf(layer);
    const parentTime = parent !== undefined ? localTimes[parent]! : position;
    localTimes[position_] = parentTime * (layer.timeScale ?? 1) + (layer.timeOffset ?? 0) / scale;
  }

  const states: LayerState[] = layers.map((layer) => ({
    x: layer.x ?? 0,
    y: layer.y ?? 0,
    scaleX: layer.scaleX ?? 1,
    scaleY: layer.scaleY ?? 1,
    rotation: layer.rotation ?? 0,
    opacity: layer.opacity ?? 1,
    tint: layer.tint ?? {r: 1, g: 1, b: 1},
    visible: layer.visible ?? true,
    frame: 0,
  }));

  for (const track of doc.tracks) {
    const layerIndex = index.get(track.layer);
    if (layerIndex === undefined || track.keys.length === 0) continue;
    const state = states[layerIndex]!;
    const time = localTimes[layerIndex]!;
    switch (track.property) {
      case "visible": {
        const value = sampleStep<boolean>(track, time, scale);
        if (typeof value === "boolean") state.visible = value;
        break;
      }
      case "frame": {
        const value = sampleStep<number>(track, time, scale);
        if (typeof value === "number") state.frame = value;
        break;
      }
      case "tint": {
        const value = sampleTint(track, time, scale);
        if (value) state.tint = value;
        break;
      }
      default: {
        const value = sampleNumber(track, time, scale);
        if (value !== undefined) state[track.property] = value;
      }
    }
  }

  const poses = new Array<LayerPose>(layers.length);
  for (const position_ of order) {
    const layer = layers[position_]!;
    const state = states[position_]!;
    const radians = (state.rotation * Math.PI) / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    const width = layer.width ?? 0;
    const height = layer.height ?? 0;
    const anchorX = layer.anchorX ?? 0;
    const anchorY = layer.anchorY ?? 0;
    const local: Affine = {
      a: cosine * state.scaleX,
      b: sine * state.scaleX,
      c: -sine * state.scaleY,
      d: cosine * state.scaleY,
      tx: 0,
      ty: 0,
    };
    local.tx = state.x - local.a * anchorX * width - local.c * anchorY * height;
    local.ty = state.y - local.b * anchorX * width - local.d * anchorY * height;
    const parent = parentOf(layer);
    const parentPose = parent !== undefined ? poses[parent] : undefined;
    const inheritRotation = layer.inheritRotation ?? true;
    const parentTransform = parentPose
      ? filterParent(parentPose.transform, parentPose.worldRotation, inheritRotation, layer.inheritScale ?? true)
      : identity;
    const transform = parentPose ? multiply(parentTransform, local) : local;
    const parentTint = parentPose?.tint ?? {r: 1, g: 1, b: 1};
    poses[position_] = {
      layer,
      index: position_,
      localTime: localTimes[position_]!,
      state,
      transform,
      parentTransform,
      worldRotation: remainder(state.rotation + (parentPose && inheritRotation ? parentPose.worldRotation : 0), 360),
      opacity: state.opacity * (parentPose ? parentPose.opacity : 1),
      tint: {r: state.tint.r * parentTint.r, g: state.tint.g * parentTint.g, b: state.tint.b * parentTint.b},
      visible: state.visible && (!parentPose || parentPose.visible),
    };
  }

  const drawOrder = layers.map((_, position_) => position_).sort((left, right) => (layers[left]!.z ?? 0) - (layers[right]!.z ?? 0) || left - right);
  return {position, layers: poses, byId: new Map(poses.map((pose) => [pose.layer.id, pose])), drawOrder};
}

/** The value a property has at a layer-local time, from its track or the layer's own value. */
export function propertyValueAt(doc: MotionDoc, track: MotionTrack | undefined, layer: MotionLayer, localSeconds: number) {
  const scale = rate(doc);
  if (!track || track.keys.length === 0) return undefined;
  switch (track.property) {
    case "visible": return sampleStep<boolean>(track, localSeconds, scale) ?? (layer.visible ?? true);
    case "frame": return sampleStep<number>(track, localSeconds, scale) ?? 0;
    case "tint": return sampleTint(track, localSeconds, scale) ?? (layer.tint ?? {r: 1, g: 1, b: 1});
    default: return sampleNumber(track, localSeconds, scale);
  }
}

/** Converts a clip time (seconds) to a layer's local time (seconds) through its parents. */
export function layerLocalTime(doc: MotionDoc, layerId: string, clipSeconds: number): number {
  const scale = rate(doc);
  const byId = new Map(doc.layers.map((layer) => [layer.id, layer]));
  const chain: MotionLayer[] = [];
  const seen = new Set<string>();
  let cursor = byId.get(layerId);
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    chain.unshift(cursor);
    cursor = cursor.parent ? byId.get(cursor.parent) : undefined;
  }
  let time = clipSeconds;
  for (const layer of chain) time = time * (layer.timeScale ?? 1) + (layer.timeOffset ?? 0) / scale;
  return time;
}

/** Inverse of layerLocalTime (for placing a layer's keys on the clip ruler). */
export function clipTimeOfLocal(doc: MotionDoc, layerId: string, localSeconds: number): number {
  const scale = rate(doc);
  const byId = new Map(doc.layers.map((layer) => [layer.id, layer]));
  const chain: MotionLayer[] = [];
  const seen = new Set<string>();
  let cursor = byId.get(layerId);
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    chain.push(cursor);
    cursor = cursor.parent ? byId.get(cursor.parent) : undefined;
  }
  let time = localSeconds;
  for (const layer of chain) {
    const timeScale = layer.timeScale ?? 1;
    time = timeScale === 0 ? 0 : (time - (layer.timeOffset ?? 0) / scale) / timeScale;
  }
  return time;
}
