import {useShallow} from "zustand/react/shallow";
import {useProject, type Diagnostic, type ProjectState} from "./store";
import {checksPaused} from "./trust";
import {foldProblems} from "./problem-fold";

// Narrow reads of the project's problem list. The live Story check puts a
// scene's problems back after every pause in typing, and a full validation
// replaces the whole list; a view that subscribes to all of it renders again
// each time, even when nothing it shows changed. These select one file's
// problems, or the counts per file, compared shallowly: the views showing a
// scene render again only when that scene's problems are different objects.

/** Whether two problems say the same thing at the same place. */
export function sameDiagnostic(a: Diagnostic, b: Diagnostic): boolean {
  if (a === b) return true;
  return a.severity === b.severity && a.code === b.code && a.message === b.message && a.details === b.details && a.hint === b.hint &&
    a.path === b.path && a.file === b.file && a.line === b.line && a.column === b.column &&
    a.span?.path === b.span?.path && a.span?.start.line === b.span?.start.line && a.span?.start.column === b.span?.start.column &&
    a.span?.end.line === b.span?.end.line && a.span?.end.column === b.span?.end.column;
}

const fileKey = (file: string | undefined) => file?.toLowerCase();

/**
 * The list with `file`'s problems replaced by `live` (the others kept as they
 * are), or null when `file` already has exactly these problems: then nothing
 * needs to change, and no view renders again.
 */
export function replaceFileDiagnostics(list: readonly Diagnostic[], file: string, live: readonly Diagnostic[]): Diagnostic[] | null {
  const lower = file.toLowerCase();
  const current = list.filter((item) => fileKey(item.file) === lower);
  if (current.length === live.length && current.every((item, at) => sameDiagnostic(item, live[at]!))) {
    // Unchanged unless this file's problems are not the list's last entries (a validation put them elsewhere).
    const tail = list.slice(list.length - current.length);
    if (tail.every((item, at) => item === current[at])) return null;
  }
  // A problem the file already had stays the same object, so the row showing it need not render again.
  const unused = [...current];
  const kept = live.map((item) => {
    const at = unused.findIndex((old) => sameDiagnostic(old, item));
    return at < 0 ? item : unused.splice(at, 1)[0]!;
  });
  return [...list.filter((item) => fileKey(item.file) !== lower), ...kept];
}

type ProblemsState = Pick<ProjectState, "diagnostics"> & Partial<Pick<ProjectState, "codeTrust">>;

/** Selects the problems of `path` (any case), in list order; none while checks are paused (lib/project/trust.ts). */
export function fileDiagnosticsOf(path: string | null | undefined): (state: ProblemsState) => Diagnostic[] {
  const lower = path?.toLowerCase();
  return (state) => (lower && !checksPaused(state.codeTrust ?? null) ? state.diagnostics.filter((item) => fileKey(item.file) === lower) : []);
}

/** The problems of `path`; a new array only when one of them changes. */
export function useFileDiagnostics(path: string | null | undefined): Diagnostic[] {
  return useProject(useShallow(fileDiagnosticsOf(path)));
}

/**
 * Selects how many problems each file has, by lower-case path; none while checks are paused.
 * The same count as the title bar and the editor's badge: follow-on problems
 * folded under a real error are not counted (lib/project/problem-fold.ts).
 */
export function problemCountsOf(state: ProblemsState): Record<string, number> {
  const counts: Record<string, number> = {};
  if (checksPaused(state.codeTrust ?? null)) return counts;
  for (const diagnostic of foldProblems(state.diagnostics).lead) {
    const key = fileKey(diagnostic.file);
    if (key) counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** How many problems each file has (lower-case path); a new object only when a count changes. */
export function useProblemCounts(): Record<string, number> {
  return useProject(useShallow(problemCountsOf));
}
