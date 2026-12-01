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
