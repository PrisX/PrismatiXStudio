// "新增變數" and "新增副程式" inside the pickers: the author names what is
// missing, the Studio writes its declaration where the compiler wants it, and
// the action the author was doing goes on with the new name (one undo step:
// the controller writes both under one group). Names are any language's
// letters and digits (docs/story-reference.md "Names in any language");
// placement follows scope (lib/story/scope.ts): inside a subroutine a new
// variable can be its own `[local]`, else it is a game variable declared with
// the scene's other `[var]` lines. No React: node tests run it.

import type {StoryBlock} from "./model.ts";
import {labelLine, subroutineAt, type LabelParam} from "./scope.ts";

/** 整數, 小數 (a default written with a decimal point is a number since engine bfd31802), 文字, 是／否, 清單, 表格. */
export type NewVariableType = "integer" | "number" | "string" | "boolean" | "list" | "table";
export type NameProblem = "empty" | "spaces" | "signs" | "digit" | "taken";

const namePattern = /^[\p{L}\p{M}\p{N}_][\p{L}\p{M}\p{N}_.\-]*$/u;

/** Why `typed` cannot be a new name (null: it can). `taken`: names already in reach. */
export function newNameProblem(typed: string, taken: ReadonlySet<string>): NameProblem | null {
  const name = typed.trim();
  if (name === "") return "empty";
  if (/\s/u.test(name)) return "spaces";
  if (!namePattern.test(name)) return "signs";
  if (/^\p{N}/u.test(name)) return "digit";
  if (taken.has(name)) return "taken";
  return null;
}

/** The type a typed first value asks for: a decimal point makes an integer a decimal (小數). */
export function typeForValue(type: NewVariableType, typed: string): NewVariableType {
  return type === "integer" && /^[-+]?\d*\.\d+$/u.test(typed.trim()) ? "number" : type;
}

/**
 * The default written for a type, from what the author typed (empty: the
 * type's own). A decimal is written with its point (`1.0`, `0.0`): the engine
 * reads a default with a decimal point as a number, without one as an integer.
 */
export function defaultValue(type: NewVariableType, typed = ""): string {
  const value = typed.trim();
  switch (type) {
    case "integer": return /^[-+]?\d+$/u.test(value) ? value.replace(/^\+/u, "") : "0";
    case "number": {
      if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(value)) return "0.0";
      const unsigned = value.replace(/^\+/u, "");
      const written = unsigned.replace(/^(-?)\./u, (_whole, sign: string) => `${sign}0.`).replace(/\.$/u, ".0");
      return written.includes(".") ? written : `${written}.0`;
    }
    case "boolean": return value === "true" ? "true" : "false";
    case "list": return "[]";
    case "table": return "{}";
    case "string": return JSON.stringify(value);
  }
}

const atTop = (block: StoryBlock) => block.kind === "comment" || block.kind === "blank";

/**
 * Where a new variable is declared and the line that declares it: a `[local]`
 * right under the subroutine's label when `local` and `row` is inside one;
 * else a `[var]` after the scene's other top-level `[var]` lines above `row`,
 * else at the top (after its opening comments).
 */
export function planVariable(blocks: readonly StoryBlock[], row: number, variable: {name: string; type: NewVariableType; value?: string; local?: boolean; profile?: boolean; min?: number; max?: number; catalog?: string}):
  {at: number; line: string; local: boolean} {
  const value = defaultValue(variable.type, variable.value);
  const routine = variable.local ? subroutineAt(blocks, row) : undefined;
  if (routine) return {at: routine.row + 1, line: `[local ${variable.name}=${value}]`, local: true};
  let at = -1;
  for (let index = 0; index < Math.min(row, blocks.length); index += 1) {
    const block = blocks[index]!;
    if (block.kind === "command" && block.name === "var") at = index + 1;
  }
  if (at < 0) {
    at = 0;
    while (at < blocks.length && atTop(blocks[at]!)) at += 1;
    while (at > 0 && blocks[at - 1]!.kind === "blank") at -= 1;
  }
  // A number's range, kept inside it when the start is (engine febfd44c); a list's catalogue.
  const numeric = variable.type === "integer" || variable.type === "number";
  const start = Number(value);
  const range = numeric && variable.min !== undefined && variable.max !== undefined && variable.min <= variable.max
    ? ` min=${variable.min} max=${variable.max}${start >= variable.min && start <= variable.max ? " clamp" : ""}` : "";
  const catalog = (variable.type === "list" || variable.type === "table") && variable.catalog ? ` catalog=${variable.catalog}` : "";
  return {at, line: `[var ${variable.name}=${value}${variable.profile ? " scope=profile" : ""}${range}${catalog}]`, local: false};
}

/** Lines that end the story's flow before a subroutine placed after them. */
const stops = new Set(["end", "jump", "return"]);

/**
 * A new subroutine at the end of the scene: its label with its parameters
 * (each with its default) and `[return]`. When the scene's last line could
 * run on into it, an `[end]` goes first: at the end of a scene the story
 * ended anyway, so nothing that plays changes.
 */
export function planSubroutine(blocks: readonly StoryBlock[], subroutine: {name: string; params: readonly {name: string; type: NewVariableType; value?: string}[]}):
  {at: number; lines: string[]} {
  let last = blocks.length - 1;
  while (last >= 0 && (blocks[last]!.kind === "blank" || blocks[last]!.kind === "comment")) last -= 1;
  const lastBlock = last >= 0 ? blocks[last] : undefined;
  const flowsOn = !!lastBlock && !(lastBlock.kind === "command" && stops.has(lastBlock.name));
  const params: LabelParam[] = subroutine.params.map((param) => ({name: param.name, raw: defaultValue(param.type, param.value)}));
  return {
    at: blocks.length,
    lines: [...(flowsOn ? ["[end]"] : []), "", labelLine(subroutine.name, params), "[return]"],
  };
}
