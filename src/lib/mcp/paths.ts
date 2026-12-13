// Paths an AI assistant names are confined to the open project: they are
// project-relative, never absolute, never climb out with `..`, never name a
// hidden folder (.git, .prismatix-studio, the trash) or installed packages
// (node_modules), and a path that resolves through a link or junction to
// somewhere outside the project is refused before anything is written.

import {fs} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {McpToolError} from "./errors";

/** Folders an assistant never reads or writes in, at any depth. */
const forbiddenSegment = /^(?:\..*|node_modules)$/u;

/**
 * The project-relative path `relative` as an absolute path in the open
 * project, or an McpToolError `bad-path`. Pure: links are checked by
 * `confinedPath`.
 */
export function projectPath(root: string, relative: unknown): string {
  if (typeof relative !== "string") throw new McpToolError("bad-path", "A project-relative path is required.");
  const value = relative.trim().replaceAll("\\", "/");
  if (value === "" || value.length > 400) throw new McpToolError("bad-path", "A project-relative path is required.");
  if (/^[A-Za-z]:/u.test(value) || value.startsWith("/") || value.startsWith("//")) throw new McpToolError("bad-path", `${value} is not project-relative; give a path inside the project, such as Assets/bg/street.png.`);
  if (/[\u0000-\u001f<>:"|?*]/u.test(value)) throw new McpToolError("bad-path", `${value} has characters a file name cannot have.`);
  const parts: string[] = [];
  for (const part of value.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") throw new McpToolError("bad-path", `${value} leaves the project.`);
    if (forbiddenSegment.test(part)) throw new McpToolError("bad-path", `${value} is in a folder the assistant may not use (${part}).`);
    parts.push(part);
  }
  if (parts.length === 0) throw new McpToolError("bad-path", "A file inside the project is required.");
  return `${root.replace(/\/+$/u, "")}/${parts.join("/")}`;
}

/** `projectPath`, then checked on disk: a link or junction that leads out of the project is refused. */
export async function confinedPath(relative: unknown, options: {mustExist?: boolean} = {}): Promise<string> {
  const root = useProject.getState().root;
  if (!root) throw new McpToolError("no-project", "No project is open.");
  const absolute = projectPath(root, relative);
  const stat = await fs.stat(absolute).catch(() => ({exists: false}));
  if (!stat.exists) {
    if (options.mustExist) throw new McpToolError("not-found", `${String(relative)} does not exist in the project.`);
    // A new file: its nearest existing folder must be inside.
    const parent = absolute.slice(0, absolute.lastIndexOf("/"));
    if (parent.length > root.length) {
      const within = await fs.within(parent, root).catch(() => ({inside: false}));
      const parentExists = (await fs.stat(parent).catch(() => ({exists: false}))).exists;
      if (parentExists && !within.inside) throw new McpToolError("bad-path", `${String(relative)} leads outside the project.`);
    }
    return absolute;
  }
  const within = await fs.within(absolute, root).catch(() => ({inside: false}));
  if (!within.inside) throw new McpToolError("bad-path", `${String(relative)} leads outside the project.`);
  return absolute;
}

/** The project-relative form of an absolute path in the project (forward slashes). */
export function relativeOf(path: string): string {
  return useProject.getState().rel(path);
}
