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
 * What to write for a typed value: as typed when it is already a value or a
 * calculation over `variables` (and functions), quoted text otherwise.
 */
export function formulaValue(typed: string, variables: ReadonlySet<string>, functions: ReadonlySet<string> = calculationFunctions()): string {
  const value = typed.trim();
  if (value === "") return "\"\"";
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
