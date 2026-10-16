import {durationSeconds, findTrack, layerProperties, rate, removeLayer, type MotionProperty} from "@/lib/motion/model";
import {addKey, allKeyTimes, copyKeys, deleteKeys, layerById, pasteKeys} from "./ops";
import {useClip, type KeyRef} from "./store";

// Clip actions shared by toolbar buttons and keyboard commands.

export function frameStep(): number {
  const doc = useClip.getState().doc;
  if (!doc) return 1 / 60;
  return doc.tickRate ? 1 / rate(doc) : 1 / 60;
}

/** K: key the active property, else every animated property of the selected layer. */
export function addKeyAtPlayhead() {
  const state = useClip.getState();
  const doc = state.doc;
  if (!doc) return;
  const active = state.activeProperty && layerById(doc, state.activeProperty.layer) ? state.activeProperty : null;
  const layerId = active?.layer ?? state.selectedLayer ?? doc.layers[0]?.id;
  if (!layerId) return;
  const layer = layerById(doc, layerId);
  if (!layer) return;
  let properties: MotionProperty[];
  if (active) properties = [active.property];
  else {
    const animated = layerProperties(layer).filter((property) => findTrack(doc, layerId, property));
    properties = animated.length > 0 ? animated : ["x", "y"];
  }
  let next = doc;
  const refs: KeyRef[] = [];
  for (const property of properties) {
    const result = addKey(next, layerId, property, state.time);
    next = result.doc;
    refs.push(result.ref);
  }
  state.commit(next);
  state.setSelectedKeys(refs);
  state.toggleExpanded(layerId, true);
}

export function deleteSelection() {
  const state = useClip.getState();
  const doc = state.doc;
  if (!doc) return;
  if (state.selectedKeys.length > 0) {
    state.commit(deleteKeys(doc, state.selectedKeys));
    state.setSelectedKeys([]);
    return;
  }
  if (state.selectedMarker) {
    state.commit({...doc, markers: (doc.markers ?? []).filter((marker) => marker.id !== state.selectedMarker)});
    state.selectMarker(null);
    return;
  }
  if (state.selectedLayer) {
    const index = doc.layers.findIndex((layer) => layer.id === state.selectedLayer);
    const next = removeLayer(doc, state.selectedLayer);
    state.commit(next);
    state.selectLayer(next.layers[Math.min(index, next.layers.length - 1)]?.id ?? null);
  }
}

export function copySelection(): boolean {
  const state = useClip.getState();
  if (!state.doc || state.selectedKeys.length === 0) return false;
  state.set({clipboard: copyKeys(state.doc, state.selectedKeys)});
  return true;
}

export function cutSelection() {
  if (copySelection()) deleteSelection();
}

export function paste() {
  const state = useClip.getState();
  if (!state.doc || state.clipboard.length === 0) return;
  const result = pasteKeys(state.doc, state.clipboard, state.time, state.selectedLayer);
  state.commit(result.doc);
  state.setSelectedKeys(result.refs);
}

export function stepFrames(count: number) {
  const state = useClip.getState();
  state.setPlaying(false);
  state.setTime(state.time + frameStep() * count);
}

export function jumpKey(direction: 1 | -1, layer?: string) {
  const state = useClip.getState();
  if (!state.doc) return;
  const times = allKeyTimes(state.doc, layer);
  const now = state.time;
  const target = direction > 0 ? times.find((time) => time > now + 1e-6) : [...times].reverse().find((time) => time < now - 1e-6);
  if (target !== undefined) {
    state.setPlaying(false);
    state.setTime(target);
  }
}

export function goTo(edge: "start" | "end") {
  const state = useClip.getState();
  if (!state.doc) return;
  state.setPlaying(false);
  state.setTime(edge === "start" ? 0 : durationSeconds(state.doc));
}

/** J/L shuttle: each press in the same direction doubles the speed (up to 8x); the opposite direction slows down. */
export function shuttle(direction: 1 | -1) {
  const state = useClip.getState();
  const current = state.playing ? state.speed : 0;
  let next: number;
  if (current === 0 || Math.sign(current) !== direction) next = Math.sign(current) === -direction && Math.abs(current) > 1 ? current / 2 : direction;
  else next = Math.min(8, Math.abs(current) * 2) * direction;
  state.setSpeed(next);
  state.setPlaying(true);
}

export function togglePlay() {
  const state = useClip.getState();
  if (!state.playing && state.speed < 0) state.setSpeed(1);
  state.setPlaying(!state.playing);
}

export function selectAllKeys() {
  const state = useClip.getState();
  if (!state.doc) return;
  const layer = state.selectedLayer;
  const refs: KeyRef[] = [];
  for (const track of state.doc.tracks) {
    if (layer && track.layer !== layer) continue;
    for (const key of track.keys) refs.push({layer: track.layer, property: track.property, time: key.time});
  }
  state.setSelectedKeys(refs);
}
