import {useEffect, useRef} from "react";
import {story as storyBridge, type StoryCheckDiagnostic} from "@/lib/host/bridge";
import {replaceFileDiagnostics} from "@/lib/project/diagnostics";
import {onStoryIdsSynced, useProject, type Diagnostic} from "@/lib/project/store";
import {checksPaused, pausedFor} from "@/lib/project/trust";

// Checks the scene being written as it changes, like an editor's language
// server: a short pause after typing, the bridge compiles just this scene
// with the project's SDK (story.check), and its problems replace this file's
// entries in the project's problem list. The gutter marks, squiggles, the
// toolbar's problem list and the navigator's counts all read that list, so
// they stay in step; a full validation later replaces them again.
//
// Saving a scene rewrites its save-ID map; a check from before that still
// reports the new lines as unsaved (PXSTORY1405), so the scene is checked
// once more when the map was rewritten. Only a save rewrites the map and a
// check never saves, so this cannot loop.
//
// A check that finds what the list already has for the scene changes
// nothing (most pauses in typing), so no view renders again for it. The check
// runs in its own component (LiveCheck), so the editor around it does not
// render again when the project's revision or validation time moves.

const pause = 350;

function toDiagnostic(root: string, path: string, item: StoryCheckDiagnostic): Diagnostic {
  const rel = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
  return {
    severity: item.severity,
    code: item.code,
    message: item.message,
    ...(item.details ? {details: item.details} : {}),
    ...(item.hint ? {hint: item.hint} : {}),
    path: rel,
    span: {path: rel, start: {line: item.line, column: item.column}, end: {line: item.endLine, column: item.endColumn}},
    file: path,
    line: item.line,
    column: item.column,
  };
}

/**
 * Puts a check's problems in the project's list in place of the scene's
 * earlier ones; changes nothing when they are the same, or when another
 * project is open by now.
 */
export function applyLiveCheck(root: string, path: string, found: readonly StoryCheckDiagnostic[]) {
  const live = found.filter((item) => item.severity !== "information").map((item) => toDiagnostic(root, path, item));
  useProject.setState((state) => {
    // Checks are paused until the project is trusted (lib/project/trust.ts): a check that lands now does not count.
    if (state.root !== root || checksPaused(state.codeTrust)) return state;
    const diagnostics = replaceFileDiagnostics(state.diagnostics, path, live);
    return diagnostics ? {diagnostics} : state;
  });
}

let sequence = 0;

/** Checks a scene's text now; a newer check (of any scene) started meanwhile wins. */
export function runLiveCheck(root: string, path: string, text: string, revision: number): Promise<void> {
  // Paused while the project is not trusted, like every other check: the problem list says so instead.
  if (pausedFor(root)) return Promise.resolve();
  const ticket = ++sequence;
  return storyBridge.check(root, path, text, revision).then((result) => {
    if (ticket !== sequence || result.status === "no-sdk" || result.status === "superseded") return;
    applyLiveCheck(root, path, result.diagnostics);
  }, () => {
    // An older bridge without story.check, or a broken SDK: the full validation still reports.
  });
}

/** Checks the scene again each time its save IDs were rewritten; returns the unsubscribe. */
export function recheckAfterIdSync(root: string, path: string, text: () => string | null): () => void {
  return onStoryIdsSynced((syncedRoot, syncedPath) => {
    if (syncedRoot !== root || syncedPath.toLowerCase() !== path.toLowerCase()) return;
    const current = text();
    if (current === null || useProject.getState().root !== root) return;
    void runLiveCheck(root, path, current, useProject.getState().revision);
  });
}

export function useLiveCheck(path: string | null, text: string | null) {
  const root = useProject((state) => state.root);
  const revision = useProject((state) => state.revision);
  // A full validation replaces the list; put this scene's live view back over it.
  const validatedAt = useProject((state) => state.validation.at);
  const latest = useRef(text);
  latest.current = text;

  useEffect(() => {
    if (!root || !path || text === null || !path.endsWith(".pxstory")) return;
    // A check still under way is for text that has changed since: its answer is dropped.
    sequence += 1;
    const timer = setTimeout(() => void runLiveCheck(root, path, text, revision), pause);
    return () => clearTimeout(timer);
  }, [root, path, text, revision, validatedAt]);

  useEffect(() => {
    if (!root || !path || !path.endsWith(".pxstory")) return;
    return recheckAfterIdSync(root, path, () => latest.current);
  }, [root, path]);
}

/** Runs the live check of the scene being written; renders nothing. */
export function LiveCheck({path, text}: {path: string | null; text: string | null}): null {
  useLiveCheck(path, text);
  return null;
}
