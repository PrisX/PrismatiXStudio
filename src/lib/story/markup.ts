// Inline text markup inside dialogue and narration: style tags ([b], [size=150%],
// [color=#..], [font=..], [ruby=..]), typewriter tags ([w 500ms], [speed 50%],
// [nowait]), [br] and {variable} interpolation. The tokenizer never drops a
// character: joining every token's `raw` returns the input.

export type InlineTagName = "b" | "i" | "br" | "size" | "color" | "font" | "ruby" | "w" | "speed" | "nowait";

export type MarkupToken =
  | {type: "text"; raw: string; start: number; end: number}
  | {type: "tag"; raw: string; start: number; end: number; name: InlineTagName; close: boolean; value?: string}
  /** Bracketed text the Player hides (PXSTORY1180). */
  | {type: "unknown"; raw: string; start: number; end: number}
  | {type: "var"; raw: string; start: number; end: number; name: string};

const tagPattern = /^(\/)?(b|i|br|size|color|font|ruby|w|speed|nowait)(?:(=|[ \t]+)(.*))?$/u;
const valueTags = new Set(["size", "color", "font", "ruby"]);
const spaceTags = new Set(["w", "speed"]);

function readTag(inside: string): {name: InlineTagName; close: boolean; value?: string} | undefined {
  const match = tagPattern.exec(inside);
  if (!match) return undefined;
  const close = match[1] === "/";
  const name = match[2] as InlineTagName;
  const separator = match[3];
  const value = match[4];
  if (close) return separator === undefined && name !== "br" && name !== "w" ? {name, close} : undefined;
  if (valueTags.has(name)) return separator === "=" && value !== undefined ? {name, close, value} : undefined;
  if (spaceTags.has(name)) {
    if (name === "speed" && separator === undefined) return undefined;
    return separator !== undefined && separator !== "=" && value ? {name, close, value: value.trim()} : undefined;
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
      const match = /^\{([A-Za-z_][A-Za-z0-9_.-]*)\}/u.exec(text.slice(index, index + 80));
      if (match) {
        flush(index);
        tokens.push({type: "var", raw: match[0], start: index, end: index + match[0].length, name: match[1]!});
        index += match[0].length;
        textStart = index;
        continue;
      }
    }
    index += 1;
  }
  flush(text.length);
  return tokens;
}

/** Text as the player reads it: tags removed, ruby keeps its base, [br] a line break. */
export function plainText(text: string): string {
  return tokenizeMarkup(text).map((token) => (token.type === "text" ? token.raw : token.type === "tag" && token.name === "br" ? "\n" : token.type === "var" ? token.raw : "")).join("");
}

export interface StyledRun {
  kind: "text" | "var" | "pause" | "speed" | "nowait" | "break" | "unknown" | "ruby";
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** Relative size, 1 = normal. */
  scale?: number;
  color?: string;
  font?: string;
  /** For ruby runs: the reading. */
  reading?: string;
  /** Raw tag value for pause/speed tokens. */
  value?: string;
  /** Inside [nowait] or [speed]. */
  timed?: boolean;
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
      else if (item.name === "color") style.color = item.value;
      else if (item.name === "font") style.font = item.value;
      else if (item.name === "speed" || item.name === "nowait") style.timed = true;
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
      } else ruby.base += token.type === "text" ? token.raw : "";
      continue;
    }
    if (token.type === "text") runs.push({kind: "text", text: token.raw, ...state(), ...at});
    else if (token.type === "var") runs.push({kind: "var", text: token.name, ...state(), ...at});
    else if (token.type === "unknown") runs.push({kind: "unknown", text: token.raw, ...at});
    else if (token.name === "br") runs.push({kind: "break", text: "\n", ...at});
    else if (token.name === "w") runs.push({kind: "pause", text: "", value: token.value, ...at});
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
