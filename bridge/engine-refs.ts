// A project's references to the engine's npm packages. `prismatix create`
// in a Studio built with the engine inside pins the project's tools to the
// tarballs the Studio carries, by absolute path:
//   "@prisx/prismatix-cli": "file:C:/Users/…/PrismatiX Studio/engine/packages/prisx-prismatix-cli-0.1.0-rc.2.tgz"
// That path stops working when the Studio is updated (the folder then holds
// the new version's tarballs), installed elsewhere, or the project is copied
// to another computer: npm (and `prismatix add`, which runs it) cannot find
// them. So, for a trusted project, the Studio points them at its own
// tarballs when it opens the project (lib/project/upkeep.ts):
// - the same version: only the path changes, without asking (nothing about
//   the project changes: the tarball is the same version);
// - another version: the author is asked first (EngineSetup.tsx), and the
//   installed packages are updated with npm when the project has them.
// A copy to share (bridge/backup.ts) names the version instead of the
// sender's path; opening it in a Studio that carries that version points it
// at the tarballs again. Only `@prisx/prismatix-*` packages are touched, and only a
// tarball reference or an exact version (never a link to an engine checkout,
// which a developer set up on purpose).

import {existsSync} from "node:fs";
import {readFile, writeFile} from "node:fs/promises";
import path from "node:path";

/** `npm pack`'s name for @prisx/prismatix-<name> <version>: prisx-prismatix-<name>-<version>.tgz. */
const tarballName = /^prisx-prismatix-(.+)-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.tgz$/u;
const exactVersion = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u;
const dependencyFields = ["dependencies", "devDependencies", "optionalDependencies"] as const;

/** One package the Studio carries: `@prisx/prismatix-<name>` at `version` in `file`. */
export interface CarriedPackage {
  version: string;
  /** Absolute, with `/`. */
  file: string;
}

/** The engine's tarballs a Studio carries: its packages folder and the files in it that are this Studio's engine. */
export interface CarriedEngine {
  /** Absolute, with `/`. */
  directory: string;
  /** File names in `directory`. */
  files: string[];
}

/**
 * The tarballs a bundled engine ships, as its tools/package.json names them
 * (scripts/bundle-engine.mjs installed engine/tools from exactly those:
 * `"@prisx/prismatix-cli": "file:../packages/prisx-prismatix-cli-<version>.tgz"`).
 * The Studio goes by this list, never by what the folder holds: an install
 * over an earlier version could leave that version's tarballs beside them.
 */
export function shippedTarballs(toolsManifest: string): string[] {
  let parsed: {dependencies?: Record<string, unknown>};
  try {
    parsed = JSON.parse(toolsManifest) as typeof parsed;
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const [name, spec] of Object.entries(parsed.dependencies ?? {})) {
    if (!name.startsWith("@prisx/prismatix-") || typeof spec !== "string" || !spec.startsWith("file:")) continue;
    const relative = spec.slice(5).split("\\").join("/");
    const file = path.posix.basename(relative);
    if (path.posix.dirname(relative) === "../packages" && tarballName.test(file)) files.push(file);
  }
  return files;
}

/** The engine `engineDir` (a Studio's <resources>/engine) carries, by its tools/package.json; null when it carries none. */
export async function carriedEngine(engineDir: string): Promise<CarriedEngine | null> {
  const manifest = await readFile(path.join(engineDir, "tools", "package.json"), "utf8").catch(() => null);
  if (manifest === null) return null;
  const directory = path.join(engineDir, "packages");
  const files = shippedTarballs(manifest).filter((file) => existsSync(path.join(directory, file)));
  return files.length > 0 ? {directory: directory.split("\\").join("/"), files} : null;
}

/** The tarballs in the Studio's packages folder, by package name (`@prisx/prismatix-cli`). */
export function carriedPackages(directory: string, names: readonly string[]): Map<string, CarriedPackage> {
  const carried = new Map<string, CarriedPackage>();
  for (const name of names) {
    const match = tarballName.exec(name);
    if (!match) continue;
    // Joined as written: the folder is absolute on this computer (and a Windows path stays one in tests elsewhere).
    carried.set(`@prisx/prismatix-${match[1]}`, {version: match[2]!, file: `${directory.split("\\").join("/").replace(/\/+$/u, "")}/${name}`});
  }
  return carried;
}

export interface EngineReference {
  name: string;
  spec: string;
  /** The version the reference names (the tarball's, or the exact version), if it says. */
  version: string | null;
}

export interface EngineRefsPlan {
  /**
   * "none": nothing to do (no tarball or exact-version references, or no
   * packages carried); "current": they point at the Studio's tarballs
   * already; "relink": the same version elsewhere (only paths change);
   * "version": another version (ask first).
   */
  state: "none" | "current" | "relink" | "version";
  /** The engine version the project names (its CLI's, else the first named). */
  projectVersion: string | null;
  /** The version the Studio carries. */
  studioVersion: string | null;
  /** New specs by package name; a null spec removes the reference (another computer's native package). */
  changes: Record<string, string | null>;
}

function specVersion(spec: string): string | null {
  if (exactVersion.test(spec)) return spec;
  if (!spec.startsWith("file:")) return null;
  const match = tarballName.exec(path.posix.basename(spec.slice(5).split("\\").join("/")));
  return match ? match[2]! : null;
}

/** Whether a `file:` spec names an absolute path (`file:C:/…`, `file:/…`, `file:\\server\…`), not one inside the project. */
function absoluteFileSpec(spec: string): boolean {
  return /^(?:[A-Za-z]:[\\/]|[\\/])/u.test(spec.slice(5));
}

/**
 * The project's `@prisx/prismatix-*` references the Studio may repoint:
 * tarballs by absolute path and exact versions. A tarball inside the project
 * (`file:vendor/prismatix/…`, where `prismatix add web-player` keeps a Web
 * Player from the engine's release) goes with the project: never touched.
 */
export function engineReferences(manifest: Record<string, unknown>): EngineReference[] {
  const found: EngineReference[] = [];
  for (const field of dependencyFields) {
    const list = manifest[field];
    if (!list || typeof list !== "object") continue;
    for (const [name, spec] of Object.entries(list as Record<string, unknown>)) {
      if (!name.startsWith("@prisx/prismatix-") || typeof spec !== "string") continue;
      const isTarball = spec.startsWith("file:") && /\.tgz$/iu.test(spec) && absoluteFileSpec(spec);
      if (!isTarball && !exactVersion.test(spec)) continue;
      found.push({name, spec, version: specVersion(spec)});
    }
  }
  return found;
}

/**
 * What to change so the project's engine references point at the packages
 * the Studio carries. `hostNative` is this computer's native package
 * (`@prisx/prismatix-native-win32-x64`): another computer's is swapped for it.
 */
export function planEngineRefs(manifest: Record<string, unknown>, carried: ReadonlyMap<string, CarriedPackage>, hostNative: string): EngineRefsPlan {
  const references = engineReferences(manifest);
  const studioVersion = carried.get("@prisx/prismatix-cli")?.version ?? carried.values().next().value?.version ?? null;
  const projectVersion = references.find((reference) => reference.name === "@prisx/prismatix-cli")?.version ?? references.find((reference) => reference.version)?.version ?? null;
  const none: EngineRefsPlan = {state: "none", projectVersion, studioVersion, changes: {}};
  if (references.length === 0 || studioVersion === null) return none;
  // An exact version the Studio does not carry is a registry reference the author chose: left alone.
  if (references.every((reference) => !reference.spec.startsWith("file:")) && projectVersion !== studioVersion) return none;
  const changes: Record<string, string | null> = {};
  const native = /^@prisx\/prismatix-native-/u;
  for (const reference of references) {
    let target = reference.name;
    if (native.test(reference.name) && reference.name !== hostNative) {
      // Another computer's native package: this one's instead (its CLI needs only the host's).
      changes[reference.name] = null;
      target = hostNative;
    }
    const package_ = carried.get(target);
    if (!package_) continue;
    const spec = `file:${package_.file}`;
    if (target === reference.name && reference.spec === spec) continue;
    changes[target] = spec;
  }
  if (Object.keys(changes).length === 0) return {...none, state: "current"};
  return {state: projectVersion !== null && projectVersion !== studioVersion ? "version" : "relink", projectVersion, studioVersion, changes};
}

function serialize(value: unknown, original: string): string {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  return original.includes("\r\n") ? text.replace(/\n/gu, "\r\n") : text;
}

/** package.json with `changes` applied (each in the field it was in; a new native one beside the CLI). */
export function rewriteManifest(text: string, changes: Record<string, string | null>): string {
  const manifest = JSON.parse(text) as Record<string, unknown>;
  const placed = new Set<string>();
  let cliField: string | null = null;
  for (const field of dependencyFields) {
    const list = manifest[field] as Record<string, unknown> | undefined;
    if (!list || typeof list !== "object") continue;
    if ("@prisx/prismatix-cli" in list) cliField = field;
    for (const [name, spec] of Object.entries(changes)) {
      if (!(name in list)) continue;
      if (spec === null) delete list[name];
      else list[name] = spec;
      placed.add(name);
    }
  }
  for (const [name, spec] of Object.entries(changes)) {
    if (spec === null || placed.has(name)) continue;
    const field = cliField ?? "devDependencies";
    manifest[field] = {...(manifest[field] as Record<string, unknown> | undefined), [name]: spec};
  }
  return serialize(manifest, text);
}

/**
 * package-lock.json with `changes` applied: the root's specs, and each
 * package's `resolved` (its integrity goes: npm records the new tarball's
 * on the next install). A package whose version changes, or that is
 * removed, leaves the lock, so npm resolves it again.
 */
export function rewriteLock(text: string, changes: Record<string, string | null>, versionChanges: boolean): string {
  const lock = JSON.parse(text) as {packages?: Record<string, Record<string, unknown>>; dependencies?: Record<string, Record<string, unknown>>};
  const root = lock.packages?.[""];
  if (root) {
    let cliField: string | null = null;
    for (const field of dependencyFields) {
      const list = root[field] as Record<string, unknown> | undefined;
      if (!list || typeof list !== "object") continue;
      if ("@prisx/prismatix-cli" in list) cliField = field;
      for (const [name, spec] of Object.entries(changes)) if (name in list) {
        if (spec === null) delete list[name];
        else list[name] = spec;
      }
    }
    for (const [name, spec] of Object.entries(changes)) {
      if (spec === null) continue;
      const field = cliField ?? "devDependencies";
      const list = (root[field] ??= {}) as Record<string, unknown>;
      list[name] ??= spec;
    }
  }
  for (const table of [lock.packages, lock.dependencies]) {
    if (!table) continue;
    for (const [name, spec] of Object.entries(changes)) {
      const key = table === lock.packages ? `node_modules/${name}` : name;
      const entry = table[key];
      if (!entry) continue;
      if (spec === null || versionChanges) delete table[key];
      else {
        entry.resolved = spec;
        delete entry.integrity;
      }
    }
  }
  return serialize(lock, text);
}

/** package.json or package-lock.json for a copy to share: each `@prisx/prismatix-*` tarball named by its version, not by the sender's path. */
export function sharedPackageText(file: "package.json" | "package-lock.json", text: string): string {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return text;
  }
  const changes: Record<string, string> = {};
  const manifest = file === "package.json" ? parsed : ((parsed.packages as Record<string, Record<string, unknown>> | undefined)?.[""] ?? {});
  for (const reference of engineReferences(manifest))
    if (reference.spec.startsWith("file:") && reference.version) changes[reference.name] = reference.version;
  if (Object.keys(changes).length === 0) return text;
  if (file === "package.json") return rewriteManifest(text, changes);
  // The lock: specs and versions stay; where the tarball was is not the receiver's business.
  const lock = JSON.parse(rewriteLock(text, changes, false)) as {packages?: Record<string, Record<string, unknown>>};
  for (const name of Object.keys(changes)) {
    const entry = lock.packages?.[`node_modules/${name}`];
    if (entry) delete entry.resolved;
  }
  return serialize(lock, text);
}

// On disk ----------------------------------------------------------------------

export function hostNativePackage(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string {
  return `@prisx/prismatix-native-${platform}-${arch}`;
}

async function readJsonText(file: string): Promise<string | null> {
  return readFile(file, "utf8").catch(() => null);
}

/** The plan for the project at `root` against the engine the Studio carries (null: a Studio without one). */
export async function engineRefsOf(root: string, carried: CarriedEngine | null): Promise<EngineRefsPlan> {
  const text = await readJsonText(path.join(root, "package.json"));
  const none: EngineRefsPlan = {state: "none", projectVersion: null, studioVersion: null, changes: {}};
  if (!text || !carried) return none;
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return none;
  }
  return planEngineRefs(manifest, carriedPackages(carried.directory, carried.files), hostNativePackage());
}

/**
 * Applies `plan` to the project's package.json and package-lock.json.
 * Resolves whether the installed packages (node_modules) now lag behind:
 * a version change in a project that has them.
 */
export async function applyEngineRefs(root: string, plan: EngineRefsPlan): Promise<{needsInstall: boolean}> {
  if (plan.state !== "relink" && plan.state !== "version") return {needsInstall: false};
  const manifestPath = path.join(root, "package.json");
  const lockPath = path.join(root, "package-lock.json");
  const manifest = await readFile(manifestPath, "utf8");
  const lock = await readJsonText(lockPath);
  const versionChanges = plan.state === "version";
  const nextManifest = rewriteManifest(manifest, plan.changes);
  let nextLock: string | null = null;
  if (lock) {
    try {
      nextLock = rewriteLock(lock, plan.changes, versionChanges);
    } catch {
      // A lock npm cannot read either: npm writes a new one on the next install.
      nextLock = null;
    }
  }
  await writeFile(manifestPath, nextManifest, "utf8");
  if (nextLock !== null && nextLock !== lock) await writeFile(lockPath, nextLock, "utf8");
  const installed = existsSync(path.join(root, "node_modules", "@prisx"));
  return {needsInstall: installed && (versionChanges || Object.values(plan.changes).includes(null))};
}

/** npm beside the Node.js running the bridge (the Studio's own), as [node, npm-cli.js]; null when it has none. */
export function npmBesideNode(execPath: string = process.execPath): string[] | null {
  const nodeRoot = path.dirname(execPath);
  for (const candidate of [
    path.join(nodeRoot, "node_modules", "npm", "bin", "npm-cli.js"),
    path.join(nodeRoot, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ]) if (existsSync(candidate)) return [execPath, candidate];
  return null;
}
