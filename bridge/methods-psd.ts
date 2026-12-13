import {mkdir, readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {methods as core, type BridgeContext} from "./methods.ts";

// PSD sprite import (engine 524d914e, `prismatix import psd`): an artist's
// layered PSD read with the engine's own reader (readPsd) and turned into
// layered portraits (psdToPortraits). `psd.inspect` shows what the PSD holds
// (its sets, each option with a picture of the character wearing it);
// `psd.import` writes the pictures, one .pxportrait per combination and the
// character, as the CLI does, with the options the author renamed or left
// out. Both run the Studio's engine SDK, never the project's code.

type Locate = (params: {projectRoot?: string}, context: BridgeContext) => Promise<{sdk: string | null}>;

interface PsdNode {kind: "layer" | "group"; name: string; hidden: boolean; opacity: number; children?: PsdNode[]; [key: string]: unknown}
interface PsdDocument {width: number; height: number; children: PsdNode[]}
interface PortraitLayer {path: string; x: number; y: number; width: number; height: number; opacity?: number}
interface PortraitResult {
  width: number; height: number;
  images: {path: string; width: number; height: number; rgba: Uint8Array}[];
  sets: {name: string; role: "body" | "expression"; options: string[]; defaultOption: string}[];
  portraits: {name: string; options: Record<string, string>; document: {layers: PortraitLayer[]} & Record<string, unknown>}[];
  defaultPortrait: string;
  warnings: string[];
}
interface Sdk {
  readPsd(bytes: Uint8Array): PsdDocument;
  psdToPortraits(psd: PsdDocument, options: {folder: string}): PortraitResult;
  encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array;
  validateDocument(kind: string, value: unknown, path: string): {valid: boolean; diagnostics: {message: string}[]};
}

async function loadSdk(projectRoot: string, context: BridgeContext): Promise<Sdk> {
  const located = await (core["cli.locate"] as unknown as Locate)({projectRoot}, context);
  if (!located.sdk) throw Object.assign(new Error("No engine SDK to read the PSD with"), {code: "no-sdk"});
  const sdk = await import(pathToFileURL(located.sdk).href) as Partial<Sdk>;
  if (typeof sdk.readPsd !== "function" || typeof sdk.psdToPortraits !== "function")
    throw Object.assign(new Error("This engine cannot read PSD files (engine 524d914e or newer)"), {code: "no-psd"});
  return sdk as Sdk;
}

function inside(root: string, file: string): string {
  if (typeof root !== "string" || !path.isAbsolute(root)) throw Object.assign(new Error("projectRoot must be absolute"), {code: "bad-params"});
  const absolute = path.resolve(root, file);
  const relative = path.relative(root, absolute);
  if (relative.startsWith("..") || path.isAbsolute(relative)) throw Object.assign(new Error("The PSD must be inside the project"), {code: "bad-params"});
  return absolute;
}

async function readDocument(sdk: Sdk, file: string): Promise<PsdDocument> {
  try {
    return sdk.readPsd(new Uint8Array(await readFile(file)));
  } catch (error) {
    throw Object.assign(new Error((error as Error).message), {code: "psd-unreadable"});
  }
}

const plain = (node: PsdNode) => node.name.trim();
const isNote = (node: PsdNode) => plain(node).startsWith("#");
const isSet = (node: PsdNode) => node.kind === "group" && plain(node).startsWith("*");
const setName = (node: PsdNode) => plain(node).replace(/^[!*]+/u, "").trim() || "unnamed";

/** What the author chose: per set, its options by position (0 = the bottom-most option child) renamed or left out. */
export interface PsdChoices {
  [set: string]: {rename?: Record<number, string>; exclude?: number[]};
}

/**
 * The PSD with the author's choices applied: options left out are removed
 * from their set, renamed ones take the new name (the reader names an
 * option by its layer's name, so a renamed layer is a renamed option).
 */
export function applyChoices(document: PsdDocument, choices: PsdChoices): PsdDocument {
  const walk = (nodes: PsdNode[]): PsdNode[] => nodes.map((node) => {
    if (node.kind !== "group" || !node.children) return node;
    if (!isSet(node)) return {...node, children: walk(node.children)};
    const choice = choices[setName(node)];
    if (!choice) return node;
    const options = node.children.filter((child) => !isNote(child));
    const kept = node.children.filter((child) => {
      const index = options.indexOf(child);
      return index < 0 || !(choice.exclude ?? []).includes(index);
    }).map((child) => {
      const index = options.indexOf(child);
      const name = index >= 0 ? choice.rename?.[index]?.trim() : undefined;
      return name ? {...child, name} : child;
    });
    return {...node, children: kept};
  });
  return {...document, children: walk(document.children)};
}

/** The options of each set as the reader names them, by position (bottom-most first), with whether each shows in the PSD. */
function setOptions(document: PsdDocument): Map<string, {name: string; index: number; hidden: boolean}[]> {
  const result = new Map<string, {name: string; index: number; hidden: boolean}[]>();
  const walk = (nodes: PsdNode[]) => {
    for (const node of nodes) {
      if (node.kind !== "group" || !node.children || isNote(node)) continue;
      if (isSet(node)) {
        const options = node.children.filter((child) => !isNote(child));
        result.set(setName(node), options.map((child, index) => ({name: child.name.trim().replace(/^[!*]+/u, "").trim() || "unnamed", index, hidden: child.hidden})));
      } else walk(node.children);
    }
  };
  walk(document.children);
  return result;
}

/**
 * A portrait's layers drawn onto one picture, scaled down to `height` pixels
 * tall (box filter), as a PNG data URL; `crop` keeps one area of the canvas
 * (an expression's face, so the faces can be told apart).
 */
function thumbnail(sdk: Sdk, result: PortraitResult, layers: PortraitLayer[], height: number,
  crop?: {x: number; y: number; width: number; height: number}): string {
  const images = new Map(result.images.map((image) => [image.path, image]));
  const full = render(images, result, layers);
  const area = crop ?? {x: 0, y: 0, width: result.width, height: result.height};
  return downsample(sdk, full, result.width, area, height);
}

function render(images: Map<string, PortraitResult["images"][number]>, result: PortraitResult, layers: PortraitLayer[]): Float32Array {
  const width = result.width;
  const canvas = new Float32Array(width * result.height * 4);
  for (const layer of layers) {
    const image = images.get(layer.path);
    if (!image) continue;
    const alphaScale = (layer.opacity ?? 255) / 255;
    for (let y = 0; y < image.height; y += 1) {
      const ty = layer.y + y;
      if (ty < 0 || ty >= result.height) continue;
      for (let x = 0; x < image.width; x += 1) {
        const tx = layer.x + x;
        if (tx < 0 || tx >= width) continue;
        const s = (y * image.width + x) * 4;
        const a = (image.rgba[s + 3]! / 255) * alphaScale;
        if (a <= 0) continue;
        const t = (ty * width + tx) * 4;
        const below = canvas[t + 3]!;
        const out = a + below * (1 - a);
        for (let c = 0; c < 3; c += 1) canvas[t + c] = (image.rgba[s + c]! * a + canvas[t + c]! * below * (1 - a)) / out;
        canvas[t + 3] = out;
      }
    }
  }
  return canvas;
}

function downsample(sdk: Sdk, canvas: Float32Array, width: number, area: {x: number; y: number; width: number; height: number}, height: number): string {
  const factor = Math.max(1, Math.ceil(area.height / height));
  const w = Math.max(1, Math.floor(area.width / factor));
  const h = Math.max(1, Math.floor(area.height / factor));
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < factor; dy += 1) {
        for (let dx = 0; dx < factor; dx += 1) {
          const s = ((area.y + y * factor + dy) * width + (area.x + x * factor + dx)) * 4;
          const alpha = canvas[s + 3]!;
          r += canvas[s]! * alpha;
          g += canvas[s + 1]! * alpha;
          b += canvas[s + 2]! * alpha;
          a += alpha;
        }
      }
      const t = (y * w + x) * 4;
      if (a > 0) {
        rgba[t] = Math.round(r / a);
        rgba[t + 1] = Math.round(g / a);
        rgba[t + 2] = Math.round(b / a);
      }
      rgba[t + 3] = Math.round((a / (factor * factor)) * 255);
    }
  }
  return `data:image/png;base64,${Buffer.from(sdk.encodePng(w, h, rgba)).toString("base64")}`;
}

const aliasPattern = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u;

type Json = Record<string, unknown>;

async function readJson(file: string): Promise<Json | undefined> {
  const text = await readFile(file, "utf8").catch(() => undefined);
  if (text === undefined) return undefined;
  const value = JSON.parse(text.startsWith("﻿") ? text.slice(1) : text) as unknown;
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : undefined;
}

export const methods = {
  /** What a PSD holds: its sets (faces and body sets), each option with a picture of the character in it. */
  "psd.inspect": async (params: {projectRoot: string; file: string; choices?: PsdChoices}, context: BridgeContext) => {
    const sdk = await loadSdk(params.projectRoot, context);
    const document = await readDocument(sdk, inside(params.projectRoot, params.file));
    const options = setOptions(document);
    let result: PortraitResult;
    try {
      result = sdk.psdToPortraits(applyChoices(document, params.choices ?? {}), {folder: "Assets/Characters/preview"});
    } catch (error) {
      throw Object.assign(new Error((error as Error).message), {code: "psd-unusable"});
    }
    const defaults = Object.fromEntries(result.sets.map((set) => [set.name, set.defaultOption]));
    // Each option: the default portrait with only that set changed (an option left out has no picture).
    // A face is shown close up: the area of its expression layer, with room around it.
    const faceArea = (layers: PortraitLayer[]) => {
      const face = layers.find((layer) => (layer as {role?: string}).role === "expression");
      if (!face) return undefined;
      const side = Math.round(Math.max(face.width, face.height) * 1.8);
      const x = Math.max(0, Math.min(result.width - side, Math.round(face.x + face.width / 2 - side / 2)));
      const y = Math.max(0, Math.min(result.height - side, Math.round(face.y + face.height / 2 - side / 2)));
      return {x, y, width: Math.min(side, result.width), height: Math.min(side, result.height)};
    };
    const pictureOf = (set: string, role: string, option: string) => {
      const portrait = result.portraits.find((item) => Object.entries({...defaults, [set]: option}).every(([key, value]) => item.options[key] === value));
      if (!portrait) return null;
      return thumbnail(sdk, result, portrait.document.layers, 220, role === "expression" ? faceArea(portrait.document.layers) : undefined);
    };
    const portrait = result.portraits.find((item) => item.name === result.defaultPortrait);
    return {
      width: result.width,
      height: result.height,
      sets: result.sets.map((set) => {
        const choice = params.choices?.[set.name];
        const all = options.get(set.name) ?? [];
        return {
          name: set.name,
          role: set.role,
          defaultOption: set.defaultOption,
          options: all.map((option) => {
            const renamed = choice?.rename?.[option.index]?.trim() || option.name;
            const excluded = (choice?.exclude ?? []).includes(option.index);
            return {index: option.index, original: option.name, name: renamed, excluded, picture: excluded ? null : pictureOf(set.name, set.role, renamed)};
          }),
        };
      }),
      portraits: result.portraits.map((item) => item.name),
      defaultPortrait: result.defaultPortrait,
      picture: portrait ? thumbnail(sdk, result, portrait.document.layers, 420) : null,
      warnings: result.warnings,
    };
  },

  /**
   * Writes the import as `prismatix import psd` does (pictures in
   * <folder>/layers, a .pxportrait per combination, the character with them
   * as its expressions, registered in prismatix.json), with the author's choices.
   */
  "psd.import": async (params: {projectRoot: string; file: string; character: string; name?: string; folder?: string; choices?: PsdChoices}, context: BridgeContext) => {
    const sdk = await loadSdk(params.projectRoot, context);
    const root = params.projectRoot;
    if (!aliasPattern.test(params.character ?? "")) throw Object.assign(new Error(`${params.character} is not a Story name (letters, digits, _ . -)`), {code: "bad-alias"});
    const manifestPath = path.join(root, "prismatix.json");
    const manifest = await readJson(manifestPath);
    if (!manifest) throw Object.assign(new Error(`${root} is not a PrismatiX project`), {code: "bad-params"});
    const folder = (params.folder ?? `Assets/Characters/${params.character}`).replace(/\\/gu, "/").replace(/\/+$/u, "");
    inside(root, folder);
    const document = applyChoices(await readDocument(sdk, inside(root, params.file)), params.choices ?? {});
    const result = sdk.psdToPortraits(document, {folder});
    // The character: a new one, or the old one with these expressions in place of an earlier import's.
    const characters = Array.isArray(manifest.characters) ? manifest.characters as Json[] : [];
    const registered = characters.find((item) => item.alias === params.character);
    const source = typeof registered?.source === "string" ? registered.source : `Characters/${params.character}.pxcharacter`;
    const existing = await readJson(path.join(root, ...source.split("/")));
    const displayName = typeof existing?.displayName === "string" ? existing.displayName
      : typeof registered?.displayName === "string" ? registered.displayName : params.name?.trim() || params.character;
    if (!registered && characters.some((item) => item.displayName === displayName))
      throw Object.assign(new Error(`prismatix.json already has a character named ${displayName}`), {code: "name-taken"});
    const created: string[] = [];
    const put = async (relative: string, data: string | Uint8Array) => {
      const target = path.join(root, ...relative.split("/"));
      await mkdir(path.dirname(target), {recursive: true});
      await writeFile(target, data);
      created.push(relative);
    };
    for (const image of result.images) await put(image.path, sdk.encodePng(image.width, image.height, image.rgba));
    const expressions: Json[] = [];
    for (const portrait of result.portraits) {
      const file = `${folder}/${portrait.name}.pxportrait`;
      const checked = sdk.validateDocument("portrait", portrait.document, file);
      if (!checked.valid) throw new Error(`the portrait ${portrait.name} is not valid: ${checked.diagnostics.map((item) => item.message).join("; ")}`);
      await put(file, `${JSON.stringify(portrait.document, null, 2)}\n`);
      expressions.push({name: portrait.name, aliases: portrait.name === result.defaultPortrait ? ["default"] : [], assetPath: file, thumbnailAssetId: null});
    }
    const kept = Array.isArray(existing?.expressions) ? (existing!.expressions as Json[]).filter((item) =>
      !(typeof item.assetPath === "string" && item.assetPath.startsWith(`${folder}/`) && item.assetPath.endsWith(".pxportrait"))) : [];
    const character: Json = {
      format: "PrismatiXCharacter", schemaRevision: 1, revision: typeof existing?.revision === "number" ? existing.revision : 1,
      ...existing,
      displayName,
      aliases: Array.isArray(existing?.aliases) ? existing!.aliases : [params.character],
      defaultExpressionId: result.defaultPortrait,
      expressions: [...kept.map((item) => ({...item, aliases: Array.isArray(item.aliases) ? (item.aliases as unknown[]).filter((alias) => alias !== "default") : item.aliases})), ...expressions],
    };
    await put(source, `${JSON.stringify(character, null, 2)}\n`);
    if (!registered) {
      manifest.characters = [...characters, {alias: params.character, displayName, source}];
      await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    }
    return {character: params.character, characterFile: source, folder, layers: result.images.length,
      portraits: result.portraits.map((portrait) => portrait.name), defaultPortrait: result.defaultPortrait, warnings: result.warnings, files: created.length};
  },
};
