// Updates and optional packs after release (docs/shipping.md, Updates and
// optional packs). A shipped game takes one cumulative update,
// `Package/updates/update.pdx`, built against the released base each time and
// replacing the previous one, plus any number of optional packs (DLC, voice)
// the player switches on. The Player loads the base, then the update, then
// every enabled pack in ascending ID order. Signing is optional: only a game
// packed with a publisher key needs signed overlays.
//
// No React or app imports: node can run this in tests.

export type OverlayKind = "update" | "pack";

/** The file name the Player loads as the game update. */
export const updateFileName = "update.pdx";

/** Whether a path names the game update's file. */
export function isUpdateFileName(path: string): boolean {
  return (path.replaceAll("\\", "/").split("/").pop() ?? "").toLowerCase() === updateFileName;
}

/** An optional pack's ID: 1-64 lowercase letters, digits or hyphens (the Player's rule). */
export function validOptionalId(id: string): boolean {
  return /^[a-z0-9-]{1,64}$/u.test(id);
}

export interface OverlayInput {
  kind: OverlayKind;
  /** The released distribution players installed. */
  base: string;
  source: "artifact" | "target";
  /** The new artifact or complete distribution. */
  from: string;
  /** Count the changes only (`--check`, artifact source only). */
  dryRun: boolean;
  output: string;
  signingKey: string;
  /** The pack's ID (kind "pack"). */
  optionalId: string;
  /** The update.pdx the pack sits on (kind "pack" from an artifact; empty: built on the base). */
  update: string;
}

/** A suggested output path beside the base: `<parent>/update.pdx` or `<parent>/<id>.pdx`. */
export function defaultOverlayOutput(base: string, kind: OverlayKind, optionalId: string): string {
  const parent = base.replaceAll("\\", "/").replace(/\/+$/u, "").split("/").slice(0, -1).join("/");
  const name = kind === "pack" ? `${optionalId || "pack"}.pdx` : updateFileName;
  return parent ? `${parent}/${name}` : name;
}

/** `prismatix create-overlay` for the input, or null while something required is missing or invalid. */
export function createOverlayArgs(input: OverlayInput): string[] | null {
  const pack = input.kind === "pack";
  // --check only counts an artifact's changes.
  const dryRun = input.dryRun && input.source === "artifact";
  if (!input.base || !input.from || (!dryRun && !input.output)) return null;
  if (pack && !validOptionalId(input.optionalId)) return null;
  // The Player loads only the game update from update.pdx and leaves a pack of that name out.
  if (pack && !dryRun && isUpdateFileName(input.output)) return null;
  return [
    "create-overlay", "--base", input.base, input.source === "artifact" ? "--artifact" : "--target", input.from,
    ...(dryRun ? ["--check"] : ["--output", input.output]),
    // A pack built from a complete distribution always sits on the base.
    ...(pack ? ["--optional-id", input.optionalId, ...(input.update && input.source === "artifact" ? ["--update", input.update] : [])] : []),
    ...(input.signingKey && !dryRun ? ["--signing-key", input.signingKey] : []),
    "--json",
  ];
}

export interface VerifyOverlayInput {
  base: string;
  patch: string;
  /** The update a pack was built on. */
  update: string;
  requireSignature: boolean;
}

/** What `create-overlay` and `verify-overlay` report (`--json`). */
export interface OverlayReport {
  path: string | null;
  changedResources: number;
  removedResources: number;
  changedRawBytes: number;
}

export function overlayReport(result: Record<string, unknown> | null | undefined): OverlayReport | null {
  const count = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null);
  const changed = count(result?.changedResources);
  const removed = count(result?.removedResources);
  const bytes = count(result?.changedRawBytes);
  if (changed === null || removed === null || bytes === null) return null;
  return {path: typeof result?.path === "string" ? result.path : null, changedResources: changed, removedResources: removed, changedRawBytes: bytes};
}

/** `prismatix verify-overlay`, or null while the base or the overlay is missing. */
export function verifyOverlayArgs(input: VerifyOverlayInput): string[] | null {
  if (!input.base || !input.patch) return null;
  return [
    "verify-overlay", "--base", input.base, "--patch", input.patch,
    ...(input.update ? ["--update", input.update] : []),
    ...(input.requireSignature ? ["--require-signature"] : []),
    "--json",
  ];
}

/**
 * The packs a player enabled, from the game's `optional-pack.txt` (one ID per
 * line; a 0.1.0 file holds one), sorted and without duplicates like the
 * Player reads it. Lines that are not valid IDs are left out.
 */
export function parseOptionalPacks(text: string): string[] {
  const ids = text.split("\n").map((line) => line.replace(/\r$/u, "")).filter((line) => line !== "" && validOptionalId(line));
  return [...new Set(ids)].sort();
}

export interface InstalledOverlay {
  name: string;
  size: number;
  /** update.pdx is the game update; any other .pdx in the folder is an optional pack (or ignored by the Player). */
  role: "update" | "pack";
}

/** The `.pdx` files of a `Package/updates/` folder, the update first, then the rest by name. */
export function installedOverlays(files: readonly {name: string; size: number}[]): InstalledOverlay[] {
  return files
    .filter((file) => /\.pdx$/iu.test(file.name))
    .map((file): InstalledOverlay => ({name: file.name, size: file.size, role: file.name.toLowerCase() === updateFileName ? "update" : "pack"}))
    .sort((a, b) => (a.role === b.role ? (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) : a.role === "update" ? -1 : 1));
}

/** The installed Player's command that turns a pack on or off (takes effect on the next start). */
export function optionalPackCommand(id: string, on: boolean): string {
  return `PrismatiXPlayer --optional-pack ${id} ${on ? "on" : "off"}`;
}
