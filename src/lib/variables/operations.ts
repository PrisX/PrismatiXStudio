// What a 設定變數 line does, in words: 設為 / 加 / 減 / 乘 / 切換 a value, or
// 加入 / 移除 / 清空 a list's items, read from and written as the Story's own
// `[set]` and `[list.*]` lines, so an author never types a calculation:
//
//   設為 5            [set 學力=5]               [set 日期="4月13日"]
//   加 1              [set 學力=學力+1]           with a maximum: [set 學力=min(學力+1,100)]
//   減 1              [set 學力=學力-1]           with a minimum: [set 學力=max(學力-1,0)]
//   乘 2              [set 學力=學力*2]           a whole number by 1.5: round(...)
//   切換              [set 找到=!找到]
//   加入 「麵包屑」     [list.add 背包 "麵包屑"]
//
// Anything else a [set] holds is a 算式 (calculation), kept as written and
// edited as text by those who want to.
//
// No React or app imports.

import type {StoryValueType, VariableMeta} from "./meta.ts";

export type SetOperation =
  | {kind: "set"; value: string}
  | {kind: "add" | "subtract" | "multiply"; amount: number}
  | {kind: "toggle"}
  | {kind: "expression"; expression: string};

export type ListOperation = "add" | "remove" | "clear";

const number = String.raw`(-?\d+(?:\.\d+)?)`;
const escapeName = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** A value as written (a literal: number, true/false, quoted text) to what it means, or null for a calculation. */
export function literalValue(raw: string): string | null {
  const value = raw.trim();
  if (/^-?\d+(?:\.\d+)?$/u.test(value) || value === "true" || value === "false") return value;
  if (value === "") return "";
  if (/^"(?:[^"\\]|\\.)*"$/u.test(value)) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return null;
    }
  }
  return null;
}

/** What `[set name=raw]` does. */
export function readSetOperation(name: string, raw: string): SetOperation {
  const value = raw.trim();
  const literal = literalValue(value);
  if (literal !== null) return {kind: "set", value: literal};
  const self = escapeName(name);
  const match = (pattern: string) => new RegExp(`^${pattern}$`, "u").exec(value.replace(/\s+/gu, ""));
  if (match(`!${self}`) || match(`!\\(${self}\\)`)) return {kind: "toggle"};
  let found = match(`${self}\\+${number}`) ?? match(`min\\(${self}\\+${number},${number}\\)`);
  if (found) return {kind: "add", amount: Number(found[1])};
  found = match(`${self}-${number}`) ?? match(`max\\(${self}-${number},${number}\\)`);
  if (found) return {kind: "subtract", amount: Number(found[1])};
  found = match(`${self}\\*${number}`) ?? match(`round\\(${self}\\*${number}\\)`) ??
    match(`min\\(max\\((?:round\\()?${self}\\*${number}\\)?,${number}\\),${number}\\)`);
  if (found) return {kind: "multiply", amount: Number(found[1])};
  return {kind: "expression", expression: value};
}

/** How a number is written: whole numbers without a point, others with one. */
function numberText(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}

/** The value written for a type from what the author typed (text is quoted for them). */
export function writeValue(type: StoryValueType, typed: string): string {
  const value = typed.trim();
  if (type === "boolean") return value === "true" ? "true" : "false";
  if (type === "integer") return /^-?\d+$/u.test(value) ? String(Number(value)) : String(Math.round(Number(value)) || 0);
  if (type === "number") {
    const parsed = Number(value);
    const written = Number.isFinite(parsed) ? numberText(parsed) : "0";
    return written.includes(".") ? written : `${written}.0`;
  }
  return JSON.stringify(typed);
}

/** The `[set]` value (after `=`) for an operation, kept inside the variable's range. Written without spaces: one argument. */
export function writeSetOperation(name: string, type: StoryValueType, operation: SetOperation, meta: VariableMeta = {}): string {
  switch (operation.kind) {
    case "set": return writeValue(type, operation.value);
    case "toggle": return `!${name}`;
    case "expression": return operation.expression.trim();
    case "add": {
      const step = `${name}+${numberText(operation.amount)}`;
      return meta.max !== undefined ? `min(${step},${numberText(meta.max)})` : step;
    }
    case "subtract": {
      const step = `${name}-${numberText(operation.amount)}`;
      return meta.min !== undefined ? `max(${step},${numberText(meta.min)})` : step;
    }
    case "multiply": {
      let step = `${name}*${numberText(operation.amount)}`;
      if (type === "integer" && !Number.isInteger(operation.amount)) step = `round(${step})`;
      if (meta.min !== undefined && meta.max !== undefined) return `min(max(${step},${numberText(meta.min)}),${numberText(meta.max)})`;
      return step;
    }
  }
}

/** The operations offered for a type, in the order the picker shows them. */
export function operationsFor(type: StoryValueType): (SetOperation["kind"] | `list.${ListOperation}`)[] {
  if (type === "integer" || type === "number") return ["set", "add", "subtract", "multiply"];
  if (type === "boolean") return ["set", "toggle"];
  if (type === "list") return ["list.add", "list.remove", "list.clear"];
  if (type === "table") return [];
  return ["set"];
}

/** A list line: `[list.add 背包 "麵包屑"]`. The item is text unless it is a number. */
export function writeListLine(operation: ListOperation, list: string, item = ""): string {
  if (operation === "clear") return `[list.clear ${list}]`;
  const value = /^-?\d+(?:\.\d+)?$/u.test(item.trim()) ? item.trim() : JSON.stringify(item);
  return `[list.${operation} ${list} ${value}]`;
}
