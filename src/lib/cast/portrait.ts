import {isSafePath} from "./character";

// `.pxportrait` layered portraits, mirroring @prisx/prismatix-authoring-sdk
// portrait.ts: the same defaults (x/y 0, opacity 255), the same checks
// (contract + PXSDKSEM1350/1351) and the same canonical JSON (sorted keys,
// two-space indent, trailing newline) that serializeLayeredPortrait writes.

export interface PortraitFrame {
  path: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
}

export type PortraitRole = "base" | "expression";

export interface PortraitLayer {
  path: string;
  width: number;
  height: number;
  x?: number;
  y?: number;
  opacity?: number;
  role?: PortraitRole;
  blink?: PortraitFrame[];
  mouth?: PortraitFrame[];
}

export interface PortraitDocument {
  format: "PrismatiXLayeredPortrait";
  schemaRevision: 1;
  width: number;
  height: number;
  layers: PortraitLayer[];
}

export function parsePortrait(text: string): {doc: PortraitDocument | null; error?: string} {
  try {
    const value = JSON.parse(text.startsWith("﻿") ? text.slice(1) : text) as PortraitDocument;
    if (value === null || typeof value !== "object" || !Array.isArray(value.layers)) return {doc: null, error: "not-a-portrait"};
    return {doc: value};
  } catch (error) {
    return {doc: null, error: (error as Error).message};
  }
}

/** What defineLayeredPortrait builds from an input (defaults filled in). */
export function definePortrait(input: {width: number; height: number; layers: readonly PortraitLayer[]}): PortraitDocument {
  const frame = (item: PortraitFrame): PortraitFrame => ({
    path: item.path,
    ...(item.x === undefined ? {} : {x: item.x}),
    ...(item.y === undefined ? {} : {y: item.y}),
    width: item.width,
    height: item.height,
  });
  return {
    format: "PrismatiXLayeredPortrait",
    schemaRevision: 1,
    width: input.width,
    height: input.height,
    layers: input.layers.map((layer) => ({
      path: layer.path,
      x: layer.x ?? 0,
      y: layer.y ?? 0,
      width: layer.width,
      height: layer.height,
      opacity: layer.opacity ?? 255,
      ...(layer.role === undefined ? {} : {role: layer.role}),
      ...(layer.blink === undefined ? {} : {blink: layer.blink.map(frame)}),
      ...(layer.mouth === undefined ? {} : {mouth: layer.mouth.map(frame)}),
    })),
  };
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) result[key] = sortJson((value as Record<string, unknown>)[key]);
    return result;
  }
  return value;
}

/** Canonical text, byte-identical to serializeLayeredPortrait for a valid input. */
export function serializePortrait(doc: {width: number; height: number; layers: readonly PortraitLayer[]}): string {
  return `${JSON.stringify(sortJson(definePortrait(doc)), null, 2)}\n`;
}

export type PortraitIssueKey =
  | "portrait.canvasSize"
  | "portrait.noLayers"
  | "portrait.tooManyLayers"
  | "portrait.layerSize"
  | "portrait.layerPath"
  | "portrait.layerNested"
  | "portrait.opacity"
  | "portrait.position"
  | "portrait.partialRoles"
  | "portrait.framesOnBase"
  | "portrait.frameCount"
  | "portrait.frameSize"
  | "portrait.framePath";

export interface PortraitIssue {
  severity: "error" | "warning";
  key: PortraitIssueKey;
  values?: Record<string, string | number>;
  layer?: number;
  frame?: {kind: "blink" | "mouth"; index: number};
}

const positiveSize = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 16384;
const coordinate = (value: unknown) => value === undefined || (typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1_000_000);

export function validatePortrait(doc: PortraitDocument): PortraitIssue[] {
  const issues: PortraitIssue[] = [];
  if (!positiveSize(doc.width) || !positiveSize(doc.height)) issues.push({severity: "error", key: "portrait.canvasSize"});
  if (doc.layers.length === 0) issues.push({severity: "error", key: "portrait.noLayers"});
  if (doc.layers.length > 10_000) issues.push({severity: "error", key: "portrait.tooManyLayers"});
  const withRole = doc.layers.filter((layer) => layer.role !== undefined).length;
  if (withRole > 0 && withRole < doc.layers.length) issues.push({severity: "error", key: "portrait.partialRoles", values: {count: doc.layers.length - withRole}});
  doc.layers.forEach((layer, index) => {
    const name = layer.path || `#${index + 1}`;
    if (!layer.path || !isSafePath(layer.path)) issues.push({severity: "error", key: "portrait.layerPath", values: {name}, layer: index});
    else if (layer.path.toLowerCase().endsWith(".pxportrait")) issues.push({severity: "error", key: "portrait.layerNested", values: {name}, layer: index});
    if (!positiveSize(layer.width) || !positiveSize(layer.height)) issues.push({severity: "error", key: "portrait.layerSize", values: {name}, layer: index});
    if (!coordinate(layer.x) || !coordinate(layer.y)) issues.push({severity: "error", key: "portrait.position", values: {name}, layer: index});
    if (layer.opacity !== undefined && (!Number.isInteger(layer.opacity) || layer.opacity < 0 || layer.opacity > 255))
      issues.push({severity: "error", key: "portrait.opacity", values: {name}, layer: index});
    for (const kind of ["blink", "mouth"] as const) {
      const frames = layer[kind];
      if (frames === undefined) continue;
      if (layer.role !== "expression") issues.push({severity: "error", key: "portrait.framesOnBase", values: {name, kind}, layer: index});
      if (frames.length < 1 || frames.length > 16) issues.push({severity: "error", key: "portrait.frameCount", values: {name, kind}, layer: index});
      frames.forEach((frame, frameIndex) => {
        const at = {kind, index: frameIndex};
        if (!frame.path || !isSafePath(frame.path) || frame.path.toLowerCase().endsWith(".pxportrait"))
          issues.push({severity: "error", key: "portrait.framePath", values: {name, kind, index: frameIndex + 1}, layer: index, frame: at});
        if (!positiveSize(frame.width) || !positiveSize(frame.height))
          issues.push({severity: "error", key: "portrait.frameSize", values: {name, kind, index: frameIndex + 1}, layer: index, frame: at});
        if (!coordinate(frame.x) || !coordinate(frame.y))
          issues.push({severity: "error", key: "portrait.position", values: {name}, layer: index, frame: at});
      });
    }
  });
  return issues;
}

/** The smallest canvas that holds every layer (anchored at 0,0). */
export function layerBounds(layers: readonly PortraitLayer[]): {width: number; height: number} {
  let width = 1;
  let height = 1;
  for (const layer of layers) {
    width = Math.max(width, (layer.x ?? 0) + layer.width);
    height = Math.max(height, (layer.y ?? 0) + layer.height);
  }
  return {width: Math.ceil(width), height: Math.ceil(height)};
}

export function fileStem(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.[^.]+$/u, "");
}

// Bodies and faces ------------------------------------------------------------
// A role-tagged portrait is a body (its `base` layers) plus a face (its
// `expression` layers). `[face alias e0023]` names a face by the file stems of
// its expression layers joined with "+"; variants combine the two.

export interface PortraitPart {
  key: string;
  label: string;
  layers: PortraitLayer[];
  /** Canvas of the portrait the part came from. */
  canvas: {width: number; height: number};
}

function layerSignature(layer: PortraitLayer): unknown {
  return [layer.path, layer.x ?? 0, layer.y ?? 0, layer.width, layer.height, layer.opacity ?? 255, layer.blink ?? null, layer.mouth ?? null];
}

export function partKey(layers: readonly PortraitLayer[]): string {
  return JSON.stringify(layers.map(layerSignature));
}

export function faceLabel(layers: readonly PortraitLayer[]): string {
  return layers.map((layer) => fileStem(layer.path)).join("+") || "—";
}

export function bodyLabel(layers: readonly PortraitLayer[]): string {
  return layers.length > 0 ? fileStem(layers[0]!.path) : "—";
}

export function splitPortrait(doc: PortraitDocument): {body: PortraitPart; face: PortraitPart} | null {
  if (!doc.layers.some((layer) => layer.role !== undefined)) return null;
  const base = doc.layers.filter((layer) => layer.role === "base");
  const expression = doc.layers.filter((layer) => layer.role === "expression");
  const canvas = {width: doc.width, height: doc.height};
  return {
    body: {key: partKey(base), label: bodyLabel(base), layers: base, canvas},
    face: {key: partKey(expression), label: faceLabel(expression), layers: expression, canvas},
  };
}

export function combine(body: PortraitPart, face: PortraitPart): PortraitDocument {
  return definePortrait({width: body.canvas.width, height: body.canvas.height, layers: [...body.layers, ...face.layers]});
}
