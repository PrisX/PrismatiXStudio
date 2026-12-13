// A condition in words: 變數, 比較 (是 / 不是 / 大於 / 至少 / 小於 / 至多 /
// 包含 / 不包含 / 成立 / 不成立) and a value, several joined by 而且 (&&) or
// 或者 (||), read from and written as the Story's own condition language,
// so a choice "only with the crumbs" is picked, never typed:
//
//   背包 包含 麵包屑            has(背包,"麵包屑")
//   學力 至少 3 而且 找到 成立   學力>=3 && 找到
//
// A condition the builder cannot show (parentheses, functions, both joins)
// stays a 算式 edited as text.
//
// No React or app imports.

import type {StoryValueType} from "./meta.ts";
import {literalValue, writeValue} from "./operations.ts";

export type Comparison = "is" | "isNot" | "greater" | "atLeast" | "less" | "atMost" | "contains" | "notContains" | "isTrue" | "isFalse";

export interface Clause {
  variable: string;
  comparison: Comparison;
  /** What it is compared with, as the author means it (text unquoted); unused by isTrue / isFalse. */
  value: string;
}

export interface BuiltCondition {
  join: "and" | "or";
  clauses: Clause[];
}

const operators: [string, Comparison][] = [[">=", "atLeast"], ["<=", "atMost"], ["==", "is"], ["!=", "isNot"], [">", "greater"], ["<", "less"]];
const symbol: Partial<Record<Comparison, string>> = {is: "==", isNot: "!=", greater: ">", atLeast: ">=", less: "<", atMost: "<="};
const nameish = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;

/** The comparisons a variable of a type offers. */
export function comparisonsFor(type: StoryValueType): Comparison[] {
  if (type === "integer" || type === "number") return ["is", "isNot", "greater", "atLeast", "less", "atMost"];
  if (type === "boolean") return ["isTrue", "isFalse"];
  if (type === "list" || type === "table") return ["contains", "notContains"];
  return ["is", "isNot"];
}

/** Splits at a join outside quotes and parentheses; null when the other join (or a bracket) is there too. */
function splitJoin(text: string): {join: "and" | "or"; parts: string[]} | null {
  const parts: string[] = [];
  let depth = 0;
  let quote = false;
  let start = 0;
  let join: "and" | "or" | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === "\"") quote = false;
      continue;
    }
    if (char === "\"") quote = true;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (depth === 0 && (text.startsWith("&&", index) || text.startsWith("||", index))) {
      const here = text.startsWith("&&", index) ? "and" : "or";
      if (join && join !== here) return null;
      join = here;
      parts.push(text.slice(start, index));
      start = index + 2;
      index += 1;
    }
  }
  parts.push(text.slice(start));
  return {join: join ?? "and", parts: parts.map((part) => part.trim())};
}

function readClause(text: string): Clause | null {
  const has = /^(!?)\s*has\(\s*([^,\s()]+)\s*,\s*(.+?)\s*\)$/u.exec(text);
  if (has) {
    const value = literalValue(has[3]!);
    if (value === null || !nameish.test(has[2]!)) return null;
    return {variable: has[2]!, comparison: has[1] ? "notContains" : "contains", value};
  }
  if (nameish.test(text)) return {variable: text, comparison: "isTrue", value: ""};
  const negated = /^!\s*([^\s()!]+)$/u.exec(text);
  if (negated && nameish.test(negated[1]!)) return {variable: negated[1]!, comparison: "isFalse", value: ""};
  for (const [op, comparison] of operators) {
    const at = text.indexOf(op);
    if (at <= 0) continue;
    const variable = text.slice(0, at).trim();
    const value = literalValue(text.slice(at + op.length));
    if (!nameish.test(variable) || value === null) return null;
    if (variable === "true" || variable === "false") return null;
    if (value === "true" && comparison === "is") return {variable, comparison: "isTrue", value: ""};
    if (value === "false" && comparison === "is") return {variable, comparison: "isFalse", value: ""};
    return {variable, comparison, value};
  }
  return null;
}

/** The condition as clauses, or null when the builder cannot show it (it stays a calculation). Empty text: no clauses. */
export function readCondition(text: string | null | undefined): BuiltCondition | null {
  const value = (text ?? "").trim();
  if (value === "") return {join: "and", clauses: []};
  const split = splitJoin(value);
  if (!split) return null;
  const clauses: Clause[] = [];
  for (const part of split.parts) {
    const clause = readClause(part);
    if (!clause) return null;
    clauses.push(clause);
  }
  return {join: split.join, clauses};
}

function writeClause(clause: Clause, type: StoryValueType): string {
  switch (clause.comparison) {
    case "isTrue": return clause.variable;
    case "isFalse": return `!${clause.variable}`;
    case "contains":
    case "notContains": {
      const item = /^-?\d+(?:\.\d+)?$/u.test(clause.value.trim()) ? clause.value.trim() : JSON.stringify(clause.value);
      return `${clause.comparison === "notContains" ? "!" : ""}has(${clause.variable}, ${item})`;
    }
    default: {
      const valueType: StoryValueType = type === "list" || type === "table" ? "string" : type;
      return `${clause.variable} ${symbol[clause.comparison]} ${writeValue(valueType, clause.value)}`;
    }
  }
}

/** The condition text for the clauses (`typeOf` gives each variable's type). */
export function writeCondition(condition: BuiltCondition, typeOf: (name: string) => StoryValueType | undefined): string {
  const joined = condition.clauses.filter((clause) => clause.variable).map((clause) => writeClause(clause, typeOf(clause.variable) ?? "string"));
  return joined.join(condition.join === "and" ? " && " : " || ");
}
