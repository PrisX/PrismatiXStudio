import type {AssetCategory} from "@/lib/story/catalog";
import {parseStoryText} from "@/lib/story/parse";
import {isStoryMusicProblem, storyMusicTracks} from "@/lib/story/sdk/story-music.js";

// Every place a Story names a media file, with the exact column of the value
// so a rename can rewrite that token and nothing else. Mirrors which
// arguments compileStory resolves as Story assets (story.ts resolveResource).
// Pure: runs in a worker for large projects.

export interface StoryRef {
  /** Absolute path of the Story file. */
  file: string;
  /** 1-based line. */
  line: number;
  category: AssetCategory | null;
  /** The value as it means (quotes removed). */
  written: string;
  /** The value as it appears in the line (quotes kept). */
  raw: string;
  /** Column range of `raw` in the line (0-based, end exclusive). */
  start: number;
  end: number;
  /** Which argument: asset, rule, intro, voice, image, font. */
  field: string;
  /** The line, trimmed and shortened, for previews. */
  text: string;
}

interface Token {
  text: string;
  start: number;
}

/** Splits like args.tokenize, keeping where each token starts. */
function tokens(value: string, offset: number): Token[] {
  const result: Token[] = [];
  let index = 0;
  while (index < value.length) {
    while (index < value.length && /[ \t\r\n]/u.test(value[index]!)) index += 1;
    if (index >= value.length) break;
    const start = index;
    let quote = "";
    let escaped = false;
    let square = 0;
    let object = 0;
    while (index < value.length) {
      const character = value[index]!;
      if (escaped) escaped = false;
      else if (character === "\\" && quote !== "") escaped = true;
      else if (quote !== "") {
        if (character === quote) quote = "";
      } else if (character === "\"" || character === "'") quote = character;
      else if (character === "[") square += 1;
      else if (character === "]") square -= 1;
      else if (character === "{") object += 1;
      else if (character === "}") object -= 1;
      else if (/[ \t\r\n]/u.test(character) && square <= 0 && object <= 0) break;
      index += 1;
    }
    result.push({text: value.slice(start, index), start: start + offset});
  }
  return result;
}

function decode(raw: string): string {
  if (raw.length >= 2 && raw.startsWith("\"") && raw.endsWith("\"")) {
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  }
  if (raw.length >= 2 && raw.startsWith("'") && raw.endsWith("'")) return raw.slice(1, -1).replace(/\\'/gu, "'").replace(/\\\\/gu, "\\");
  return raw;
}

interface Arg {
  name?: string;
  raw: string;
  /** Column of the raw value. */
  start: number;
}

function args(list: Token[]): Arg[] {
  return list.map((token) => {
    const equals = token.text.indexOf("=");
    return equals > 0
      ? {name: token.text.slice(0, equals), raw: token.text.slice(equals + 1), start: token.start + equals + 1}
      : {raw: token.text, start: token.start};
  });
}

/** Which arguments of a command name media, as [field, category, how to find it]. */
type Pick = {field: string; category: AssetCategory | null; named: string[]; positional?: number};

const commandAssets: Record<string, Pick[]> = {
  bg: [{field: "asset", category: "bg", named: ["asset"], positional: 0}, {field: "rule", category: "rule", named: ["rule"]}],
  image: [{field: "asset", category: "bg", named: ["asset"], positional: 1}],
  transition: [{field: "rule", category: "rule", named: ["rule"]}],
  show: [{field: "asset", category: "sprite", named: ["asset", "sprite"]}, {field: "rule", category: "rule", named: ["rule"]}],
  // `[bgm opening then theme]`: every track is music (musicRefs reads them as the SDK does).
  bgm: [],
  "bgm.queue": [],
  hide: [{field: "rule", category: "rule", named: ["rule"]}],
  face: [{field: "rule", category: "rule", named: ["rule"]}],
  se: [{field: "asset", category: "se", named: ["asset"], positional: 0}],
  voice: [{field: "asset", category: "voice", named: ["asset"], positional: 0}],
  ambience: [{field: "asset", category: "ambience", named: ["asset"], positional: 0}],
  video: [{field: "asset", category: "video", named: ["asset"], positional: 0}],
  credits: [{field: "font", category: null, named: ["font"]}],
};

function usable(value: string): boolean {
  return value.length > 0 && !value.includes("{") && !value.startsWith("$");
}

function commandRefs(line: string, lineNumber: number, file: string, out: StoryRef[]) {
  const open = line.indexOf("[");
  if (open < 0) return;
  const trimmedEnd = line.trimEnd();
  const close = trimmedEnd.endsWith("]") ? trimmedEnd.length - 1 : trimmedEnd.length;
  const list = tokens(line.slice(open + 1, close), open + 1);
  const name = list[0]?.text;
  if (!name) return;
  const picks = commandAssets[name];
  if (!picks) return;
  const parsed = args(list.slice(1));
  const positionals = parsed.filter((arg) => arg.name === undefined);
  const text = line.trim().slice(0, 200);
  if (name === "bgm" || name === "bgm.queue") {
    // The tracks as the SDK reads them (storyMusicTracks): the words joined by `then`, however many.
    const words = positionals.map((arg) => decode(arg.raw));
    const tracks = words.length === 0 ? [] : storyMusicTracks(words, "bgm");
    const named = parsed.find((arg) => arg.name === "asset");
    const music = isStoryMusicProblem(tracks) ? positionals.filter((arg) => decode(arg.raw) !== "then")
      : positionals.filter((_, index) => words[index] !== "then" && tracks.includes(words[index]!));
    for (const arg of named ? [named, ...music] : music) {
      const written = decode(arg.raw);
      if (usable(written)) out.push({file, line: lineNumber, category: "bgm", written, raw: arg.raw, start: arg.start, end: arg.start + arg.raw.length, field: "asset", text});
    }
    return;
  }
  for (const pick of picks) {
    let arg = parsed.find((item) => item.name !== undefined && pick.named.includes(item.name));
    if (!arg && pick.positional !== undefined) arg = positionals[pick.positional];
    if (!arg) continue;
    const written = decode(arg.raw);
    if (!usable(written)) continue;
    out.push({file, line: lineNumber, category: pick.category, written, raw: arg.raw, start: arg.start, end: arg.start + arg.raw.length, field: pick.field, text});
  }
}

const speakerTerminators = new Set(["[", "「", "『", "（", "(", "“"]);

function dialogueRefs(line: string, lineNumber: number, file: string, out: StoryRef[]) {
  const at = line.indexOf("@");
  if (at < 0) return;
  let cursor = at + 1;
  while (cursor < line.length && /\s/u.test(line[cursor]!)) cursor += 1;
  if (line[cursor] === "\"") {
    cursor += 1;
    while (cursor < line.length && line[cursor] !== "\"") cursor += line[cursor] === "\\" ? 2 : 1;
    cursor += 1;
  } else {
    while (cursor < line.length && !/\s/u.test(line[cursor]!) && !speakerTerminators.has(line[cursor]!)) cursor += 1;
  }
  if (line[cursor] !== "[") return;
  let depth = 0;
  let end = cursor;
  let quote = "";
  for (; end < line.length; end += 1) {
    const character = line[end]!;
    if (quote) {
      if (character === "\\") end += 1;
      else if (character === quote) quote = "";
    } else if (character === "\"" || character === "'") quote = character;
    else if (character === "[") depth += 1;
    else if (character === "]" && --depth === 0) break;
  }
  if (end >= line.length) return;
  const parsed = args(tokens(line.slice(cursor + 1, end), cursor + 1));
  const voice = parsed.find((arg) => arg.name === "voice");
  if (!voice) return;
  const written = decode(voice.raw);
  if (!usable(written)) return;
  out.push({
    file, line: lineNumber, category: "voice", written, raw: voice.raw, start: voice.start, end: voice.start + voice.raw.length,
    field: "voice", text: line.trim().slice(0, 200),
  });
}

/** All media references in one Story file. */
export function extractStoryRefs(file: string, source: string): StoryRef[] {
  const model = parseStoryText(source);
  const out: StoryRef[] = [];
  let line = 1;
  for (const block of model.blocks) {
    switch (block.kind) {
      case "command":
        commandRefs(block.lines[0]!, line, file, out);
        break;
      case "dialogue":
        dialogueRefs(block.lines[0]!, line, file, out);
        break;
      case "credits": {
        commandRefs(block.lines[0]!, line, file, out);
        block.body.forEach((bodyLine, index) => {
          const match = /^(\s*\[image\s+)(.+?)\s*\]\s*$/u.exec(bodyLine);
          if (!match) return;
          const raw = match[2]!;
          const written = decode(raw);
          if (!usable(written)) return;
          const start = match[1]!.length;
          out.push({file, line: line + 1 + index, category: "bg", written, raw, start, end: start + raw.length, field: "image", text: bodyLine.trim().slice(0, 200)});
        });
        break;
      }
      case "macro":
        block.body.forEach((bodyLine, index) => {
          const trimmed = bodyLine.trim();
          if (trimmed.startsWith("[")) commandRefs(bodyLine, line + 1 + index, file, out);
          else if (trimmed.startsWith("@")) dialogueRefs(bodyLine, line + 1 + index, file, out);
        });
        break;
      default:
        break;
    }
    line += block.lines.length;
  }
  return out;
}

const BOM = String.fromCharCode(0xfeff);

/** Replaces values at known columns; skips (and reports) any that no longer match. */
export function applyRefEdits(source: string, edits: readonly {line: number; start: number; end: number; raw: string; next: string}[]): {text: string; applied: number; skipped: number} {
  const bom = source.startsWith(BOM);
  const parts = (bom ? source.slice(1) : source).split(/(\r?\n)/u);
  // parts alternates line, separator, line...; line n is parts[(n-1)*2].
  const byLine = new Map<number, (typeof edits)[number][]>();
  for (const edit of edits) byLine.set(edit.line, [...(byLine.get(edit.line) ?? []), edit]);
  let applied = 0;
  let skipped = 0;
  for (const [line, list] of byLine) {
    const index = (line - 1) * 2;
    let text = parts[index];
    if (text === undefined) {
      skipped += list.length;
      continue;
    }
    for (const edit of [...list].sort((a, b) => b.start - a.start)) {
      if (text.slice(edit.start, edit.end) !== edit.raw) {
        skipped += 1;
        continue;
      }
      text = `${text.slice(0, edit.start)}${edit.next}${text.slice(edit.end)}`;
      applied += 1;
    }
    parts[index] = text;
  }
  return {text: `${bom ? BOM : ""}${parts.join("")}`, applied, skipped};
}

/** Writes a value back with the quoting style the author used. */
export function encodeLike(previousRaw: string, value: string): string {
  if (previousRaw.startsWith("\"")) return JSON.stringify(value);
  if (previousRaw.startsWith("'")) return `'${value.replace(/\\/gu, "\\\\").replace(/'/gu, "\\'")}'`;
  if (value.length === 0) return "\"\"";
  return /[\s"'\]\[{}]/u.test(value) ? JSON.stringify(value) : value;
}

/** String literals in UI code that point into the project (`"Assets/UI/title"`). */
export function extractCodeLiterals(source: string): string[] {
  const found = new Set<string>();
  const pattern = /["'`]((?:Assets|Content)\/[^"'`\n$]{1,300})["'`]/gu;
  for (const match of source.matchAll(pattern)) found.add(match[1]!.replace(/\/+$/u, ""));
  return [...found];
}

export interface PortraitInfo {
  width?: number;
  height?: number;
  layers: {path: string; x?: number; y?: number; width?: number; height?: number}[];
}

export function parsePortrait(source: string): PortraitInfo | null {
  try {
    const value = JSON.parse(source) as {width?: number; height?: number; layers?: {path?: unknown; x?: number; y?: number; width?: number; height?: number}[]};
    const layers = (value.layers ?? []).filter((layer) => typeof layer.path === "string").map((layer) => ({
      path: String(layer.path).replaceAll("\\", "/"), x: layer.x, y: layer.y, width: layer.width, height: layer.height,
    }));
    return {width: value.width, height: value.height, layers};
  } catch {
    return null;
  }
}
