import {fs} from "@/lib/host/bridge";
import {join} from "@/lib/project/store";
import type {CharacterDocument, CharacterInfo} from "@/lib/project/types";
import {defaultIndex, isPortrait} from "./character";
import {imageSizes, type ImageSize} from "./host";

// A character's size on stage (`.pxcharacter` "stage"): the scale and
// vertical offset every [show] that names no scale= / y= places it with.
// The Player and the Studio's StageView read the same two numbers.

export function stageScale(doc: CharacterDocument | null | undefined): number {
  const value = doc?.stage?.scale;
  return typeof value === "number" && value > 0 ? value : 1;
}

export function stageY(doc: CharacterDocument | null | undefined): number {
  const value = doc?.stage?.y;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * Writes the stage size. Values at the engine's own default (scale 1, y 0)
 * are left out, and so is an empty `stage`; a new one goes before the
 * expressions so the file stays readable.
 */
export function setStageSize(doc: CharacterDocument, change: {scale?: number; y?: number}): CharacterDocument {
  const scale = Number((change.scale ?? stageScale(doc)).toFixed(3));
  const y = Math.round(change.y ?? stageY(doc));
  const stage: Record<string, unknown> = {...(doc.stage ?? {})};
  if (scale === 1 || !(scale > 0)) delete stage.scale;
  else stage.scale = scale;
  if (y === 0) delete stage.y;
  else stage.y = y;
  const entries = Object.entries(doc).filter(([key]) => key !== "stage");
  if (Object.keys(stage).length === 0) return Object.fromEntries(entries) as CharacterDocument;
  const existing = Object.keys(doc).indexOf("stage");
  const before = entries.findIndex(([key]) => key === "defaultExpressionId" || key === "expressions");
  entries.splice(existing >= 0 ? existing : before >= 0 ? before : entries.length, 0, ["stage", stage]);
  return Object.fromEntries(entries) as CharacterDocument;
}

/** The point across the picture that stands on a stage position (0–1, 0.5 when left out). */
export function stageAnchor(doc: CharacterDocument | null | undefined): number {
  const value = doc?.stage?.anchor;
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.5;
}

/** Writes `stage.anchor` (left out at the engine's 0.5), keeping the rest of `stage` and where it stands in the file. */
export function setStageAnchor(doc: CharacterDocument, anchor: number): CharacterDocument {
  const value = Math.round(Math.max(0, Math.min(1, anchor)) * 1000) / 1000;
  const stage: Record<string, unknown> = {...(doc.stage ?? {})};
  if (value === 0.5) delete stage.anchor;
  else stage.anchor = value;
  const entries = Object.entries(doc).filter(([key]) => key !== "stage");
  if (Object.keys(stage).length === 0) return Object.fromEntries(entries) as CharacterDocument;
  const existing = Object.keys(doc).indexOf("stage");
  const before = entries.findIndex(([key]) => key === "defaultExpressionId" || key === "expressions");
  entries.splice(existing >= 0 ? existing : before >= 0 ? before : entries.length, 0, ["stage", stage]);
  return Object.fromEntries(entries) as CharacterDocument;
}

/** The pixel size of an image or `.pxportrait` canvas (absolute path). */
export async function spriteSize(path: string): Promise<ImageSize | null> {
  if (isPortrait(path)) {
    try {
      const doc = JSON.parse(await fs.read(path)) as {width?: number; height?: number};
      return doc.width && doc.height ? {width: doc.width, height: doc.height} : null;
    } catch {
      return null;
    }
  }
  return (await imageSizes([path]))[path] ?? null;
}

/** On-screen heights of the other characters' default sprites, at their own stage scale. */
export async function castHeights(root: string, characters: readonly CharacterInfo[], except: string): Promise<number[]> {
  const heights = await Promise.all(characters.filter((character) => character.path !== except && character.doc).map(async (character) => {
    const doc = character.doc!;
    const assetPath = doc.expressions[defaultIndex(doc)]?.assetPath;
    if (!assetPath) return null;
    const size = await spriteSize(join(root, assetPath));
    return size ? size.height * stageScale(doc) : null;
  }));
  return heights.filter((height): height is number => height !== null && height > 0);
}

export function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
