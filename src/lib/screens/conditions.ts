// A screen condition (visibleWhen, enabledWhen) as the Studio edits it: a
// true-or-false path, maybe with "not" in front (`!vars.met`), or a
// comparison of a number with a number or another path (`vars.coins > 0`,
// `vars.coins >= vars.price`, `item.price >= 100`), the text form the
// engine reads (authoring SDK parseUiCondition, engine 81876838). The
// inspector builds one from menus; the sketch evaluates it as the Player does.
//
// No React or app imports: node tests run it.

import type {JsonValue} from "./model.ts";

export type CompareOp = "==" | "!=" | "<" | "<=" | ">" | ">=";
export const compareOps: readonly CompareOp[] = [">", ">=", "==", "!=", "<", "<="];

export interface ParsedCondition {
  /** The path compared or tested. */
  path: string;
  /** `!path`: true when the path is false (no comparison). */
  negate: boolean;
  /** A comparison: with a number, or with another path. */
  compare?: {op: CompareOp; value: number} | {op: CompareOp; path: string};
}

// The same reading as the SDK's parseUiCondition.
const comparisonPattern = /^\s*([A-Za-z0-9_\u0080-\uFFFF]+(?:\.[A-Za-z0-9_\u0080-\uFFFF]+|\[\d+\])*)\s*(==|!=|<=|>=|<|>|=|≠|≤|≥)\s*(.+?)\s*$/u;
const numberPattern = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/iu;
const pathPattern = /^[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_\u0080-\uFFFF]*(?:\.[A-Za-z0-9_\u0080-\uFFFF]+|\[\d+\])*$/u;
const spelled: Record<string, CompareOp> = {"=": "==", "≠": "!=", "≤": "<=", "≥": ">="};

/** A condition's parts; null for an empty one or a comparison with neither a number nor a path. */
export function parseCondition(text: string | undefined): ParsedCondition | null {
  const trimmed = text?.trim();
  if (!trimmed) return null;
  const compared = comparisonPattern.exec(trimmed);
  if (!compared) {
    const negate = trimmed.startsWith("!");
    const path = (negate ? trimmed.slice(1) : trimmed).trim();
    return path ? {path, negate} : null;
  }
  const op = spelled[compared[2]!] ?? compared[2] as CompareOp;
  const right = compared[3]!;
  if (numberPattern.test(right) && Number.isFinite(Number(right))) return {path: compared[1]!, negate: false, compare: {op, value: Number(right)}};
  if (pathPattern.test(right)) return {path: compared[1]!, negate: false, compare: {op, path: right}};
  return null;
}

/** The text form the screen keeps (and the TSX writes). */
export function writeCondition(condition: ParsedCondition): string {
  if (!condition.compare) return `${condition.negate ? "!" : ""}${condition.path}`;
  const right = "value" in condition.compare ? String(condition.compare.value) : condition.compare.path;
  return `${condition.path} ${condition.compare.op} ${right}`;
}

/** Every path a condition reads (both sides of a comparison). */
export function conditionPaths(text: string | undefined): string[] {
  const parsed = parseCondition(text);
  if (!parsed) return [];
  return parsed.compare && "path" in parsed.compare ? [parsed.path, parsed.compare.path] : [parsed.path];
}

/** The path a condition tests first (its left side), without "not". */
export function conditionPath(text: string | undefined): string | undefined {
  return parseCondition(text)?.path;
}

function compare(op: CompareOp, left: number, right: number): boolean {
  switch (op) {
    case "==": return left === right;
    case "!=": return left !== right;
    case "<": return left < right;
    case "<=": return left <= right;
    case ">": return left > right;
    case ">=": return left >= right;
  }
}

/**
 * A condition under sample data, as the Player decides it: a comparison is
 * false when a side is not a number (PXUI2125); a path alone is its yes/no
 * value. A Story variable that is not yes/no, tested alone, is a binding the
 * Player leaves out (PXBUILD2109): the control shows. A path with no sample
 * value counts as true, so the sketch shows what it cannot know.
 */
export function evaluateCondition(text: string, read: (path: string) => JsonValue | undefined): boolean {
  const parsed = parseCondition(text);
  if (!parsed) return true;
  const left = read(parsed.path);
  if (parsed.compare) {
    const right = "value" in parsed.compare ? parsed.compare.value : read(parsed.compare.path);
    if (left === undefined || right === undefined) return true;
    return typeof left === "number" && typeof right === "number" ? compare(parsed.compare.op, left, right) : false;
  }
  if (left === undefined) return true;
  if (parsed.path.startsWith("vars.") && typeof left !== "boolean") return true;
  const truthy = left === true || (typeof left === "number" && left !== 0) || (typeof left === "string" && left !== "");
  return parsed.negate ? !truthy : truthy;
}
