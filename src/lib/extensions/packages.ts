import * as React from "react";
import {cli, type CliRecord} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {loadWithCode} from "@/lib/project/trust";

// Shared extensions (.pxext packages) through the project's CLI: Studio runs
// `prismatix extension pack | inspect | add | remove | update | outdated |
// verify | search | registry --json`, the same commands as the terminal, so
// the checks (SHA-256, archive form, engine range, conflicts) live in one
// place. docs/extensions-sharing.md in the engine describes them.

export interface PackageConflict {
  id: string;
  kind: "extension" | "command" | "action";
  with: string;
}

/** What `extension inspect --json` prints: a package checked but not installed. */
export interface PackageSummary {
  id: string;
  version: string;
  sha256: string;
  size: number;
  source: string;
  displayName?: string;
  description?: string;
  /** Its name and line per editor language, from the package (engine 81876838). */
  displayNames?: Partial<Record<string, string>>;
  descriptions?: Partial<Record<string, string>>;
  /** Whether this engine runs the extension API line it is written for. */
  api?: PackageApi;
  /** The experimental runtime members it uses; absent when its package does not say. */
  experimental?: {member: string; path: string; line?: number}[];
  /** The places on screens it adds controls to (manifest `slots`), such as hud.quick-menu. */
  slots?: string[];
  license?: string;
  author?: string;
  requiredEngineVersion: string;
  engineVersion: string;
  compatible: boolean;
  capabilities: string[];
  commands: string[];
  actions: string[];
  yanked?: string;
  installed?: {version: string; sha256: string};
  conflicts: PackageConflict[];
  warnings: {code: string; message: string}[];
  notes: string[];
  /** Platforms it runs on; absent: every platform. */
  platforms?: string[];
  /** Set when it loads native libraries (code outside the sandbox). */
  native?: NativeSummary;
  /** Where it may send requests (the `net` capability): whole origins, `https://host[:port]`. */
  netOrigins?: string[];
  /** Which sides it has. */
  sides: PackageSide[];
  /** Its Studio side, when it has one. */
  studio?: StudioSummary;
}

export type PackageSide = "game" | "studio";

export interface PackageApi {
  status: "accepted" | "tooNew" | "tooOld" | "invalid" | "unspecified";
  apiVersion?: string;
  oldest: string;
  newest: string;
}

/** A package's name and line in the interface language: the package's own words for it, else its displayName/description. */
export function packageWords(value: {id?: string; displayName?: string; description?: string; displayNames?: Partial<Record<string, string>>; descriptions?: Partial<Record<string, string>>}, locale: string): {name?: string; description?: string} {
  const name = value.displayNames?.[locale] ?? value.displayName;
  const description = value.descriptions?.[locale] ?? value.description;
  return {...(name ? {name} : {}), ...(description ? {description} : {})};
}

/** An API line this engine does not run, or one it cannot read: the Player will not load the extension. */
export function apiRefused(api: PackageApi | undefined): boolean {
  return api?.status === "tooNew" || api?.status === "tooOld" || api?.status === "invalid";
}

/** What `inspect --json` says about a package's Studio side. */
export interface StudioSummary {
  requiredStudioVersion: string;
  permissions: string[];
  contributes: {
    assetTypes: {id: string; displayName: string}[];
    inspectors: {assetType: string}[];
    parameterOptions: {id: string; displayName?: string}[];
    importers: {id: string; displayName: string}[];
  };
}

/** The sides a summary or list entry reports. */
export function sidesOf(value: {sides?: unknown}): PackageSide[] {
  return Array.isArray(value.sides) ? value.sides.filter((side): side is PackageSide => side === "game" || side === "studio") : [];
}

export interface NativeSummary {
  /** Service names its libraries register. */
  services: string[];
  /** Platforms the package has a native library for. */
  platforms: string[];
  /** The platforms inspect fetched: this computer's, when the package has it. */
  installing: string[];
  /** SHA-256 of the signing public key. */
  keyFingerprint?: string;
  /** The key the lock accepted before, when this version is signed by another. */
  previousKey?: string;
  /**
   * Files the game's maker supplies (a vendor runtime that may not be
   * redistributed): not in the package, not signed. Packing a game for that
   * platform needs them in NativeUserFiles/ or PRISMATIX_NATIVE_USER_FILES.
   * Absent from CLIs that predate them.
   */
  userFiles?: NativeUserFile[];
}

export interface NativeUserFile {
  platform: string;
  name: string;
  /** The author's note on where to get it. */
  hint?: string;
}

/** What confirming a native extension adds: `--allow-native` and the chosen `--platform`s. */
export interface NativeConsent {
  platforms: string[];
}

function consentArgs(consent: NativeConsent | undefined): string[] {
  if (consent === undefined) return [];
  return ["--allow-native", ...(consent.platforms.length > 0 ? ["--platform", consent.platforms.join(",")] : [])];
}

/** An installed package as `extension list --json` reports it. */
export interface InstalledPackage {
  /** Project-relative manifest path. */
  manifest: string;
  id: string;
  version: string;
  source: string;
  range?: string;
  sha256: string;
  lock: "ok" | "modified" | "missing" | "unregistered" | "unlocked";
  commands: string[];
  actions: string[];
  /** Absent from CLIs that predate Studio sides. */
  sides?: PackageSide[];
}

export interface SearchResult {
  id: string;
  displayName?: string;
  description?: string;
  /** Per editor language, when the package has them. */
  displayNames?: Partial<Record<string, string>>;
  descriptions?: Partial<Record<string, string>>;
  latestVersion: string;
  /** The latest version's engine range. */
  requiredEngineVersion: string;
  capabilities: string[];
  keywords?: string[];
  icon?: string;
  /** Platforms its latest version runs on; absent: every platform. */
  platforms?: string[];
  /** Loads native libraries. */
  native?: boolean;
  /** Absent from registries that predate Studio sides: a game side only. */
  sides?: ("game" | "studio")[];
  requiredStudioVersion?: string;
  categories?: string[];
  downloads?: number;
}

export interface SearchFilters {
  platform?: string;
  capability?: string;
}

/** What `extension info --json` prints: the registry's extension document plus the version this engine would install. */
export interface RegistryDetails extends SearchResult {
  owner: string;
  name: string;
  author?: {name: string; url?: string};
  publisher?: {owner: string; name?: string; avatar?: string; url?: string};
  license?: string;
  homepage?: string;
  repository?: string;
  screenshots?: string[];
  readme?: string;
  versions: {version: string; requiredEngineVersion: string; yanked?: boolean; publishedAt?: string; platforms?: string[]}[];
  /** The newest version this engine and platform can install, or null. */
  compatibleVersion: string | null;
  /** Why none is compatible. */
  problem?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** The registry the CLI uses when a project names none (DEFAULT_REGISTRY in the engine CLI). */
export const officialRegistry = "https://illyasviel.dev";

/** Where Explore searches: `source` "default" is the official registry; url null means registries are off. */
export interface RegistryLocation {
  url: string | null;
  source: "flag" | "environment" | "project" | "default" | null;
}

export interface OutdatedEntry {
  id: string;
  current: string;
  wanted?: string;
  latest?: string;
  source: string;
  problem?: string;
}

export interface PackResult {
  file: string;
  id: string;
  version: string;
  sha256: string;
  size: number;
  files: string[];
  created: string[];
  warnings: {severity: string; code: string; message: string; path?: string}[];
}

export class ExtensionCliError extends Error {
  // A plain field (not a parameter property), so tests can load this module with Node's type stripping.
  readonly records: CliRecord[];
  constructor(message: string, records: CliRecord[]) {
    super(message);
    this.records = records;
  }
}

/** Runs `prismatix extension <args> --project <root> --json` and returns its result record. */
async function run<T>(root: string, args: string[], timeoutMs = 120_000): Promise<{value: T; warnings: CliRecord[]}> {
  const result = await cli.exec(["extension", ...args, "--project", root, "--json"], {projectRoot: root, timeoutMs});
  const failure = result.records.find((record) => record.severity === "error");
  // The result is the one JSON line on stdout.
  const line = result.stdout.split(/\r?\n/u).reverse().find((item) => item.trim().startsWith("{"));
  if (result.code !== 0 && !line) {
    // What is wrong first, then what to do (every record has a hint since engine bfd31802; its details stay in the records).
    const message = failure?.message ? [failure.message, typeof failure.hint === "string" ? failure.hint : undefined].filter(Boolean).join("\n")
      : failure?.details ?? (result.stderr.trim() || `exit ${result.code}`);
    throw new ExtensionCliError(String(message), result.records);
  }
  if (!line) throw new ExtensionCliError(result.stderr.trim() || "The CLI printed no result", result.records);
  return {value: JSON.parse(line) as T, warnings: result.records.filter((record) => record.severity === "warning")};
}

export const packages = {
  list: async (root: string): Promise<InstalledPackage[]> => {
    const {value} = await run<{extensions: {manifest: string; commands: string[]; actions: string[]; sides?: PackageSide[];
      package?: {id: string; version: string; source: string; range?: string; sha256: string; lock: InstalledPackage["lock"]; sides?: PackageSide[]}}[]}>(root, ["list"]);
    return value.extensions.filter((item) => item.package).map((item) => {
      const sides = item.sides ?? item.package!.sides;
      return {manifest: item.manifest, ...item.package!, commands: item.commands ?? [], actions: item.actions ?? [], ...(sides ? {sides: sidesOf({sides})} : {})};
    });
  },
  inspect: async (root: string, source: string) => (await run<PackageSummary>(root, ["inspect", source])).value,
  /** `consent` is required for a package with native libraries. */
  add: async (root: string, source: string, consent?: NativeConsent) =>
    (await run<{id: string; version: string; previous?: string; manifest: string}>(
      root, ["add", source, "--yes", ...consentArgs(consent)], 300_000)).value,
  remove: async (root: string, id: string) => (await run<{id: string; version: string}>(root, ["remove", id])).value,
  /**
   * Within the locked range; `reinstall` puts the locked version back
   * (restores changed files). Native packages keep their installed platforms;
   * `consent` adds platforms and accepts a changed signing key.
   */
  /** `to`: a new range to lock (`^0.3.0`) for a version the current range leaves out. */
  update: async (root: string, id: string, options: {reinstall?: boolean; to?: string; consent?: NativeConsent} = {}) =>
    (await run<{updates: {id: string; from: string; to?: string; status: string; reason?: string}[]}>(
      root, ["update", id, "--yes", ...(options.reinstall ? ["--reinstall"] : []), ...(options.to ? ["--to", options.to] : []),
        ...consentArgs(options.consent)],
      300_000)).value.updates,
  outdated: async (root: string) => (await run<{extensions: OutdatedEntry[]}>(root, ["outdated"])).value.extensions,
  verify: async (root: string) =>
    (await run<{entries: {id: string; status: string; details?: string}[]; conflicts: PackageConflict[]; valid: boolean}>(root, ["verify"])).value,
  pack: async (root: string, manifestRel: string, owner?: string) => {
    const {value, warnings} = await run<PackResult>(root, ["pack", manifestRel, ...(owner ? ["--owner", owner] : [])], 300_000);
    return {...value, warnings: [...value.warnings, ...warnings.map((record) => ({severity: "warning", code: String(record.code ?? ""),
      message: String(record.message ?? "")}))].filter((item, index, all) => all.findIndex((other) => other.code === item.code && other.message === item.message) === index)};
  },
  registry: async (root: string) => (await run<RegistryLocation>(root, ["registry"])).value,
  /** A URL, "default" (the official registry) or "none" (registries off). */
  setRegistry: async (root: string, url: string) => (await run<RegistryLocation>(root, ["registry", url])).value,
  search: async (root: string, query: string, page = 1, filters: SearchFilters = {}) =>
    (await run<{registry: string; engine: string; results: SearchResult[]; total: number; page: number; pageSize: number}>(
      root, ["search", ...(query.trim() ? [query.trim()] : []), ...(page > 1 ? ["--page", String(page)] : []),
        ...(filters.platform ? ["--platform", filters.platform] : []),
        ...(filters.capability ? ["--capability", filters.capability] : [])])).value,
  info: async (root: string, id: string, platform?: string) =>
    (await run<RegistryDetails>(root, ["info", id, ...(platform ? ["--platform", platform] : [])])).value,
};

// What the Extensions workspace loads when it opens. `extension list` and
// `extension registry` run the project's engine: while the project is not
// trusted they are "paused" (lib/project/trust.ts), nothing runs and nothing
// is shown as an error or as "no extensions".

/** The installed packages; "paused" while the project is not trusted; none when the engine could not say. */
export async function loadInstalled(root: string): Promise<InstalledPackage[] | "paused"> {
  // Once more after a moment: a list that failed while the project was still opening is not "nothing installed".
  for (let attempt = 0; ; attempt += 1) {
    try {
      const loaded = await loadWithCode(root, () => packages.list(root));
      return loaded.paused ? "paused" : loaded.value;
    } catch {
      if (attempt >= 1) return [];
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
}

/** Where Explore searches; "paused" while the project is not trusted; registries off when the engine could not say. */
export async function loadRegistry(root: string): Promise<RegistryLocation | "paused"> {
  try {
    const loaded = await loadWithCode(root, () => packages.registry(root));
    return loaded.paused ? "paused" : loaded.value;
  } catch {
    return {url: null, source: null};
  }
}

/** Installed packages of the open project, refreshed when the project file changes or `refresh` is called. */
export function useInstalledPackages(): {items: InstalledPackage[]; loading: boolean; paused: boolean; refresh(): void} {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const [items, setItems] = React.useState<InstalledPackage[]>([]);
  const [paused, setPaused] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [nonce, setNonce] = React.useState(0);
  React.useEffect(() => {
    if (!root) return;
    let cancelled = false;
    setLoading(true);
    void loadInstalled(root).then((next) => {
      if (cancelled) return;
      setPaused(next === "paused");
      setItems(next === "paused" ? [] : next);
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [root, manifest?.extensions, nonce]);
  return {items, loading, paused, refresh: React.useCallback(() => setNonce((value) => value + 1), [])};
}

