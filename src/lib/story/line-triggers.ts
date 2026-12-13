// What starts a list on an empty line: "@" opens the speaker list, "/" the
// command list. Chinese and Japanese input methods type the full-width forms
// (＠ and ／) and often type them through a composition, so the trigger is
// read from what the line holds once the input method has committed, not
// from the key pressed. No React: node tests run it.

export type LineTrigger = "@" | "/";

const forms: Record<string, LineTrigger> = {"@": "@", "＠": "@", "/": "/", "／": "/"};

/** The trigger a key press is (the full-width keys too), or null. */
export function keyTrigger(key: string): LineTrigger | null {
  return forms[key] ?? null;
}

/**
 * The trigger the line became, when it was empty before and now holds only
 * "@", "＠", "/" or "／" (after an input method commits); null otherwise, and
 * always null while a composition is still open.
 */
export function typedTrigger(previous: string, next: string, composing = false): LineTrigger | null {
  if (composing || previous !== "") return null;
  return forms[next] ?? null;
}

/**
 * At `compositionend`: the trigger and the query typed after it, when the line
 * was empty before the composition began and the committed text starts with
 * "@", "＠", "/" or "／" (Bopomofo holds "＠小" in one composition: the speaker
 * list opens searching "小"). The look-alikes some input methods type for the
 * "/" key (Japanese "・", Bopomofo "ㄥ") are text, never triggers: those
 * authors use the shortcuts or the hint buttons.
 */
export function composedTrigger(before: string, committed: string): {trigger: LineTrigger; query: string} | null {
  if (before !== "" || committed === "") return null;
  const trigger = forms[committed[0]!];
  if (!trigger) return null;
  const query = committed.slice(1);
  // "@name text" is a line of dialogue already, not a search.
  if (/\s/u.test(query)) return null;
  return {trigger, query};
}

/**
 * A line that already starts with "/" or "@" (the "+" button and the insert
 * shortcuts type it for the author) and now starts with two of them: the
 * author typed the trigger again (or an input method's ／ or ＠, or pasted
 * "/地圖"). One is dropped, so "/" then "/地圖" searches "地圖" rather than
 * "/地圖". `caret` (where it was after the change) moves back with the text.
 * Null when there is nothing to drop (a line that held two already stays).
 */
export function collapseTrigger(previous: string, next: string, caret = next.length): {text: string; caret: number} | null {
  const trigger = forms[previous[0] ?? ""];
  if (!trigger || forms[previous[1] ?? ""] === trigger) return null;
  if (forms[next[0] ?? ""] !== trigger || forms[next[1] ?? ""] !== trigger) return null;
  return {text: `${next[0]}${next.slice(2)}`, caret: Math.max(1, caret - 1)};
}

/** A line that holds only "/" or "@" (or ／, ＠): a list opened with nothing typed after it yet. */
export function bareTrigger(text: string): boolean {
  return text.length === 1 && forms[text] !== undefined;
}

/**
 * The input-method-independent keys for the two lists (event.code, so they
 * work while a Chinese or Japanese input method is on and on any layout):
 * Ctrl+Shift+Space the command list (beside Ctrl+Space, which input methods
 * and macOS take for switching input), Ctrl+Shift+2 the speaker list (the "@"
 * key of a US layout). ⌘ in place of Ctrl on macOS.
 */
export const triggerShortcuts: Record<LineTrigger, string> = {"/": "mod+shift+space", "@": "mod+shift+2"};

/** The list a key press asks for with those shortcuts (mod: Ctrl, or ⌘ on macOS), or null. */
export function shortcutTrigger(event: {code: string; mod: boolean; shiftKey: boolean; altKey: boolean}): LineTrigger | null {
  if (!event.mod || !event.shiftKey || event.altKey) return null;
  if (event.code === "Space") return "/";
  if (event.code === "Digit2") return "@";
  return null;
}

/**
 * The name being searched in the speaker list while the line is "@" and a
 * name, or null once it is more (a space after the name: the line's text).
 * A space right after "@" ("@ 湊") still searches: the engine reads
 * `@ 湊 text` as `@湊 text`, so the list stays open while the name is typed.
 */
export function speakerQuery(text: string): string | null {
  return /^@[ 　]*(\S*)$/u.exec(text)?.[1] ?? null;
}
