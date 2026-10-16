// Story text as the player reads it. Kept free of React so the storyboard
// interpreter (and its Node checks) can share it with StageView.

/** Text as the player reads it: style tags removed, ruby shown as its base. */
export function stripMarkup(text: string): string {
  return text
    .replace(/\[ruby=([^\]]*)\](.*?)\[\/ruby\]/gu, "$2")
    .replace(/\[(?:\/?(?:b|i|nowait|speed|size|color|font)(?:[= ][^\]]*)?|br|w [^\]]*)\]/gu, (tag) => (tag === "[br]" ? "\n" : ""));
}

/** Total of the `[w 500ms]` / `[w 1.5s]` pauses inside a line, in ms. */
export function inlineWaitMs(text: string): number {
  let total = 0;
  for (const match of text.matchAll(/\[w ([\d.]+)(ms|s)?\]/gu)) {
    const amount = Number(match[1]);
    if (Number.isFinite(amount)) total += match[2] === "s" ? amount * 1000 : amount;
  }
  return total;
}

/** `{name}` placeholders filled from the current variables, as the Player does. */
export function interpolate(text: string, lookup: (name: string) => string | undefined): string {
  return text.replace(/\{([A-Za-z_][A-Za-z0-9_.-]*)\}/gu, (match, name: string) => lookup(name) ?? match);
}
