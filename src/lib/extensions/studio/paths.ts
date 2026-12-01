// Project paths a Studio side names, and the files it may never write. Pure,
// so the host's checks and importers' plans share them (and tests run them).

export class StudioCallError extends Error {}

/**
 * The absolute path inside `root` that a project-relative path names. Absolute
 * paths, drive letters, backslashes, `..` and anything resolving outside the
 * project are rejected; `""` is the root itself only where `allowRoot`.
 */
export function resolveProjectPath(root: string, path: unknown, options: {allowRoot?: boolean} = {}): string {
  if (typeof path !== "string") throw new StudioCallError("A project path must be a string");
  if (path.length > 4096 || path.includes("\0")) throw new StudioCallError(`"${path.slice(0, 64)}" is not a project path`);
  if (path.includes("\\")) throw new StudioCallError(`"${path}" uses backslashes; project paths use /`);
  if (path.startsWith("/") || /^[A-Za-z]:/u.test(path) || path.includes(":")) throw new StudioCallError(`"${path}" is not project-relative`);
  const segments = path.split("/").filter((segment) => segment !== "" && segment !== ".");
  if (segments.some((segment) => segment === "..")) throw new StudioCallError(`"${path}" leaves the project (..)`);
  const base = root.replaceAll("\\", "/").replace(/\/+$/u, "");
  if (segments.length === 0) {
    if (options.allowRoot) return base;
    throw new StudioCallError("A file path is required");
  }
  const absolute = `${base}/${segments.join("/")}`;
  if (!absolute.startsWith(`${base}/`)) throw new StudioCallError(`"${path}" is outside the project`);
  return absolute;
}

// What a Studio side may write: content, never anything that runs or
// decides what runs. An allow-list of file types (media, fonts, plain data
// and the engine's pure-data formats); never the project's manifest, a
// package or lock file, an extension manifest (or anything in a folder the
// project registers as an extension), node_modules, git, NativeUserFiles or
// the Studio's own folders. Windows also opens `name.`, `name ` and 8.3
// short names (`NATIVE~1`) as other files, so those are refused too.

/** File types an extension may write. */
export const writableExtensions: ReadonlySet<string> = new Set([
  // Images
  ".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp",
  // Audio
  ".ogg", ".opus", ".mp3", ".wav", ".flac", ".m4a", ".aac",
  // Video
  ".mp4", ".webm", ".ogv", ".m4v", ".mov",
  // Fonts
  ".ttf", ".otf", ".woff", ".woff2",
  // Plain data and text
  ".txt", ".md", ".csv", ".tsv", ".json",
  // Model and texture data that importers bring (Live2D .moc3 and its .cmo3 source, Spine, GPU textures): read, never run
  ".moc3", ".cmo3", ".atlas", ".skel", ".ktx2", ".basis",
  // The engine's pure-data formats (no scripts, shaders or compiled programs)
  ".pxstory", ".pxcharacter", ".pxportrait", ".pxindex", ".pxanim", ".pxmotion", ".pxtimeline", ".pxmap", ".pxui", ".pxuicomponent",
]);

const refusedNames = new Set([
  "prismatix.json", "project.pxproject", "package.json", "package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml",
  "pnpm-workspace.yaml", "yarn.lock", "bun.lockb", "bun.lock", "prismatix-extensions.lock", ".npmrc",
]);

/**
 * Throws unless a Studio side may write the project-relative `path`.
 * `extensions` are the manifest's registered extension manifests
 * (project-relative): nothing in their folders may be written.
 */
export function assertWritable(path: string, extensions: readonly string[] = []): void {
  const segments = path.toLowerCase().split("/").filter((segment) => segment !== "" && segment !== ".");
  const refuse = (why: string) => {
    throw new StudioCallError(`"${path}" cannot be written by an extension: ${why}`);
  };
  if (segments.length === 0) refuse("a file name is required");
  if (segments.some((segment) => segment.startsWith("."))) refuse("hidden files and folders (.git, .prismatix-studio, ...) are off limits");
  if (segments.some((segment) => /[. ]$/u.test(segment) || /~\d/u.test(segment))) refuse("the name is ambiguous on Windows");
  if (segments[0] === "nativeuserfiles") refuse("NativeUserFiles/ holds native files a game loads");
  if (segments.includes("node_modules")) refuse("node_modules/ holds code that runs outside the sandbox");
  const name = segments.at(-1)!;
  if (refusedNames.has(name)) refuse("project, package and lock files decide what runs");
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot) : "";
  if (!writableExtensions.has(extension)) refuse(`only media, fonts, plain data and the engine's data formats can be written, not ${extension || "files without a type"}`);
  const lower = segments.join("/");
  for (const manifest of extensions) {
    const folder = manifest.toLowerCase().replaceAll("\\", "/").replace(/^\.\//u, "").split("/").slice(0, -1).join("/");
    if (lower === manifest.toLowerCase() || (folder !== "" && lower.startsWith(`${folder}/`))) refuse("a registered extension's folder decides what code runs");
  }
}
