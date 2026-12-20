// The official extension packs (prisx/<name>): listed in Extensions with
// what each brings, its screenshots and guide, and installed from their
// .pxext through the same prompt as any shared extension. They come from a
// release folder of PrisX/prismatix-extensions (bridge/official-packs.ts says
// what it holds and where the Studio finds it); every file is checked by
// SHA-256 before it is shown or installed. Merged into the bridge by server.ts.

import {readFile} from "node:fs/promises";
import path from "node:path";
import {officialFolder, toPosix} from "./methods.ts";
import {OfficialPacksProblem, platformFilesFor, readOfficialIndex, verifyFile, type IndexedPack} from "./official-packs.ts";

type Handler = (params: never, context: unknown) => unknown;
type Localized = Partial<Record<"zh-TW" | "zh-CN" | "ja" | "en", string>>;

export interface OfficialPack {
  /** Its folder name in the release folder, `map-select`. */
  name: string;
  /** The package id, `prisx/map-select`. */
  id: string;
  version: string;
  displayName: string;
  description?: string;
  displayNames?: Localized;
  descriptions?: Localized;
  screenshots?: string[];
  license?: string;
  homepage?: string;
  commands: {id: string; displayName?: string; labels?: Localized; descriptions?: Localized}[];
  /** Screens it brings (manifest `ui.routes`). */
  routes: string[];
  capabilities: string[];
  /** Its first screenshot. */
  preview: string | null;
  /** Its guide (Markdown), else its README. */
  guide: string | null;
  /** The .pxext; null when it is missing or does not match its SHA-256 (`problem` says why). */
  file: string | null;
  /** It loads native code: installing it needs the author's consent. */
  native?: boolean;
  /** Platforms it has native packages for in this folder. */
  nativePlatforms?: string[];
  /** Files the author must get from their maker for this computer's platform (manifest `userFiles`), e.g. a vendor runtime. */
  userFiles?: {name: string; hint?: string}[];
  signature?: "none" | "throwaway" | "release";
  problem?: {code: string; message: string};
}

export interface OfficialList {
  source: {root: string; kind: "environment" | "bundled" | "sibling"; engineVersion: string; commit: string | null; builtAt: string | null} | null;
  packs: OfficialPack[];
  problem?: {code: string; message: string};
}

const hostPlatform = `${process.platform}-${process.arch}`;

async function readJsonFile(file: string): Promise<Record<string, unknown> | null> {
  try {
    return JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/u, "")) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** The manifest's `native.libraries[<this platform>].userFiles`. */
async function userFiles(root: string, pack: IndexedPack): Promise<{name: string; hint?: string}[]> {
  if (!pack.native || !pack.manifest) return [];
  const manifest = await readJsonFile(path.join(root, pack.manifest));
  const libraries = (manifest?.native as {libraries?: Record<string, {userFiles?: unknown}>} | undefined)?.libraries;
  const files = libraries?.[hostPlatform]?.userFiles;
  return (Array.isArray(files) ? files : []).filter((item): item is {name: string; hint?: unknown} => !!item && typeof item === "object" && typeof (item as {name?: unknown}).name === "string")
    .map((item) => ({name: item.name, ...(typeof item.hint === "string" && item.hint.trim() ? {hint: item.hint} : {})}));
}

async function describe(root: string, sums: Map<string, string>, pack: IndexedPack): Promise<OfficialPack> {
  const inside = (relative: string | null) => (relative ? toPosix(path.join(root, relative)) : null);
  const screenshots = pack.screenshots.map((shot) => inside(shot)!);
  let file: string | null = null;
  let problem: OfficialPack["problem"];
  try {
    file = toPosix(await verifyFile(root, sums, pack.file));
    for (const entry of platformFilesFor(pack, hostPlatform)) await verifyFile(root, sums, entry);
  } catch (error) {
    file = null;
    problem = {code: (error as {code?: string}).code ?? "official-unavailable", message: (error as Error).message};
  }
  const needs = await userFiles(root, pack);
  return {
    name: pack.name, id: pack.id, version: pack.version,
    displayName: pack.displayName,
    ...(pack.description ? {description: pack.description} : {}),
    ...(pack.displayNames ? {displayNames: pack.displayNames} : {}),
    ...(pack.descriptions ? {descriptions: pack.descriptions} : {}),
    ...(pack.license ? {license: pack.license} : {}),
    ...(pack.homepage ? {homepage: pack.homepage} : {}),
    commands: pack.commands,
    routes: pack.routes,
    capabilities: pack.capabilities,
    ...(screenshots.length > 0 ? {screenshots} : {}),
    preview: screenshots[0] ?? null,
    guide: inside(pack.guide) ?? inside(pack.readme),
    file,
    ...(pack.native ? {native: true, nativePlatforms: pack.platformFiles.map((entry) => entry.platform ?? "").filter(Boolean)} : {}),
    ...(needs.length > 0 ? {userFiles: needs} : {}),
    signature: pack.signature,
    ...(problem ? {problem} : {}),
  };
}

function requireName(value: unknown): string {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(value)) throw Object.assign(new Error("name must be an official pack's name"), {code: "bad-params"});
  return value;
}

export const methods: Record<string, Handler> = {
  // The official packs of the release folder the Studio found, each checked against SHA256SUMS.
  "official.list": async (): Promise<OfficialList> => {
    const folder = officialFolder();
    if (!folder) return {source: null, packs: []};
    try {
      const {index, sums} = await readOfficialIndex(folder.root);
      return {
        source: {root: toPosix(folder.root), kind: folder.kind, engineVersion: index.engine.version, commit: index.commit, builtAt: index.builtAt},
        packs: await Promise.all(index.packs.map((pack) => describe(folder.root, sums, pack))),
      };
    } catch (error) {
      if (!(error instanceof OfficialPacksProblem)) throw error;
      return {source: null, packs: [], problem: {code: error.code, message: error.message}};
    }
  },
  // The pack's .pxext (its native packages beside it), checked again now.
  "official.file": async (params: {name: string}) => {
    const name = requireName(params?.name);
    const folder = officialFolder();
    if (!folder) throw new OfficialPacksProblem("official-unavailable", "No official packs were found");
    const {index, sums} = await readOfficialIndex(folder.root);
    const pack = index.packs.find((item) => item.name === name);
    if (!pack) throw new OfficialPacksProblem("official-unavailable", `${name} is not an official pack here`);
    const file = await verifyFile(folder.root, sums, pack.file);
    for (const entry of pack.platformFiles) await verifyFile(folder.root, sums, entry);
    return {file: toPosix(file)};
  },
};
