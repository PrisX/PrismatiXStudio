import type {Bezier, MotionCurve} from "@/lib/motion/easing";
import {
  baseValue, defaultCurve, findTrack, isDiscrete, rate, sameTime, setKey, updateLayer,
  type KeyValue, type MotionDoc, type MotionKey, type MotionLayer, type MotionProperty,
} from "@/lib/motion/model";
import {clipTimeOfLocal, layerLocalTime, propertyValueAt} from "@/lib/motion/sample";
import type {ClipboardKey, KeyRef} from "./store";

// Editing operations on a clip, all pure: they take a document and return the
// next one. Keys live on their layer's local clock; these helpers convert
// between that clock and the clip ruler the author sees.

export function layerById(doc: MotionDoc, id: string): MotionLayer | undefined {
  return doc.layers.find((layer) => layer.id === id);
}

/** Authored key time on `layer`'s clock for a clip time in seconds. */
export function localAuthored(doc: MotionDoc, layer: string, clipSeconds: number): number {
  const local = layerLocalTime(doc, layer, clipSeconds) * rate(doc);
  // Ticks are whole when the clip uses them; seconds keep 4 decimals.
  return doc.tickRate ? Math.round(local * 1000) / 1000 : Math.round(local * 10000) / 10000;
}

/** Clip time in seconds of an authored key time on `layer`'s clock. */
export function keyClipSeconds(doc: MotionDoc, layer: string, authored: number): number {
  return clipTimeOfLocal(doc, layer, authored / rate(doc));
}

/** The property's value at a clip time: sampled from its track, or the layer's own value. */
export function valueAt(doc: MotionDoc, layerId: string, property: MotionProperty, clipSeconds: number): KeyValue {
  const layer = layerById(doc, layerId);
  if (!layer) return 0;
  const track = findTrack(doc, layerId, property);
  const sampled = propertyValueAt(doc, track, layer, layerLocalTime(doc, layerId, clipSeconds));
  return sampled ?? baseValue(layer, property);
}

/** Sets a value: keys it at the playhead when the property is animated, else changes the layer. */
export function setValue(doc: MotionDoc, layerId: string, property: MotionProperty, value: KeyValue, clipSeconds: number): MotionDoc {
  const track = findTrack(doc, layerId, property);
  if (track && track.keys.length > 0) return setKey(doc, layerId, property, localAuthored(doc, layerId, clipSeconds), value);
  if (property === "frame") return setKey(doc, layerId, property, localAuthored(doc, layerId, clipSeconds), value);
  return updateLayer(doc, layerId, {[property]: value} as Partial<MotionLayer>);
}

export function keyAt(doc: MotionDoc, layerId: string, property: MotionProperty, clipSeconds: number): MotionKey | undefined {
  const time = localAuthored(doc, layerId, clipSeconds);
  return findTrack(doc, layerId, property)?.keys.find((key) => sameTime(key.time, time));
}

/** Adds a key with the current value at the playhead (or removes the key that is there). */
export function toggleKey(doc: MotionDoc, layerId: string, property: MotionProperty, clipSeconds: number): {doc: MotionDoc; added: KeyRef | null} {
  const time = localAuthored(doc, layerId, clipSeconds);
  if (keyAt(doc, layerId, property, clipSeconds)) return {doc: deleteKeys(doc, [{layer: layerId, property, time}]), added: null};
  return {doc: setKey(doc, layerId, property, time, valueAt(doc, layerId, property, clipSeconds)), added: {layer: layerId, property, time}};
}

export function addKey(doc: MotionDoc, layerId: string, property: MotionProperty, clipSeconds: number): {doc: MotionDoc; ref: KeyRef} {
  const time = Math.max(0, localAuthored(doc, layerId, clipSeconds));
  return {doc: setKey(doc, layerId, property, time, valueAt(doc, layerId, property, clipSeconds)), ref: {layer: layerId, property, time}};
}

export function deleteKeys(doc: MotionDoc, refs: readonly KeyRef[]): MotionDoc {
  if (refs.length === 0) return doc;
  const tracks = doc.tracks
    .map((track) => ({
      ...track,
      keys: track.keys.filter((key) => !refs.some((ref) => ref.layer === track.layer && ref.property === track.property && sameTime(ref.time, key.time))),
    }))
    .filter((track) => track.keys.length > 0);
  return {...doc, tracks};
}

function snapTime(doc: MotionDoc, authored: number): number {
  return doc.tickRate ? Math.round(authored * 1000) / 1000 : Math.round(authored * 10000) / 10000;
}

/**
 * Moves keys by `deltaSeconds` on the clip ruler. Keys keep their order;
 * a moved key dropped on an unmoved one replaces it.
 */
export function moveKeys(doc: MotionDoc, refs: readonly KeyRef[], deltaSeconds: number): {doc: MotionDoc; refs: KeyRef[]} {
  const moved: KeyRef[] = [];
  const tracks = doc.tracks.map((track) => {
    const selected = refs.filter((ref) => ref.layer === track.layer && ref.property === track.property);
    if (selected.length === 0) return track;
    const shifted: MotionKey[] = [];
    const kept: MotionKey[] = [];
    for (const key of track.keys) {
      if (selected.some((ref) => sameTime(ref.time, key.time))) {
        const clip = keyClipSeconds(doc, track.layer, key.time) + deltaSeconds;
        const time = Math.max(0, snapTime(doc, localAuthored(doc, track.layer, clip)));
        shifted.push({...key, time});
        moved.push({layer: track.layer, property: track.property, time});
      } else kept.push(key);
    }
    const keys = [...kept.filter((key) => !shifted.some((item) => sameTime(item.time, key.time))), ...shifted].sort((a, b) => a.time - b.time);
    return {...track, keys};
  });
  return {doc: {...doc, tracks}, refs: moved};
}

export function setCurve(doc: MotionDoc, refs: readonly KeyRef[], curve: MotionCurve, bezier?: Bezier): MotionDoc {
  return {
    ...doc,
    tracks: doc.tracks.map((track) => {
      if (isDiscrete(track.property)) return track;
      if (!refs.some((ref) => ref.layer === track.layer && ref.property === track.property)) return track;
      return {
        ...track,
        keys: track.keys.map((key) => {
          if (!refs.some((ref) => ref.layer === track.layer && ref.property === track.property && sameTime(ref.time, key.time))) return key;
          const next: MotionKey = {time: key.time, value: key.value, curve};
          if (curve === "cubicBezier") next.bezier = bezier ?? key.bezier ?? {x1: 0.25, y1: 0.1, x2: 0.25, y2: 1};
          return next;
        }),
      };
    }),
  };
}

export function setKeyValue(doc: MotionDoc, ref: KeyRef, value: KeyValue): MotionDoc {
  return {
    ...doc,
    tracks: doc.tracks.map((track) => track.layer === ref.layer && track.property === ref.property
      ? {...track, keys: track.keys.map((key) => (sameTime(key.time, ref.time) ? {...key, value} : key))}
      : track),
  };
}

export function findKey(doc: MotionDoc, ref: KeyRef): MotionKey | undefined {
  return findTrack(doc, ref.layer, ref.property)?.keys.find((key) => sameTime(key.time, ref.time));
}

/** The key after `ref` on its track (the interval `ref`'s curve shapes). */
export function nextKey(doc: MotionDoc, ref: KeyRef): MotionKey | undefined {
  const keys = findTrack(doc, ref.layer, ref.property)?.keys ?? [];
  const index = keys.findIndex((key) => sameTime(key.time, ref.time));
  return index >= 0 ? keys[index + 1] : undefined;
}

export function copyKeys(doc: MotionDoc, refs: readonly KeyRef[]): ClipboardKey[] {
  const found = refs
    .map((ref) => ({ref, key: findKey(doc, ref)}))
    .filter((item): item is {ref: KeyRef; key: MotionKey} => item.key !== undefined);
  if (found.length === 0) return [];
  const start = Math.min(...found.map((item) => keyClipSeconds(doc, item.ref.layer, item.ref.time)));
  return found.map(({ref, key}) => ({
    layer: ref.layer,
    property: ref.property,
    offset: keyClipSeconds(doc, ref.layer, ref.time) - start,
    key: structuredClone(key),
  }));
}

/**
 * Pastes copied keys at the playhead. Keys go back to their own layer and
 * property; when exactly one layer was copied and another layer is selected,
 * they go to the selected layer instead.
 */
export function pasteKeys(doc: MotionDoc, clipboard: readonly ClipboardKey[], clipSeconds: number, targetLayer: string | null): {doc: MotionDoc; refs: KeyRef[]} {
  const layers = new Set(clipboard.map((item) => item.layer));
  const retarget = layers.size === 1 && targetLayer && layerById(doc, targetLayer) ? targetLayer : null;
  let next = doc;
  const refs: KeyRef[] = [];
  for (const item of clipboard) {
    const layer = retarget ?? item.layer;
    const target = layerById(next, layer);
    if (!target) continue;
    if (item.property === "frame" && !(target.frames?.length)) continue;
    const time = Math.max(0, localAuthored(next, layer, clipSeconds + item.offset));
    next = setKey(next, layer, item.property, time, structuredClone(item.key.value), item.key.curve);
    if (item.key.bezier) {
      next = {...next, tracks: next.tracks.map((track) => track.layer === layer && track.property === item.property
        ? {...track, keys: track.keys.map((key) => (sameTime(key.time, time) ? {...key, bezier: {...item.key.bezier!}} : key))}
        : track)};
    }
    refs.push({layer, property: item.property, time});
  }
  return {doc: next, refs};
}

/** Every key time on the clip ruler (seconds), for snapping and key navigation. */
export function allKeyTimes(doc: MotionDoc, layerFilter?: string): number[] {
  const times = new Set<number>();
  for (const track of doc.tracks) {
    if (layerFilter && track.layer !== layerFilter) continue;
    for (const key of track.keys) times.add(Math.round(keyClipSeconds(doc, track.layer, key.time) * 1e6) / 1e6);
  }
  return [...times].sort((a, b) => a - b);
}

export function defaultKeyCurve(property: MotionProperty): MotionCurve {
  return defaultCurve(property);
}
