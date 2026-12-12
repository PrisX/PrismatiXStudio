// Ship → 授權 ("Can I sell my game?"): what this project ships that carries a
// licence obligation, and whether the game's Licenses screen covers it.
//
// The engine answers it: `prismatix licenses --project <dir> --json` (engine
// eca8a47e, docs/shipping.md "Licences and media formats") prints one
// PrismatiXLicenceInventory object by the rules `release` applies, so the
// page and the packed game never disagree. The Studio keeps no copy of those
// rules; this module only reads the report. A problem's `diagnostic` is shaped
// as `release` words it, so the Studio's diagnostic wording and its one-click
// fixes (lib/ship/licence-files.ts) apply as is.

import {cli} from "@/lib/host/bridge";
import {loadWithCode} from "@/lib/project/trust";

export const licenceInventoryFormat = "PrismatiXLicenceInventory";
export const licenceInventorySchemaRevision = 1;

/**
 * Where a thing stands:
 * shown: players read its licence on the Licenses screen;
 * missing: it needs a licence there and none is;
 * author: nothing to put on screen, but the author must check something (codec patents);
 * free: nothing to do (CC0, public domain, licence-free formats, the author's own work).
 */
export type Coverage = "shown" | "missing" | "author" | "free";

/** A problem as `release` words it (PXCLI1229, PXCLI1233, PXCLI1234). */
export interface LicenceDiagnostic {
  code: string;
  severity: "warning";
  message: string;
}

/** What a font's name table says about itself. */
export interface FontNames {
  copyright?: string;
  family?: string;
  licence?: string;
  licenceUrl?: string;
}

/** A codec a movie or sound uses; `patents` marks those that may need a patent licence in some countries. */
export interface Codec {
  name: string;
  patents: boolean;
}

export type InventoryItem =
  | {kind: "engine"; coverage: "shown"}
  | {kind: "starterArt"; coverage: "free"; paths: string[]}
  | {kind: "logo"; coverage: "free"; path: string; notice: string | null}
  | {kind: "font"; coverage: "shown" | "missing"; path: string; licence: string | null; names?: FontNames; bundled: boolean; diagnostic?: LicenceDiagnostic}
  | {kind: "movie" | "sound"; coverage: "author" | "free"; path: string; codecs: Codec[]; identified: boolean}
  | {kind: "extension"; coverage: "shown" | "missing" | "free"; id: string; manifest: string; native: boolean; licenceFiles: string[]; diagnostic?: LicenceDiagnostic}
  | {kind: "licence"; coverage: "shown"; path: string; name?: string};

export interface LicenceInventory {
  format: typeof licenceInventoryFormat;
  schemaRevision: number;
  items: InventoryItem[];
  /** The Licenses screen: from the stock title or settings, or a screen of the project's own. */
  screen: {reachable: boolean; via: "stock" | "own" | null; diagnostic?: LicenceDiagnostic};
  /** Things to settle before selling: items with coverage "missing", plus an unreachable Licenses screen. */
  attention: number;
  /** Items the author must check themselves (coverage "author"). */
  authorChecks: number;
}

const kinds = new Set(["engine", "starterArt", "logo", "font", "movie", "sound", "extension", "licence"]);
const coverages = new Set(["shown", "missing", "author", "free"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The inventory among a command's JSON records, or null. Items of a kind
 * this Studio does not know (a newer engine) are left out rather than shown
 * wrong; a newer schema revision is read for the fields it shares.
 */
export function inventoryFrom(records: readonly unknown[]): LicenceInventory | null {
  const found = records.find((record) => isObject(record) && record.format === licenceInventoryFormat);
  if (!isObject(found) || !Array.isArray(found.items) || !isObject(found.screen)) return null;
  if (typeof found.schemaRevision !== "number" || found.schemaRevision < licenceInventorySchemaRevision) return null;
  const items = found.items.filter((item): item is InventoryItem =>
    isObject(item) && kinds.has(String(item.kind)) && coverages.has(String(item.coverage)));
  const screen = found.screen as LicenceInventory["screen"];
  return {
    format: licenceInventoryFormat,
    schemaRevision: found.schemaRevision,
    items,
    screen: {reachable: screen.reachable === true, via: screen.via === "stock" || screen.via === "own" ? screen.via : null,
      ...(isObject(screen.diagnostic) ? {diagnostic: screen.diagnostic as unknown as LicenceDiagnostic} : {})},
    attention: typeof found.attention === "number" ? found.attention
      : items.filter((item) => item.coverage === "missing").length + (screen.reachable === true ? 0 : 1),
    authorChecks: typeof found.authorChecks === "number" ? found.authorChecks : items.filter((item) => item.coverage === "author").length,
  };
}

/** Movies or sounds as one row of the page: their files, the codecs among them, and the files to check. */
export interface MediaGroup {
  kind: "movies" | "sounds";
  coverage: "author" | "free";
  codecs: Codec[];
  /** Every file, or, when some are the author's to check, those. */
  paths: string[];
  /** Files whose codecs could not be named. */
  unknown: string[];
}

/** The page shows movies and sounds as two rows; the engine lists each file. */
export function mediaGroups(items: readonly InventoryItem[]): MediaGroup[] {
  const groups: MediaGroup[] = [];
  for (const [kind, of] of [["movies", "movie"], ["sounds", "sound"]] as const) {
    const files = items.filter((item): item is Extract<InventoryItem, {kind: "movie" | "sound"}> => item.kind === of);
    if (files.length === 0) continue;
    const codecs = new Map<string, Codec>();
    for (const file of files) for (const codec of file.codecs) codecs.set(codec.name, codec);
    const checked = files.filter((file) => file.coverage === "author");
    groups.push({
      kind,
      coverage: checked.length > 0 ? "author" : "free",
      codecs: [...codecs.values()].sort((a, b) => Number(b.patents) - Number(a.patents) || a.name.localeCompare(b.name)),
      paths: (checked.length > 0 ? checked : files).map((file) => file.path),
      unknown: files.filter((file) => !file.identified).map((file) => file.path),
    });
  }
  return groups;
}

export type InventoryOutcome =
  | {status: "ok"; inventory: LicenceInventory}
  /** The project is not trusted yet: its engine does not run. */
  | {status: "paused"}
  /** The project's engine predates `prismatix licenses`. */
  | {status: "unsupported"}
  | {status: "failed"; message: string};

/** Asks the project's engine for the inventory. */
export async function loadLicenceInventory(root: string): Promise<InventoryOutcome> {
  try {
    const loaded = await loadWithCode(root, () => cli.exec(["licenses", "--project", root, "--json"], {projectRoot: root, timeoutMs: 120_000}));
    if (loaded.paused) return {status: "paused"};
    const result = loaded.value;
    const inventory = inventoryFrom(result.records);
    if (inventory) return {status: "ok", inventory};
    const error = result.records.find((record) => isObject(record) && record.severity === "error") as {code?: string; message?: string; hint?: string} | undefined;
    if (error?.code === "PXCLI0001" && /unknown command/iu.test(error.hint ?? "")) return {status: "unsupported"};
    const message = error?.message ?? (result.stderr.trim().split(/\r?\n/u).pop() || `exit ${result.code}`);
    return {status: "failed", message};
  } catch (error) {
    return {status: "failed", message: error instanceof Error ? error.message : String(error)};
  }
}
