import {Braces} from "lucide-react";
import {parseStoryMacroType, storyMacroTypeName, type StoryMacroParameterType} from "./sdk/story-macro-types.js";
import {normalizeStoryName, decodeStoryArgValue, encodeStoryArgValue} from "./sdk/story-syntax.js";
import type {CommandSpec, ParamKind, ParamSpec} from "./catalog.ts";
import type {BodyBlock, CommandBlock, StoryArg, StoryBlock} from "./model.ts";
import {parseStoryText} from "./parse.ts";

// Author-defined commands (typed macros, engine b873de50): a `[macro]` whose
// parameters say what they take (`who:character`, `bg:bg=street`,
// `style:fade|dissolve`) is a command of the project's own, with the comment
// line right above it as its label. This module reads them as the SDK does
// (story-macros.ts collectDefinitions), describes each as a catalog command
// with the same pickers as built-in ones, expands a call for the stage
// preview, and plans a new one from rows the author selected. No React.

export interface MacroParamInfo {
  name: string;
  /** Declared with `name:type`; none takes any text. */
  type?: StoryMacroParameterType;
  /** The default as written (quotes kept); undefined for a required parameter. */
  defaultRaw?: string;
}

export interface MacroInfo {
  name: string;
  params: MacroParamInfo[];
  /** The `;` comment right above `[macro]`: its label in the editor. */
  description?: string;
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

/** The macros a parsed Story defines, each with the comment above it. */
export function macrosOfBlocks(blocks: readonly StoryBlock[], rel: string, shared: boolean, lineOf: (index: number) => number): MacroInfo[] {
  const found: MacroInfo[] = [];
  blocks.forEach((block, index) => {
    if (block.kind !== "macro") return;
    const head = block.args[0];
    if (!head || head.name !== undefined) return;
    const above = blocks[index - 1];
    const description = above?.kind === "comment" && above.text.trim() !== "" ? above.text.trim() : undefined;
    found.push({
      name: normalizeStoryName(head.raw),
      params: block.args.slice(1).map(macroParamOf).filter((param): param is MacroParamInfo => param !== null),
      ...(description ? {description} : {}),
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

/** A macro as a command of the catalog: its label is its description, each parameter typed, in order. */
export function macroCommandSpecOf(macro: MacroInfo): CommandSpec {
  return {
    name: macro.name,
    category: "system",
    icon: Braces,
    macro: macro.rel,
    macroBody: macro.body,
    macroLine: macro.line,
    ...(macro.description ? {label: macro.description, description: macro.description} : {description: macro.rel}),
    params: macro.params.map((param, index): ParamSpec => ({
      name: param.name,
      kind: macroParamKind(param.type),
      positional: index,
      required: param.defaultRaw === undefined,
      ...(param.defaultRaw === undefined ? {} : {defaultValue: decodeStoryArgValue(param.defaultRaw)}),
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

// A new command from rows -------------------------------------------------------------------

export interface MacroCandidate {
  /** Where the value is: the row (in the selection) and its argument. */
  row: number;
  arg: number;
  /** The value as written. */
  raw: string;
  /** The parameter it is, by the command's catalog: its name there and the type it would take. */
  paramName: string;
  type?: StoryMacroParameterType;
}

/** A parameter type for a catalog kind (what a value in that place is). */
export function typeOfKind(kind: ParamKind | undefined): StoryMacroParameterType | undefined {
  switch (kind?.type) {
    case "character": return {kind: "character"};
    case "position": return {kind: "position"};
    case "transition": return {kind: "transition"};
    case "number":
    case "integer": return {kind: "number"};
    case "boolean": return {kind: "flag"};
    case "asset": return kind.category === "bgm" || kind.category === "se" || kind.category === "voice" || kind.category === "ambience" ||
      kind.category === "bg" || kind.category === "sprite" || kind.category === "rule" || kind.category === "video"
      ? {kind: "asset", category: kind.category} : undefined;
    case "enum": return kind.values.length >= 2 && kind.values.every((value) => /^[^\s=\]["|]+$/u.test(value)) ? {kind: "choice", values: [...kind.values]} : {kind: "text"};
    case undefined: return undefined;
    default: return {kind: "text"};
  }
}

/** A parameter name from what it is (`character` → 角色 in the author's words is the caller's; here a safe identifier). */
export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  const clean = normalizeStoryName(base.replace(/[^\p{L}\p{N}_]+/gu, "_").replace(/^_+|_+$/gu, "")) || "value";
  const start = /^[\p{L}_]/u.test(clean) ? clean : `v_${clean}`;
  if (!taken.has(start)) return start;
  for (let at = 2; ; at += 1) if (!taken.has(`${start}${at}`)) return `${start}${at}`;
}

/**
 * The new macro and the call that replaces the rows: each chosen value
 * becomes `%param` in the body and a typed parameter whose default is the
 * value (so the call needs only what differs); the call passes each value
 * as written, in order.
 */
export function planMacro(options: {
  name: string;
  description?: string;
  rows: readonly CommandBlock[];
  /** The values that become parameters, each with the parameter name the author chose. */
  chosen: readonly (MacroCandidate & {param: string})[];
  /** Write the values on the call (true), or leave them to the defaults. */
  passValues?: boolean;
}): {definition: string[]; call: string} {
  const body = options.rows.map((row, at) => {
    const picked = options.chosen.filter((item) => item.row === at);
    if (picked.length === 0) return row.lines.join("\n");
    const args = row.args.map((arg, index) => {
      const hit = picked.find((item) => item.arg === index);
      return hit ? {...arg, raw: `%${hit.param}`} : arg;
    });
    return `[${[row.name, ...args.map((arg) => (arg.name === undefined ? arg.raw : `${arg.name}=${arg.raw}`))].join(" ")}]`;
  });
  // A field used in several places is declared (and passed) once.
  const fields = options.chosen.filter((item, index) => options.chosen.findIndex((other) => other.param === item.param) === index);
  const params: MacroParamInfo[] = fields.map((item) => ({name: item.param, ...(item.type ? {type: item.type} : {}), defaultRaw: item.raw}));
  const header = macroHeaderArgs(options.name, params).map((arg) => (arg.name === undefined ? arg.raw : `${arg.name}=${arg.raw}`)).join(" ");
  const definition = [
    ...(options.description ? [`; ${options.description}`] : []),
    `[macro ${header}]`,
    ...body,
    "[endmacro]",
  ];
  const values = options.passValues === false ? [] : fields.map((item) => item.raw);
  return {definition, call: `[${[options.name, ...values].join(" ")}]`};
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

/** The text without the macro's definition (and the comment line right above it, its label). */
export function withoutMacro(text: string, macro: Pick<MacroInfo, "line" | "description">): string {
  const lines = text.split("\n");
  const start = macro.line - 1;
  let end = start;
  while (end < lines.length && lines[end]!.trim() !== "[endmacro]") end += 1;
  const from = macro.description !== undefined && start > 0 && /^\s*;/u.test(lines[start - 1]!) ? start - 1 : start;
  lines.splice(from, end - from + 1);
  // No double blank line where it was.
  if (lines[from]?.trim() === "" && lines.length > from + 1 && (from === 0 || lines[from - 1]?.trim() === "")) lines.splice(from, 1);
  return lines.join("\n");
}

/** Whether a body block is a macro definition (for lists). */
export function isMacroBlock(block: StoryBlock): block is BodyBlock {
  return block.kind === "macro";
}
