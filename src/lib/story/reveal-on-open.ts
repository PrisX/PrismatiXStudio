// A line to show when a scene opens (the import report's "Go there": the
// project opens first, maybe after the question about running its code, and
// only then the scene). The block editor places a newly opened scene at the
// line last worked on; a line asked for here wins over that, once. A request
// older than a minute is dropped, so it never surprises a later opening.

let pending: {path: string; line: number; at: number} | null = null;

const sameFile = (a: string, b: string) => a.replaceAll("\\", "/").toLowerCase() === b.replaceAll("\\", "/").toLowerCase();

/** Show 1-based `line` of `path` the next time that scene opens. */
export function revealWhenOpened(path: string, line: number, now = Date.now()) {
  pending = {path, line, at: now};
}

/** The line asked for `path` (taken: asked once), or null. */
export function takeRevealOnOpen(path: string, now = Date.now()): number | null {
  if (!pending || now - pending.at > 60_000) {
    pending = null;
    return null;
  }
  if (!sameFile(pending.path, path)) return null;
  const {line} = pending;
  pending = null;
  return line;
}
