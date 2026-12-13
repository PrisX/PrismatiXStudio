// The official extension packs of the engine the Studio runs (prisx/<name>,
// docs/official/ in the engine): listed in Extensions with what each brings,
// a picture, its guide, and a .pxext file the install prompt checks and
// `prismatix extension add` installs, as any shared extension. Merged into
// the bridge by server.ts.
//
// Where they come from, the same for every pack (nothing here names one):
//   - an engine checkout (a development run): its sources in
//     extensions/official/<name>/ and guides in docs/official/<name>.md; the
//     .pxext is packed on first use by the checkout's own
//     scripts/official-extensions.mjs into the bridge's temporary folder,
//     once per content of the pack's folder;
//   - the engine inside an installed Studio (scripts/bundle-engine.mjs
//     --official): engine/official/<name>/ holds the same folder, its guide
//     (guide.md) and the packed prisx-<name>-<version>.pxext.

import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {mkdir, readdir, readFile, rename, rm, stat} from "node:fs/promises";
import path from "node:path";
import {bridgeTemporaryDirectory, studioEngine, toPosix} from "./methods.ts";

type Handler = (params: never, context: unknown) => unknown;
type Localized = Partial<Record<"zh-TW" | "zh-CN" | "ja" | "en", string>>;

export interface OfficialPack {
  /** The folder name, `map-select`. */
  name: string;
  /** The package id, `prisx/map-select`. */
  id: string;
  version: string;
  displayName: string;
  description?: string;
  /** pxext.json's displayNames and descriptions per editor language (engine 6295f158). */
  displayNames?: Localized;
  descriptions?: Localized;
  /** pxext.json's screenshots that exist. */
  screenshots?: string[];
  license?: string;
  homepage?: string;
  commands: {id: string; displayName?: string; labels?: Localized; descriptions?: Localized}[];
  /** Screens it brings (manifest `ui.routes`). */
  routes: string[];
  capabilities: string[];
  /** A picture of it: pxext.json's first screenshot or icon, else the first picture of its sample. */
  preview: string | null;
  /** Its guide (Markdown), else its README. */
  guide: string | null;
  /** The .pxext, when it is already packed. */
  file: string | null;
}

interface Located {
  root: string;
  kind: "checkout" | "bundled";
  /** Folder of each pack's sources. */
  packs: string;
  guide(name: string): string;
}

async function locate(): Promise<Located | null> {
  const engine = await studioEngine();
  if (!engine) return null;
  if (engine.kind === "checkout") {
    return {...engine, packs: path.join(engine.root, "extensions", "official"), guide: (name) => path.join(engine.root, "docs", "official", `${name}.md`)};
  }
  const packs = path.join(engine.root, "official");
  return {...engine, packs, guide: (name) => path.join(packs, name, "guide.md")};
}

async function readJsonFile<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse((await readFile(file, "utf8")).replace(/^﻿/u, "")) as T;
  } catch {
    return null;
  }
}

const pictureFile = /\.(?:png|jpe?g|webp)$/iu;

/** The first picture under `folder` (breadth first, names in order). */
async function firstPicture(folder: string, depth = 4): Promise<string | null> {
  let level = [folder];
  for (let step = 0; step <= depth && level.length > 0; step += 1) {
    const next: string[] = [];
    for (const directory of level) {
      const entries = await readdir(directory, {withFileTypes: true}).catch(() => []);
      entries.sort((a, b) => a.name.localeCompare(b.name));
      const found = entries.find((entry) => entry.isFile() && pictureFile.test(entry.name));
      if (found) return path.join(directory, found.name);
      next.push(...entries.filter((entry) => entry.isDirectory()).map((entry) => path.join(directory, entry.name)));
    }
    level = next;
  }
  return null;
}

/** Every file of a pack's folder but its sample, for the fingerprint its packed file is cached under. */
async function packFiles(folder: string, relative = ""): Promise<string[]> {
  const entries = await readdir(path.join(folder, relative), {withFileTypes: true}).catch(() => []);
  const files: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = relative ? `${relative}/${entry.name}` : entry.name;
    if (!relative && (entry.name === "sample" || entry.name === "node_modules" || entry.name.endsWith(".pxext") || entry.name === "guide.md")) continue;
    if (entry.isDirectory()) files.push(...await packFiles(folder, rel));
    else if (entry.isFile()) files.push(rel);
  }
  return files;
}

async function fingerprint(folder: string): Promise<string> {
  const hash = createHash("sha256");
  for (const file of await packFiles(folder)) hash.update(file).update("\0").update(await readFile(path.join(folder, file))).update("\0");
  return hash.digest("hex").slice(0, 16);
}

function localized(value: unknown): Localized | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: Localized = {};
  for (const locale of ["zh-TW", "zh-CN", "ja", "en"] as const) {
    const word = (value as Record<string, unknown>)[locale];
    if (typeof word === "string" && word.trim() !== "") result[locale] = word;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);

async function describe(located: Located, name: string): Promise<OfficialPack | null> {
  const folder = path.join(located.packs, name);
  const manifest = await readJsonFile<Record<string, unknown>>(path.join(folder, `${name}.pxextension`));
  const metadata = await readJsonFile<Record<string, unknown>>(path.join(folder, "pxext.json"));
  if (!manifest || !metadata || typeof metadata.id !== "string") return null;
  const version = text(manifest.version) ?? text(metadata.version) ?? "0.0.0";
  const commands = (Array.isArray(manifest.commands) ? manifest.commands : []).filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((command) => ({
      id: String(command.id ?? ""),
      ...(text(command.displayName) ? {displayName: text(command.displayName)} : {}),
      ...(localized(command.labels) ? {labels: localized(command.labels)} : {}),
      ...(localized(command.descriptions) ? {descriptions: localized(command.descriptions)} : {}),
    })).filter((command) => command.id !== "");
  const ui = manifest.ui && typeof manifest.ui === "object" ? (manifest.ui as {routes?: unknown}).routes : undefined;
  const shots = [...(Array.isArray(metadata.screenshots) ? metadata.screenshots : []), metadata.icon].filter((item): item is string => typeof item === "string")
    .map((item) => path.join(folder, item)).filter((file) => existsSync(file));
  const shown = shots[0] ?? await firstPicture(path.join(folder, "sample"));
  const guide = [located.guide(name), path.join(folder, "README.md")].find((file) => existsSync(file)) ?? null;
  const file = await packedFile(located, name, version, folder, false);
  return {
    name, id: metadata.id, version,
    displayName: text(metadata.displayName) ?? metadata.id,
    ...(text(metadata.description) ? {description: text(metadata.description)} : {}),
    ...(localized(metadata.displayNames) ? {displayNames: localized(metadata.displayNames)} : {}),
    ...(localized(metadata.descriptions) ? {descriptions: localized(metadata.descriptions)} : {}),
    ...(text(metadata.license) ? {license: text(metadata.license)} : {}),
    ...(text(metadata.homepage) ? {homepage: text(metadata.homepage)} : {}),
    commands,
    routes: ui && typeof ui === "object" ? Object.keys(ui as Record<string, unknown>) : [],
    capabilities: Array.isArray(manifest.capabilities) ? manifest.capabilities.filter((item): item is string => typeof item === "string") : [],
    ...(shots.length > 0 ? {screenshots: shots.map(toPosix)} : {}),
    preview: shown ? toPosix(shown) : null,
    guide: guide ? toPosix(guide) : null,
    file: file ? toPosix(file) : null,
  };
}

/** Where a checkout's packed file is cached: once per content of the pack's folder. */
async function cacheFolder(name: string, folder: string): Promise<string> {
  return path.join(bridgeTemporaryDirectory, "official-packs", `${name}-${await fingerprint(folder)}`);
}

async function packedFile(located: Located, name: string, version: string, folder: string, pack: boolean): Promise<string | null> {
  const fileName = `prisx-${name}-${version}.pxext`;
  if (located.kind === "bundled") {
    const file = path.join(folder, fileName);
    return existsSync(file) ? file : null;
  }
  const cache = await cacheFolder(name, folder);
  const file = path.join(cache, fileName);
  if (existsSync(file)) return file;
  if (!pack) return null;
  return await packWithCheckout(located.root, name, cache, fileName);
}

const packing = new Map<string, Promise<string>>();

/**
 * Packs one official pack with the checkout's own script (it packs, installs
 * the package into a new Starter with its sample and validates it), into a
 * fresh folder that is renamed into place only when it succeeded.
 */
function packWithCheckout(root: string, name: string, cache: string, fileName: string): Promise<string> {
  const running = packing.get(cache);
  if (running) return running;
  const work = (async () => {
    const script = path.join(root, "scripts", "official-extensions.mjs");
    if (!existsSync(script)) throw Object.assign(new Error(`This engine checkout has no ${toPosix(script)}`), {code: "official-unavailable"});
    const staging = `${cache}.part-${process.pid}-${Date.now()}`;
    await mkdir(staging, {recursive: true});
    try {
      const {code, output} = await new Promise<{code: number | null; output: string}>((resolve, reject) => {
        const child = spawn(process.execPath, [script, name, "--output", staging], {cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]});
        let output = "";
        const take = (chunk: Buffer) => void (output = (output + chunk.toString("utf8")).slice(-32_000));
        child.stdout.on("data", take);
        child.stderr.on("data", take);
        const timer = setTimeout(() => child.kill(), 300_000);
        child.once("error", (error) => {
          clearTimeout(timer);
          reject(error);
        });
        child.once("close", (exit) => {
          clearTimeout(timer);
          resolve({code: exit, output});
        });
      });
      if (code !== 0 || !existsSync(path.join(staging, fileName))) {
        throw Object.assign(new Error(`The official pack ${name} could not be packed`), {code: "official-pack-failed", details: output.trim()});
      }
      await mkdir(path.dirname(cache), {recursive: true});
      await rename(staging, cache).catch(async (error: NodeJS.ErrnoException) => {
        // Another run put it there first: keep that one.
        if (!existsSync(path.join(cache, fileName))) throw error;
      });
      return path.join(cache, fileName);
    } finally {
      // Only the staging folder this call made (no project, no junction lies in it: the script removes its own work folders).
      await rm(staging, {recursive: true, force: true}).catch(() => undefined);
    }
  })();
  packing.set(cache, work);
  void work.finally(() => packing.delete(cache)).catch(() => undefined);
  return work;
}

async function packNames(located: Located): Promise<string[]> {
  const entries = await readdir(located.packs, {withFileTypes: true}).catch(() => []);
  return entries.filter((entry) => entry.isDirectory() && existsSync(path.join(located.packs, entry.name, `${entry.name}.pxextension`)))
    .map((entry) => entry.name).sort();
}

function requireName(value: unknown): string {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9._-]{0,63}$/u.test(value)) throw Object.assign(new Error("name must be an official pack's name"), {code: "bad-params"});
  return value;
}

export const methods: Record<string, Handler> = {
  // The official packs the Studio's engine comes with, described from their own files.
  "official.list": async () => {
    const located = await locate();
    if (!located) return {engine: null, packs: []};
    const packs = (await Promise.all((await packNames(located)).map((name) => describe(located, name)))).filter((pack): pack is OfficialPack => pack !== null);
    return {engine: {root: toPosix(located.root), kind: located.kind}, packs};
  },
  // The pack's .pxext, packed now when the checkout has not packed this content of it yet.
  "official.file": async (params: {name: string}) => {
    const name = requireName(params?.name);
    const located = await locate();
    if (!located) throw Object.assign(new Error("No PrismatiX engine was found"), {code: "no-cli"});
    if (!(await packNames(located)).includes(name)) throw Object.assign(new Error(`${name} is not an official pack of this engine`), {code: "official-unavailable"});
    const folder = path.join(located.packs, name);
    const manifest = await readJsonFile<{version?: string}>(path.join(folder, `${name}.pxextension`));
    const file = await packedFile(located, name, manifest?.version ?? "0.0.0", folder, true);
    if (!file || !(await stat(file).catch(() => null))) throw Object.assign(new Error(`The official pack ${name} has no packed file`), {code: "official-unavailable"});
    return {file: toPosix(file)};
  },
};
