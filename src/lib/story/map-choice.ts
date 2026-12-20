// Map select (the official pack prisx/map-select, PrisX/prismatix-extensions
// map-select/guide.md): `[map.open map=<file>.map.json]` draws the next `[choice]`
// as places on a picture. An option is a place when a spot of the map names
// its jump target; the others are listed beside the map. This reads and
// writes the map file (PrismatiXMap JSON) and finds which options of which
// choice it draws, so the Story editor can show the places and place them by
// dragging. Pure: tests check it without a project.

import type {StoryBlock} from "./model.ts";
import {readParam} from "./edit.ts";

export interface MapSpot {
  target: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Shown instead of the option's text (a string, or words per language). */
  name?: string | Record<string, string>;
}

export interface MapDocument {
  format: "PrismatiXMap";
  /** Relative to the map file's folder. */
  picture: string;
  /** The picture's own size, which spots are measured in (1920 x 1080 when left out). */
  width?: number;
  height?: number;
  title?: string | Record<string, string>;
  spots: MapSpot[];
  /** Fields the Studio does not edit stay as they are. */
  [key: string]: unknown;
}

/** The commands of the pack: arming a map, and disarming it. */
export const mapOpenCommand = "map.open";
export const mapCloseCommand = "map.close";

export function parseMap(text: string | null | undefined): MapDocument | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text.replace(/^﻿/u, "")) as Partial<MapDocument>;
    if (value?.format !== "PrismatiXMap" || typeof value.picture !== "string" || !Array.isArray(value.spots)) return null;
    return {...value, spots: value.spots.filter((spot): spot is MapSpot => !!spot && typeof spot.target === "string")} as MapDocument;
  } catch {
    return null;
  }
}

export function serializeMap(map: MapDocument): string {
  return `${JSON.stringify(map, null, 2)}\n`;
}

/** The size spots are measured in. */
export function mapSize(map: MapDocument): {width: number; height: number} {
  return {width: map.width ?? 1920, height: map.height ?? 1080};
}

/** A label as a choice names it (`scene:label`, `*label`, `label scene=x`): the label alone, as the pack compares them. */
export function labelOfTarget(target: string): string {
  const first = target.trim().split(/\s+/u)[0] ?? "";
  if (first.includes("=")) return "";
  const bare = first.startsWith("*") ? first.slice(1) : first;
  const colon = bare.lastIndexOf(":");
  return colon < 0 ? bare : bare.slice(colon + 1);
}

/** The picture's path from the project root (the map's folder joined with its `picture`). */
export function picturePath(mapPath: string, map: MapDocument): string {
  const slash = mapPath.lastIndexOf("/");
  return `${slash < 0 ? "" : mapPath.slice(0, slash + 1)}${map.picture}`;
}

export interface MapOption {
  /** The option row's index in the blocks. */
  index: number;
  text: string;
  /** The label it jumps to, as spots name it. */
  label: string;
  disabled: boolean;
  reason?: string;
  conditional: boolean;
}

/** The [map.open] that arms the choice whose `[choice]` row is `head`: none when a choice or [map.close] comes between. */
export function mapOpenBefore(blocks: readonly StoryBlock[], head: number): {index: number; map: string | undefined} | null {
  for (let index = head - 1; index >= 0; index -= 1) {
    const block = blocks[index];
    if (!block) break;
    if (block.kind === "choiceHead" || block.kind === "choiceEnd") return null;
    if (block.kind === "command" && block.name === mapCloseCommand) return null;
    if (block.kind === "command" && block.name === mapOpenCommand) return {index, map: readParam(block, "map")};
  }
  return null;
}

/** The `[choice]` row a [map.open] at `index` arms (the next one), or -1. */
export function choiceAfter(blocks: readonly StoryBlock[], index: number): number {
  for (let at = index + 1; at < blocks.length; at += 1) {
    const block = blocks[at]!;
    if (block.kind === "choiceHead") return at;
    if (block.kind === "command" && (block.name === mapCloseCommand || block.name === mapOpenCommand)) return -1;
  }
  return -1;
}

/** The options of the choice whose `[choice]` row is `head` (its own, not a nested choice's). */
export function choiceOptions(blocks: readonly StoryBlock[], head: number): MapOption[] {
  const options: MapOption[] = [];
  let depth = 0;
  for (let at = head + 1; at < blocks.length; at += 1) {
    const block = blocks[at]!;
    if (block.kind === "choiceHead") depth += 1;
    else if (block.kind === "choiceEnd") {
      if (depth === 0) break;
      depth -= 1;
    } else if (block.kind === "option" && depth === 0 && block.option) {
      const option = block.option;
      options.push({
        index: at, text: option.text, label: labelOfTarget(option.target), disabled: option.disabled === true,
        ...(option.reason ? {reason: option.reason} : {}), conditional: option.condition !== null,
      });
    }
  }
  return options;
}

/** The `[choice]` row an option row belongs to, or -1. */
export function choiceHeadOf(blocks: readonly StoryBlock[], option: number): number {
  let depth = 0;
  for (let at = option - 1; at >= 0; at -= 1) {
    const block = blocks[at]!;
    if (block.kind === "choiceEnd") depth += 1;
    else if (block.kind === "choiceHead") {
      if (depth === 0) return at;
      depth -= 1;
    }
  }
  return -1;
}

export function spotFor(map: MapDocument | null, label: string): MapSpot | undefined {
  if (!map || !label) return undefined;
  return map.spots.find((spot) => labelOfTarget(spot.target) === label);
}

/** The map with the spot for `label` placed at `rect` (in picture pixels, kept inside it), added when it has none. */
export function withSpot(map: MapDocument, label: string, rect: {x: number; y: number; width: number; height: number}): MapDocument {
  const {width, height} = mapSize(map);
  const w = Math.max(16, Math.min(width, Math.round(rect.width)));
  const h = Math.max(16, Math.min(height, Math.round(rect.height)));
  const placed = {
    x: Math.max(0, Math.min(width - w, Math.round(rect.x))),
    y: Math.max(0, Math.min(height - h, Math.round(rect.y))),
    width: w, height: h,
  };
  const existing = map.spots.findIndex((spot) => labelOfTarget(spot.target) === label);
  const spots = existing >= 0
    ? map.spots.map((spot, index) => (index === existing ? {...spot, ...placed} : spot))
    : [...map.spots, {target: label, ...placed}];
  return {...map, spots};
}

export function withoutSpot(map: MapDocument, label: string): MapDocument {
  return {...map, spots: map.spots.filter((spot) => labelOfTarget(spot.target) !== label)};
}

/** A new place's rectangle: a sixth of the picture's width, centred at (cx, cy). */
export function defaultSpotRect(map: MapDocument, cx: number, cy: number): {x: number; y: number; width: number; height: number} {
  const {width, height} = mapSize(map);
  const w = Math.round(width / 6);
  const h = Math.round(height / 6);
  return {x: cx - w / 2, y: cy - h / 2, width: w, height: h};
}

/** A new map for a picture beside it: no places yet. */
export function newMap(picture: string, width: number, height: number): MapDocument {
  return {format: "PrismatiXMap", picture, width: Math.round(width), height: Math.round(height), spots: []};
}

/** A folder and file name for a new map from a picture file name (`town.jpg` → Content/Maps/town/town.map.json). */
export function newMapLocation(pictureName: string, taken: (rel: string) => boolean): {folder: string; file: string} {
  const stem = pictureName.replace(/\.[^.]+$/u, "").toLowerCase().replace(/[^a-z0-9_-]+/gu, "-").replace(/^-+|-+$/gu, "") || "map";
  for (let n = 1; ; n += 1) {
    const name = n === 1 ? stem : `${stem}-${n}`;
    const folder = `Content/Maps/${name}`;
    const file = `${folder}/${name}.map.json`;
    if (!taken(file) && !taken(folder)) return {folder, file};
  }
}
