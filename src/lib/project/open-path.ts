import {toast} from "sonner";
import {app} from "@/lib/host/bridge";
import {t} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {openProject} from "./leave";
import {basename, useProject} from "./store";

// One route for every way the system hands the Studio something to open: the
// command line, a second launch, a file association (the launcher file
// `<folder>.pxstudio` the Studio writes into a project, bridge/launcher.ts,
// and project.pxproject), the folder menu "Open with PrismatiX Studio"
// (src-tauri/windows/installer-hooks.nsh), macOS "open with" and the Dock,
// and a project folder dropped on Home or on the window. A path is a project
// folder or anything inside one (its prismatix.json, its launcher); the first
// that is a project opens, after the open project was saved
// (lib/project/leave.ts).

/** The project a path belongs to (its folder or a file in it), or null. */
export async function projectOf(path: string): Promise<string | null> {
  const detected = await app.detectProject(path).catch(() => null);
  return detected?.root ?? null;
}

/** Whether `path` is itself a project folder or its manifest (not just a file somewhere inside one). */
export async function isProjectFolder(path: string): Promise<boolean> {
  const root = await projectOf(path);
  if (!root) return false;
  const normal = path.replaceAll("\\", "/").replace(/\/+$/u, "");
  if (root === normal) return true;
  return /\/(?:prismatix\.json|project\.pxproject|[^/]+\.pxstudio)$/iu.test(normal) && root === normal.slice(0, normal.lastIndexOf("/"));
}

/** Opens the first project among `paths`; says so when none is one. Resolves the opened root, or null. */
export async function openPaths(paths: readonly string[]): Promise<string | null> {
  for (const path of paths) {
    const root = await projectOf(path);
    if (!root) continue;
    try {
      return (await openProject(root)) ? useProject.getState().root : null;
    } catch (error) {
      console.error("PrismatiX Studio: could not open", root, error);
      toast.error(t(appBasics, "open.notProject", {name: basename(path)}));
      return null;
    }
  }
  if (paths.length > 0) toast.error(t(appBasics, "open.notProject", {name: basename(paths[0]!)}));
  return null;
}
