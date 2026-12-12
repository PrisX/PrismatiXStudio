// Ship → 授權 ("Can I sell my game?"): what this project ships that carries a
// licence obligation, and whether the game's Licenses screen covers it.
//
// The rules are the engine's own (PrismatiXEngine packages/cli/src/
// project-licenses.ts and project/pack.ts, engine 9401a86d), so the page and
// `release` never disagree:
//   - a font asset is covered when a `license` asset in the same folder is
//     named after it (its stem starts with the font's) or names its family or
//     its stem in its text; otherwise release warns PXCLI1233 with what the
//     font's own name table claims;
//   - a native extension needs a LICENSE/COPYING/NOTICE file next to its
//     manifest (PXCLI1234); a script extension's licence file is NOT copied
//     into Notices/ by the engine, so it shows only when listed as a
//     `license` asset;
//   - every `license` asset goes to Notices/licenses/project/;
//   - the Licenses screen is reachable when the stock title or settings
//     screen is used, or a screen of the project's own opens licenses.open
//     (PXCLI1229);
//   - codecs: H.264, HEVC, AAC, AC-3 and others may need patent licences in
//     some countries, which is the game author's responsibility; WebM (VP9 or
//     AV1 with Opus or Vorbis) avoids the question (docs/shipping.md).
// Inputs come through `io`, so node tests run it on real files. Records for
// problems are shaped as the engine words them, so the Studio's diagnostic
// wording and its one-click fixes (lib/ship/licence-files.ts) apply as is.

import type {DiagnosticRecord} from "../project/diagnostic-wording.ts";
import {libraryFolder} from "../library/kit.ts";
import {starterBackground, starterCharacters} from "../library/starter.ts";
import {fontLicense, serifFont} from "../library/styles.ts";
import {prismatixLogo} from "../library/splash.ts";

// Font name tables -------------------------------------------------------------------

/** What a font's name table says about itself (OpenType name IDs 0, 1, 13, 14, 16). */
export interface FontNames {
  copyright?: string;
  family?: string;
  licence?: string;
  licenceUrl?: string;
}

function utf16be(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at + 1 < bytes.length; at += 2) text += String.fromCharCode((bytes[at]! << 8) | bytes[at + 1]!);
  return text;
}

/**
 * A TrueType/OpenType font's (or a collection's first font's) name table, as
 * the engine reads it; undefined for a file that is not an sfnt (WOFF, broken).
 */
export function readFontNames(data: Uint8Array): FontNames | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (at: number) => (at + 2 <= data.length ? view.getUint16(at) : undefined);
  const u32 = (at: number) => (at + 4 <= data.length ? view.getUint32(at) : undefined);
  let font = 0;
  if (u32(0) === 0x74746366) font = u32(12) ?? data.length;
  const tag = u32(font);
  if (tag !== 0x00010000 && tag !== 0x4f54544f && tag !== 0x74727565) return undefined;
  const tables = u16(font + 4) ?? 0;
  let name: number | undefined;
  for (let index = 0; index < tables; index++) {
    const record = font + 12 + index * 16;
    if (u32(record) === 0x6e616d65) name = u32(record + 8);
  }
  if (name === undefined) return undefined;
  const count = u16(name + 2) ?? 0;
  const strings = name + (u16(name + 4) ?? 0);
  const found = new Map<number, {rank: number; text: string}>();
  for (let index = 0; index < count; index++) {
    const record = name + 6 + index * 12;
    const platform = u16(record), encoding = u16(record + 2), language = u16(record + 4), id = u16(record + 6);
    const length = u16(record + 8), offset = u16(record + 10);
    if (platform === undefined || id === undefined || length === undefined || offset === undefined) break;
    if (![0, 1, 13, 14, 16].includes(id) || strings + offset + length > data.length) continue;
    const bytes = data.subarray(strings + offset, strings + offset + length);
    let rank: number;
    let text: string;
    if (platform === 3 && (encoding === 1 || encoding === 10)) {
      rank = language === 0x409 ? 0 : 1;
      text = utf16be(bytes);
    } else if (platform === 0) {
      rank = 2;
      text = utf16be(bytes);
    } else if (platform === 1 && encoding === 0) {
      rank = 3;
      text = String.fromCharCode(...bytes);
    } else continue;
    const previous = found.get(id);
    if (previous === undefined || rank < previous.rank) found.set(id, {rank, text: text.trim()});
  }
  const value = (id: number) => found.get(id)?.text || undefined;
  const names: FontNames = {};
  const copyright = value(0), family = value(16) ?? value(1), licence = value(13), licenceUrl = value(14);
  if (copyright !== undefined) names.copyright = copyright;
  if (family !== undefined) names.family = family;
  if (licence !== undefined) names.licence = licence;
  if (licenceUrl !== undefined) names.licenceUrl = licenceUrl;
  return names;
}

const baseName = (path: string) => path.split("/").pop() ?? path;
const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const stemOf = (path: string) => baseName(path).replace(/\.[^.]+$/u, "");
const simple = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const normal = (path: string) => path.replaceAll("\\", "/").replace(/^\.\//u, "");

/** Whether the name table claims the SIL Open Font License. */
export function claimsOfl(names: FontNames | undefined): boolean {
  return /open font licen[cs]e|openfontlicense|scripts\.sil\.org\/ofl|\bOFL\b/iu.test(`${names?.licence ?? ""} ${names?.licenceUrl ?? ""}`);
}

/** The engine's PXCLI1233 sentence for a font with no licence beside it. */
export function fontLicenceWarning(font: string, names: FontNames | undefined): string {
  const stem = stemOf(font);
  const holder = names?.copyright === undefined ? "" : ` Its copyright line: "${names.copyright}".`;
  if (claimsOfl(names))
    return `Warning: ${font} ships without its licence: its name table says it is under the SIL Open Font ` +
      `License 1.1.${holder} Put the OFL text with that copyright line next to it (for example ` +
      `${folderOf(font) === "" ? "" : `${folderOf(font)}/`}${stem}-OFL.txt) and list it in prismatix.json's assets ` +
      `as a "license"; release then ships it in Notices/licenses/project/`;
  if (names?.licence !== undefined)
    return `Warning: ${font} ships without its licence: its name table says "${names.licence.slice(0, 160)}".${holder} ` +
      `Put that licence next to it and list it in prismatix.json's assets as a "license"`;
  return `Warning: ${font} ships without a licence, and its name table names none.${holder} Ask its author for the ` +
    `licence, put it next to the font and list it in prismatix.json's assets as a "license"`;
}

/** Whether one of `licences` (path and text) covers the font at `font`, by the engine's rule. */
export function fontCovered(font: string, names: FontNames | undefined, licences: readonly {path: string; text: string}[]): string | null {
  const stem = simple(stemOf(font));
  const family = names?.family === undefined ? undefined : simple(names.family);
  const found = licences.find((licence) => {
    const text = simple(licence.text);
    return folderOf(licence.path) === folderOf(font) &&
      (simple(stemOf(licence.path)).startsWith(stem) || (family !== undefined && family !== "" && text.includes(family)) ||
        (stem !== "" && text.includes(stem)));
  });
  return found?.path ?? null;
}

// Media codecs -----------------------------------------------------------------------

/** A codec a movie or sound uses; `patents` marks those that may need a patent licence in some countries. */
export interface Codec {
  name: string;
  patents: boolean;
}

const codecNames: readonly [marker: string, name: string, patents: boolean][] = [
  // ISO base media (MP4, MOV, M4A): sample entry four-character codes.
  ["avc1", "H.264", true], ["avc3", "H.264", true], ["hvc1", "HEVC", true], ["hev1", "HEVC", true], ["mp4v", "MPEG-4", true],
  ["mp4a", "AAC", true], ["ac-3", "AC-3", true], ["ec-3", "E-AC-3", true],
  ["vp09", "VP9", false], ["vp08", "VP8", false], ["av01", "AV1", false], ["Opus", "Opus", false], ["fLaC", "FLAC", false],
  // Matroska and WebM: CodecID strings.
  ["V_MPEG4/ISO/AVC", "H.264", true], ["V_MPEGH/ISO/HEVC", "HEVC", true], ["A_AAC", "AAC", true], ["A_AC3", "AC-3", true], ["A_EAC3", "E-AC-3", true],
  ["V_VP8", "VP8", false], ["V_VP9", "VP9", false], ["V_AV1", "AV1", false], ["A_OPUS", "Opus", false], ["A_VORBIS", "Vorbis", false], ["A_FLAC", "FLAC", false],
  // Ogg: the stream headers.
  ["OpusHead", "Opus", false], ["\u0001vorbis", "Vorbis", false], ["\u007fFLAC", "FLAC", false], ["\u0080theora", "Theora", false],
];

/** Containers whose codecs are read from the file; the rest are known by their extension. */
const probed = new Set(["mp4", "m4v", "mov", "m4a", "mkv", "webm", "ogv"]);
const byExtension: Readonly<Record<string, Codec[]>> = {
  mp3: [{name: "MP3", patents: false}], aac: [{name: "AAC", patents: true}], wav: [{name: "PCM", patents: false}],
  flac: [{name: "FLAC", patents: false}], opus: [{name: "Opus", patents: false}], ogg: [{name: "Vorbis / Opus", patents: false}],
};
const movieExtensions = new Set(["mp4", "m4v", "mov", "mkv", "webm", "ogv", "avi", "wmv", "mpg", "mpeg"]);
const soundExtensions = new Set(["mp3", "aac", "m4a", "wav", "flac", "opus", "ogg"]);

const extensionOf = (path: string) => (/\.([^./]+)$/u.exec(path)?.[1] ?? "").toLowerCase();

/** The codecs the bytes of a media file name (its first and last part are enough: MP4 keeps them in `moov`, Matroska in its header). */
export function codecsIn(bytes: readonly Uint8Array[]): Codec[] {
  // One character per byte, in slices (a spread of a megabyte would overflow the stack).
  const latin1 = (part: Uint8Array) => {
    let text = "";
    for (let at = 0; at < Math.min(part.length, 4 << 20); at += 8192) text += String.fromCharCode(...part.subarray(at, Math.min(at + 8192, part.length)));
    return text;
  };
  const text = bytes.map(latin1).join("\u0000");
  const found = new Map<string, Codec>();
  for (const [marker, name, patents] of codecNames) if (text.includes(marker) && !found.has(name)) found.set(name, {name, patents});
  return [...found.values()];
}

// The inventory ------------------------------------------------------------------------

/**
 * Where a thing stands:
 * shown: players read its licence on the Licenses screen;
 * missing: it needs a licence there and none is;
 * author: nothing to put on screen, but the author must check something (codec patents);
 * free: nothing to do (CC0, public domain, licence-free formats, the author's own work).
 */
export type Coverage = "shown" | "missing" | "author" | "free";

export type InventoryItem =
  | {kind: "engine"; coverage: "shown"}
  | {kind: "starterArt"; coverage: "free"; paths: string[]}
  | {kind: "logo"; coverage: "free"; path: string; notice: string | null}
  | {kind: "font"; coverage: "shown" | "missing"; path: string; licence: string | null; names?: FontNames; bundled: boolean; record?: DiagnosticRecord}
  | {kind: "movies" | "sounds"; coverage: "author" | "free"; codecs: Codec[]; paths: string[]; unknown: string[]}
  | {kind: "extension"; coverage: "shown" | "missing" | "free"; id: string; manifest: string; native: boolean; licenceFiles: string[]; listed: boolean; record?: DiagnosticRecord}
  | {kind: "licence"; coverage: "shown"; path: string; name?: string};

export interface LicenceInventory {
  items: InventoryItem[];
  /** The Licenses screen: from the stock title or settings, or a screen of the project's own. */
  screen: {reachable: boolean; via: "stock" | "own" | null; record?: DiagnosticRecord};
  /** Things to settle before selling: licences missing from the screen, and the screen itself. */
  attention: number;
}

export interface InventoryExtension {
  id: string;
  /** Project-relative path of the .pxextension. */
  manifest: string;
  native: boolean;
}

export interface InventoryIo {
  /** Project-relative paths of the project's files. */
  files: readonly string[];
  /** A project file's text, or null. */
  text(path: string): Promise<string | null>;
  /** A project file's bytes (`range`: the first `head` and last `tail` bytes), or null. */
  bytes(path: string, range?: {head: number; tail: number}): Promise<Uint8Array[] | null>;
}

interface ManifestLike {
  assets?: readonly unknown[];
  uiEntryPoints?: Readonly<Record<string, string>>;
}

/** Folders that never reach a game: builds, tools, version control. */
const outside = /^(?:dist|node_modules|\.git|\.prismatix[^/]*|NativeUserFiles)\//u;

function assetsOf(manifest: ManifestLike): {kind: string; source: string; name?: string}[] {
  return (manifest.assets ?? []).flatMap((value) => {
    const item = value as {kind?: unknown; source?: unknown; name?: unknown} | null;
    return item && typeof item === "object" && typeof item.kind === "string" && typeof item.source === "string"
      ? [{kind: item.kind, source: normal(item.source), ...(typeof item.name === "string" ? {name: item.name} : {})}] : [];
  });
}

const licenceFileName = /^(?:licen[cs]e|copying|notice)(?:[._-].*)?$/iu;

/** The Studio's own CC0 art in the project: the starter background and characters, and the preset looks' images. */
export function starterArtIn(files: readonly string[]): string[] {
  const known = new Set([starterBackground.path, ...starterCharacters.map((entry) => entry.path)]);
  return files.filter((path) => known.has(path) || (path.startsWith(`${libraryFolder}/`) && /\.(?:png|jpe?g|webp)$/iu.test(path)));
}

export async function licenceInventory(manifest: ManifestLike, extensions: readonly InventoryExtension[], io: InventoryIo): Promise<LicenceInventory> {
  const files = io.files.map(normal).filter((path) => !outside.test(path));
  const present = new Set(files);
  const assets = assetsOf(manifest);
  const licenceAssets = assets.filter((asset) => asset.kind === "license");
  const licences = await Promise.all(licenceAssets.map(async (asset) => ({path: asset.source, text: (await io.text(asset.source)) ?? ""})));
  const items: InventoryItem[] = [{kind: "engine", coverage: "shown"}];

  const art = starterArtIn(files);
  if (art.length > 0) items.push({kind: "starterArt", coverage: "free", paths: art});
  // The logo's NOTICE beside it (create writes one) is how it may be used, not a licence it needs.
  if (present.has(prismatixLogo.path))
    items.push({kind: "logo", coverage: "free", path: prismatixLogo.path, notice: licenceAssets.find((asset) => folderOf(asset.source) === folderOf(prismatixLogo.path))?.source ?? null});

  // Fonts: the project's font assets, by the engine's rule.
  const used = new Set<string>();
  for (const font of assets.filter((asset) => asset.kind === "font")) {
    if (used.has(font.source)) continue;
    used.add(font.source);
    const data = await io.bytes(font.source);
    if (data === null) continue;
    const names = readFontNames(data[0]!);
    const licence = fontCovered(font.source, names, licences);
    const bundled = font.source === serifFont;
    items.push(licence !== null
      ? {kind: "font", coverage: "shown", path: font.source, licence, ...(names ? {names} : {}), bundled}
      : {kind: "font", coverage: "missing", path: font.source, licence: null, ...(names ? {names} : {}), bundled,
        record: {code: "PXCLI1233", severity: "warning", message: fontLicenceWarning(font.source, names)} as DiagnosticRecord});
  }

  // Movies and sounds: what codecs they use.
  for (const kind of ["movies", "sounds"] as const) {
    const wanted = kind === "movies" ? movieExtensions : soundExtensions;
    const paths = files.filter((path) => wanted.has(extensionOf(path)));
    if (paths.length === 0) continue;
    const codecs = new Map<string, Codec>();
    const unknown: string[] = [];
    const patented: string[] = [];
    for (const path of paths) {
      const extension = extensionOf(path);
      let found = byExtension[extension] ?? [];
      if (probed.has(extension)) {
        const data = await io.bytes(path, {head: 1 << 20, tail: 1 << 20});
        found = data ? codecsIn(data) : [];
      }
      if (found.length === 0) unknown.push(path);
      for (const codec of found) codecs.set(codec.name, codec);
      if (found.some((codec) => codec.patents) || (found.length === 0 && !["webm", "ogv", "ogg"].includes(extension))) patented.push(path);
    }
    const list = [...codecs.values()].sort((a, b) => Number(b.patents) - Number(a.patents) || a.name.localeCompare(b.name));
    items.push({kind, coverage: patented.length > 0 ? "author" : "free", codecs: list, paths: patented.length > 0 ? patented : paths, unknown});
  }

  // Extensions: a native one's licence ships by itself; a script one's only when it is a licence asset.
  for (const extension of extensions) {
    const manifestPath = normal(extension.manifest);
    const folder = folderOf(manifestPath);
    const licenceFiles = files.filter((path) => folderOf(path) === folder && licenceFileName.test(baseName(path)));
    const listed = licenceFiles.length > 0 && licenceFiles.every((path) => licenceAssets.some((asset) => asset.source === path));
    const base = {kind: "extension" as const, id: extension.id, manifest: manifestPath, native: extension.native, licenceFiles, listed};
    if (extension.native) {
      items.push(licenceFiles.length > 0 ? {...base, coverage: "shown"} : {...base, coverage: "missing",
        record: {code: "PXCLI1234", severity: "warning", message: `Warning: the native extension ${extension.id} ships libraries without a licence: put its LICENSE ` +
          `next to ${manifestPath}; release then ships it with its libraries and in Notices/licenses/project/`} as DiagnosticRecord});
    } else {
      // No licence file: the author's own code, nothing to show. One that is not listed is not on the screen.
      items.push({...base, coverage: licenceFiles.length === 0 ? "free" : listed ? "shown" : "missing"});
    }
  }

  // Licence assets that are not a font's or an extension's: an art pack's terms, music credits.
  const claimed = new Set(items.flatMap((item) => item.kind === "font" && item.licence ? [item.licence]
    : item.kind === "extension" ? item.licenceFiles : item.kind === "logo" && item.notice ? [item.notice] : []));
  for (const asset of licenceAssets)
    if (!claimed.has(asset.source) && asset.source !== fontLicense)
      items.push({kind: "licence", coverage: "shown", path: asset.source, ...(asset.name ? {name: asset.name} : {})});

  // The Licenses screen (the engine's licensesReachable, on the sources).
  const entry = manifest.uiEntryPoints ?? {};
  let screen: LicenceInventory["screen"];
  if (entry.title === undefined || entry.settings === undefined) screen = {reachable: true, via: "stock"};
  else {
    let own = false;
    for (const source of Object.values(entry)) {
      const path = normal(source);
      // The screen's source and, for a Studio layout, its layout (lib/screens/files.ts studioPathFor).
      const layout = path.replace(/\.(?:tsx|jsx|pxui|pxuicomponent)$/iu, ".studio.json");
      const texts = await Promise.all([...new Set([path, layout])].map((candidate) => io.text(candidate)));
      if (texts.some((text) => text !== null && (text.includes("licenses.open") || text.includes("actions.screen.licenses")))) own = true;
    }
    screen = own ? {reachable: true, via: "own"} : {reachable: false, via: null, record: {code: "PXCLI1229", severity: "warning",
      message: "Warning: no screen opens the Licenses screen (licenses.open): players cannot read the licences the game ships. " +
        "Add a button with action={actions.screen.licenses} to your title or settings screen"} as DiagnosticRecord};
  }
  const attention = items.filter((item) => item.coverage === "missing").length + (screen.reachable ? 0 : 1);
  return {items, screen, attention};
}
