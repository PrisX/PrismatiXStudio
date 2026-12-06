// Which engine the Studio found, in the terms the Studio was built against:
// the Authoring SDK's version, the engine commit when the engine is a git
// checkout, a fingerprint of the SDK modules the Studio copies
// (scripts/sync-sdk-schema.mjs records the same fingerprint of the engine it
// was synced from), the compiled-story format the SDK writes and the formats
// the engine's Players read (their runtime manifests' contentFormat). Read
// from files only: no engine code runs. src/lib/engine-match.ts compares.

import {createHash} from "node:crypto";
import {existsSync, readdirSync, readFileSync, statSync} from "node:fs";
import path from "node:path";

/** The SDK modules whose built text is the fingerprint (the ones the Studio copies, and the command schema). */
export const fingerprintFiles = ["story-syntax.js", "runtime-binary.js", "diagnostic-hints.js", "story-staging.js", "story-music.js",
  "story-macro-types.js", "story-stage-placement.js", "audio-loop-points.js", "story-line-hint.js", "story-command-schema.js",
  "player-builtins.js", "player-actions.js"];

export interface EngineIdentity {
  /** The engine folder (a checkout, or the Studio's bundled engine). */
  location: string;
  kind: "checkout" | "bundled";
  /** The Authoring SDK's version; null when its package.json cannot be read. */
  version: string | null;
  /** The checkout's commit (full hash); null for the bundled engine or when not a git checkout. */
  commit: string | null;
  /** sha256 over the built SDK modules; null when the SDK is not built. */
  fingerprint: string | null;
  /** The compiled-story format the SDK writes (runtimeBinaryFormatRevision). */
  contentFormat: number | null;
  /** The compiled-story formats the engine's Players read (one per runtime manifest found). */
  runtimeContentFormats: number[];
}

const text = (file: string) => readFileSync(file, "utf8").replace(/\r\n/gu, "\n").replace(/\n\/\/# sourceMappingURL=.*\n?$/u, "\n");

/** The fingerprint of an SDK's dist/src: null when a file is missing. */
export function sdkFingerprint(distSrc: string): string | null {
  const hash = createHash("sha256");
  for (const file of fingerprintFiles) {
    const full = path.join(distSrc, file);
    if (!existsSync(full)) return null;
    hash.update(`${file}\n`).update(text(full));
  }
  return hash.digest("hex");
}

/** The format revision runtime-binary.js declares. */
function sdkContentFormat(distSrc: string): number | null {
  const file = path.join(distSrc, "runtime-binary.js");
  if (!existsSync(file)) return null;
  const match = /export const runtimeBinaryFormatRevision = (\d+);/u.exec(readFileSync(file, "utf8"));
  return match ? Number(match[1]) : null;
}

function readJson(file: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** The commit a git checkout's HEAD names (a worktree's too), read from its files. */
export function gitCommit(root: string): string | null {
  try {
    const dotGit = path.join(root, ".git");
    if (!existsSync(dotGit)) return null;
    let gitDir = dotGit;
    if (statSync(dotGit).isFile()) {
      const pointer = /^gitdir: (.+)$/mu.exec(readFileSync(dotGit, "utf8"))?.[1]?.trim();
      if (!pointer) return null;
      gitDir = path.resolve(root, pointer);
    }
    const common = existsSync(path.join(gitDir, "commondir"))
      ? path.resolve(gitDir, readFileSync(path.join(gitDir, "commondir"), "utf8").trim()) : gitDir;
    const head = readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
    if (/^[0-9a-f]{40}$/u.test(head)) return head;
    const ref = /^ref: (.+)$/u.exec(head)?.[1];
    if (!ref) return null;
    for (const dir of [gitDir, common]) {
      const file = path.join(dir, ref);
      if (existsSync(file)) return readFileSync(file, "utf8").trim();
    }
    const packed = path.join(common, "packed-refs");
    if (!existsSync(packed)) return null;
    for (const line of readFileSync(packed, "utf8").split(/\r?\n/u)) {
      const [hash, name] = line.split(" ");
      if (name === ref && hash && /^[0-9a-f]{40}$/u.test(hash)) return hash;
    }
    return null;
  } catch {
    return null;
  }
}

/** Runtime manifests in a checkout's CMake build folders (out/build/<preset>/PrismatiXEngine) or a bundled engine's native packages. */
function runtimeManifests(root: string, kind: EngineIdentity["kind"]): string[] {
  const found: string[] = [];
  const dirs = (dir: string) => {
    try {
      return readdirSync(dir, {withFileTypes: true}).filter((entry) => entry.isDirectory()).map((entry) => path.join(dir, entry.name));
    } catch {
      return [];
    }
  };
  if (kind === "checkout") {
    for (const preset of dirs(path.join(root, "out", "build"))) found.push(path.join(preset, "PrismatiXEngine", "runtime-manifest.json"));
  } else {
    // The native packages the bundled engine installed (tools/package.json), not whatever the folder holds.
    const dependencies = readJson(path.join(root, "tools", "package.json"))?.dependencies;
    const natives = Object.keys(dependencies && typeof dependencies === "object" ? dependencies : {}).filter((name) => name.startsWith("@prisx/prismatix-native-"));
    for (const name of natives) found.push(path.join(root, "tools", "node_modules", ...name.split("/"), "share", "PrismatiX", "runtime-manifest.json"));
  }
  return found.filter((file) => existsSync(file));
}

/** What the engine at `root` is; `kind` says where its SDK lives. */
export function engineIdentity(root: string, kind: EngineIdentity["kind"]): EngineIdentity {
  const sdk = kind === "checkout" ? path.join(root, "packages", "authoring-sdk") : path.join(root, "tools", "node_modules", "@prisx", "prismatix-authoring-sdk");
  const distSrc = path.join(sdk, "dist", "src");
  const version = readJson(path.join(sdk, "package.json"))?.version;
  const runtimeContentFormats = [...new Set(runtimeManifests(root, kind)
    .map((file) => readJson(file)?.contentFormat)
    // A manifest without contentFormat reads format 1 (the CLI's own reading).
    .map((value) => (typeof value === "number" ? value : 1)))];
  return {
    location: root.replaceAll("\\", "/"),
    kind,
    version: typeof version === "string" ? version : null,
    commit: kind === "checkout" ? gitCommit(root) : null,
    fingerprint: sdkFingerprint(distSrc),
    contentFormat: sdkContentFormat(distSrc),
    runtimeContentFormats,
  };
}
