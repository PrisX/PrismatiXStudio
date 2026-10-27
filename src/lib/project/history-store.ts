// Compact storage for edit history (history.ts). Undo needs the texts a
// change replaced; kept whole, 300 steps of a 1 MB scene held 300 MB. Here
// only the newest entry of a stack is kept whole, and each older text is a
// splice (the span that differs) against the next newer text of the same
// document. Undo and redo only ever take the newest entry, so restoring one
// decodes one splice, and the texts that come back are exactly the ones
// recorded.

/** Turns a newer text into an older one: replace `remove` characters at `at` with `insert`. */
export interface Splice {
  at: number;
  remove: number;
  insert: string;
}

type Stored = string | null | Splice;

const isSplice = (value: Stored): value is Splice => value !== null && typeof value === "object";

/**
 * A copy that does not keep its source alive: engines may hold a slice of a
 * large string as a view into all of it.
 */
function detach(value: string): string {
  return value.length < 16 ? value : (` ${value}`).slice(1);
}

/** The splice that turns `newer` into `older` (common start and end kept). */
export function spliceBetween(newer: string, older: string): Splice {
  const shortest = Math.min(newer.length, older.length);
  let start = 0;
  while (start < shortest && newer.charCodeAt(start) === older.charCodeAt(start)) start += 1;
  let end = 0;
  while (end < shortest - start && newer.charCodeAt(newer.length - 1 - end) === older.charCodeAt(older.length - 1 - end)) end += 1;
  return {at: start, remove: newer.length - start - end, insert: detach(older.slice(start, older.length - end))};
}

export function applySplice(newer: string, splice: Splice): string {
  return newer.slice(0, splice.at) + splice.insert + newer.slice(splice.at + splice.remove);
}

/** Encodes `older` against `newer` when both are texts. */
function encode(older: Stored, newer: Stored): Stored {
  return typeof older === "string" && typeof newer === "string" ? spliceBetween(newer, older) : older;
}

function decode(stored: Stored, newer: Stored): string | null {
  if (!isSplice(stored)) return stored;
  if (typeof newer !== "string") throw new Error("history: a splice without its newer text");
  return applySplice(newer, stored);
}

const size = (value: Stored) => (value === null ? 0 : typeof value === "string" ? value.length : value.insert.length);

// Text history of one document -------------------------------------------------------

/** An entry of a text stack: the text to go back to, plus whatever the caller keeps with it. */
export interface TextEntry {
  text: string;
}

/**
 * A stack of texts of one document. The newest entry (`last()`) is whole and
 * may be changed in place except for its text; older ones are splices
 * against the next newer entry.
 */
export class TextStack<E extends TextEntry> {
  private items: {entry: E; text: Stored}[] = [];

  get length(): number {
    return this.items.length;
  }

  last(): E | undefined {
    return this.items.at(-1)?.entry;
  }

  push(entry: E) {
    const top = this.items.at(-1);
    if (top) {
      top.text = encode(top.text, entry.text);
      // The splice stands in for it until this entry is the newest again.
      top.entry.text = "";
    }
    this.items.push({entry, text: entry.text});
  }

  pop(): E | undefined {
    const top = this.items.pop();
    if (!top) return undefined;
    const next = this.items.at(-1);
    if (next) {
      next.text = decode(next.text, top.text);
      next.entry.text = next.text as string;
    }
    return top.entry;
  }

  /** Drops the oldest entry (nothing newer depends on it). */
  shift() {
    this.items.shift();
  }

  clear() {
    this.items = [];
  }

  /** Characters held (whole texts plus splice inserts), for tests and measurements. */
  footprint(): number {
    return this.items.reduce((total, item) => total + size(item.text), 0);
  }
}

// Steps over several documents ------------------------------------------------------

/** One document's change in a step; null: the file did not exist. */
export interface TextChange {
  before: string | null;
  after: string | null;
}

export interface StepEntry {
  texts: Map<string, TextChange>;
}

interface StoredChange {
  before: Stored;
  after: Stored;
}

/**
 * A stack of steps, each changing the texts of some documents. The newest
 * step (`last()`) is whole and may be changed in place. In an older step a
 * document's `before` is a splice against its `after`, and its `after` a
 * splice against that document's `before` in the next newer step that
 * changed it (or whole, when none did).
 */
export class StepStack<S extends StepEntry> {
  private items: S[] = [];

  get length(): number {
    return this.items.length;
  }

  last(): S | undefined {
    return this.items.at(-1);
  }

  private stored(step: S): Map<string, StoredChange> {
    return step.texts as unknown as Map<string, StoredChange>;
  }

  /** The newest of the first `below` steps that changed `path`. */
  private newestWith(path: string, below: number): S | undefined {
    for (let at = below - 1; at >= 0; at -= 1) if (this.items[at]!.texts.has(path)) return this.items[at];
    return undefined;
  }

  push(step: S) {
    const top = this.items.at(-1);
    if (top) for (const change of this.stored(top).values()) change.before = encode(change.before, change.after);
    for (const [path, change] of step.texts) {
      const older = this.newestWith(path, this.items.length);
      if (older) {
        const stored = this.stored(older).get(path)!;
        stored.after = encode(stored.after, change.before);
      }
    }
    this.items.push(step);
  }

  pop(): S | undefined {
    const step = this.items.pop();
    if (!step) return undefined;
    for (const [path, change] of step.texts) {
      const older = this.newestWith(path, this.items.length);
      if (older) {
        const stored = this.stored(older).get(path)!;
        stored.after = decode(stored.after, change.before);
      }
    }
    const top = this.items.at(-1);
    if (top) for (const change of this.stored(top).values()) change.before = decode(change.before, change.after);
    return step;
  }

  shift() {
    this.items.shift();
  }

  clear() {
    this.items = [];
  }

  footprint(): number {
    let total = 0;
    for (const step of this.items) for (const change of this.stored(step).values()) total += size(change.before) + size(change.after);
    return total;
  }
}
