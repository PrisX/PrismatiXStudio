// "加入授權檔…" for a release warning that a font or a native extension ships
// without its licence (PXCLI1233, PXCLI1234, engine e3233a78). The author
// picks the licence file; the Studio puts a copy where the engine looks for
// it: a font's licence next to the font, named after it (`Fonts/Noto-OFL.txt`)
// and listed in prismatix.json's assets as a "license"; an extension's
// LICENSE next to its manifest (any file named LICENSE*, COPYING* or
// NOTICE* there counts). Release then ships both in Notices/licenses/project/.
// The placement rules have no React and no bridge: node tests run them.

import type {DiagnosticRecord} from "@/lib/project/diagnostic-wording";

export type LicenceTarget =
  | {kind: "font"; font: string}
  | {kind: "extension"; id: string; manifestPath: string};

/** What a release warning asks a licence for, or null. */
export function licenceTarget(record: DiagnosticRecord): LicenceTarget | null {
  const message = typeof record.message === "string" ? record.message.trim() : "";
  if (record.code === "PXCLI1233") {
    const font = /^Warning: (.+?) ships without (?:its licence: its name table|a licence, and its name table)/u.exec(message)?.[1];
    return font && !font.includes("..") ? {kind: "font", font: font.replaceAll("\\", "/")} : null;
  }
  if (record.code === "PXCLI1234") {
    const match = /^Warning: the native extension (\S+) ships libraries without a licence: put its LICENSE next to (.+?); /u.exec(message);
    return match && !match[2]!.includes("..") ? {kind: "extension", id: match[1]!, manifestPath: match[2]!.replaceAll("\\", "/")} : null;
  }
  return null;
}

const folderOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const baseName = (path: string) => path.replaceAll("\\", "/").split("/").pop() ?? path;
const stemOf = (path: string) => baseName(path).replace(/\.[^.]+$/u, "");
const simple = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);

/**
 * Where the picked licence `picked` (its file name or path) goes, relative to
 * the project: for a font, next to it and named so the engine sees it is the
 * font's own (its name starts with the font's); for an extension, next to its
 * manifest under a name the engine reads as a licence.
 */
export function licencePlacement(target: LicenceTarget, picked: string): string {
  const name = baseName(picked).replace(/[\\/:*?"<>|]/gu, "_") || "LICENSE.txt";
  if (target.kind === "font") {
    const stem = stemOf(target.font);
    return join(folderOf(target.font), simple(stemOf(name)).startsWith(simple(stem)) ? name : `${stem}-${name}`);
  }
  const named = /^(?:licen[cs]e|copying|notice)(?:[._-].*)?$/iu.test(name) ? name : `LICENSE-${name}`;
  return join(folderOf(target.manifestPath), named);
}

interface ManifestAsset {
  id?: string;
  name?: string;
  kind?: string;
  source?: string;
}

/** The project's asset list with the licence at `path` listed (once). */
export function withLicenceAsset<T extends {assets?: unknown}>(manifest: T, path: string, label: string, id: string): T {
  const assets = Array.isArray(manifest.assets) ? (manifest.assets as ManifestAsset[]) : [];
  if (assets.some((asset) => asset.kind === "license" && asset.source?.replaceAll("\\", "/") === path)) return manifest;
  return {...manifest, assets: [...assets, {id, name: label, kind: "license", source: path}]};
}
