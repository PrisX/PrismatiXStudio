import {tokenizeMarkup, type MarkupToken} from "../../lib/story/markup.ts";

// Story text as the player reads it. Kept free of React so the storyboard
// interpreter (and its Node checks) can share it with StageView.

/**
 * Which tokens of a line show, given how its conditional text (`[if x]…
 * [else]…[/if]`) turns out: `decide` answers each condition (undefined when
 * it cannot be told here: the first part shows, as the line is written).
 */
function shownTokens(text: string, decide?: (condition: string) => boolean | undefined): MarkupToken[] {
  const out: MarkupToken[] = [];
  // One entry per open [if]: whether its current part shows.
  const stack: {showing: boolean; taken: boolean; parent: boolean}[] = [];
  const visible = () => stack.length === 0 || stack[stack.length - 1]!.showing;
  for (const token of tokenizeMarkup(text)) {
    if (token.type === "tag" && token.name === "if" && !token.close) {
      const parent = visible();
      const result = decide?.(token.value ?? "") ?? true;
      stack.push({showing: parent && result, taken: result, parent});
      continue;
    }
    if (token.type === "tag" && token.name === "else") {
      const top = stack[stack.length - 1];
      if (top) top.showing = top.parent && !top.taken;
      continue;
    }
    if (token.type === "tag" && token.name === "if" && token.close) {
      stack.pop();
      continue;
    }
    if (visible()) out.push(token);
  }
  return out;
}

/** Text as the player reads it: tags removed, ruby shown as its base, escapes as one character. */
export function stripMarkup(text: string, decide?: (condition: string) => boolean | undefined): string {
  return clickParts(text, decide).join("");
}

/** Total of the `[w 500ms]` / `[w 1.5s]` pauses inside a line, in ms. */
export function inlineWaitMs(text: string): number {
  let total = 0;
  for (const token of tokenizeMarkup(text)) {
    if (token.type !== "tag" || token.name !== "w" || !token.value) continue;
    const match = /^([\d.]+)(ms|s)?$/u.exec(token.value);
    const amount = Number(match?.[1]);
    if (match && Number.isFinite(amount)) total += match[2] === "s" ? amount * 1000 : amount;
  }
  return total;
}

/** How the line meets clicks: the `[w]` waits inside it, whether it goes on by itself (`[nw]`) or in the message on screen (`[extend]`). */
export function lineClicks(text: string): {waits: number; noWait: boolean; extend: boolean} {
  const tokens = tokenizeMarkup(text);
  const meaningful = tokens.filter((token) => token.type !== "text" || token.raw.trim() !== "");
  const last = meaningful[meaningful.length - 1];
  return {
    waits: tokens.filter((token) => token.type === "tag" && token.name === "w" && !token.value).length,
    noWait: last?.type === "tag" && last.name === "nw",
    extend: tokens[0]?.type === "tag" && tokens[0].name === "extend",
  };
}

/**
 * The parts of a line the player sees one click at a time: the text up to
 * each `[w]`, then the rest (plain text, as stripMarkup gives it).
 */
export function clickParts(text: string, decide?: (condition: string) => boolean | undefined): string[] {
  const parts: string[] = [];
  let current = "";
  for (const token of shownTokens(text, decide)) {
    if (token.type === "tag" && token.name === "w" && !token.value) {
      parts.push(current);
      current = "";
      continue;
    }
    current += token.type === "text" || token.type === "var" ? token.raw
      : token.type === "escape" ? token.char
      : token.type === "tag" && token.name === "br" ? "\n" : "";
  }
  parts.push(current);
  return parts;
}

/** `{…}` values filled from the current variables, as the Player does; what cannot be worked out here stays as written. */
export function interpolate(text: string, lookup: (expression: string) => string | undefined): string {
  return tokenizeMarkup(text).map((token) => (token.type === "var" ? lookup(token.name) ?? token.raw : token.raw)).join("");
}
