import {identifierPattern, rate, type MotionDoc} from "./model.ts";

// Fast, local checks that mirror the motion contract and the SDK's semantic
// rules (semantic.ts motionSemantics) so problems show next to the field
// while typing. The SDK (via the bridge) stays the authority before saving.

export interface MotionIssue {
  code: string;
  /** i18n key suffix in the motion message table (`issue.<key>`). */
  key: string;
  severity: "error" | "warning";
  layer?: string;
  track?: string;
  marker?: string;
  field?: string;
  values?: Record<string, string | number>;
}

const safePath = (value: string) =>
  value.length > 0 && !value.startsWith("/") && !/^[A-Za-z]:/u.test(value) && !value.includes("\\") && !value.includes(":") &&
  !value.startsWith("asset:") && !value.split("/").some((part) => part === "" || part === "." || part === "..");

export function validateMotion(doc: MotionDoc): MotionIssue[] {
  const issues: MotionIssue[] = [];
  const push = (issue: Omit<MotionIssue, "severity"> & {severity?: MotionIssue["severity"]}) => issues.push({severity: "error", ...issue});
  const tickRate = rate(doc);
  if (!identifierPattern.test(doc.id)) push({code: "id", key: "clipId", field: "id"});
  if (!(doc.canvas.width > 0 && doc.canvas.width <= 16384 && doc.canvas.height > 0 && doc.canvas.height <= 16384))
    push({code: "canvas", key: "canvas", field: "canvas"});
  if (doc.tickRate !== undefined && !(doc.tickRate >= 0.001 && doc.tickRate <= 1000)) push({code: "tickRate", key: "tickRate", field: "tickRate"});
  const seconds = doc.duration / tickRate;
  if (!(doc.duration > 0) || seconds < 0.000001 || seconds > 86400) push({code: "PXSDKSEM1416", key: "duration", field: "duration"});
  if (doc.layers.length === 0) push({code: "layers", key: "noLayers"});

  const ids = new Set<string>();
  const byId = new Map(doc.layers.map((layer) => [layer.id, layer]));
  for (const layer of doc.layers) {
    if (!identifierPattern.test(layer.id)) push({code: "layerId", key: "layerId", layer: layer.id, field: "id"});
    if (ids.has(layer.id)) push({code: "PXSDKSEM-dup", key: "layerDuplicate", layer: layer.id, field: "id"});
    ids.add(layer.id);
    const group = layer.kind === "group";
    if (!group) {
      if (!layer.image) push({code: "image", key: "imageMissing", layer: layer.id, field: "image"});
      else if (!safePath(layer.image) || /\.(?:pxmotion|pxportrait)$/iu.test(layer.image))
        push({code: "PXSDKSEM1407", key: "imagePath", layer: layer.id, field: "image"});
      if (!(Number(layer.width) > 0) || !(Number(layer.height) > 0)) push({code: "size", key: "size", layer: layer.id, field: "size"});
    }
    for (const [field, value] of [["anchorX", layer.anchorX], ["anchorY", layer.anchorY]] as const)
      if (value !== undefined && (value < -16 || value > 16)) push({code: "anchor", key: "anchor", layer: layer.id, field});
    if (layer.opacity !== undefined && (layer.opacity < 0 || layer.opacity > 1)) push({code: "opacity", key: "opacity", layer: layer.id, field: "opacity"});
    if (layer.z !== undefined && !Number.isInteger(layer.z)) push({code: "z", key: "z", layer: layer.id, field: "z"});
    if (layer.timeScale !== undefined && (layer.timeScale < -1000 || layer.timeScale > 1000)) push({code: "timeScale", key: "timeScale", layer: layer.id, field: "timeScale"});
    if (layer.timeOffset !== undefined && Math.abs(layer.timeOffset / tickRate) > 86400) push({code: "PXSDKSEM1417", key: "timeOffset", layer: layer.id, field: "timeOffset"});
    if (layer.mask !== undefined) {
      const source = byId.get(layer.mask);
      if (!source) push({code: "PXSDKSEM1412", key: "maskMissing", layer: layer.id, field: "mask"});
      else if (source.kind === "group") push({code: "PXSDKSEM1415", key: "maskGroup", layer: layer.id, field: "mask"});
      else if (source === layer || source.mask !== undefined) push({code: "PXSDKSEM1413", key: "maskNested", layer: layer.id, field: "mask"});
      if ((layer.blendMode ?? "normal") !== "normal" || (source && (source.blendMode ?? "normal") !== "normal"))
        push({code: "PXSDKSEM1414", key: "maskBlend", layer: layer.id, field: "blendMode"});
    }
    for (const [index, frame] of (layer.frames ?? []).entries()) {
      const integers = [frame.x, frame.y, frame.width, frame.height].every(Number.isInteger);
      if (!integers || frame.x < 0 || frame.y < 0 || frame.width < 1 || frame.height < 1 || frame.x + frame.width > 16384 || frame.y + frame.height > 16384)
        push({code: "PXSDKSEM1409", key: "frame", layer: layer.id, field: "frames", values: {index: index + 1}});
    }
    if (layer.parent !== undefined) {
      if (!byId.has(layer.parent)) push({code: "PXSDKSEM1401", key: "parentMissing", layer: layer.id, field: "parent"});
      else {
        const seen = new Set<string>([layer.id]);
        let cursor = byId.get(layer.parent);
        while (cursor) {
          if (seen.has(cursor.id)) {
            push({code: "PXSDKSEM1402", key: "parentCycle", layer: layer.id, field: "parent"});
            break;
          }
          seen.add(cursor.id);
          cursor = cursor.parent ? byId.get(cursor.parent) : undefined;
        }
      }
    }
  }

  const targets = new Set<string>();
  for (const track of doc.tracks) {
    const target = `${track.layer}.${track.property}`;
    const layer = byId.get(track.layer);
    if (!layer) push({code: "PXSDKSEM1403", key: "trackLayer", track: target, layer: track.layer});
    if (targets.has(target)) push({code: "PXSDKSEM1404", key: "trackDuplicate", track: target, layer: track.layer});
    targets.add(target);
    if (track.keys.length === 0) push({code: "keys", key: "trackEmpty", track: target, layer: track.layer});
    let previous = -1;
    for (const key of track.keys) {
      if (!(key.time >= 0) || key.time <= previous || key.time > 86400 * tickRate)
        push({code: "PXSDKSEM1405", key: "keyOrder", track: target, layer: track.layer});
      previous = key.time;
      const value = key.value;
      if (track.property === "visible") {
        if (typeof value !== "boolean" || key.curve !== "step") push({code: "PXSDKSEM1406", key: "keyDiscrete", track: target, layer: track.layer});
      } else if (track.property === "frame") {
        if (typeof value !== "number" || !Number.isInteger(value) || key.curve !== "step" || value < 0 || value >= (layer?.frames?.length ?? 0))
          push({code: "PXSDKSEM1406", key: "keyFrame", track: target, layer: track.layer});
      } else if (track.property === "tint") {
        const tint = value as {r?: number; g?: number; b?: number};
        if (typeof value !== "object" || ![tint.r, tint.g, tint.b].every((channel) => typeof channel === "number" && channel >= 0 && channel <= 1))
          push({code: "PXSDKSEM1406", key: "keyTint", track: target, layer: track.layer});
      } else if (typeof value !== "number" || !Number.isFinite(value)) {
        push({code: "PXSDKSEM1406", key: "keyNumber", track: target, layer: track.layer});
      } else {
        const limit = track.property === "opacity" ? 1 : track.property === "scaleX" || track.property === "scaleY" ? 1000 : 1_000_000;
        const minimum = track.property === "opacity" ? 0 : -limit;
        if (value < minimum || value > limit) push({code: "PXSDKSEM1408", key: "keyRange", track: target, layer: track.layer});
      }
      if (key.curve === "cubicBezier") {
        const bezier = key.bezier;
        if (!bezier || bezier.x1 < 0 || bezier.x1 > 1 || bezier.x2 < 0 || bezier.x2 > 1 || Math.abs(bezier.y1) > 8 || Math.abs(bezier.y2) > 8)
          push({code: "PXMOTION1027", key: "bezier", track: target, layer: track.layer});
      } else if (key.bezier) push({code: "PXMOTION1027", key: "bezierUnused", track: target, layer: track.layer});
    }
  }

  const markerIds = new Set<string>();
  let previousMarker = -1;
  for (const marker of doc.markers ?? []) {
    if (!identifierPattern.test(marker.id) || markerIds.has(marker.id)) push({code: "marker-id", key: "markerId", marker: marker.id});
    markerIds.add(marker.id);
    if (!(marker.time >= previousMarker) || marker.time > doc.duration || marker.time < 0) push({code: "PXSDKSEM1410", key: "markerTime", marker: marker.id});
    previousMarker = marker.time;
    if (!safePath(marker.audio) || /\.(?:pxmotion|pxportrait)$/iu.test(marker.audio)) push({code: "PXSDKSEM1411", key: "markerAudio", marker: marker.id});
  }
  return issues;
}
