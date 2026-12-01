// One mistake shows as one problem. When a file has a real error (a syntax
// error, a name that does not exist), the problems that follow from it in the
// same file (its save identities out of step, which the next check after the
// fix brings back in line) are folded under one quiet line. Every count the
// Studio shows (the title bar, the editor's badge, the Problems lists) comes
// from here, so they always agree. No React: node tests run it.

import type {Diagnostic} from "./store";

/** Save identity problems: consequences of an edit, rechecked once the file is valid again. */
export function isFollowOn(diagnostic: Pick<Diagnostic, "code">): boolean {
  return /^PXSTORY14\d\d$/u.test(diagnostic.code ?? "");
}

export interface ProblemFold {
  /** What to show: errors first (by file and line), then warnings. */
  lead: Diagnostic[];
  /** Folded: follow-on problems of files that have a real error. */
  followers: Diagnostic[];
}

const fileKey = (diagnostic: Diagnostic) => (diagnostic.file ?? diagnostic.span?.path ?? "").toLowerCase();

export function foldProblems(list: readonly Diagnostic[]): ProblemFold {
  const broken = new Set<string>();
  for (const item of list) if (item.severity === "error" && !isFollowOn(item)) broken.add(fileKey(item));
  const lead: Diagnostic[] = [];
  const followers: Diagnostic[] = [];
  for (const item of list) (isFollowOn(item) && broken.has(fileKey(item)) ? followers : lead).push(item);
  const rank = (item: Diagnostic) => (item.severity === "error" ? 0 : 1);
  // Stable: the engine's order within the same rank and file.
  const order = new Map(lead.map((item, at) => [item, at]));
  lead.sort((a, b) => rank(a) - rank(b) || (fileKey(a) === fileKey(b) ? (a.line ?? 0) - (b.line ?? 0) : 0) || order.get(a)! - order.get(b)!);
  return {lead, followers};
}

/** The count every badge shows: the problems listed (the folded ones are not counted until they are shown again). */
export function shownProblemCount(list: readonly Diagnostic[]): number {
  return foldProblems(list).lead.length;
}

/** Errors and warnings among the problems a badge counts. */
export function shownProblemTally(list: readonly Diagnostic[]): {errors: number; warnings: number; total: number; folded: number} {
  const fold = foldProblems(list);
  const errors = fold.lead.filter((item) => item.severity === "error").length;
  return {errors, warnings: fold.lead.length - errors, total: fold.lead.length, folded: fold.followers.length};
}
