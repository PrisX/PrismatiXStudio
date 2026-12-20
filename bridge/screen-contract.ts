// The Player contract a project's screens are written against (Player data
// paths, lookup names, actions), read with the project's own Authoring SDK
// (the one its CLI uses) in a screen worker (screen-worker.ts), off the
// bridge's thread. Screens themselves compile through `prismatix ui compile`
// (methods-screens.ts).

import {existsSync, readFileSync, realpathSync, statSync} from "node:fs";
import {readFile, readdir} from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";

/** The CLI a project uses, as methods.ts cli.locate found it. */
export interface LocatedCli {
  cli: string | null;
  source: "project" | "engine" | null;
}

interface Toolchain {
  sdkDirectory: string;
  sdk: Record<string, unknown>;
  version: string | null;
}

export interface ScreenDiagnostic {
  severity: "error" | "warning" | "information";
  code: string;
  message: string;
  details?: string;
  /** The engine's advice (what to write instead), when it gives some. */
  hint?: string;
  /** Project-relative file the diagnostic belongs to. */
  path?: string;
  line?: number;
  column?: number;
  /** Canonical node index, when the diagnostic names one. */
  node?: number;
}

function requireAbsolute(value: unknown, name: string): string {
  if (typeof value !== "string" || !path.isAbsolute(value)) throw Object.assign(new Error(`${name} must be an absolute path`), {code: "bad-path"});
  return path.normalize(value);
}

/** Walks up from `from` looking for node_modules/<name>, like Node's resolver. */
function packageDirectory(name: string, from: string): string | null {
  let directory = from;
  for (;;) {
    const candidate = path.join(directory, "node_modules", ...name.split("/"));
    if (existsSync(path.join(candidate, "package.json"))) return realpathSync(candidate);
    const parent = path.dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

function exportTarget(directory: string, subpath: string): string {
  const manifest = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8")) as {
    exports?: Record<string, string | {import?: string; default?: string}>;
    main?: string;
  };
  const entry = manifest.exports?.[subpath];
  const target = typeof entry === "string" ? entry : entry?.import ?? entry?.default ?? (subpath === "." ? manifest.main : undefined);
  if (!target) throw Object.assign(new Error(`${directory} does not export ${subpath}`), {code: "no-sdk"});
  return path.join(directory, target);
}

const toolchains = new Map<string, Promise<Toolchain>>();

async function loadToolchain(located: LocatedCli): Promise<Toolchain> {
  if (!located.cli || !located.source) throw Object.assign(new Error("No PrismatiX CLI was found for this project"), {code: "no-cli"});
  // <cli>/dist/src/cli.js -> <cli>
  const cliDirectory = realpathSync(path.resolve(path.dirname(located.cli), "..", ".."));
  const sdkDirectory = packageDirectory("@prisx/prismatix-authoring-sdk", cliDirectory);
  if (!sdkDirectory) throw Object.assign(new Error("The CLI's Authoring SDK was not found"), {code: "no-sdk"});
  // Node caches ES modules, so a rebuilt SDK takes a new screen worker (one
  // starts after the last has sat idle); the stamp only keeps a failed load
  // (a stale build) from being cached.
  let stamp = 0;
  try {
    stamp = statSync(exportTarget(sdkDirectory, ".")).mtimeMs;
  } catch {
    // Reported when the import fails.
  }
  const key = `${cliDirectory}|${stamp}`;
  let pending = toolchains.get(key);
  if (!pending) {
    pending = (async () => {
      const sdk = await import(pathToFileURL(exportTarget(sdkDirectory, ".")).href) as Record<string, unknown>;
      return {sdkDirectory, sdk, version: typeof sdk.authoringSdkVersion === "string" ? sdk.authoringSdkVersion : null};
    })();
    toolchains.set(key, pending);
    pending.catch(() => toolchains.delete(key));
  }
  return pending;
}

async function localeStrings(root: string, defaultLocale: string): Promise<{keys: string[]; strings: Record<string, string>}> {
  const directory = path.join(root, "Content", "Localization");
  const keys = new Set<string>();
  let strings: Record<string, string> = {};
  try {
    for (const name of await readdir(directory)) {
      if (!name.endsWith(".json")) continue;
      try {
        const parsed = JSON.parse(await readFile(path.join(directory, name), "utf8")) as {locale?: string; strings?: Record<string, unknown>};
        for (const key of Object.keys(parsed.strings ?? {})) keys.add(key);
        if (parsed.locale === defaultLocale || name === `${defaultLocale}.json`) {
          strings = Object.fromEntries(Object.entries(parsed.strings ?? {}).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
        }
      } catch {
        // A broken locale file is reported by validate, not here.
      }
    }
  } catch {
    // No localization folder.
  }
  return {keys: [...keys].sort(), strings};
}

async function inputActions(root: string, manifest: Record<string, unknown>): Promise<string[]> {
  const catalog = typeof manifest.gameCatalog === "string" ? manifest.gameCatalog : "Content/game.pxgame";
  try {
    const parsed = JSON.parse(await readFile(path.join(root, catalog), "utf8")) as {inputActions?: {id?: string}[]};
    return (parsed.inputActions ?? []).map((item) => item.id).filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

async function profileVariables(root: string, manifest: Record<string, unknown>): Promise<string[]> {
  const catalog = typeof manifest.gameCatalog === "string" ? manifest.gameCatalog : "Content/game.pxgame";
  try {
    const parsed = JSON.parse(await readFile(path.join(root, catalog), "utf8")) as {variables?: {name?: string; scope?: string}[]};
    return (parsed.variables ?? []).filter((item) => item.scope === "profile" && typeof item.name === "string").map((item) => item.name!);
  } catch {
    return [];
  }
}

export interface ExtensionUiData {
  type: string;
  fields?: string[];
  description?: string;
  /** Its description in each editor language (zh-TW, zh-CN, ja, en; engine 325c4258). */
  descriptions?: Record<string, string>;
  /** The extension that publishes it (its manifest `id`). */
  extension: string;
  /** Its manifest, as prismatix.json registers it. */
  manifest: string;
}

/** The UI data the project's registered extensions publish for screens to bind (manifest `uiData`), by path. */
async function extensionUiData(root: string, manifest: Record<string, unknown>): Promise<Record<string, ExtensionUiData>> {
  const found: Record<string, ExtensionUiData> = {};
  const registered = Array.isArray(manifest.extensions) ? manifest.extensions.filter((item): item is string => typeof item === "string") : [];
  for (const rel of registered) {
    try {
      const parsed = JSON.parse(await readFile(path.join(root, rel), "utf8")) as {id?: unknown; uiData?: Record<string, unknown>};
      for (const [key, value] of Object.entries(parsed.uiData ?? {})) {
        if (!value || typeof value !== "object" || found[key]) continue;
        const declared = value as {type?: unknown; fields?: unknown; description?: unknown; descriptions?: unknown};
        const descriptions = declared.descriptions && typeof declared.descriptions === "object" && !Array.isArray(declared.descriptions)
          ? Object.fromEntries(Object.entries(declared.descriptions).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "")) : {};
        found[key] = {
          type: typeof declared.type === "string" ? declared.type : "unknown",
          ...(Array.isArray(declared.fields) ? {fields: declared.fields.filter((field): field is string => typeof field === "string")} : {}),
          ...(typeof declared.description === "string" ? {description: declared.description} : {}),
          ...(Object.keys(descriptions).length > 0 ? {descriptions} : {}),
          extension: typeof parsed.id === "string" ? parsed.id : rel, manifest: rel,
        };
      }
    } catch {
      // A missing or broken manifest is reported by validate and the Extensions workspace, not here.
    }
  }
  return found;
}

/** Player data paths, lookup names and actions a project's screens can use. */
export async function screenContract(params: {projectRoot: string}, located: LocatedCli) {
  const root = requireAbsolute(params.projectRoot, "projectRoot");
  const toolchain = await loadToolchain(located);
  let manifest: Record<string, unknown> = {};
  for (const name of ["prismatix.json", "project.pxproject"]) {
    try {
      manifest = JSON.parse(await readFile(path.join(root, name), "utf8")) as Record<string, unknown>;
      break;
    } catch {
      // Try the next manifest name.
    }
  }
  const settings = (manifest.settings ?? {}) as Record<string, unknown>;
  const locale = await localeStrings(root, typeof manifest.defaultLocale === "string" ? manifest.defaultLocale : "zh-TW");
  const strings = locale.keys;
  const profile = await profileVariables(root, manifest);
  const actionsDeclared = await inputActions(root, manifest);
  const paths = [...(toolchain.sdk.playerUiDataPaths as (input: unknown) => Iterable<string>)({
    uiEntryPoints: manifest.uiEntryPoints ?? {}, settings, profileVariables: profile, localeStrings: strings,
  })];
  const uiData = Object.keys((settings["player.uiData"] ?? {}) as Record<string, unknown>);
  const extensionData = await extensionUiData(root, manifest);
  const lookup = (toolchain.sdk.playerLookupNames as () => {names: Set<string>; prefixes: string[]})();
  return {
    dataPaths: [...new Set([...paths, ...uiData, ...Object.keys(extensionData)])].sort(),
    authorDataPaths: uiData,
    extensionData,
    localeStrings: strings,
    strings: locale.strings,
    inputActions: actionsDeclared,
    lookupNames: [...lookup.names].sort(),
    lookupPrefixes: lookup.prefixes,
    playerActions: toolchain.sdk.playerActions ?? {},
    options: settings["player.options"] ?? {},
    version: toolchain.version,
  };
}
