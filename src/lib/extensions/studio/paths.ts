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

// Files outside the sandbox would run: git hooks and editor settings (dot
// folders), npm scripts, the maker's native files a game loads unsigned, and
// executables or libraries anywhere. Windows also opens `name.`, `name ` and
// 8.3 short names (`NATIVE~1`) as other files, so those are refused too.
const unwritableExtensions = /\.(?:dll|so|dylib|exe|com|scr|msi|bat|cmd|ps1|psm1|vbs|wsf|lnk|sh|bash|zsh|command|app|jar)$/u;

/** Throws unless a Studio side may write the project-relative `path`. */
export function assertWritable(path: string): void {
  const segments = path.toLowerCase().split("/").filter((segment) => segment !== "" && segment !== ".");
  const refuse = (why: string) => {
    throw new StudioCallError(`"${path}" cannot be written by an extension: ${why}`);
  };
  if (segments.some((segment) => segment.startsWith("."))) refuse("hidden files and folders (.git, .vscode, ...) are off limits");
  if (segments.some((segment) => /[. ]$/u.test(segment) || /~\d/u.test(segment))) refuse("the name is ambiguous on Windows");
  if (segments[0] === "nativeuserfiles") refuse("NativeUserFiles/ holds native files a game loads");
  if (segments.includes("node_modules")) refuse("node_modules/ holds code that runs outside the sandbox");
  const name = segments.at(-1) ?? "";
  if (name === "package.json") refuse("package.json scripts run outside the sandbox");
  if (unwritableExtensions.test(name)) refuse("executables and native libraries are off limits");
}
