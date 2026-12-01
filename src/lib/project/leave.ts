import {app} from "@/lib/host/bridge";
import {useProject} from "./store";

// Leaving the open project (closing it, opening another, a second launch or
// a dropped folder opening one) first saves everything the editors hold, as
// closing the window does. When an edit still cannot be saved the author is
// asked the window's question ("Close anyway?"); nothing is dropped silently.
// The question itself is drawn by SaveGuard, which registers it here.

/** Longest a leave waits for saves before asking about what is left. */
export const leaveTimeoutMs = 8000;

export interface LeaveUi {
  /** Shows that saves are running (true) or done (false). */
  saving(on: boolean): void;
  /** Asks whether to leave although these files are unsaved; true goes ahead. */
  ask(unsaved: string[]): Promise<boolean>;
}

let ui: LeaveUi | null = null;

/** SaveGuard draws the saving notice and the question; null when it unmounts. */
export function setLeaveUi(next: LeaveUi | null) {
  ui = next;
}

function unsavedNow(): string[] {
  const documents = useProject.getState().documents;
  return Object.keys(documents).filter((path) => documents[path]!.text !== documents[path]!.saved || documents[path]!.conflict);
}

/**
 * Saves every open document (editors flush what they hold first) and returns
 * the paths still unsaved: failed, in conflict, or not done within `timeoutMs`.
 */
export async function saveBeforeLeaving(timeoutMs = leaveTimeoutMs): Promise<string[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<string[]>((resolve) => {
    timer = setTimeout(() => resolve(unsavedNow()), timeoutMs);
  });
  try {
    return await Promise.race([useProject.getState().flush().catch(() => unsavedNow()), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

let leaving: Promise<boolean> | null = null;

/**
 * Whether the open project may be left now: true once everything is saved,
 * or when the author chose to leave unsaved edits behind. Without a project
 * there is nothing to save. Calls made while one is under way share it.
 */
export function readyToLeave(): Promise<boolean> {
  if (!useProject.getState().root) return Promise.resolve(true);
  leaving ??= (async () => {
    ui?.saving(true);
    let unsaved: string[];
    try {
      unsaved = await saveBeforeLeaving();
    } finally {
      ui?.saving(false);
    }
    if (unsaved.length === 0) return true;
    // Nothing on screen can ask: stay, rather than drop the edits.
    if (!ui) return false;
    return ui.ask(unsaved);
  })().finally(() => {
    leaving = null;
  });
  return leaving;
}

/** Closes the project after saving it; false when the author chose to stay. */
export async function closeProject(): Promise<boolean> {
  if (!(await readyToLeave())) return false;
  useProject.getState().close();
  return true;
}

/**
 * Opens `target`, saving the open project first. Resolves false when the
 * author chose to stay; rejects like `open` (`not-a-project`) when the folder
 * is no project, in which case the open project is left as it was.
 */
export async function openProject(target: string): Promise<boolean> {
  const current = useProject.getState().root;
  if (current) {
    // A folder that is no project changes nothing, and asks nothing.
    const detected = await app.detectProject(target);
    if (!detected) throw new Error("not-a-project");
    if (detected.root === current) return true;
  }
  if (!(await readyToLeave())) return false;
  await useProject.getState().open(target);
  return true;
}
