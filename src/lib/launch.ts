import {toast} from "sonner";
import {fs} from "@/lib/host/bridge";
import {listenForDesktopEvents} from "@/lib/host/desktop-events";
import {isTauri, pickFolder} from "@/lib/host/native";
import {t} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {useNav, type WorkspaceId} from "@/lib/nav";
import {getPref, loadPrefs} from "@/lib/prefs";
import {migrateTrust} from "@/lib/project/trust";
import {openPaths} from "@/lib/project/open-path";
import {basename, lastProject, useProject} from "@/lib/project/store";

// What the Studio opens at start, in order: a project named in the address
// (`?project=<folder>&ws=<workspace>`, for automation and docs screenshots),
// a project the system handed it (command line, file association, "open
// with"), then the project open when it last closed, unless the author
// turned that off. A reopen that fails says so instead of silently showing
// Home. Later hand-overs (a second launch, the Dock) open as they come.

let launched = false;

/** Decides what to open at start; runs once per page (React may run effects twice). */
export async function launch(workspaceIds: readonly string[]): Promise<void> {
  if (launched) return;
  launched = true;
  const desktop = await listenForDesktopEvents((paths) => void openPaths(paths)).catch(() => ({stop: () => undefined, launched: [] as string[]}));
  const params = new URLSearchParams(window.location.search);
  const requested = params.get("project");
  const workspace = params.get("ws");
  if (workspace && workspaceIds.includes(workspace)) useNav.getState().go(workspace as WorkspaceId);
  // A slow start drew the window before the preferences were read: the last project is known only once they are.
  await loadPrefs();
  // Projects the author ran before trust existed stay trusted (once, lib/project/trust.ts).
  await migrateTrust();
  if (useProject.getState().root) return;
  if (!requested && desktop.launched.length > 0) {
    await openPaths(desktop.launched);
    return;
  }
  const target = requested ?? (getPref("reopenLastProject") === false ? null : lastProject());
  if (!target) return;
  const open = () => useProject.getState().open(target);
  try {
    // The bridge may still be settling: one more try after a moment.
    await open().catch(() => new Promise((resolve) => setTimeout(resolve, 800)).then(open));
  } catch (error) {
    console.error("PrismatiX Studio: could not reopen", target, error);
    useProject.getState().close();
    await reportFailedReopen(target);
    return;
  }
  // `&item=`, `&path=` and `&line=` reveal something inside the workspace once the project is open.
  const item = params.get("item");
  const path = params.get("path");
  const line = Number(params.get("line")) || undefined;
  if (!workspace || (!item && !path && !line)) return;
  const story = workspace === "story" && !path ? useProject.getState().scenes[0]?.path : undefined;
  setTimeout(() => useNav.getState().show({
    workspace: workspace as WorkspaceId,
    ...(item ? {item} : {}),
    ...(path ? {path: useProject.getState().abs(path)} : story ? {path: story} : {}),
    ...(line ? {line} : {}),
  }), 400);
}

async function reportFailedReopen(target: string) {
  const name = basename(target);
  const exists = await fs.stat(target).then((info) => info.exists, () => true);
  toast.error(t(appBasics, exists ? "reopen.failed" : "reopen.missing", {name}), {
    id: "reopen-failed",
    duration: 10_000,
    ...(isTauri() && !exists ? {action: {label: t(appBasics, "reopen.locate"), onClick: () => void pickFolder(t(appBasics, "reopen.locate")).then((picked) => picked && openPaths([picked]))}} : {}),
  });
}
