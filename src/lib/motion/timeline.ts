import {timelineCurve, type TimelineCurve} from "./easing.ts";
import {prettyJson} from "./model.ts";

// .pxtimeline (Contracts/timeline.schema.json) and .pxanim
// (Contracts/animation.schema.json) share one editing model: bound tracks of
// keyframes, named markers and nested clips. The two spellings differ
// (`keyframes`/`easing` vs `keys`/`curve`, `nestedClips` vs `nested`), so the
// model keeps the file's own kind and writes it back the same way.

export type BindingKind = "stage" | "ui" | "camera" | "text" | "audio" | "shader";
export const bindingKinds: BindingKind[] = ["stage", "ui", "camera", "text", "audio", "shader"];

export type JsonValue = null | boolean | number | string | JsonValue[] | {[key: string]: JsonValue};

export interface TimelineKey {
  time: number;
  value: JsonValue;
  curve: TimelineCurve;
}

export interface TimelineTrack {
  id?: string;
  binding: {kind: BindingKind; target: string; property: string};
  keys: TimelineKey[];
}

export interface TimelineMarker {
  id?: string;
  time: number;
  name: string;
  payload: Record<string, JsonValue>;
}

export interface NestedClip {
  start: number;
  clip: JsonValue;
  speed: number;
}

export interface TimelineDoc {
  kind: "timeline" | "animation";
  id: string;
  name?: string;
  duration: number;
  loop?: boolean;
  tracks: TimelineTrack[];
  markers: TimelineMarker[];
  nested: NestedClip[];
  /** Fields this editor does not model, written back unchanged. */
  extra: Record<string, unknown>;
}

const known = new Set(["format", "schemaRevision", "version", "id", "name", "duration", "loop", "tracks", "markers", "nestedClips", "nested"]);

export function parseTimeline(text: string, path: string): {doc: TimelineDoc | null; error?: string} {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch (error) {
    return {doc: null, error: (error as Error).message};
  }
  if (!raw || typeof raw !== "object") return {doc: null, error: "not-an-object"};
  const kind = raw.format === "PrismatiXAnimation" || (raw.format === undefined && path.endsWith(".pxanim")) ? "animation" : "timeline";
  const tracks = (Array.isArray(raw.tracks) ? raw.tracks : []) as Record<string, unknown>[];
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) if (!known.has(key)) extra[key] = value;
  return {
    doc: {
      kind,
      id: typeof raw.id === "string" ? raw.id : "",
      ...(typeof raw.name === "string" ? {name: raw.name} : {}),
      duration: typeof raw.duration === "number" ? raw.duration : 0,
      ...(kind === "animation" ? {loop: raw.loop === true} : {}),
      tracks: tracks.map((track) => {
        const keys = ((kind === "timeline" ? track.keyframes : track.keys) ?? track.keys ?? track.keyframes ?? []) as Record<string, unknown>[];
        return {
          ...(typeof track.id === "string" ? {id: track.id} : {}),
          binding: (track.binding ?? {kind: "stage", target: "", property: ""}) as TimelineTrack["binding"],
          keys: keys.map((key) => ({
            time: typeof key.time === "number" ? key.time : 0,
            value: (key.value ?? null) as JsonValue,
            curve: ((kind === "timeline" ? key.easing : key.curve) ?? key.curve ?? key.easing ?? "linear") as TimelineCurve,
          })),
        };
      }),
      markers: ((Array.isArray(raw.markers) ? raw.markers : []) as TimelineMarker[]).map((marker) => ({...marker, payload: marker.payload ?? {}})),
      nested: ((kind === "timeline" ? raw.nestedClips : raw.nested) ?? []) as NestedClip[],
      extra,
    },
  };
}

export function serializeTimeline(doc: TimelineDoc): string {
  const timeline = doc.kind === "timeline";
  const value: Record<string, unknown> = {
    format: timeline ? "PrismatiXTimeline" : "PrismatiXAnimation",
    schemaRevision: 1,
    ...(timeline ? {} : {version: 4}),
    id: doc.id,
    ...(doc.name !== undefined ? {name: doc.name} : {}),
    duration: doc.duration,
    ...(timeline ? {} : {loop: doc.loop ?? false}),
    tracks: doc.tracks.map((track) => timeline
      ? {id: track.id ?? "track", binding: track.binding, keyframes: track.keys.map((key) => ({time: key.time, value: key.value, easing: key.curve}))}
      : {binding: track.binding, keys: track.keys.map((key) => ({time: key.time, value: key.value, curve: key.curve}))}),
    markers: doc.markers.map((marker) => timeline
      ? {id: marker.id ?? marker.name, time: marker.time, name: marker.name, payload: marker.payload}
      : {time: marker.time, name: marker.name, payload: marker.payload}),
    [timeline ? "nestedClips" : "nested"]: doc.nested,
    ...doc.extra,
  };
  return `${prettyJson(value)}\n`;
}

/** Value of a track at `time`: numbers (and number arrays) interpolate, other values hold. */
export function sampleTimelineTrack(track: TimelineTrack, time: number): JsonValue | undefined {
  const keys = track.keys;
  if (keys.length === 0) return undefined;
  if (time <= keys[0]!.time) return keys[0]!.value;
  for (let index = 0; index < keys.length - 1; index += 1) {
    const left = keys[index]!;
    const right = keys[index + 1]!;
    if (time < right.time) {
      const span = right.time - left.time;
      const amount = span > 0 ? timelineCurve(left.curve, (time - left.time) / span) : 1;
      if (typeof left.value === "number" && typeof right.value === "number") return left.value + (right.value - left.value) * amount;
      if (Array.isArray(left.value) && Array.isArray(right.value) && left.value.length === right.value.length &&
        left.value.every((item) => typeof item === "number") && right.value.every((item) => typeof item === "number"))
        return (left.value as number[]).map((item, position) => item + ((right.value as number[])[position]! - item) * amount);
      return amount < 1 ? left.value : right.value;
    }
  }
  return keys[keys.length - 1]!.value;
}

export function trackLabel(track: TimelineTrack): string {
  return `${track.binding.kind}:${track.binding.target}.${track.binding.property}`;
}

export function newTimeline(kind: "timeline" | "animation", id: string): TimelineDoc {
  return {kind, id, name: id, duration: 2, ...(kind === "animation" ? {loop: false} : {}), tracks: [], markers: [], nested: [], extra: {}};
}

/** RFC 4122 v4 id, as .pxanim requires. */
export function uuid(): string {
  return crypto.randomUUID();
}
