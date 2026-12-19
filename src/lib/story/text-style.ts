import {effectName, tokenizeMarkup, type InlineTagName} from "./markup.ts";

// Whole-line and selection text styles over the inline markup: colour, size,
// reveal speed, bold, italic, underline, strikethrough and no-wait. A style "applies to the whole line"
// when the line is wrapped in its tag from the first character to the last
// (outside or inside a 「」-style frame); styles that wrap only part of the
// text are counted, not edited. Rewrites keep every other character as it is.

export type StyleKey = "b" | "i" | "u" | "s" | "color" | "size" | "speed" | "nowait" | "fx";

export interface TextStyle {
  b?: boolean;
  i?: boolean;
  /** Underlined. */
  u?: boolean;
  /** Struck through. */
  s?: boolean;
  color?: string;
  size?: string;
  speed?: string;
  nowait?: boolean;
  /** A text effect: its name and arguments (`wave amp=6`). */
  fx?: string;
}

interface Layer {
  name: InlineTagName;
  value?: string;
}

/** Tags that style a run of text (ruby, pauses and line breaks are not layers). */
const layerTags = new Set<InlineTagName>(["b", "i", "u", "s", "color", "size", "speed", "nowait", "font", "fx"]);
const frames: Record<string, string> = {"「": "」", "『": "』", "（": "）", "(": ")", "“": "”"};

export function openTag(layer: Layer): string {
  if (layer.name === "color" || layer.name === "size" || layer.name === "font") return `[${layer.name}=${layer.value ?? ""}]`;
  if (layer.name === "speed") return `[speed ${layer.value ?? "100%"}]`;
  if (layer.name === "fx") return `[${layer.value ?? ""}]`;
  return `[${layer.name}]`;
}

export function closeTag(layer: Layer): string {
  return layer.name === "fx" ? `[/${effectName(layer.value)}]` : `[/${layer.name}]`;
}

/** The same tag: one name, and for a text effect the same effect. */
function sameTag(a: {name: InlineTagName; value?: string}, b: {name: InlineTagName; value?: string}): boolean {
  return a.name === b.name && (a.name !== "fx" || effectName(a.value) === effectName(b.value));
}

/** Peels tags that wrap the whole of `text` (an unclosed tag lasts to the end, so it counts). */
function peel(text: string, unclosed = true): {layers: Layer[]; core: string; start: number} {
  const layers: Layer[] = [];
  let core = text;
  let start = 0;
  for (;;) {
    const tokens = tokenizeMarkup(core);
    const first = tokens[0];
    if (!first || first.type !== "tag" || first.close || !layerTags.has(first.name)) break;
    let depth = 0;
    let match = -1;
    for (let at = 0; at < tokens.length; at += 1) {
      const token = tokens[at]!;
      if (token.type !== "tag" || !sameTag(token, first)) continue;
      depth += token.close ? -1 : 1;
      if (depth === 0) {
        match = at;
        break;
      }
    }
    const layer: Layer = {name: first.name, value: first.value};
    if (match < 0) {
      if (!unclosed) break;
      layers.push(layer);
      core = core.slice(first.end);
      start += first.end;
      continue;
    }
    const close = tokens[match]!;
    if (match !== tokens.length - 1 || close.end !== core.length) break;
    layers.push(layer);
    core = core.slice(first.end, close.start);
    start += first.end;
  }
  return {layers, core, start};
}

function styleOf(layers: readonly Layer[]): TextStyle {
  const style: TextStyle = {};
  for (const layer of layers) {
    if (layer.name === "b") style.b = true;
    else if (layer.name === "i") style.i = true;
    else if (layer.name === "u") style.u = true;
    else if (layer.name === "s") style.s = true;
    else if (layer.name === "nowait") style.nowait = true;
    else if (layer.name === "color") style.color = layer.value;
    else if (layer.name === "size") style.size = layer.value;
    else if (layer.name === "speed") style.speed = layer.value;
    else if (layer.name === "fx") style.fx = layer.value;
  }
  return style;
}

/** Style tags inside `text` that do not wrap all of it. */
function partialCount(text: string): number {
  return tokenizeMarkup(text).filter((token) => token.type === "tag" && !token.close && layerTags.has(token.name)).length;
}

interface LineShape {
  outer: Layer[];
  frame: {open: string; close: string} | null;
  inner: Layer[];
  core: string;
}

function shape(text: string): LineShape & {start: number} {
  const outside = peel(text);
  const open = outside.core[0];
  const close = open ? frames[open] : undefined;
  // One frame around the whole line (「a」と「b」 is two quotes, not a frame).
  const body = outside.core.slice(1, -1);
  if (close && outside.core.length >= 2 && outside.core.endsWith(close) && !body.includes(open!) && !body.includes(close)) {
    const inside = peel(body);
    return {outer: outside.layers, frame: {open: open!, close}, inner: inside.layers, core: inside.core, start: outside.start + 1 + inside.start};
  }
  return {outer: outside.layers, frame: null, inner: [], core: outside.core, start: outside.start};
}

/** Where the styled text (inside the whole-line tags and frame) starts and ends. */
export function coreRange(text: string): {start: number; end: number} {
  const line = shape(text);
  return {start: line.start, end: line.start + line.core.length};
}

function wrap(core: string, layers: readonly Layer[]): string {
  let text = core;
  for (let at = layers.length - 1; at >= 0; at -= 1) text = openTag(layers[at]!) + text + closeTag(layers[at]!);
  return text;
}

/** The whole-line style and how many style tags cover only part of the line. */
export function lineStyle(text: string): {style: TextStyle; partial: number; empty: boolean} {
  const line = shape(text);
  return {style: styleOf([...line.outer, ...line.inner]), partial: partialCount(line.core), empty: line.core.trim().length === 0};
}

/** Changes one layer in a list: update its value, drop it (undefined/false), or add it innermost. */
function changeLayers(layers: Layer[][], key: StyleKey, value: string | boolean | undefined): void {
  const remove = value === undefined || value === false || value === "";
  const tagValue = typeof value === "string" ? value : undefined;
  for (const list of layers) {
    const at = list.findIndex((layer) => layer.name === key);
    if (at < 0) continue;
    if (remove) list.splice(at, 1);
    else list[at] = {name: key, value: tagValue};
    return;
  }
  if (!remove) layers[layers.length - 1]!.push({name: key, value: tagValue});
}

/** Sets one whole-line style; new tags go innermost (inside a 「」 frame). */
export function applyLineStyle(text: string, key: StyleKey, value: string | boolean | undefined): string {
  const line = shape(text);
  if (line.core.trim().length === 0) return text;
  const outer = line.outer.slice();
  const inner = line.inner.slice();
  changeLayers(line.frame ? [outer, inner] : [outer], key, value);
  const framed = line.frame ? line.frame.open + wrap(line.core, inner) + line.frame.close : wrap(line.core, inner);
  return wrap(framed, outer);
}

// Selections ---------------------------------------------------------------------------------

/** Tags directly around `start..end` (and wrapping all of the selected text), outermost first. */
function around(text: string, start: number, end: number): {layers: Layer[]; from: number; to: number; core: string} {
  const outside: Layer[] = [];
  let from = start;
  let to = end;
  const tokens = tokenizeMarkup(text);
  for (;;) {
    const open = tokens.find((token) => token.type === "tag" && token.end === from && !token.close && layerTags.has(token.name));
    const close = open && open.type === "tag" ? tokens.find((token) => token.type === "tag" && token.start === to && token.close && sameTag(token, open)) : undefined;
    if (!open || open.type !== "tag" || !close) break;
    outside.unshift({name: open.name, value: open.value});
    from = open.start;
    to = close.end;
  }
  // A tag opened inside the selection and left open runs past it: not a wrapper.
  const selected = peel(text.slice(start, end), false);
  return {layers: [...outside, ...selected.layers], from, to, core: selected.core};
}

/**
 * A selection edge inside a tag or `{variable}` moves out to the whole of it,
 * and a style tag whose other half lies outside the selection is left out of
 * it, so a new tag never crosses an existing one.
 */
export function snap(text: string, start: number, end: number): [number, number] {
  const tokens = tokenizeMarkup(text);
  for (const token of tokens) {
    if (token.type === "text") continue;
    if (token.start < start && start < token.end) start = token.start;
    if (token.start < end && end < token.end) end = token.end;
  }
  const paired = (from: number, to: number, tag: {name: InlineTagName; value?: string}, close: boolean) => {
    let depth = 0;
    for (const token of tokens) {
      if (token.type !== "tag" || !sameTag(token, tag) || token.start < from || token.end > to) continue;
      depth += token.close ? -1 : 1;
      if (close ? depth < 0 : false) return false;
    }
    return close ? true : depth <= 0;
  };
  for (let changed = true; changed && start < end;) {
    changed = false;
    // Only tags right at an edge are dropped; selected text always stays selected.
    const first = tokens.find((token) => token.start === start && token.end <= end);
    const last = tokens.find((token) => token.end === end && token.start >= start);
    if (first?.type === "tag" && layerTags.has(first.name) && !first.close && !paired(first.start, end, first, false)) {
      start = first.end;
      changed = true;
    } else if (last?.type === "tag" && layerTags.has(last.name) && last.close && !paired(start, last.end, last, true)) {
      end = last.start;
      changed = true;
    }
  }
  return [start, Math.max(start, end)];
}

export function selectionStyle(text: string, start: number, end: number): TextStyle {
  [start, end] = snap(text, start, end);
  return styleOf(around(text, start, end).layers);
}

/** Sets one style on the selected text; returns the new text and the selected text's new range. */
export function applySelectionStyle(text: string, start: number, end: number, key: StyleKey, value: string | boolean | undefined): {text: string; start: number; end: number} {
  if (start === end) return {text, start, end};
  [start, end] = snap(text, start, end);
  const found = around(text, start, end);
  const layers = found.layers.slice();
  changeLayers([layers], key, value);
  const region = wrap(found.core, layers);
  const coreStart = found.from + layers.reduce((sum, layer) => sum + openTag(layer).length, 0);
  return {
    text: text.slice(0, found.from) + region + text.slice(found.to),
    start: coreStart,
    end: coreStart + found.core.length,
  };
}

/** Percent values as the size/speed fields show them ("150%" -> 150); absolute sizes keep their unit. */
export function percentOf(value: string | undefined): {amount: number; unit: "%" | "px"} | undefined {
  if (!value) return undefined;
  const percent = /^(\d+(?:\.\d+)?)%$/u.exec(value.trim());
  if (percent) return {amount: Number(percent[1]), unit: "%"};
  if (/^\d+$/u.test(value.trim())) return {amount: Number(value.trim()), unit: "px"};
  return undefined;
}

/** Whether a line carries any style of its own (on the whole line, or on part of it). */
export function hasLineStyle(text: string): boolean {
  const {style, partial} = lineStyle(text);
  return partial > 0 || Object.values(style).some((value) => value !== undefined && value !== false);
}

/**
 * Whether the Details panel's Text style section is open: a plain line keeps it
 * closed, so a dialogue line's details are its speaker; it opens while text is
 * selected in the line, when the line already has a style, or when the author
 * opened it (remembered).
 */
export function textStyleOpen(state: {expanded: boolean; selection: boolean; styled: boolean}): boolean {
  return state.expanded || state.selection || state.styled;
}
