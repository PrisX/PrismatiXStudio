// The plan an importer answers with, checked against what the user picked
// (see importers.ts). Pure, so it is unit-tested.

import {assertWritable, StudioCallError} from "./paths.ts";

/** What the user picked for an importer: a folder's files, or loose files. */
export interface ImportSource {
  /** The picked folder's name; "" for loose files. */
  name: string;
  /** Absolute folder the paths are relative to. */
  base: string;
  files: {path: string; size: number}[];
}

export type ImportNoteLevel = "error" | "warning" | "info";

export interface ImportNote {
  level: ImportNoteLevel;
  message: string;
}

export interface ImportFile {
  /** Path in the picked folder. */
  from: string;
  /** Path inside the plan's folder. */
  to: string;
  size: number;
}

export interface ImportPlan {
  /** Project-relative folder the files go into; the user may rename its last part. */
  folder: string;
  files: ImportFile[];
  /** A file (inside the folder) to select once imported. */
  open?: string;
  /** How to use what was imported, with `{folder}` for the final folder. */
  snippet?: string;
  notes: ImportNote[];
}

export const importLimits = {files: 20_000, notes: 50, message: 1000, snippet: 2000};

/** A relative path with `/` separators that stays where it is put; null when it is not one. */
export function relativePath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 1024 || value.includes("\0") || value.includes("\\")) return null;
  if (value.startsWith("/") || value.includes(":")) return null;
  const segments = value.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return null;
  return value;
}

/** A plan from a Studio side, checked against what was picked; throws StudioCallError with the reason. */
export function checkPlan(value: unknown, source: Pick<ImportSource, "files">): ImportPlan {
  const fail = (why: string): never => {
    throw new StudioCallError(`The importer's plan ${why}`);
  };
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail("is not an object");
  const record = value as Record<string, unknown>;
  const folder = relativePath(record.folder);
  if (!folder) fail("needs folder: a project-relative folder such as Assets/Live2D/Haru");
  const sizes = new Map(source.files.map((file) => [file.path, file.size]));
  if (!Array.isArray(record.files) || record.files.length === 0) fail("lists no files");
  const files = record.files as unknown[];
  if (files.length > importLimits.files) fail(`lists more than ${importLimits.files} files`);
  const targets = new Set<string>();
  const planned: ImportFile[] = files.map((item, index) => {
    const entry = (item !== null && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const from = typeof entry.from === "string" && sizes.has(entry.from) ? entry.from : fail(`copies files[${index}].from, which is not one of the picked files`);
    const to = relativePath(entry.to) ?? fail(`puts files[${index}] at "${String(entry.to)}", which is not a path inside the folder`);
    const key = to.toLowerCase();
    if (targets.has(key)) fail(`puts two files at ${to}`);
    targets.add(key);
    return {from, to, size: sizes.get(from) ?? 0};
  });
  checkTargets(folder!, planned);
  const open = record.open === undefined ? undefined
    : typeof record.open === "string" && targets.has(record.open.toLowerCase()) ? record.open : fail("opens a file it does not copy");
  const snippet = record.snippet === undefined ? undefined
    : typeof record.snippet === "string" && record.snippet.length <= importLimits.snippet ? record.snippet : fail(`has a snippet that is not text up to ${importLimits.snippet} characters`);
  const notes: ImportNote[] = [];
  if (record.notes !== undefined) {
    if (!Array.isArray(record.notes)) fail("has notes that are not a list");
    for (const note of (record.notes as unknown[]).slice(0, importLimits.notes)) {
      const entry = (note !== null && typeof note === "object" ? note : {}) as Record<string, unknown>;
      const level = entry.level === "error" || entry.level === "warning" || entry.level === "info" ? entry.level : "info";
      if (typeof entry.message === "string" && entry.message.trim()) notes.push({level, message: entry.message.slice(0, importLimits.message)});
    }
  }
  return {folder: folder!, files: planned, ...(open === undefined ? {} : {open}), ...(snippet === undefined ? {} : {snippet}), notes};
}

/** Throws unless every file of the plan may be written at `folder`. */
export function checkTargets(folder: string, files: readonly Pick<ImportFile, "to">[]) {
  if (!relativePath(folder)) throw new StudioCallError(`"${folder}" is not a project-relative folder`);
  for (const file of files) assertWritable(`${folder}/${file.to}`);
}

/** The plan with its folder's last part renamed (the user's choice), its snippet following it. */
export function renamed(plan: ImportPlan, name: string): ImportPlan {
  const parent = plan.folder.includes("/") ? plan.folder.slice(0, plan.folder.lastIndexOf("/")) : "";
  const folder = parent ? `${parent}/${name}` : name;
  return {...plan, folder};
}

export function snippetFor(plan: ImportPlan): string | undefined {
  return plan.snippet?.replaceAll("{folder}", plan.folder);
}

/** The folder's last part. */
export function folderName(folder: string): string {
  return folder.slice(folder.lastIndexOf("/") + 1);
}
