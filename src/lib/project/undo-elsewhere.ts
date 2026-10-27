// Undo is per workspace (history.ts). When Ctrl+Z has nothing to undo where
// the author is but another workspace changed the project a moment ago, the
// Studio points there instead of doing nothing. This is the choice of which
// change to point to; undo-hint.ts shows it.

export interface RecentEdit {
  /** The history it sits in: a workspace id. */
  scope: string;
  /** What the step is called (a file name for a lone write). */
  label: string;
  /** When it was recorded. */
  at: number;
  /** The document, when the change is a Story's text (those histories are per file). */
  path?: string;
}

/** A change this recent still counts as "just now" for the pointer. */
export const recentMs = 10 * 60 * 1000;

/** The newest change made in another workspace within `windowMs`, or null. */
export function pickEditElsewhere(edits: readonly RecentEdit[], current: string, now: number, windowMs = recentMs): RecentEdit | null {
  let best: RecentEdit | null = null;
  for (const edit of edits) {
    if (edit.scope === current || edit.at <= 0 || now - edit.at > windowMs) continue;
    if (!best || edit.at > best.at) best = edit;
  }
  return best;
}
