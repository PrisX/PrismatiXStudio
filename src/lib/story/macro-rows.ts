import {tokenizeStoryCommand, normalizeStoryName} from "./sdk/story-syntax.js";
import {parseStoryMacroType, storyMacroTypeName, type StoryMacroParameterType} from "./sdk/story-macro-types.js";
import {isMacroEndRow, isMacroHeadRow, macroStructure} from "./flat.ts";
import {macroParamOf, renameParams, type MacroParamInfo} from "./macros.ts";
import type {BodyBlock, CommandBlock, StoryArg, StoryBlock, StoryDocumentModel, StoryLineEnding} from "./model.ts";
import {parseStoryText} from "./parse.ts";

// A custom command's definition as the Story editor shows it: rows, like a
// scene. `[macro name field:type …]` becomes a command row named "macro" (the
// header the editor draws as the command's label and fields), every body line
// an ordinary row (the same rows, pickers and checks as a scene's), and
// `[endmacro]` a command row named "endmacro". The rows own the file's lines
// exactly, so writing them back gives the same text; the comment lines right
// above `[macro]` are its documentation (labels and descriptions, read as the
// SDK reads them), which the editor edits through forms and keeps out of the
// rows. Every other view keeps the definition as one block (lib/story/flat.ts).
// No React: node tests run it.

const rowsCache = new WeakMap<BodyBlock, StoryBlock[] | null>();
const modelCache = new WeakMap<StoryDocumentModel, StoryDocumentModel>();

function endings(block: BodyBlock, from: number, count: number): {eols?: StoryLineEnding[]} {
  if (!block.eols) return {};
  const slice = block.eols.slice(from, from + count);
  return slice.length === count && slice.every((ending) => ending !== undefined) ? {eols: slice} : {};
}

/** A definition's rows; null when its body does not read back line for line (it stays one block). */
function rowsOf(block: BodyBlock): StoryBlock[] | null {
  const cached = rowsCache.get(block);
  if (cached !== undefined) return cached;
  const inner = block.lines.slice(1, block.closed ? -1 : undefined);
  const rows: StoryBlock[] = [{id: `${block.id}:h`, kind: "command", name: "macro", args: block.args, lines: [block.lines[0] ?? ""], ...endings(block, 0, 1)}];
  let ok = true;
  if (inner.length > 0) {
    const parsed = parseStoryText(`${inner.join("\n")}\n`).blocks;
    let offset = 0;
    for (const row of parsed) {
      if (row.lines.some((line, at) => inner[offset + at] !== line)) {
        ok = false;
        break;
      }
      rows.push({...row, id: `${block.id}:b${offset}`, ...endings(block, 1 + offset, row.lines.length)} as StoryBlock);
      offset += row.lines.length;
    }
    if (offset !== inner.length) ok = false;
  }
  if (block.closed) rows.push({id: `${block.id}:e`, kind: "command", name: "endmacro", args: [], lines: [block.lines.at(-1)!], ...endings(block, block.lines.length - 1, 1)});
  const result = ok ? rows : null;
  rowsCache.set(block, result);
  return result;
}

/** The model with every custom command definition laid out as rows (the same object when it has none). */
export function withMacroRows(model: StoryDocumentModel): StoryDocumentModel {
  const cached = modelCache.get(model);
  if (cached) return cached;
  if (!model.blocks.some((block) => block.kind === "macro")) {
    modelCache.set(model, model);
    return model;
  }
  const blocks: StoryBlock[] = [];
  for (const block of model.blocks) {
    const rows = block.kind === "macro" ? rowsOf(block) : null;
    if (rows) blocks.push(...rows);
    else blocks.push(block);
  }
  const next = {...model, blocks};
  modelCache.set(model, next);
  modelCache.set(next, next);
  return next;
}

/** Whether rows hold a definition laid out as rows (then a re-read of their text needs the same layout). */
export function hasMacroRows(blocks: readonly StoryBlock[]): boolean {
  return blocks.some((block) => isMacroHeadRow(block));
}

// Documentation: the comment lines above `[macro]` ----------------------------------------------

/** The languages labels come in, as the comment lines write them (`; @en: …`). */
export const macroLabelLanguages = ["zh-TW", "en", "ja", "zh-CN"] as const;
export type MacroLabelLanguage = typeof macroLabelLanguages[number];
export type MacroLabels = Partial<Record<MacroLabelLanguage, string>>;

const docLine = /^(\s*;\s*)([^\s:：@]*)(?:@([A-Za-z]{2}(?:-[A-Za-z]{2})?))?(\s*[:：]\s*)(.+)$/u;

function languageOf(written: string | undefined): MacroLabelLanguage | undefined {
  return written === undefined ? undefined : macroLabelLanguages.find((language) => language.toLowerCase() === written.toLowerCase());
}

/** What one comment line documents (the SDK's reading, story-macros.ts macroDocumentation). */
type DocEntry =
  | {kind: "description"; text: string}
  | {kind: "label"; language: MacroLabelLanguage; text: string}
  | {kind: "field"; field: string; text: string}
  | {kind: "fieldLabel"; field: string; language: MacroLabelLanguage; text: string};

function readDocLine(comment: string, fields: readonly string[]): DocEntry | null {
  const trimmed = comment.replace(/^\s*;/u, "").trim();
  const match = docLine.exec(comment);
  if (match) {
    const language = languageOf(match[3]);
    const value = match[5]!.trim();
    if (match[2] === "" && language) return {kind: "label", language, text: value};
    const field = match[2] === "" ? undefined : normalizeStoryName(match[2]!);
    if (field !== undefined && fields.includes(field) && (match[3] === undefined || language)) {
      return language ? {kind: "fieldLabel", field, language, text: value} : {kind: "field", field, text: value};
    }
  }
  return trimmed === "" ? null : {kind: "description", text: trimmed};
}

/** A field as the forms edit it. */
export interface MacroField {
  name: string;
  /** Undefined: any text. */
  type?: StoryMacroParameterType;
  /** The default as written; undefined: every use fills it. */
  defaultRaw?: string;
  /** `; name: words`: what the field is (also its label in the default language). */
  description?: string;
  /** `; name@en: words`. */
  labels: MacroLabels;
}

/** A definition as the forms edit it. */
export interface MacroShape {
  name: string;
  /** The description lines (`;` lines that are not a label's or a field's), joined by "\n". */
  description: string;
  /** `; @en: words`: the command's name in a language. */
  labels: MacroLabels;
  fields: MacroField[];
}

/** The `[macro]` row's index and the rows of its documentation (the comment rows right above it). */
export function macroDocRows(blocks: readonly StoryBlock[], head: number): number[] {
  const rows: number[] = [];
  for (let at = head - 1; at >= 0 && blocks[at]!.kind === "comment"; at -= 1) rows.unshift(at);
  return rows;
}

const docCache = new WeakMap<readonly StoryBlock[], Set<StoryBlock>>();

/** Whether a row documents a definition laid out as rows (kept out of the editor's rows: its header and the inspector show it). */
export function isMacroDocRow(block: StoryBlock | undefined, blocks: readonly StoryBlock[]): boolean {
  if (block?.kind !== "comment") return false;
  let rows = docCache.get(blocks);
  if (!rows) {
    const found = new Set<StoryBlock>();
    blocks.forEach((item, row) => {
      if (isMacroHeadRow(item)) for (const at of macroDocRows(blocks, row)) found.add(blocks[at]!);
    });
    rows = found;
    docCache.set(blocks, rows);
  }
  return rows.has(block);
}

/** The definition at `[macro]` row `head`, as the forms show it. */
export function macroShapeAt(blocks: readonly StoryBlock[], head: number): MacroShape | null {
  const block = blocks[head];
  if (!isMacroHeadRow(block)) return null;
  return macroShapeOf((block as CommandBlock).args, macroDocRows(blocks, head).map((row) => (blocks[row] as {lines: string[]}).lines[0] ?? ""));
}

/** A definition's shape from its `[macro]` line's arguments and the comment lines above it. */
export function macroShapeOf(args: readonly StoryArg[], comments: readonly string[]): MacroShape {
  const name = args[0] && args[0].name === undefined ? normalizeStoryName(args[0].raw) : "";
  const params = args.slice(1).map(macroParamOf).filter((param): param is MacroParamInfo => param !== null);
  const names = params.map((param) => param.name);
  const description: string[] = [];
  const labels: MacroLabels = {};
  const fields = new Map(params.map((param) => [param.name, {description: undefined as string | undefined, labels: {} as MacroLabels}]));
  for (const comment of comments) {
    const entry = readDocLine(comment, names);
    if (!entry) continue;
    if (entry.kind === "description") description.push(entry.text);
    else if (entry.kind === "label") labels[entry.language] = entry.text;
    else if (entry.kind === "field") fields.get(entry.field)!.description = entry.text;
    else fields.get(entry.field)!.labels[entry.language] = entry.text;
  }
  return {
    name,
    description: description.join("\n"),
    labels,
    fields: params.map((param) => ({
      name: param.name,
      ...(param.type ? {type: param.type} : {}),
      ...(param.defaultRaw === undefined ? {} : {defaultRaw: param.defaultRaw}),
      ...(fields.get(param.name)!.description === undefined ? {} : {description: fields.get(param.name)!.description}),
      labels: fields.get(param.name)!.labels,
    })),
  };
}

/** A field's label in a language: its own, else its description (the default language's), else its name. */
export function fieldLabel(field: Pick<MacroField, "name" | "description" | "labels">, locale: string): string {
  const own = field.labels[locale as MacroLabelLanguage]?.trim();
  if (own) return own;
  return field.description?.trim() || field.name;
}

/** The `[macro …]` line for a shape, its indentation kept from `line`. */
export function macroHeaderLine(shape: Pick<MacroShape, "name" | "fields">, line = ""): string {
  const indent = /^[ \t]*/u.exec(line)?.[0] ?? "";
  const declared = shape.fields.map((field) => {
    const written = field.type ? `${field.name}:${storyMacroTypeName(field.type)}` : field.name;
    return field.defaultRaw === undefined ? written : `${written}=${field.defaultRaw}`;
  });
  return `${indent}[macro ${[shape.name, ...declared].join(" ")}]`;
}

/**
 * The documentation lines for `next`, changing as little of `comments` as it
 * can: a line whose value did not change stays as written, a changed one keeps
 * its separator, a field renamed keeps its lines under the new name, removed
 * ones go, new ones are added (descriptions first, then each field's lines,
 * then the command's labels, the order the Studio writes).
 */
export function patchMacroDoc(comments: readonly string[], previous: MacroShape, next: MacroShape, renames: ReadonlyMap<string, string> = new Map()): string[] {
  const names = previous.fields.map((field) => field.name);
  const fieldOf = (name: string) => next.fields.find((field) => field.name === (renames.get(name) ?? name));
  const out: string[] = [];
  const written = new Set<string>();
  const nextDescription = next.description.split("\n").map((line) => line.trim()).filter(Boolean);
  const descriptionChanged = nextDescription.join("\n") !== previous.description.split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
  let descriptionAt = -1;
  for (const comment of comments) {
    const entry = readDocLine(comment, names);
    const match = docLine.exec(comment);
    const separator = match?.[4]?.trim() === "：" ? "：" : ": ";
    const prefix = /^\s*;\s*/u.exec(comment)?.[0] ?? "; ";
    if (!entry) {
      out.push(comment);
      continue;
    }
    if (entry.kind === "description") {
      if (!descriptionChanged) out.push(comment);
      else if (descriptionAt < 0) descriptionAt = out.length;
      continue;
    }
    if (entry.kind === "label") {
      const value = next.labels[entry.language]?.trim();
      written.add(`@${entry.language}`);
      if (!value) continue;
      out.push(value === entry.text ? comment : `${prefix}@${entry.language}${separator}${value}`);
      continue;
    }
    const field = fieldOf(entry.field);
    if (!field) continue;
    const renamed = field.name !== entry.field;
    if (entry.kind === "field") {
      const value = field.description?.trim();
      written.add(`${field.name}:`);
      if (!value) continue;
      out.push(value === entry.text && !renamed ? comment : `${prefix}${field.name}${separator}${value}`);
    } else {
      const value = field.labels[entry.language]?.trim();
      written.add(`${field.name}@${entry.language}`);
      if (!value) continue;
      out.push(value === entry.text && !renamed ? comment : `${prefix}${field.name}@${entry.language}${separator}${value}`);
    }
  }
  if (descriptionChanged) out.splice(descriptionAt < 0 ? 0 : descriptionAt, 0, ...nextDescription.map((line) => `; ${line}`));
  // What is new goes after the lines kept: each field's, then the command's labels.
  const added: string[] = [];
  for (const field of next.fields) {
    if (field.description?.trim() && !written.has(`${field.name}:`)) added.push(`; ${field.name}: ${field.description.trim()}`);
    for (const language of macroLabelLanguages) {
      const value = field.labels[language]?.trim();
      if (value && !written.has(`${field.name}@${language}`)) added.push(`; ${field.name}@${language}: ${value}`);
    }
  }
  for (const language of macroLabelLanguages) {
    const value = next.labels[language]?.trim();
    if (value && !written.has(`@${language}`)) added.push(`; @${language}: ${value}`);
  }
  const labelAt = out.findIndex((line) => /^\s*;\s*@/u.test(line));
  out.splice(labelAt < 0 ? out.length : labelAt, 0, ...added.filter((line) => !/^; @/u.test(line)));
  out.push(...added.filter((line) => /^; @/u.test(line)));
  return out;
}

// Renaming ------------------------------------------------------------------------------------------

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/** Every call of `command` in a Story's text with its named argument `from=` written `to=`. */
export function renameCallArgument(text: string, command: string, from: string, to: string): string {
  const call = new RegExp(`^([ \\t]*\\[)(${escapeRegExp(command)}(?:[ \\t][^\\n]*)?)(\\][ \\t]*)$`, "u");
  return text.split("\n").map((raw) => {
    const cr = raw.endsWith("\r") ? "\r" : "";
    const line = cr ? raw.slice(0, -1) : raw;
    const match = call.exec(line);
    if (!match) return raw;
    const inner = match[2]!;
    const {tokens} = tokenizeStoryCommand(inner);
    let next = inner;
    for (const token of [...tokens].reverse()) {
      const equals = token.raw.indexOf("=");
      if (equals <= 0 || normalizeStoryName(token.raw.slice(0, equals)) !== from) continue;
      next = `${next.slice(0, token.start)}${to}${next.slice(token.start + equals)}`;
    }
    return next === inner ? raw : `${match[1]}${next}${match[3]}${cr}`;
  }).join("\n");
}

/** A definition's body lines with `%from` written `%to` (the SDK's longest-name rule, `%%` kept). */
export function renameFieldInBody(body: readonly string[], from: string, to: string): string[] {
  return renameParams(body, new Map([[from, to]]));
}

/** How many `%name` references a body makes to each field. */
export function fieldUses(body: readonly string[], fields: readonly string[]): Map<string, number> {
  const uses = new Map(fields.map((field) => [field, 0]));
  const sorted = [...fields].sort((left, right) => right.length - left.length);
  for (const line of body) {
    for (const match of line.matchAll(/%%|%([\p{ID_Start}_][\p{ID_Continue}]*)/gu)) {
      if (match[1] === undefined) continue;
      const name = normalizeStoryName(match[1]);
      const field = uses.has(name) ? name : sorted.find((candidate) => name.startsWith(candidate) && name.length > candidate.length && !/^[\x00-\x7f]$/u.test(name[candidate.length]!));
      if (field) uses.set(field, (uses.get(field) ?? 0) + 1);
    }
  }
  return uses;
}

/** The field a whole value refers to (`%誰`), or null. */
export function fieldReference(value: string | undefined | null): string | null {
  if (!value) return null;
  const match = /^%([\p{ID_Start}_][\p{ID_Continue}]*)$/u.exec(value.trim());
  return match ? normalizeStoryName(match[1]!) : null;
}

/** The parts of a text with `%field` references picked out (for prose in a definition's body). */
export function splitFieldReferences(text: string, fields: readonly string[]): ({text: string} | {field: string})[] {
  const parts: ({text: string} | {field: string})[] = [];
  const sorted = [...fields].sort((left, right) => right.length - left.length);
  let last = 0;
  for (const match of text.matchAll(/%%|%([\p{ID_Start}_][\p{ID_Continue}]*)/gu)) {
    if (match[1] === undefined) continue;
    const name = normalizeStoryName(match[1]);
    const field = fields.includes(name) ? name : sorted.find((candidate) => name.startsWith(candidate) && name.length > candidate.length && !/^[\x00-\x7f]$/u.test(name[candidate.length]!));
    if (!field) continue;
    const start = match.index!;
    if (start > last) parts.push({text: text.slice(last, start)});
    parts.push({field});
    // A longer word written after the name (`%誰的`) keeps its rest as text.
    last = fields.includes(name) ? start + match[0].length : start + 1 + field.length;
  }
  if (last < text.length) parts.push({text: text.slice(last)});
  return parts;
}

/** The head row and the end row of the definition holding `row` (-1 when none). */
export function macroRowsOf(blocks: readonly StoryBlock[], row: number): {head: number; end: number} {
  const structure = macroStructure(blocks);
  const head = structure.head[row] ?? -1;
  return {head, end: head < 0 ? -1 : structure.end.get(head) ?? head};
}

/** The lines of the definition at `[macro]` row `head`: its comment lines, `[macro]`, its body and `[endmacro]`. */
export function definitionLines(blocks: readonly StoryBlock[], head: number): string[] {
  const end = macroStructure(blocks).end.get(head) ?? head;
  const first = macroDocRows(blocks, head)[0] ?? head;
  return blocks.slice(first, end + 1).flatMap((block) => block.lines);
}

/** Whether a row closes a definition. */
export {isMacroEndRow, isMacroHeadRow};

/** A field's type read back from how it is written (`character`, `a|b`), for forms. */
export function fieldTypeOf(written: string): StoryMacroParameterType | undefined {
  return written === "text" ? {kind: "text"} : parseStoryMacroType(written);
}
