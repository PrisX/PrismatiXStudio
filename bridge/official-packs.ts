// The official extension packs (prisx/<name>) as a release folder of the
// PrisX/prismatix-extensions repository: what its `node tools/check.mjs`
// writes to dist/ (that repository's docs/studio.md):
//   index.json      every pack: id, version, names and descriptions in four
//                   languages, commands, screens, file, size and SHA-256 of its
//                   .pxext and native packages, screenshots, guide, signature
//   SHA256SUMS      `<hash>  <file>` for every .pxext and index.json
//   *.pxext         the packages `prismatix extension add` installs (a native
//                   pack's -native-<platform> packages beside its main file)
//   packs/<name>/   guide.md, README.md, the manifest, pxext.json, screenshots/
// Nothing here names a pack: a new one in index.json is listed as it is.
//
// Where the Studio finds that folder, first match wins:
//   1. PRISMATIX_OFFICIAL_PACKS=<folder>;
//   2. an installed Studio's engine/official/ (scripts/bundle-engine.mjs
//      --official copies a checked release folder there unchanged);
//   3. a development run: ../prismatix-extensions/dist/ beside the Studio's folder.
// Every file is checked against both index.json and SHA256SUMS, and
// index.json against SHA256SUMS, before it is shown or installed.

import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {readFile, stat} from "node:fs/promises";
import path from "node:path";
import {engineSatisfiesRange} from "./sdk-version-range.ts";

export const officialPacksEnvironment = "PRISMATIX_OFFICIAL_PACKS";
export const officialIndexFormat = "PrismatiXExtensionPackIndex";

type Localized = Partial<Record<"zh-TW" | "zh-CN" | "ja" | "en", string>>;

export interface OfficialFolder {
  root: string;
  /** Where it was found: the environment variable, an installed Studio, or the sibling checkout. */
  kind: "environment" | "bundled" | "sibling";
}

/** One file of a pack as index.json lists it. */
export interface IndexedFile {
  file: string;
  size: number;
  sha256: string;
  platform?: string;
}

export interface IndexedPack {
  id: string;
  name: string;
  version: string;
  requiredEngineVersion?: string;
  displayName: string;
  displayNames?: Localized;
  description?: string;
  descriptions?: Localized;
  license?: string;
  homepage?: string;
  capabilities: string[];
  native: boolean;
  platforms: string[];
  commands: {id: string; displayName?: string; labels?: Localized; descriptions?: Localized}[];
  routes: string[];
  file: IndexedFile;
  platformFiles: IndexedFile[];
  signature: "none" | "throwaway" | "release";
  screenshots: string[];
  guide: string | null;
  readme: string | null;
  manifest: string | null;
}

export interface OfficialIndex {
  commit: string | null;
  dirty: boolean;
  builtAt: string | null;
  engine: {version: string; tag?: string; repository?: string};
  packs: IndexedPack[];
}

/** Why a folder or one of its files cannot be used: shown in the Studio by its code. */
export class OfficialPacksProblem extends Error {
  code: string;
  details?: string;
  constructor(code: "official-index" | "official-checksum" | "official-unavailable", message: string, details?: string) {
    super(message);
    this.code = code;
    if (details) this.details = details;
  }
}

/** The release folder to read, or null when there is none. */
export function findOfficialFolder(studioRoot: string, bundledEngine: string, environment: NodeJS.ProcessEnv = process.env): OfficialFolder | null {
  const named = environment[officialPacksEnvironment]?.trim();
  if (named) return {root: path.resolve(named), kind: "environment"};
  const bundled = path.join(bundledEngine, "official");
  if (existsSync(path.join(bundled, "index.json"))) return {root: bundled, kind: "bundled"};
  const sibling = path.resolve(studioRoot, "..", "prismatix-extensions", "dist");
  if (existsSync(path.join(sibling, "index.json"))) return {root: sibling, kind: "sibling"};
  return null;
}

export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** SHA256SUMS: `<hash>  <file>` (or `<hash> *<file>`) per line. */
export function parseSums(text: string): Map<string, string> {
  const sums = new Map<string, string>();
  for (const line of text.split(/\r?\n/u)) {
    const match = /^([0-9a-f]{64})\s+\*?(.+?)\s*$/iu.exec(line.trim());
    if (match) sums.set(match[2]!, match[1]!.toLowerCase());
  }
  return sums;
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);

function localized(value: unknown): Localized | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: Localized = {};
  for (const locale of ["zh-TW", "zh-CN", "ja", "en"] as const) {
    const word = text((value as Record<string, unknown>)[locale]);
    if (word) result[locale] = word;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** A file name index.json may name: inside the folder, no folder part for packages. */
function plainFile(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(value) ? value : null;
}

/** A relative path inside the folder (screenshots, guides): no `..`, not absolute. */
function insidePath(value: unknown): string | null {
  if (typeof value !== "string" || value === "" || path.isAbsolute(value) || /^[a-z]:/iu.test(value)) return null;
  const parts = value.split(/[\\/]/u);
  return parts.some((part) => part === ".." || part === "") ? null : parts.join("/");
}

function indexedFile(value: unknown): IndexedFile | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const file = plainFile(record.file);
  const hash = typeof record.sha256 === "string" && /^[0-9a-f]{64}$/iu.test(record.sha256) ? record.sha256.toLowerCase() : null;
  if (!file || !hash || typeof record.size !== "number") return null;
  return {file, size: record.size, sha256: hash, ...(text(record.platform) ? {platform: text(record.platform)} : {})};
}

function indexedPack(value: unknown): IndexedPack | null {
  if (!value || typeof value !== "object") return null;
  const pack = value as Record<string, unknown>;
  const id = text(pack.id);
  const name = text(pack.name);
  const version = text(pack.version);
  const file = indexedFile(pack);
  if (!id || !name || !/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(name) || !version || !file) return null;
  const commands = (Array.isArray(pack.commands) ? pack.commands : []).filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((command) => ({
      id: String(command.id ?? ""),
      ...(text(command.displayName) ? {displayName: text(command.displayName)} : {}),
      ...(localized(command.labels) ? {labels: localized(command.labels)} : {}),
      ...(localized(command.descriptions) ? {descriptions: localized(command.descriptions)} : {}),
    })).filter((command) => command.id !== "");
  const signature = pack.signature === "throwaway" || pack.signature === "release" ? pack.signature : "none";
  return {
    id, name, version,
    ...(text(pack.requiredEngineVersion) ? {requiredEngineVersion: text(pack.requiredEngineVersion)} : {}),
    displayName: text(pack.displayName) ?? id,
    ...(localized(pack.displayNames) ? {displayNames: localized(pack.displayNames)} : {}),
    ...(text(pack.description) ? {description: text(pack.description)} : {}),
    ...(localized(pack.descriptions) ? {descriptions: localized(pack.descriptions)} : {}),
    ...(text(pack.license) ? {license: text(pack.license)} : {}),
    ...(text(pack.homepage) ? {homepage: text(pack.homepage)} : {}),
    capabilities: strings(pack.capabilities),
    native: pack.native === true,
    platforms: strings(pack.platforms),
    commands,
    routes: strings(pack.routes),
    file,
    platformFiles: (Array.isArray(pack.platformFiles) ? pack.platformFiles : []).map(indexedFile).filter((item): item is IndexedFile => item !== null),
    signature,
    screenshots: strings(pack.screenshots).map(insidePath).filter((item): item is string => item !== null),
    guide: insidePath(pack.guide),
    readme: insidePath(pack.readme),
    manifest: insidePath(pack.manifest),
  };
}

/** Reads SHA256SUMS and index.json, and checks index.json against SHA256SUMS. */
export async function readOfficialIndex(root: string): Promise<{index: OfficialIndex; sums: Map<string, string>}> {
  const sumsText = await readFile(path.join(root, "SHA256SUMS"), "utf8").catch(() => null);
  const bytes = await readFile(path.join(root, "index.json")).catch(() => null);
  if (sumsText === null || bytes === null)
    throw new OfficialPacksProblem("official-index", `${toPosix(root)} has no ${sumsText === null ? "SHA256SUMS" : "index.json"}`);
  const sums = parseSums(sumsText);
  if (sums.get("index.json") !== sha256(bytes))
    throw new OfficialPacksProblem("official-checksum", `index.json does not match SHA256SUMS in ${toPosix(root)}`);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/u, "")) as Record<string, unknown>;
  } catch (error) {
    throw new OfficialPacksProblem("official-index", `index.json in ${toPosix(root)} is not JSON`, (error as Error).message);
  }
  if (raw.format !== officialIndexFormat || raw.formatVersion !== 1)
    throw new OfficialPacksProblem("official-index", `index.json in ${toPosix(root)} is not a ${officialIndexFormat} of format 1`);
  const engine = raw.engine && typeof raw.engine === "object" ? raw.engine as Record<string, unknown> : {};
  const packs = (Array.isArray(raw.packs) ? raw.packs : []).map(indexedPack).filter((pack): pack is IndexedPack => pack !== null);
  return {
    index: {
      commit: text(raw.commit) ?? null,
      dirty: raw.dirty === true,
      builtAt: text(raw.builtAt) ?? null,
      engine: {version: text(engine.version) ?? "", ...(text(engine.tag) ? {tag: text(engine.tag)} : {}), ...(text(engine.repository) ? {repository: text(engine.repository)} : {})},
      packs,
    },
    sums,
  };
}

const verified = new Map<string, string>();

/**
 * Checks one package against index.json (size, SHA-256) and SHA256SUMS; the
 * result is remembered per path, size and time so a listing does not read
 * every package again.
 */
export async function verifyFile(root: string, sums: Map<string, string>, entry: IndexedFile): Promise<string> {
  const file = path.join(root, entry.file);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) throw new OfficialPacksProblem("official-unavailable", `${entry.file} is missing from ${toPosix(root)}`);
  const key = `${file}\0${info.size}\0${info.mtimeMs}`;
  if (verified.get(key) === entry.sha256 && sums.get(entry.file) === entry.sha256) return file;
  if (sums.get(entry.file) !== entry.sha256)
    throw new OfficialPacksProblem("official-checksum", `${entry.file}: index.json and SHA256SUMS disagree`);
  if (info.size !== entry.size) throw new OfficialPacksProblem("official-checksum", `${entry.file} is ${info.size} bytes, index.json says ${entry.size}`);
  if (sha256(await readFile(file)) !== entry.sha256) throw new OfficialPacksProblem("official-checksum", `${entry.file} does not match its SHA-256`);
  verified.set(key, entry.sha256);
  return file;
}

/** The native packages of a pack that this computer's platform needs, besides its main file. */
export function platformFilesFor(pack: IndexedPack, platform: string): IndexedFile[] {
  return pack.platformFiles.filter((entry) => entry.platform === platform);
}

/**
 * What an installer build checks before it bundles a release folder
 * (scripts/bundle-engine.mjs --official): index.json against SHA256SUMS,
 * every package (native ones too) against both, every pack built for
 * `engineVersion` or accepting it, and native packages signed with a release
 * key unless `testSignatures`. Throws on the first problem.
 */
export async function checkOfficialRelease(root: string, engineVersion: string, options: {testSignatures?: boolean} = {}): Promise<{index: OfficialIndex; warnings: string[]}> {
  const {index, sums} = await readOfficialIndex(root);
  const warnings: string[] = [];
  if (index.packs.length === 0) throw new OfficialPacksProblem("official-index", `${toPosix(root)}/index.json lists no packs`);
  if (index.dirty) warnings.push(`${toPosix(root)} was built from a checkout with uncommitted changes (${index.commit ?? "unknown commit"})`);
  for (const pack of index.packs) {
    for (const entry of [pack.file, ...pack.platformFiles]) await verifyFile(root, sums, entry);
    if (index.engine.version !== engineVersion && engineSatisfiesRange(engineVersion, pack.requiredEngineVersion ?? "") !== true)
      throw new Error(`${pack.id} ${pack.version} was built for engine ${index.engine.version} and does not accept ${engineVersion} (${pack.requiredEngineVersion ?? "no range"})`);
    if (pack.native && pack.signature !== "release" && !options.testSignatures)
      throw new Error(`${pack.id}'s native packages are signed with a ${pack.signature} key; a build for others takes release-signed ones (--official-test-signatures for a test build)`);
  }
  return {index, warnings};
}

function toPosix(value: string) {
  return value.replaceAll("\\", "/");
}
