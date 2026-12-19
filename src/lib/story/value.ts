// Values an author types into a field that takes a calculation ([set], [var],
// [list.add], [return] …). Since storySyntaxRevision 4 text values are always
// quoted (`[set name="Aoi"]`); authors never type the quotes: whatever reads
// as a number, true/false, a list or table, a variable, or a calculation over
// variables and functions stays as typed, and anything else is text and gets
// quoted. No React: node tests run it.

const quoted = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/u;
const literal = /^(?:-?\d+(?:\.\d+)?|true|false|null)$/u;
const nameSource = /[\p{ID_Start}_][\p{ID_Continue}]*/gu;
/** Characters a calculation is made of besides names, numbers and quoted text. */
const calculation = /^[\s\d.+\-*/%()<>=!&|,?:[\]{}]*$/u;

const builtins = new Set<string>(["true", "false", "null", "and", "or", "not"]);

/** The functions a calculation may call (the SDK's storyExpressionFunctions; a test keeps them equal to the command schema's). */
export const calculationFunctionNames = ["random", "chance", "min", "max", "abs", "floor", "ceil", "round", "count", "has", "item", "get", "keys", "pick"] as const;

export function calculationFunctions(): Set<string> {
  return new Set(calculationFunctionNames);
}

/**
 * A typed number in the half-width form the language reads: full-width
 * digits, signs and points (an input method's `１０`, `－３．５`) and digit
 * groups (`1,000`) become `10`, `-3.5`, `1000`. Null when it is no number, or
 * when it starts with a 0 followed by more digits (`007`, `0912`: an ID or a
 * phone number, kept as text).
 */
export function typedNumber(typed: string): string | null {
  const value = typed.trim()
    .replace(/[０-９]/gu, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xFF10 + 48))
    .replace(/[－−‐‑‒–]/gu, "-")
    .replace(/＋/gu, "+")
    .replace(/[．]/gu, ".")
    .replace(/[，]/gu, ",");
  const grouped = /^[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/u.test(value) ? value.replace(/,/gu, "") : value;
  if (!/^[-+]?\d+(?:\.\d+)?$/u.test(grouped)) return null;
  if (/^[-+]?0\d/u.test(grouped)) return null;
  return grouped.replace(/^\+/u, "");
}

/** How a typed value will be written: a number, text (quoted), or as typed (a variable, a calculation, true/false, a list). */
export type ValueKind = "number" | "text" | "other";

/** What formulaValue makes of `typed`, for the field to show (文字 / 數字). */
export function valueKind(typed: string, variables: ReadonlySet<string>, functions: ReadonlySet<string> = calculationFunctions()): ValueKind {
  const written = formulaValue(typed, variables, functions);
  if (/^-?\d+(?:\.\d+)?$/u.test(written)) return "number";
  return quoted.test(written) && !quoted.test(typed.trim()) ? "text" : quoted.test(typed.trim()) ? "text" : "other";
}

/** Whether `typed` could be read either way (digits): the field offers the other one. */
export function numberOrText(typed: string): boolean {
  const value = shownValue(typed.trim()) ?? "";
  return /^[-+]?[\d０-９][\d０-９,.，．]*$/u.test(value.replace(/^[－−]/u, "-"));
}

/** `typed` written as the other kind: a number as text, digits in text as a number (when they read as one). */
export function flipValueKind(written: string): string {
  const value = written.trim();
  if (quoted.test(value)) {
    const inner = shownValue(value) ?? "";
    const number = typedNumber(inner) ?? (/^[-+]?\d+(?:\.\d+)?$/u.test(inner) ? String(Number(inner)) : null);
    return number ?? value;
  }
  return JSON.stringify(value);
}

/**
 * What to write for a typed value: as typed when it is already a value or a
 * calculation over `variables` (and functions), quoted text otherwise. A
 * number typed with full-width digits or digit groups is written half-width;
 * digits with a leading 0 stay text.
 */
export function formulaValue(typed: string, variables: ReadonlySet<string>, functions: ReadonlySet<string> = calculationFunctions()): string {
  const value = typed.trim();
  if (value === "") return "\"\"";
  const number = typedNumber(value);
  if (number !== null) return number;
  if (/^[-+]?\d+(?:\.\d+)?$/u.test(value)) return JSON.stringify(value);
  if (quoted.test(value) || literal.test(value)) return value;
  if ((value.startsWith("[") && value.endsWith("]")) || (value.startsWith("{") && value.endsWith("}"))) return value;
  // A calculation: every name is a variable or a function, and the rest is operators, numbers and quoted text.
  const withoutText = value.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gu, "0");
  const names = withoutText.match(nameSource) ?? [];
  const known = names.length > 0 && names.every((name) => variables.has(name) || functions.has(name) || builtins.has(name));
  if (known && calculation.test(withoutText.replace(nameSource, "0"))) return value;
  return JSON.stringify(value);
}

/** The text a quoted value shows in a field (`"Aoi"` → Aoi); anything else as written. */
export function shownValue(written: string | undefined): string | undefined {
  if (written === undefined) return undefined;
  const value = written.trim();
  if (!quoted.test(value)) return written;
  try {
    return value.startsWith("\"") ? JSON.parse(value) as string : value.slice(1, -1).replace(/\\'/gu, "'");
  } catch {
    return value.slice(1, -1);
  }
}

/** A project file as a value shows it: its name without folder or extension (`Content/Maps/town/town.map.json` → town). */
export function fileStem(path: string): string {
  const name = path.split("/").pop() ?? path;
  const dot = name.indexOf(".", 1);
  return dot > 0 ? name.slice(0, dot) : name;
}
