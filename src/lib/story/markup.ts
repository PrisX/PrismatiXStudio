// Inline text markup inside dialogue and narration: style tags ([b], [u], [s],
// [size=150%], [color=#..], [font=..], [ruby=..]), links ([link=tips:x]),
// conditional text ([if x > 3]…[else]…[/if]), typewriter and click-wait tags
// ([w 500ms], [w], [nw], [extend], [speed 50%], [nowait]), [br], `{…}` values
// (a variable or a calculation in any script) and the escapes `[[` and `{{`.
// The tokenizer never drops a character: joining every token's `raw` returns
// the input.

export type InlineTagName =
  | "b" | "i" | "u" | "s" | "br" | "size" | "color" | "font" | "ruby" | "link"
  | "w" | "speed" | "nowait" | "nw" | "extend" | "if" | "else"
  /** A text effect that moves each glyph: the engine's `[wave]` and `[shake]`, an extension's `textTags`. Its value is the tag's name and arguments (`wave amp=6`). */
  | "fx";

export type MarkupToken =
  | {type: "text"; raw: string; start: number; end: number}
  | {type: "tag"; raw: string; start: number; end: number; name: InlineTagName; close: boolean; value?: string}
  /** Bracketed text the Player hides (PXSTORY1180). */
  | {type: "unknown"; raw: string; start: number; end: number}
  /** `{…}`: a variable or a calculation; `name` is what is inside the braces, trimmed. */
  | {type: "var"; raw: string; start: number; end: number; name: string}
  /** `[[` or `{{`: one `[` or `{` shown as text. */
  | {type: "escape"; raw: string; start: number; end: number; char: "[" | "{"};

const tagPattern = /^(\/)?(b|i|u|s|br|size|color|font|ruby|link|w|speed|nowait|nw|extend|if|else)(?:(=|[ \t]+)(.*))?$/su;
const valueTags = new Set(["size", "color", "font", "ruby", "link"]);
/** Tags written with a space before their value; `[w]` alone waits for a click. */
const spaceTags = new Set(["w", "speed", "if"]);
/** Tags that close with `[/name]`. */
export const closingTags = new Set<InlineTagName>(["b", "i", "u", "s", "size", "color", "font", "ruby", "link", "speed", "nowait", "if", "fx"]);

// Text effects ------------------------------------------------------------------------------

export interface TextEffect {
  name: string;
  /** An extension's tag: its manifest's displayName. */
  label?: string;
  /** The .pxextension that declares it; absent for the engine's own. */
  extension?: string;
  /** Its parameters (numbers), with their defaults and ranges. */
  parameters?: {name: string; default?: number; range?: {minimum?: number; maximum?: number}}[];
}

/** The engine's own text effects (story-reference "Inline text styles"). `[shake]` opening a line is the screen-shake command. */
export const engineTextEffects: readonly TextEffect[] = [
  {name: "wave", parameters: [{name: "amp", default: 4}, {name: "speed", default: 1}, {name: "spread", default: 0.5}]},
  {name: "shake", parameters: [{name: "amp", default: 2}, {name: "speed", default: 18}]},
];
let extensionEffects: readonly TextEffect[] = [];
let effectNames = new Set(engineTextEffects.map((effect) => effect.name));
let effectsVersion = 0;
const effectListeners = new Set<() => void>();

/** The project's registered extensions' text tags (manifest `textTags`). */
export function setExtensionTextEffects(effects: readonly TextEffect[]): void {
  if (JSON.stringify(effects) === JSON.stringify(extensionEffects)) return;
  extensionEffects = effects;
  effectNames = new Set([...engineTextEffects, ...effects].map((effect) => effect.name));
  effectsVersion += 1;
  for (const listener of effectListeners) listener();
}

/** Every text effect a line can use: the engine's, then the extensions'. */
export function textEffects(): readonly TextEffect[] {
  return [...engineTextEffects, ...extensionEffects];
}

/** For re-rendering when the extensions' text effects change. */
export function subscribeTextEffects(listener: () => void): () => void {
  effectListeners.add(listener);
  return () => effectListeners.delete(listener);
}

export function textEffectsVersion(): number {
  return effectsVersion;
}

/** The effect's name in an `fx` tag's value (`wave amp=6` → wave). */
export function effectName(value: string | undefined): string {
  return value?.trim().split(/[ \t]+/u)[0] ?? "";
}

/** Whether a line may open with this effect and stay text: only `[wave]` (`[shake]` and an extension's tag start a command). */
export function effectMayLeadLine(name: string): boolean {
  return name === "wave";
}

const effectPattern = /^(\/)?([a-z][a-z0-9-]{0,31})(?:[ \t]+(.*))?$/su;

function readTag(inside: string): {name: InlineTagName; close: boolean; value?: string} | undefined {
  const match = tagPattern.exec(inside);
  if (!match) {
    const effect = effectPattern.exec(inside);
    if (!effect || !effectNames.has(effect[2]!)) return undefined;
    if (effect[1] === "/") return effect[3] === undefined ? {name: "fx", close: true, value: effect[2]} : undefined;
    return {name: "fx", close: false, value: effect[3]?.trim() ? `${effect[2]} ${effect[3].trim()}` : effect[2]};
  }
  const close = match[1] === "/";
  const name = match[2] as InlineTagName;
  const separator = match[3];
  const value = match[4];
  if (close) return separator === undefined && closingTags.has(name) ? {name, close} : undefined;
  if (valueTags.has(name)) return separator === "=" && value !== undefined ? {name, close, value} : undefined;
  if (spaceTags.has(name)) {
    if (separator === undefined) return name === "w" ? {name, close} : undefined;
    return separator !== "=" && value?.trim() ? {name, close, value: value.trim()} : undefined;
  }
  return separator === undefined ? {name, close} : undefined;
}

export function tokenizeMarkup(text: string): MarkupToken[] {
  const tokens: MarkupToken[] = [];
  let textStart = 0;
  const flush = (end: number) => {
    if (end > textStart) tokens.push({type: "text", raw: text.slice(textStart, end), start: textStart, end});
  };
  let index = 0;
  while (index < text.length) {
    const character = text[index]!;
    if ((character === "[" || character === "{") && text[index + 1] === character) {
      flush(index);
      tokens.push({type: "escape", raw: character + character, start: index, end: index + 2, char: character});
      index += 2;
      textStart = index;
      continue;
    }
    if (character === "[") {
      const close = text.indexOf("]", index + 1);
      const newline = text.indexOf("\n", index + 1);
      if (close > index && (newline < 0 || newline > close)) {
        flush(index);
        const raw = text.slice(index, close + 1);
        const tag = readTag(raw.slice(1, -1));
        tokens.push(tag ? {type: "tag", raw, start: index, end: close + 1, ...tag} : {type: "unknown", raw, start: index, end: close + 1});
        index = close + 1;
        textStart = index;
        continue;
      }
    } else if (character === "{") {
      const close = text.indexOf("}", index + 1);
      const newline = text.indexOf("\n", index + 1);
      const inside = close > index ? text.slice(index + 1, close) : "";
      if (close > index && (newline < 0 || newline > close) && inside.trim() !== "" && !inside.includes("{")) {
        flush(index);
        tokens.push({type: "var", raw: text.slice(index, close + 1), start: index, end: close + 1, name: inside.trim()});
        index = close + 1;
        textStart = index;
        continue;
      }
    }
    index += 1;
  }
  flush(text.length);
  return tokens;
}

/** Text as the player reads it: tags removed, ruby keeps its base, [br] a line break, escapes one character. */
export function plainText(text: string): string {
  return tokenizeMarkup(text).map((token) => (
    token.type === "text" ? token.raw
      : token.type === "escape" ? token.char
      : token.type === "tag" && token.name === "br" ? "\n"
      : token.type === "var" ? token.raw : "")).join("");
}

export interface StyledRun {
  kind: "text" | "var" | "pause" | "speed" | "nowait" | "break" | "unknown" | "ruby"
    /** `[w]`: a click wait inside the line. */
    | "click"
    /** `[nw]`: the line goes on by itself once shown. */
    | "flow"
    /** `[extend]`: the line goes on in the message on screen. */
    | "extend"
    /** `[if …]`, `[else]`, `[/if]`: where conditional text starts, turns and ends. */
    | "if" | "else" | "endif";
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Inside `[link=…]`: its target. */
  link?: string;
  /** Relative size, 1 = normal. */
  scale?: number;
  color?: string;
  font?: string;
  /** For ruby runs: the reading. */
  reading?: string;
  /** Raw tag value for pause/speed tokens, the condition for `if`. */
  value?: string;
  /** Inside [nowait] or [speed]. */
  timed?: boolean;
  /** Inside a text effect (`[wave]`): its name. */
  effect?: string;
  /** Offset in the source text where this run's characters start. */
  start: number;
  /** Offset in the source text right after the run (tags included). */
  end: number;
}

/** Splits text into styled runs for display (no tags shown as text). */
export function styledRuns(text: string): StyledRun[] {
  const runs: StyledRun[] = [];
  const stack: {name: InlineTagName; value?: string}[] = [];
  let ruby: {reading: string; base: string; start: number} | null = null;
  const state = () => {
    const style: Omit<StyledRun, "kind" | "text" | "start" | "end"> = {};
    let scale = 1;
    for (const item of stack) {
      if (item.name === "b") style.bold = true;
      else if (item.name === "i") style.italic = true;
      else if (item.name === "u") style.underline = true;
      else if (item.name === "s") style.strike = true;
      else if (item.name === "link") style.link = item.value;
      else if (item.name === "color") style.color = item.value;
      else if (item.name === "font") style.font = item.value;
      else if (item.name === "speed" || item.name === "nowait") style.timed = true;
      else if (item.name === "fx") style.effect = effectName(item.value);
      else if (item.name === "size" && item.value) {
        const percent = /^(\d+(?:\.\d+)?)%$/u.exec(item.value);
        if (percent) scale *= Number(percent[1]) / 100;
        else if (/^\d+$/u.test(item.value)) scale = Number(item.value) / 32;
      }
    }
    if (scale !== 1) style.scale = scale;
    return style;
  };
  const pop = (name: InlineTagName) => {
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      if (stack[index]!.name === name) {
        stack.splice(index, 1);
        return;
      }
    }
  };
  for (const token of tokenizeMarkup(text)) {
    const at = {start: token.start, end: token.end};
    if (ruby) {
      if (token.type === "tag" && token.name === "ruby" && token.close) {
        runs.push({kind: "ruby", text: ruby.base, reading: ruby.reading, ...state(), start: ruby.start, end: token.end});
        ruby = null;
      } else ruby.base += token.type === "text" ? token.raw : token.type === "escape" ? token.char : "";
      continue;
    }
    if (token.type === "text") runs.push({kind: "text", text: token.raw, ...state(), ...at});
    else if (token.type === "escape") runs.push({kind: "text", text: token.char, ...state(), ...at});
    else if (token.type === "var") runs.push({kind: "var", text: token.name, ...state(), ...at});
    else if (token.type === "unknown") runs.push({kind: "unknown", text: token.raw, ...at});
    else if (token.name === "br") runs.push({kind: "break", text: "\n", ...at});
    else if (token.name === "w") runs.push(token.value ? {kind: "pause", text: "", value: token.value, ...at} : {kind: "click", text: "", ...at});
    else if (token.name === "nw") runs.push({kind: "flow", text: "", ...at});
    else if (token.name === "extend") runs.push({kind: "extend", text: "", ...at});
    else if (token.name === "else") runs.push({kind: "else", text: "", ...at});
    else if (token.name === "if") runs.push(token.close ? {kind: "endif", text: "", ...at} : {kind: "if", text: "", value: token.value, ...at});
    else if (token.name === "ruby" && !token.close) ruby = {reading: token.value ?? "", base: "", start: token.end};
    else if (token.close) pop(token.name);
    else {
      if (token.name === "speed") runs.push({kind: "speed", text: "", value: token.value, ...at});
      if (token.name === "nowait") runs.push({kind: "nowait", text: "", ...at});
      stack.push({name: token.name, value: token.value});
    }
  }
  if (ruby) runs.push({kind: "text", text: ruby.base, ...state(), start: ruby.start, end: text.length});
  return runs;
}

// Whole marks -------------------------------------------------------------------------------

/** The tag that closes `open` (the same name, nested pairs counted), or -1. */
function partnerOf(tokens: readonly MarkupToken[], at: number): number {
  const token = tokens[at];
  if (token?.type !== "tag" || !closingTags.has(token.name)) return -1;
  let depth = 0;
  const step = token.close ? -1 : 1;
  for (let index = at; index >= 0 && index < tokens.length; index += step) {
    const other = tokens[index]!;
    if (other.type !== "tag" || other.name !== token.name) continue;
    if (token.name === "fx" && effectName(other.value) !== effectName(token.value)) continue;
    depth += other.close === token.close ? 1 : -1;
    if (depth === 0) return index;
  }
  return -1;
}

/**
 * Backspace right after a mark in the text (a tag, a `{…}` value or an
 * escape): the whole mark goes at once, never half of it. A tag that comes
 * in a pair takes its partner with it (and an `[if]` its `[else]`), keeping
 * the text between, so deleting can never leave a tag unclosed. Null when the
 * caret is not right after a mark (an ordinary Backspace).
 */
export function deleteMarkBefore(text: string, caret: number): {text: string; caret: number} | null {
  const tokens = tokenizeMarkup(text);
  const at = tokens.findIndex((token) => token.end === caret && token.type !== "text" && token.type !== "unknown");
  if (at < 0) return null;
  const token = tokens[at]!;
  const remove: {start: number; end: number}[] = [{start: token.start, end: token.end}];
  if (token.type === "tag" && closingTags.has(token.name)) {
    const partner = partnerOf(tokens, at);
    if (partner >= 0) {
      remove.push({start: tokens[partner]!.start, end: tokens[partner]!.end});
      if (token.name === "if") {
        const [from, to] = [Math.min(at, partner), Math.max(at, partner)];
        let depth = 0;
        for (let index = from + 1; index < to; index += 1) {
          const inner = tokens[index]!;
          if (inner.type !== "tag") continue;
          if (inner.name === "if") depth += inner.close ? -1 : 1;
          else if (inner.name === "else" && depth === 0) remove.push({start: inner.start, end: inner.end});
        }
      }
    }
  }
  // An [else] alone goes by itself: its condition's text then shows only while it holds.
  remove.sort((a, b) => b.start - a.start);
  let next = text;
  let place = caret;
  for (const part of remove) {
    next = next.slice(0, part.start) + next.slice(part.end);
    if (part.start < place) place -= Math.min(place, part.end) - part.start;
  }
  return {text: next, caret: place};
}

/** Where the line's text starts after an `[extend]` that opens it, and whether it ends in `[nw]`. */
export function lineFlow(text: string): {extend: boolean; noWait: boolean} {
  const tokens = tokenizeMarkup(text);
  const first = tokens[0];
  const last = [...tokens].reverse().find((token) => token.type !== "text" || token.raw.trim() !== "");
  return {
    extend: first?.type === "tag" && first.name === "extend",
    noWait: last?.type === "tag" && last.name === "nw",
  };
}

/** Turns `[extend]` at the start of the line on or off. */
export function setExtend(text: string, on: boolean): string {
  const now = lineFlow(text).extend;
  if (now === on) return text;
  return on ? `[extend]${text}` : text.replace(/^\[extend\]/u, "");
}

/** Turns `[nw]` at the end of the line on or off. */
export function setNoWait(text: string, on: boolean): string {
  const now = lineFlow(text).noWait;
  if (now === on) return text;
  return on ? `${text.replace(/\s+$/u, "")}[nw]` : text.replace(/\[nw\](\s*)$/u, "$1");
}

/**
 * Whether `[w]` may go at `caret`: inside the line's text, never at its very
 * start (a line holding only a wait is a bare wait row) or inside a tag.
 */
export function canWaitAt(text: string, caret: number): boolean {
  const tokens = tokenizeMarkup(text);
  if (tokens.some((token) => token.type !== "text" && token.start < caret && caret < token.end)) return false;
  return plainText(text.slice(0, caret)).trim() !== "";
}

/** Wraps `text[start..end]` in an open and close tag; returns the new text and selection. */
export function wrapRange(text: string, start: number, end: number, open: string, close: string): {text: string; start: number; end: number} {
  const before = text.slice(0, start);
  const middle = text.slice(start, end);
  const after = text.slice(end);
  // Unwrap when the selection is exactly wrapped already.
  if (before.endsWith(open) && after.startsWith(close)) {
    return {
      text: before.slice(0, -open.length) + middle + after.slice(close.length),
      start: start - open.length,
      end: end - open.length,
    };
  }
  if (middle.startsWith(open) && middle.endsWith(close) && middle.length >= open.length + close.length) {
    const inner = middle.slice(open.length, middle.length - close.length);
    return {text: before + inner + after, start, end: start + inner.length};
  }
  return {text: before + open + middle + close + after, start: start + open.length, end: end + open.length};
}

/** Inserts `value` at `start..end`, returning the caret after it. */
export function insertAt(text: string, start: number, end: number, value: string): {text: string; caret: number} {
  return {text: text.slice(0, start) + value + text.slice(end), caret: start + value.length};
}
