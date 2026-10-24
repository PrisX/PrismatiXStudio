import {formatArgs, parseArgs, tokenize} from "./args.ts";
import {
  blockId,
  type ChoiceItem,
  type ChoiceOption,
  type StoryArg,
  type StoryBlock,
  type StoryDocumentModel,
} from "./model.ts";

// Mirrors parseStory in @prismatix/authoring-sdk (story.ts) line for line, but
// keeps every source line so the document can be written back unchanged.

const identifier = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
const speakerTerminators = new Set(["[", "「", "『", "（", "(", "“"]);
const leadingTextTag = /^\[(?:\/?[bi]|br|\/(?:font|size|color|ruby)|(?:font|size|color|ruby)=[^\]]*|w [^\]]*|speed [^\]]*|\/speed|\/?nowait)\]/u;

export function isProse(trimmed: string): boolean {
  return !trimmed.startsWith(";") && !trimmed.startsWith("*") && !trimmed.startsWith("@") &&
    (!trimmed.startsWith("[") || leadingTextTag.test(trimmed));
}

export function isIdentifier(value: string): boolean {
  return identifier.test(value);
}

function continues(text: string): boolean {
  const trailing = /\\+$/u.exec(text)?.[0].length ?? 0;
  return trailing % 2 === 1;
}

function bracketLength(value: string, start: number): number | undefined {
  let depth = 0;
  let quote = "";
  let escaped = false;
  for (let index = start; index < value.length; index += 1) {
    const character = value[index]!;
    if (escaped) escaped = false;
    else if (character === "\\" && quote !== "") escaped = true;
    else if (quote !== "") {
      if (character === quote) quote = "";
    } else if (character === "\"" || character === "'") quote = character;
    else if (character === "[") depth += 1;
    else if (character === "]" && --depth === 0) return index - start + 1;
  }
  return undefined;
}

/** Reads prose starting at `index`, following `\` continuations. */
function readProse(lines: readonly string[], index: number): {text: string; end: number} {
  const first = lines[index]!.trim();
  if (!continues(first)) return {text: first, end: index};
  const parts = [first.slice(0, -1).trimEnd()];
  let end = index;
  while (continues(lines[end]!.trim()) && end + 1 < lines.length && lines[end + 1]!.trim().length > 0) {
    end += 1;
    const next = lines[end]!.trim();
    parts.push(continues(next) ? next.slice(0, -1).trimEnd() : next);
  }
  return {text: parts.join("\n"), end};
}

export interface SpeakerHead {
  speaker: string;
  options: StoryArg[] | null;
  rest: string;
  gap: string;
}

/** Splits `@name[options] text` into its parts, or undefined when malformed. */
export function parseSpeakerLine(trimmed: string): SpeakerHead | undefined {
  const body = trimmed.slice(1);
  let cursor = body.length - body.trimStart().length;
  let speaker: string;
  if (body[cursor] === "\"") {
    let end = cursor + 1;
    while (end < body.length && body[end] !== "\"") end += body[end] === "\\" ? 2 : 1;
    speaker = body.slice(cursor, end + 1);
    cursor = end + 1;
  } else {
    const begin = cursor;
    while (cursor < body.length && !/\s/u.test(body[cursor]!) && !speakerTerminators.has(body[cursor]!)) cursor += 1;
    speaker = body.slice(begin, cursor);
  }
  if (speaker.length === 0) return undefined;
  let options: StoryArg[] | null = null;
  if (body[cursor] === "[") {
    const length = bracketLength(body, cursor);
    if (length === undefined) return undefined;
    const tokenized = tokenize(body.slice(cursor + 1, cursor + length - 1));
    if (tokenized.error) return undefined;
    options = parseArgs(tokenized.tokens);
    cursor += length;
  }
  const after = body.slice(cursor);
  const rest = after.trim();
  const gap = after.length - after.trimStart().length > 0 ? " " : "";
  return {speaker, options, rest, gap};
}

function startsChoiceBlock(lines: readonly string[], from: number): boolean {
  for (let index = from; index < lines.length; index += 1) {
    const text = lines[index]!.trim();
    if (text.length === 0 || text.startsWith(";")) continue;
    return text.startsWith("-");
  }
  return false;
}

export function parseChoiceOption(line: string): ChoiceOption | undefined {
  const trimmed = line.trim();
  if (!trimmed.startsWith("-")) return undefined;
  const body = trimmed.slice(1).trimStart();
  let text: string;
  let arrow: number;
  if (body.startsWith("\"")) {
    let end = 1;
    while (end < body.length && body[end] !== "\"") end += body[end] === "\\" ? 2 : 1;
    try {
      text = JSON.parse(body.slice(0, end + 1)) as string;
    } catch {
      return undefined;
    }
    arrow = body.indexOf("->", end + 1);
    if (arrow < 0) return undefined;
  } else {
    arrow = body.indexOf("->");
    if (arrow < 0) return undefined;
    text = body.slice(0, arrow).trim();
  }
  const rest = body.slice(arrow + 2).trim();
  const condition = /(?:^|\s)if\s+(\S.*)$/u.exec(rest);
  const target = condition ? rest.slice(0, condition.index).trim() : rest;
  return {text, target, condition: condition?.[1]?.trim() ?? null};
}

export function parseStoryText(source: string): StoryDocumentModel {
  const bom = source.startsWith("﻿");
  const text = bom ? source.slice(1) : source;
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const finalNewline = text.endsWith("\n");
  const lines = text.split(/\r?\n/u);
  if (finalNewline) lines.pop();
  const blocks: StoryBlock[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      blocks.push({id: blockId(), kind: "blank", lines: [line]});
      continue;
    }
    if (trimmed.startsWith(";")) {
      blocks.push({id: blockId(), kind: "comment", lines: [line], text: trimmed.slice(1).trim()});
      continue;
    }
    if (trimmed.startsWith("*")) {
      blocks.push({id: blockId(), kind: "label", lines: [line], name: trimmed.slice(1).trim()});
      continue;
    }
    if (trimmed.startsWith("@")) {
      const prose = readProse(lines, index);
      const head = parseSpeakerLine(prose.text);
      if (head === undefined) {
        // Malformed: keep it as narration so nothing is lost; validation reports it.
        blocks.push({id: blockId(), kind: "narration", lines: lines.slice(index, prose.end + 1), text: prose.text});
        index = prose.end;
        continue;
      }
      if (head.rest.length === 0 && head.options === null) {
        const texts: string[] = [];
        let end = index;
        while (end + 1 < lines.length) {
          const next = lines[end + 1]!.trim();
          if (next.length === 0 || !isProse(next)) break;
          const read = readProse(lines, end + 1);
          texts.push(read.text);
          end = read.end;
        }
        blocks.push({id: blockId(), kind: "speaker", lines: lines.slice(index, end + 1), speaker: head.speaker, texts});
        index = end;
        continue;
      }
      blocks.push({
        id: blockId(), kind: "dialogue", lines: lines.slice(index, prose.end + 1),
        speaker: head.speaker, options: head.options, text: head.rest, gap: head.gap,
      });
      index = prose.end;
      continue;
    }
    if (trimmed.startsWith("[") && !isProse(trimmed)) {
      const inside = trimmed.endsWith("]") ? trimmed.slice(1, -1) : trimmed.slice(1);
      const tokenized = tokenize(inside.trim());
      const [name = "", ...rest] = tokenized.tokens;
      const args = parseArgs(rest, name !== "if" && name !== "elseif");
      if (name === "choice" && rest.length === 0 && startsChoiceBlock(lines, index + 1)) {
        const items: ChoiceItem[] = [];
        let end = index + 1;
        for (; end < lines.length; end += 1) {
          const optionLine = lines[end]!;
          if (optionLine.trim() === "[endchoice]") break;
          const option = parseChoiceOption(optionLine);
          items.push(option ? {option} : {raw: optionLine});
        }
        const closed = end < lines.length;
        blocks.push({id: blockId(), kind: "choice", lines: lines.slice(index, closed ? end + 1 : end), items});
        index = closed ? end : end - 1;
        continue;
      }
      if (name === "macro" || name === "credits") {
        const close = `[end${name}]`;
        let end = index + 1;
        while (end < lines.length && lines[end]!.trim() !== close) end += 1;
        const closed = end < lines.length;
        blocks.push({
          id: blockId(), kind: name, lines: lines.slice(index, closed ? end + 1 : end),
          args, body: lines.slice(index + 1, end), closed,
        });
        index = closed ? end : end - 1;
        continue;
      }
      blocks.push({id: blockId(), kind: "command", lines: [line], name, args});
      continue;
    }
    const prose = readProse(lines, index);
    blocks.push({id: blockId(), kind: "narration", lines: lines.slice(index, prose.end + 1), text: prose.text});
    index = prose.end;
  }
  return {blocks, eol, bom, finalNewline};
}

// Writing ---------------------------------------------------------------------

function proseLines(text: string, indent = ""): string[] {
  const parts = text.split("\n");
  return parts.map((part, index) => `${indent}${part}${index < parts.length - 1 ? "\\" : ""}`);
}

function indentOf(line: string | undefined): string {
  return line === undefined ? "" : /^[ \t]*/u.exec(line)![0];
}

export function formatChoiceOption(option: ChoiceOption): string {
  const text = option.text.includes("->") || option.text.startsWith("\"") ? JSON.stringify(option.text) : option.text;
  return `- ${text} -> ${option.target}${option.condition ? ` if ${option.condition}` : ""}`;
}

export function formatSpeakerHead(speaker: string, options: readonly StoryArg[] | null): string {
  return `@${speaker}${options && options.length > 0 ? `[${formatArgs(options)}]` : ""}`;
}

/** Rebuilds a block's source lines from its fields. */
export function renderBlock(block: StoryBlock): string[] {
  const indent = indentOf(block.lines[0]);
  switch (block.kind) {
    case "blank":
      return [""];
    case "comment":
      return [`${indent}; ${block.text}`.replace(/; $/u, ";")];
    case "label":
      return [`${indent}*${block.name}`];
    case "narration":
      return proseLines(block.text, indent);
    case "speaker":
      return [`${indent}@${block.speaker}`, ...block.texts.flatMap((text) => proseLines(text, indent))];
    case "dialogue": {
      const head = formatSpeakerHead(block.speaker, block.options);
      const opensWithBracket = /^[「『（(“]/u.test(block.text);
      const gap = block.options && block.options.length > 0 ? " " : opensWithBracket ? block.gap : " ";
      return proseLines(`${head}${gap}${block.text}`, indent);
    }
    case "command":
      return [`${indent}[${[block.name, formatArgs(block.args)].filter(Boolean).join(" ")}]`];
    case "choice":
      return [
        `${indent}[choice]`,
        ...block.items.map((item) => (item.option ? `${indent}${formatChoiceOption(item.option)}` : item.raw ?? "")),
        `${indent}[endchoice]`,
      ];
    case "macro":
    case "credits":
      return [
        `${indent}[${[block.kind, formatArgs(block.args)].filter(Boolean).join(" ")}]`,
        ...block.body,
        `${indent}[end${block.kind}]`,
      ];
  }
}

export function serializeStory(model: StoryDocumentModel): string {
  const text = model.blocks.flatMap((block) => block.lines).join(model.eol);
  return `${model.bom ? "﻿" : ""}${text}${model.finalNewline ? model.eol : ""}`;
}

/** Returns a copy of `block` with `changes` applied and its lines re-rendered. */
export function withChanges<T extends StoryBlock>(block: T, changes: Partial<T>): T {
  const next = {...block, ...changes} as T;
  next.lines = renderBlock(next);
  return next;
}
