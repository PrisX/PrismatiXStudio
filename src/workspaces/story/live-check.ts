import {useEffect} from "react";
import {story as storyBridge, type StoryCheckDiagnostic} from "@/lib/host/bridge";
import {useProject, type Diagnostic} from "@/lib/project/store";

// Checks the scene being written as it changes, like an editor's language
// server: a short pause after typing, the bridge compiles just this scene
// with the project's SDK (story.check), and its problems replace this file's
// entries in the project's problem list. The gutter marks, squiggles, the
// toolbar's problem list and the navigator's counts all read that list, so
// they stay in step; a full validation later replaces them again.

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

let sequence = 0;

export function useLiveCheck(path: string | null, text: string | null) {
  const root = useProject((state) => state.root);
  const revision = useProject((state) => state.revision);
  // A full validation replaces the list; put this scene's live view back over it.
  const validatedAt = useProject((state) => state.validation.at);

  useEffect(() => {
    if (!root || !path || text === null || !path.endsWith(".pxstory")) return;
    const ticket = ++sequence;
    const timer = setTimeout(() => {
      storyBridge.check(root, path, text, revision).then((result) => {
        if (ticket !== sequence || result.status === "no-sdk" || result.status === "superseded") return;
        const lower = path.toLowerCase();
        const live = result.diagnostics.filter((item) => item.severity !== "information").map((item) => toDiagnostic(root, path, item));
        useProject.setState((state) => state.root !== root ? state : {
          diagnostics: [...state.diagnostics.filter((item) => item.file?.toLowerCase() !== lower), ...live],
        });
      }, () => {
        // An older bridge without story.check, or a broken SDK: the full validation still reports.
      });
    }, pause);
    return () => clearTimeout(timer);
  }, [root, path, text, revision, validatedAt]);
}
