// Files a native extension needs that the game's maker supplies (`userFiles`
// in a manifest's native.libraries[<platform>]): a vendor runtime that may
// not be redistributed, such as Live2D's Cubism Core. Packing a game for a
// platform (`run`, `pack`, `pack --platform`, Android) fails without them, so
// Studio finds them the same way the CLI does (resolveNativeUserFiles in the
// engine's packages/cli/src/extension-native.ts), first match wins:
//   every folder of PRISMATIX_NATIVE_USER_FILES (a path list), then the
//   project's NativeUserFiles/, each as <extension id>/<platform>/<name>,
//   <platform>/<name> and <name>.
// The first file found is the one packing uses: when the manifest lists
// `sha256s`, that file must be one of them (PXCLIEXT1107), a later match does
// not stand in for it.
//
// Pure: the file system comes in through UserFileHost, so tests run in Node.

export const nativePlatforms = ["win32-x64", "linux-x64", "darwin-x64", "darwin-arm64", "android-arm64"] as const;
export type NativePlatform = typeof nativePlatforms[number];

/** The project folder for supplied files. */
export const userFilesFolder = "NativeUserFiles";
/** Folders (a path list) searched before the project's. */
export const userFilesEnvironment = "PRISMATIX_NATIVE_USER_FILES";

export function isNativePlatform(value: unknown): value is NativePlatform {
  return typeof value === "string" && (nativePlatforms as readonly string[]).includes(value);
}

/** This computer's native platform from Node's `process.platform` and `process.arch`; null when native extensions do not run here. */
export function hostNativePlatform(platform: string, arch: string | undefined): NativePlatform | null {
  // Windows and Linux have one native platform each; an older bridge may not report the arch.
  const id = `${platform}-${arch ?? (platform === "win32" || platform === "linux" ? "x64" : "")}`;
  return isNativePlatform(id) && id !== "android-arm64" ? id : null;
}

/** One file an extension's library for one platform needs. */
export interface UserFileRequirement {
  /** The manifest's `id` (folder names in NativeUserFiles/ use it). */
  extension: string;
  /** Project-relative manifest path. */
  manifest: string;
  platform: NativePlatform;
  name: string;
  /** The author's note on where to get it. */
  hint?: string;
  /** Accepted SHA-256 values (lowercase hex); absent: any file of that name. */
  sha256s?: string[];
}

const namePattern = /^[A-Za-z0-9_][A-Za-z0-9._+-]*$/u;

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/** The `userFiles` a manifest declares, in platform order; anything malformed is left to validation. */
export function userFileRequirements(manifestRel: string, manifest: unknown): UserFileRequirement[] {
  const document = object(manifest);
  const libraries = object(object(document?.native)?.libraries);
  if (!document || typeof document.id !== "string" || !libraries) return [];
  const result: UserFileRequirement[] = [];
  for (const platform of nativePlatforms) {
    const files = object(libraries[platform])?.userFiles;
    if (!Array.isArray(files)) continue;
    for (const item of files) {
      const file = object(item);
      if (!file || typeof file.name !== "string" || !namePattern.test(file.name)) continue;
      const sha256s = Array.isArray(file.sha256s) ? file.sha256s.filter((value): value is string => typeof value === "string") : undefined;
      result.push({
        extension: document.id, manifest: manifestRel, platform, name: file.name,
        ...(typeof file.hint === "string" && file.hint.trim() ? {hint: file.hint} : {}),
        ...(sha256s && sha256s.length > 0 ? {sha256s: sha256s.map((value) => value.toLowerCase())} : {}),
      });
    }
  }
  return result;
}

function isAbsolute(path: string): boolean {
  return /^(?:[A-Za-z]:)?[\\/]/u.test(path);
}

/** Joins and normalizes "/" paths ("." and ".." resolved), keeping a drive or leading "/". */
export function joinPath(base: string, ...parts: string[]): string {
  const all = [base, ...parts].join("/").replaceAll("\\", "/");
  const lead = /^[A-Za-z]:\//u.exec(all)?.[0] ?? (all.startsWith("/") ? "/" : "");
  const segments: string[] = [];
  for (const segment of all.slice(lead.length).split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  return `${lead}${segments.join("/")}`;
}

/**
 * PRISMATIX_NATIVE_USER_FILES's folders as the CLI resolves them: blank
 * entries dropped, relative ones against its working folder (the project,
 * where Studio runs it).
 */
export function environmentFolders(root: string, entries: readonly string[]): string[] {
  return entries.filter((entry) => entry.trim() !== "").map((entry) => (isAbsolute(entry) ? joinPath(entry) : joinPath(root, entry)));
}

export type UserFileOrigin = "environment" | "project";

export interface UserFileCandidate {
  path: string;
  origin: UserFileOrigin;
  /** The folder searched (an environment folder or <project>/NativeUserFiles). */
  folder: string;
}

/** Every place `name` is looked for, in the CLI's order. */
export function userFileCandidates(root: string, requirement: Pick<UserFileRequirement, "extension" | "platform" | "name">,
  folders: readonly string[] = []): UserFileCandidate[] {
  const searched: {folder: string; origin: UserFileOrigin}[] = [
    ...folders.map((folder) => ({folder, origin: "environment" as const})),
    {folder: joinPath(root, userFilesFolder), origin: "project"},
  ];
  const {extension, platform, name} = requirement;
  return searched.flatMap(({folder, origin}) => [
    {path: joinPath(folder, ...extension.split("/"), platform, name), origin, folder},
    {path: joinPath(folder, platform, name), origin, folder},
    {path: joinPath(folder, name), origin, folder},
  ]);
}

export type UserFileStatus =
  | {state: "found"; path: string; origin: UserFileOrigin}
  | {state: "missing"}
  /** Found, but not a version the manifest's `sha256s` accepts. */
  | {state: "mismatch"; path: string; origin: UserFileOrigin; sha256: string};

export interface UserFileCheck extends UserFileRequirement {
  status: UserFileStatus;
}

/** What checking needs from the disk. */
export interface UserFileHost {
  /** True when `path` is a file (not a folder). */
  isFile(path: string): Promise<boolean>;
  /** SHA-256 of a file, lowercase hex. */
  sha256(path: string): Promise<string>;
}

export async function checkUserFile(root: string, requirement: UserFileRequirement, folders: readonly string[],
  host: UserFileHost): Promise<UserFileCheck> {
  const candidates = userFileCandidates(root, requirement, folders);
  const found = await Promise.all(candidates.map((candidate) => host.isFile(candidate.path).catch(() => false)));
  const first = candidates[found.indexOf(true)];
  if (!first) return {...requirement, status: {state: "missing"}};
  if (requirement.sha256s) {
    const digest = await host.sha256(first.path);
    if (!requirement.sha256s.includes(digest)) return {...requirement, status: {state: "mismatch", path: first.path, origin: first.origin, sha256: digest}};
  }
  return {...requirement, status: {state: "found", path: first.path, origin: first.origin}};
}

export function checkUserFiles(root: string, requirements: readonly UserFileRequirement[], folders: readonly string[],
  host: UserFileHost): Promise<UserFileCheck[]> {
  return Promise.all(requirements.map((requirement) => checkUserFile(root, requirement, folders, host)));
}

/** The checks a build for `platforms` would fail on (missing or not accepted). */
export function userFileProblems(checks: readonly UserFileCheck[], platforms: readonly string[]): UserFileCheck[] {
  return checks.filter((check) => platforms.includes(check.platform) && check.status.state !== "found");
}

export function sameRequirement(left: UserFileRequirement, right: UserFileRequirement): boolean {
  return left.manifest === right.manifest && left.platform === right.platform && left.name === right.name;
}

/** Where a supplied file goes: <project>/NativeUserFiles/<platform>/<name>. */
export function defaultUserFilePath(root: string, requirement: Pick<UserFileRequirement, "platform" | "name">): string {
  return joinPath(root, userFilesFolder, requirement.platform, requirement.name);
}

/**
 * Where supplying a file for this check writes it so packing picks it up:
 * the project file packing found (to replace one it does not accept), or
 * NativeUserFiles/<platform>/<name>. A file in an environment folder is found
 * first, so a project copy would not count: `blockedBy` names that file.
 */
export function supplyDestination(root: string, check: UserFileCheck): {path: string} | {blockedBy: string} {
  const status = check.status;
  if (status.state === "missing") return {path: defaultUserFilePath(root, check)};
  if (status.origin === "environment") return {blockedBy: status.path};
  return {path: status.path};
}

export function acceptsDigest(requirement: Pick<UserFileRequirement, "sha256s">, digest: string): boolean {
  return requirement.sha256s === undefined || requirement.sha256s.includes(digest.toLowerCase());
}

/** SHA-256 of bytes, lowercase hex (Web Crypto: the page and Node alike). */
export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data instanceof Uint8Array ? data.slice() : data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Platforms in the order to show them: this computer's first, then the rest in the usual order. */
export function platformOrder(platforms: readonly NativePlatform[], host: NativePlatform | null): NativePlatform[] {
  const unique = nativePlatforms.filter((platform) => platforms.includes(platform));
  return host && unique.includes(host) ? [host, ...unique.filter((platform) => platform !== host)] : unique;
}
