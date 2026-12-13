// One mistake shows as one problem. When a file has a real error (a syntax
// error, a name that does not exist), the problems that follow from it in the
// same file (its save identities out of step, which the next check after the
// fix brings back in line) are folded under one quiet line. Every count the
// Studio shows (the title bar, the editor's badge, the Problems lists) comes
// from here, so they always agree. No React: node tests run it.

import type {Diagnostic} from "./store";

/**
 * The save-identity problems that only follow from an edit: the engine's
 * `applyStoryIdentityMap` (authoring-sdk src/story-external-identity.ts)
 * reports them when the source no longer lines up with its `.pxids.json`
 * (1405 line count differs, 1408 a line changed kind, 1409 a line moved).
 * While the file is valid the check gives those lines temporary IDs and keeps
 * one 1405 warning (story-project.ts `provisionalIdentities`); while it has a
 * real error they come back as errors. Nothing else in PXSTORY14xx is a
 * consequence: 1420/1421 (`[input]`), 1407 (a duplicate ID), 1404, 1410, 1411…
 * are mistakes of their own and are always shown.
 */
export const followOnCodes: ReadonlySet<string> = new Set(["PXSTORY1405", "PXSTORY1408", "PXSTORY1409"]);

/** Save identity problems: consequences of an edit, rechecked once the file is valid again. */
export function isFollowOn(diagnostic: Pick<Diagnostic, "code">): boolean {
  return followOnCodes.has(diagnostic.code ?? "");
}

/**
 * Warnings every check gives once per language (engine d61b4c56: PXCLI1710, a
 * language with lines not translated yet): one row stands for all of them, so
 * a game in five languages does not push its real problems out of sight.
 */
export const perLanguageCodes: ReadonlySet<string> = new Set(["PXCLI1710"]);

/** A row that stands for the same warning in several languages (`group`: all of them, this one first). */
export type GroupedDiagnostic = Diagnostic & {group?: readonly Diagnostic[]};

export interface ProblemFold {
  /** What to show: errors first (by file and line), then warnings. */
  lead: GroupedDiagnostic[];
  /** Folded: follow-on problems of files that have a real error. */
  followers: Diagnostic[];
}

const fileKey = (diagnostic: Diagnostic) => (diagnostic.file ?? diagnostic.span?.path ?? "").toLowerCase();

export function foldProblems(list: readonly Diagnostic[]): ProblemFold {
  const broken = new Set<string>();
  for (const item of list) if (item.severity === "error" && !isFollowOn(item)) broken.add(fileKey(item));
  const lead: GroupedDiagnostic[] = [];
  const followers: Diagnostic[] = [];
  const perLanguage = new Map<string, Diagnostic[]>();
  for (const item of list) {
    if (perLanguageCodes.has(item.code ?? "")) {
      const same = perLanguage.get(item.code!);
      if (same) {
        same.push(item);
        continue;
      }
      perLanguage.set(item.code!, [item]);
    }
    (isFollowOn(item) && broken.has(fileKey(item)) ? followers : lead).push(item);
  }
  for (const [at, item] of lead.entries()) {
    const same = perLanguage.get(item.code ?? "");
    if (same && same.length > 1 && same[0] === item) lead[at] = {...item, group: same};
  }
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
