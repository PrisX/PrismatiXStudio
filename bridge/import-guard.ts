// `prismatix import renpy|kag <source> <project>` runs without the project's
// trust (it converts another engine's files into Story, characters and a
// report; it loads no project code), but only into a folder this bridge has
// just made with `create` in the same flow: never into an existing project,
// whose files an import would rewrite before anyone said they trust it.
// The bridge keeps which folders `create` made (folders that did not exist
// before it ran), for a short while, in its own memory.

import {existsSync} from "node:fs";
import {homedir} from "node:os";
import path from "node:path";

const made = new Map<string, number>();
const window = 30 * 60_000;

const key = (folder: string) => path.resolve(folder).replaceAll("\\", "/").replace(/\/+$/u, "").toLowerCase();

/** `create <folder>` is about to run in `cwd`: the folder it makes, when it does not exist yet, may take an import. */
export function noteCreate(args: readonly string[], cwd: string | undefined, now = Date.now()) {
  if (args[0] !== "create" || typeof args[1] !== "string" || args[1].startsWith("-")) return;
  const folder = path.resolve(cwd ?? homedir(), args[1]);
  if (existsSync(folder)) return;
  made.set(key(folder), now);
}

/** Whether `import <format> <source> <project>` may run without a trusted project: into a folder `create` just made. */
export function importAllowed(args: readonly string[], cwd: string | undefined, now = Date.now()): boolean {
  if (args[0] !== "import" || !["renpy", "kag"].includes(args[1] ?? "")) return false;
  const project = args[3];
  if (typeof project !== "string" || project.startsWith("-")) return false;
  const at = made.get(key(path.resolve(cwd ?? homedir(), project)));
  return at !== undefined && now - at <= window;
}

/** Forgets every folder (tests). */
export function resetImportGuard() {
  made.clear();
}
