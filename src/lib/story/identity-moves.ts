// Where each line of a Story came from since its last save, so the save
// identity sync (story.syncIds, the engine's synchronizeStoryIdentityMap with
// `moves` and `previousSource`) keeps the identity of lines a block-mode
// move, a reorder of options or a cut and paste carried elsewhere, instead
// of leaving lines that read alike to the engine's guess.
//
// Every write to a Story passes through trackStoryWrite (the store's
// setText): lines before and after the changed stretch keep their origin,
// lines inside it lose it. A block-mode edit then says precisely where each
// line went (noteRowsEdit), and a cut remembers its lines' origins for a
// paste of the same text into the same scene (noteCut). takeStoryMoves hands
// the result to the save, only when the base it was tracked from is the text
// the sidecar was written for; otherwise the engine matches on its own.

export interface MovedLines {
  /** 0-based line before the move. */
  from: number;
  /** 0-based line after it. */
  to: number;
}

/**
 * A move for the engine (1-based lines of the saved Story and of the Story
 * being saved): line `from` is now line `to`; with `lines`, the block of that
 * many lines starting there moved as one (the SDK's `moves: [{from, to, lines}]`).
 */
export interface StoryMove {
  from: number;
  to: number;
  lines?: number;
}

interface Tracked {
  /** The text the origins count from (the last saved text). */
  base: string;
  /** For each line of the current text: its line in `base`, or -1. */
  origin: number[];
  /** Lines of the current text carried by a move or a cut and paste. */
  carried: Set<number>;
  /** Origins before the last write (for noteRowsEdit right after it). */
  previous: {origin: number[]; carried: Set<number>} | null;
}

const tracked = new Map<string, Tracked>();
let clip: {path: string; text: string; origins: number[]} | null = null;

const linesOf = (text: string) => text.split(/\r\n|\r|\n/u);

function identity(count: number): number[] {
  return Array.from({length: count}, (_, index) => index);
}

/** Starts tracking `path` from `saved` (its text on disk). */
export function resetStoryMoves(path: string, saved: string | null) {
  if (saved === null) tracked.delete(path);
  else tracked.set(path, {base: saved, origin: identity(linesOf(saved).length), carried: new Set(), previous: null});
}

/**
 * A write from `before` to `after`. Lines before the first changed line and
 * after the last keep their origin. `saved` is the document's saved text, the
 * base when tracking starts here.
 */
export function trackStoryWrite(path: string, before: string | undefined, after: string, saved: string | undefined) {
  let state = tracked.get(path);
  if (!state) {
    if (before === undefined || saved === undefined || before !== saved) return;
    state = {base: saved, origin: identity(linesOf(saved).length), carried: new Set(), previous: null};
    tracked.set(path, state);
  }
  const old = before === undefined ? [] : linesOf(before);
  if (old.length !== state.origin.length) {
    // Out of step (a write this module did not see): the engine matches on its own until the next save.
    tracked.delete(path);
    return;
  }
  const next = linesOf(after);
  let head = 0;
  while (head < old.length && head < next.length && old[head] === next[head]) head += 1;
  let tail = 0;
  while (tail < old.length - head && tail < next.length - head && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
  const origin = new Array<number>(next.length).fill(-1);
  const carried = new Set<number>();
  for (let line = 0; line < head; line += 1) {
    origin[line] = state.origin[line]!;
    if (state.carried.has(line)) carried.add(line);
  }
  for (let offset = 1; offset <= tail; offset += 1) {
    const from = old.length - offset;
    const to = next.length - offset;
    origin[to] = state.origin[from]!;
    if (state.carried.has(from)) carried.add(to);
  }
  state.previous = {origin: state.origin, carried: state.carried};
  state.origin = origin;
  state.carried = carried;
}

/**
 * The block-mode edit just written: `origins[j]` is the line (before the
 * edit) new line j is, or -1 for a written or new line; `moved` the lines a
 * move carried (0-based, from before to after).
 */
export function noteRowsEdit(path: string, origins: readonly number[], moved: readonly MovedLines[] = []) {
  const state = tracked.get(path);
  // The text after a final line break has one more (empty) line than the edit's rows.
  if (!state?.previous || (origins.length !== state.origin.length && origins.length !== state.origin.length - 1)) return;
  const {previous} = state;
  const origin = new Array<number>(state.origin.length).fill(-1);
  const carried = new Set<number>();
  const take = (to: number, from: number) => {
    if (from < 0 || from >= previous.origin.length) return;
    origin[to] = previous.origin[from]!;
    if (previous.carried.has(from)) carried.add(to);
  };
  origins.forEach((from, to) => take(to, from));
  for (const move of moved) {
    take(move.to, move.from);
    if (origin[move.to]! >= 0) carried.add(move.to);
  }
  // A line of the saved text is in one place only.
  const seen = new Map<number, number>();
  origin.forEach((from, to) => {
    if (from < 0) return;
    const other = seen.get(from);
    if (other === undefined) return void seen.set(from, to);
    origin[to] = -1;
    origin[other] = -1;
    carried.delete(to);
    carried.delete(other);
  });
  state.origin = origin;
  state.carried = carried;
  state.previous = null;
}

/** Lines `[first, last]` (0-based, current text) are being cut: a paste of `text` into the same scene keeps them. */
export function noteCut(path: string, first: number, last: number, text: string) {
  const state = tracked.get(path);
  clip = state ? {path, text, origins: state.origin.slice(first, last + 1)} : null;
}

/**
 * Lines `lines` (0-based, current text, in order) were just pasted as `text`:
 * when they are the lines cut from this scene since its last save, they are
 * the same lines again.
 */
export function notePaste(path: string, text: string, lines: readonly number[]) {
  const state = tracked.get(path);
  const cut = clip;
  if (!state || !cut || cut.path !== path || cut.text !== text || lines.length !== cut.origins.length) return;
  // Blank lines are nobody's (a cut leaves the blank rows at its ends where they were).
  const words = text.split("\n").map((line) => line.trim() !== "");
  const present = new Set(state.origin.filter((from) => from >= 0));
  if (cut.origins.some((from, index) => words[index] && from >= 0 && present.has(from))) return;
  lines.forEach((line, index) => {
    const from = cut.origins[index]!;
    if (!words[index] || from < 0 || line < 0 || line >= state.origin.length || state.origin[line]! >= 0) return;
    state.origin[line] = from;
    state.carried.add(line);
  });
  clip = null;
}

/**
 * The moves for the save of `text` whose sidecar was written for `previous`
 * (1-based, `from` in `previous`, `to` in `text`): every carried line, and
 * every line whose words occur more than once (the engine cannot tell those
 * apart itself). Lines that moved together (their origins in a row) are one
 * block entry with `lines`, as the engine takes a block move; blank lines and
 * comments inside such a block belong to it. Empty when the tracking does not
 * start from `previous`. Tracking starts again from `text`.
 */
export function takeStoryMoves(path: string, previous: string, text: string): StoryMove[] {
  const state = tracked.get(path);
  resetStoryMoves(path, text);
  if (!state || state.base !== previous || state.origin.length !== linesOf(text).length) return [];
  const lines = linesOf(text);
  const baseLines = linesOf(previous);
  const count = new Map<string, number>();
  for (const line of [...lines, ...baseLines]) {
    const key = line.trim();
    if (key) count.set(key, (count.get(key) ?? 0) + 1);
  }
  const wanted = (to: number) => {
    const key = lines[to]!.trim();
    if (state.origin[to]! < 0 || !key || key.startsWith(";")) return false;
    // Seen twice means only "this line, before and after"; more means lines that read alike.
    return state.carried.has(to) || (count.get(key) ?? 0) > 2;
  };
  const moves: StoryMove[] = [];
  for (let to = 0; to < lines.length; to += 1) {
    if (!wanted(to)) continue;
    const from = state.origin[to]!;
    // The block runs on while the origins stay in a row; it ends at its last wanted line.
    let last = to;
    for (let next = to + 1; next < lines.length && state.origin[next] === from + (next - to); next += 1)
      if (wanted(next)) last = next;
    const size = last - to + 1;
    moves.push(size > 1 ? {from: from + 1, to: to + 1, lines: size} : {from: from + 1, to: to + 1});
    to = last;
  }
  return moves;
}

/** Forgets every scene's tracking (a project closed). */
export function clearStoryMoves() {
  tracked.clear();
  clip = null;
}
