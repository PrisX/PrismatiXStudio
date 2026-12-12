import {Braces} from "lucide-react";
import {checkStoryMacroArgument, parseStoryMacroType, storyMacroTypeName, type StoryMacroParameterType} from "./sdk/story-macro-types.js";
import {normalizeStoryName, decodeStoryArgValue, encodeStoryArgValue} from "./sdk/story-syntax.js";
import type {StoryLabels} from "./sdk/story-labels.js";
import type {CommandSpec, ParamKind, ParamSpec} from "./catalog.ts";
import type {BodyBlock, CommandBlock, StoryArg, StoryBlock} from "./model.ts";
import {parseStoryText} from "./parse.ts";

// Author-defined commands (typed macros, engine b873de50): a `[macro]` whose
// parameters say what they take (`who:character`, `bg:bg=street`,
// `style:fade|dissolve`) is a command of the project's own, with the comment
// line right above it as its label. This module reads them as the SDK does
// (story-macros.ts collectDefinitions), describes each as a catalog command
// with the same pickers as built-in ones, expands a call for the stage
// preview, and finishes a new one the SDK proposed from selected lines
// (bridge story.extractCommand) as the author shaped it. No React.

export interface MacroParamInfo {
  name: string;
  /** Declared with `name:type`; none takes any text. */
  type?: StoryMacroParameterType;
  /** The default as written (quotes kept); undefined for a required parameter. */
  defaultRaw?: string;
  /** `; name: words` above `[macro]`: what the field is. */
  description?: string;
  /** `; name@en: words` above `[macro]`: the field's label in the Studio's languages. */
  labels?: StoryLabels;
}

export interface MacroInfo {
  name: string;
  params: MacroParamInfo[];
  /** The `;` lines above `[macro]` that are not a field's or a language's: what the command does (lines joined by "\n"). */
  description?: string;
  /** `; @en: words` above `[macro]`: the command's label in the Studio's languages. */
  labels?: StoryLabels;
  /** How many `;` lines right above `[macro]` document it (they go with it when it is deleted). */
  docLines?: number;
  body: string[];
  /** Project-relative path of the file that defines it. */
  rel: string;
  /** 1-based line of the `[macro]` line. */
  line: number;
  /** Defined in one of the project's shared macro files (`storyMacros`). */
  shared: boolean;
}

/** A parameter as declared: `who`, `who=x`, `who:character`, `who:character=x`. */
export function macroParamOf(arg: StoryArg): MacroParamInfo | null {
  const declared = arg.name ?? arg.raw;
  const colon = declared.indexOf(":");
  const name = normalizeStoryName(colon < 0 ? declared : declared.slice(0, colon));
  if (!name) return null;
  const type = colon < 0 ? undefined : parseStoryMacroType(declared.slice(colon + 1));
  return {name, ...(type ? {type} : {}), ...(arg.name === undefined ? {} : {defaultRaw: arg.raw})};
}

/** The `[macro]` line's arguments for a name and its parameters (types and defaults written back). */
export function macroHeaderArgs(name: string, params: readonly MacroParamInfo[]): StoryArg[] {
  return [{raw: name}, ...params.map((param) => {
    const declared = param.type ? `${param.name}:${storyMacroTypeName(param.type)}` : param.name;
    return param.defaultRaw === undefined ? {raw: declared} : {name: declared, raw: param.defaultRaw};
  })];
}

/** The languages a command's labels come in (the SDK's StoryLabels). */
const labelLanguages = ["zh-TW", "zh-CN", "ja", "en"] as const;
type LabelLanguage = typeof labelLanguages[number];

/**
 * The comment lines right above `[macro]`, read as the SDK reads them
 * (story-macros.ts macroDocumentation, engine b941f9f6): `; name: words`
 * describes a field, `; name@en: words` labels it in a language, `; @en:
 * words` labels the command, every other line is the description.
 */
export function macroDocumentation(comments: readonly string[], name: string, parameterNames: readonly string[]): {
  description?: string;
  labels?: StoryLabels;
  parameters: Map<string, {description?: string; labels?: StoryLabels}>;
} {
  const described: string[] = [];
  const commandLabels: Partial<Record<LabelLanguage, string>> = {};
  const fields = new Map<string, {description?: string; labels: Partial<Record<LabelLanguage, string>>}>();
  const field = (parameter: string) => {
    const existing = fields.get(parameter);
    if (existing) return existing;
    const created: {description?: string; labels: Partial<Record<LabelLanguage, string>>} = {labels: {}};
    fields.set(parameter, created);
    return created;
  };
  for (const comment of comments) {
    const line = comment.trim();
    const match = /^([^\s:：@]*)(?:@([A-Za-z]{2}(?:-[A-Za-z]{2})?))?\s*[:：]\s*(.+)$/u.exec(line);
    const language = match?.[2] === undefined ? undefined : labelLanguages.find((candidate) => candidate.toLowerCase() === match[2]!.toLowerCase());
    const parameter = match === null || match[1] === "" ? undefined : normalizeStoryName(match[1]!);
    if (match !== null && match[1] === "" && language !== undefined) commandLabels[language] = match[3]!.trim();
    else if (match !== null && parameter !== undefined && parameterNames.includes(parameter) && (match[2] === undefined || language !== undefined)) {
      if (language === undefined) field(parameter).description = match[3]!.trim();
      else field(parameter).labels[language] = match[3]!.trim();
    } else if (line.length > 0) described.push(line);
  }
  const complete = (labels: Partial<Record<LabelLanguage, string>>, fallback: string): StoryLabels | undefined =>
    Object.keys(labels).length === 0 ? undefined : {...labels, "zh-TW": labels["zh-TW"] ?? fallback};
  const parameters = new Map<string, {description?: string; labels?: StoryLabels}>();
  for (const [parameter, value] of fields) {
    const labels = complete(value.labels, value.description ?? parameter);
    parameters.set(parameter, {...(value.description === undefined ? {} : {description: value.description}), ...(labels ? {labels} : {})});
  }
  const labels = complete(commandLabels, name);
  return {...(described.length === 0 ? {} : {description: described.join("\n")}), ...(labels ? {labels} : {}), parameters};
}

/**
 * A command's name and what it does, as the editor shows them: its label in
 * this language (`; @en: …`), else the head of its first description line
 * when that reads `名稱：做什麼`, else that line; the hint is the rest.
 */
export function macroWords(macro: {name: string; description?: string; labels?: StoryLabels}, locale: string): {label?: string; hint?: string} {
  const own = macro.labels?.[locale]?.trim();
  const [first = "", ...rest] = (macro.description ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
  const split = /^([^:：]{1,16})[:：]\s*(.+)$/u.exec(first);
  if (own) return {label: own, ...(first ? {hint: split && normalizeStoryName(split[1]!.trim()) === macro.name ? split[2] : first} : {})};
  if (!first) return {};
  if (split) return {label: split[1]!.trim(), hint: [split[2]!, ...rest].join(" ")};
  return {label: first, ...(rest.length > 0 ? {hint: rest.join(" ")} : {})};
}

/** The macros a parsed Story defines, each with the comment lines above it. */
export function macrosOfBlocks(blocks: readonly StoryBlock[], rel: string, shared: boolean, lineOf: (index: number) => number): MacroInfo[] {
  const found: MacroInfo[] = [];
  blocks.forEach((block, index) => {
    if (block.kind !== "macro") return;
    const head = block.args[0];
    if (!head || head.name !== undefined) return;
    const comments: string[] = [];
    for (let at = index - 1; at >= 0; at -= 1) {
      const above = blocks[at]!;
      if (above.kind !== "comment") break;
      comments.unshift(above.text);
    }
    const name = normalizeStoryName(head.raw);
    const params = block.args.slice(1).map(macroParamOf).filter((param): param is MacroParamInfo => param !== null);
    const documentation = macroDocumentation(comments, name, params.map((param) => param.name));
    found.push({
      name,
      params: params.map((param) => ({...param, ...documentation.parameters.get(param.name)})),
      ...(documentation.description ? {description: documentation.description} : {}),
      ...(documentation.labels ? {labels: documentation.labels} : {}),
      ...(comments.length > 0 ? {docLines: comments.length} : {}),
      body: block.body,
      rel,
      line: lineOf(index),
      shared,
    });
  });
  return found;
}

/** The macros in a Story's text. */
export function macrosOfText(text: string, rel: string, shared: boolean): MacroInfo[] {
  if (!text.includes("[macro")) return [];
  const blocks = parseStoryText(text).blocks;
  const starts: number[] = [];
  let line = 1;
  for (const block of blocks) {
    starts.push(line);
    line += block.lines.length;
  }
  return macrosOfBlocks(blocks, rel, shared, (index) => starts[index] ?? 1);
}

/** The picker a typed parameter gets: the same as a built-in command's. */
export function macroParamKind(type: StoryMacroParameterType | undefined): ParamKind {
  switch (type?.kind) {
    case "number": return {type: "number", step: 1};
    case "flag": return {type: "boolean"};
    case "character": return {type: "character"};
    case "position": return {type: "position"};
    case "transition": return {type: "transition"};
    case "choice": return {type: "enum", values: [...type.values]};
    case "asset": return type.category === "rule"
      ? {type: "asset", category: "rule", builtins: ["horizontal", "vertical", "diagonal", "iris", "blinds", "checker", "noise"]}
      : {type: "asset", category: type.category};
    default: return {type: "text"};
  }
}

/**
 * A macro as a command of the catalog: its label and hint from the comment
 * lines above it (in the interface language when they give one), each
 * parameter typed, in order, with its own label and description.
 */
export function macroCommandSpecOf(macro: MacroInfo): CommandSpec {
  const words = macroWords(macro, "zh-TW");
  return {
    name: macro.name,
    category: "system",
    icon: Braces,
    macro: macro.rel,
    macroBody: macro.body,
    macroLine: macro.line,
    ...(macro.labels ? {labels: macro.labels} : {}),
    ...(macro.description ? {macroDescription: macro.description} : {}),
    ...(words.label ? {label: words.label} : {}),
    description: words.hint ?? (words.label ? undefined : macro.rel),
    params: macro.params.map((param, index): ParamSpec => ({
      name: param.name,
      kind: macroParamKind(param.type),
      positional: index,
      required: param.defaultRaw === undefined,
      ...(param.defaultRaw === undefined ? {} : {defaultValue: decodeStoryArgValue(param.defaultRaw)}),
      ...(param.description ? {description: param.description} : {}),
      ...(param.labels ? {labels: param.labels} : {}),
    })),
  };
}

/** `%name` replaced by the bound value, `%%` by `%` (SDK substituteMacroParameters). */
export function substituteParams(body: string, values: ReadonlyMap<string, string>): string {
  const names = [...values.keys()].sort((left, right) => right.length - left.length);
  return body.replace(/%%|%([\p{ID_Start}_][\p{ID_Continue}]*)/gu, (match, written: string | undefined) => {
    if (written === undefined) return "%";
    const name = normalizeStoryName(written);
    const exact = values.get(name);
    if (exact !== undefined) return exact;
    for (const candidate of names) {
      if (!name.startsWith(candidate) || name.length === candidate.length) continue;
      if (/^[\x00-\x7f]$/u.test(name[candidate.length]!)) continue;
      return `${values.get(candidate)!}${name.slice(candidate.length)}`;
    }
    return match;
  });
}

/** The values a call binds: in order, or by name, defaults for the rest (as written). */
export function bindCall(spec: Pick<CommandSpec, "params">, args: readonly StoryArg[]): Map<string, string> {
  const values = new Map<string, string>();
  let position = 0;
  for (const arg of args) {
    const param = arg.name === undefined ? spec.params[position++] : spec.params.find((item) => item.name === normalizeStoryName(arg.name!));
    if (param && !values.has(param.name)) values.set(param.name, arg.raw);
  }
  for (const param of spec.params) if (!values.has(param.name) && param.defaultValue !== undefined) values.set(param.name, encodeStoryArgValue(param.defaultValue));
  return values;
}

/** The rows a call runs (the body with its values), for the stage preview; null when it is no macro the Studio knows. */
export function expandCall(block: CommandBlock, spec: CommandSpec | undefined, body: readonly string[] | undefined = spec?.macroBody): StoryBlock[] | null {
  if (!spec?.macro || !body) return null;
  const text = substituteParams(body.join("\n"), bindCall(spec, block.args));
  return parseStoryText(`${text}\n`).blocks;
}

// Renaming and deleting (Project → 自訂指令) ---------------------------------------------------

/** The `[name` of a call at the start of a line (in a scene or a macro body). */
function callPattern(name: string): RegExp {
  return new RegExp(`^([ \\t]*\\[)${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?=[\\s\\]])`, "gmu");
}

/** Every Story text with the calls of `from` renamed `to`, and the definition's own line. */
export function renameMacroIn(text: string, from: string, to: string, definesIt: boolean): string {
  let next = text.replace(callPattern(from), `$1${to}`);
  if (definesIt) next = next.replace(new RegExp(`^([ \\t]*\\[macro[ \\t]+)${from.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}(?=[\\s\\]])`, "mu"), `$1${to}`);
  return next;
}

/** The text without the macro's definition (and the comment lines right above it, its documentation). */
export function withoutMacro(text: string, macro: Pick<MacroInfo, "line" | "docLines">): string {
  const lines = text.split("\n");
  const start = macro.line - 1;
  let end = start;
  while (end < lines.length && lines[end]!.trim() !== "[endmacro]") end += 1;
  let from = start;
  while (from > 0 && start - from < (macro.docLines ?? 0) && /^\s*;/u.test(lines[from - 1]!)) from -= 1;
  lines.splice(from, end - from + 1);
  // No double blank line where it was.
  if (lines[from]?.trim() === "" && lines.length > from + 1 && (from === 0 || lines[from - 1]?.trim() === "")) lines.splice(from, 1);
  return lines.join("\n");
}

/** Whether a body block is a macro definition (for lists). */
export function isMacroBlock(block: StoryBlock): block is BodyBlock {
  return block.kind === "macro";
}

// Saving lines as a command, after the SDK proposed it (bridge story.extractCommand) ----------

/** A proposed parameter as the author left it in the dialog. */
export interface ExtractedField {
  /** The name the SDK gave it (`who`, `where`, `bg`...): how the body refers to it. */
  from: string;
  name: string;
  /** As written on the `[macro]` line: `character`, `bg`, `text`, `a|b`... */
  type: string;
  /** The value the lines used. */
  value: string;
  /** Passed at every call (true), or the value is the default. */
  required: boolean;
  /** What the field is, for the editor (`; name: words`). */
  description?: string;
  /** Merged into another field (its `from`): the body uses that one instead, and this one is not declared. */
  into?: string;
}

/**
 * A name for a proposed field in the interface language, from the word for its
 * kind (`角色`, `背景`, `character`): letters and digits kept (`開／關` is
 * `開關`, `Rule image` is `rule_image`), numbered from 2 when taken.
 */
export function proposedFieldName(kindWord: string, taken: ReadonlySet<string>): string {
  const ascii = /^[\x00-\x7f]*$/u.test(kindWord);
  let base = (ascii ? kindWord.toLowerCase() : kindWord).replace(/[^\p{L}\p{N}_]+/gu, ascii ? "_" : "").replace(/^_+|_+$/gu, "");
  if (!/^[\p{L}_]/u.test(base)) base = `_${base}`;
  base = normalizeStoryName(base);
  if (!taken.has(base)) return base;
  for (let number = 2; ; number += 1) if (!taken.has(`${base}${number}`)) return `${base}${number}`;
}

/** Pairs of character fields that name the same character (by alias or by name): `[later, earlier]` by their `from`. */
export function sameCharacterFields(fields: readonly ExtractedField[], characterOf: (value: string) => string | undefined): [string, string][] {
  const pairs: [string, string][] = [];
  const seen = new Map<string, string>();
  for (const field of fields) {
    if (field.type !== "character" || field.into) continue;
    const who = characterOf(field.value) ?? field.value;
    const earlier = seen.get(who);
    if (earlier) pairs.push([field.from, earlier]);
    else seen.set(who, field.from);
  }
  return pairs;
}

/** The body lines of a definition the SDK wrote (`[macro …]` … `[endmacro]`). */
export function definitionBody(definition: string): string[] {
  const lines = definition.replace(/\r\n/gu, "\n").replace(/\n$/u, "").split("\n");
  const head = lines.findIndex((line) => /^\s*\[macro[\s\]]/u.test(line));
  let end = lines.length - 1;
  while (end > head && lines[end]!.trim() !== "[endmacro]") end -= 1;
  return head < 0 ? [] : lines.slice(head + 1, end);
}

/** `%from` written `%to` in a body (by the SDK's longest-name rule); `%%` stays as it is. */
export function renameParams(body: readonly string[], renames: ReadonlyMap<string, string>): string[] {
  const names = [...renames.keys()].sort((left, right) => right.length - left.length);
  return body.map((line) => line.replace(/%%|%([\p{ID_Start}_][\p{ID_Continue}]*)/gu, (match, written: string | undefined) => {
    if (written === undefined) return match;
    const name = normalizeStoryName(written);
    const exact = renames.get(name);
    if (exact !== undefined) return `%${exact}`;
    for (const candidate of names) {
      if (!name.startsWith(candidate) || name.length === candidate.length) continue;
      if (/^[\x00-\x7f]$/u.test(name[candidate.length]!)) continue;
      return `%${renames.get(candidate)!}${name.slice(candidate.length)}`;
    }
    return match;
  }));
}

/** A value as one Story argument: quoted when it holds a space, a bracket, a quote or `=` (the SDK's rule). */
export function writtenValue(value: string): string {
  return /[\s\]["=]/u.test(value) || value === "" ? `"${value.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"")}"` : value;
}

/** Why a field cannot be written as the author left it: a bad or repeated name, or a default its type refuses. */
export function fieldProblem(field: ExtractedField, fields: readonly ExtractedField[]): "name" | "duplicate" | "type" | "value" | null {
  if (field.into) return null;
  const name = normalizeStoryName(field.name.trim());
  if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(name)) return "name";
  if (fields.filter((other) => !other.into && normalizeStoryName(other.name.trim()) === name).length > 1) return "duplicate";
  const type = parseStoryMacroType(field.type);
  if (!type) return "type";
  if (!field.required && checkStoryMacroArgument(type, field.value) !== undefined) return "value";
  return null;
}

/**
 * The command as the author shaped it: the SDK's body with each field renamed,
 * the `[macro]` line with the types and defaults chosen, the comment lines
 * above it (what it does, then each field's description), and the call that
 * passes what each use must say.
 */
export function finishExtraction(options: {
  name: string;
  description?: string;
  definition: string;
  fields: readonly ExtractedField[];
}): {definition: string; call: string} {
  const kept = options.fields.filter((field) => !field.into);
  const finalName = (field: ExtractedField) => normalizeStoryName(field.name.trim());
  // A merged field reads as the one it joined.
  const renames = new Map(options.fields.map((field) => {
    const target = field.into ? kept.find((other) => other.from === field.into) : undefined;
    return [field.from, finalName(target ?? field)];
  }));
  const body = renameParams(definitionBody(options.definition), renames);
  const declared = kept.map((field) => {
    const name = normalizeStoryName(field.name.trim());
    return field.required ? `${name}:${field.type}` : `${name}:${field.type}=${writtenValue(field.value)}`;
  });
  const comment = options.description?.trim().replaceAll(/\s*\r?\n\s*/gu, " ");
  const documented = kept.flatMap((field) => {
    const words = field.description?.trim().replaceAll(/\s*\r?\n\s*/gu, " ");
    return words ? [`; ${normalizeStoryName(field.name.trim())}: ${words}`] : [];
  });
  const definition = [
    ...(comment ? [`; ${comment}`] : []),
    ...documented,
    `[macro ${[options.name, ...declared].join(" ")}]`,
    ...body,
    "[endmacro]",
  ].join("\n") + "\n";
  const call = `[${[options.name, ...kept.filter((field) => field.required)
    .map((field) => `${normalizeStoryName(field.name.trim())}=${writtenValue(field.value)}`)].join(" ")}]`;
  return {definition, call};
}

/** A Story with lines `startLine`..`endLine` replaced by `call` and `definition` added at its end (the SDK's layout). */
export function withCommandInFile(source: string, startLine: number, endLine: number, call: string, definition: string): string {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/u);
  const indent = /^[ \t]*/u.exec(lines[startLine - 1] ?? "")?.[0] ?? "";
  const updated = [...lines.slice(0, startLine - 1), `${indent}${call}`, ...lines.slice(endLine)].join(newline);
  const tail = definition.replace(/\r?\n/gu, newline);
  return `${updated}${updated.endsWith(newline) || updated === "" ? "" : newline}${newline}${tail}`;
}
