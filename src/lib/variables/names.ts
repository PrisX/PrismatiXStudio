// Story variable names, and the safe id each has on screens.
//
// A Story variable may be named in any language (`[var 學力=0]`; the engine's
// docs/story-reference.md "Names in any language"), but a screen binding path
// is ASCII only in the pinned engine (Contracts/ui.schema.json: bindings and
// player.uiData keys match ^[A-Za-z_][A-Za-z0-9_]*(\.…)*$). So every variable
// has an alias for screens: its own name when that is already an ASCII
// identifier, else `v_` and its code points in hex (`學力` -> `v_5b78_529b`).
// The alias is a pure function of the name, so nothing needs storing, and the
// Studio always shows the author's name (aliasName reads it back).
//
// No React or app imports: the bridge and node tests run it.

/** A variable name the compiler reads in a calculation: no `-`, `.` or leading digit (PXSTORY1250). */
const variableName = /^[\p{ID_Start}_][\p{ID_Continue}]*$/u;
const asciiIdentifier = /^[A-Za-z_][A-Za-z0-9_]*$/u;
/** Invisible characters the engine refuses in a name (zero-width joiners, variation selectors, soft hyphens, direction marks). */
const invisible = /[­​-‏‪-‮⁠-⁤︀-️\u{E0100}-\u{E01EF}]/u;
/** Words that cannot be a variable: values, [var]'s own options, and the condition words. */
const reserved = new Set(["true", "false", "type", "scope", "in", "and", "or", "not", "null"]);

export type VariableNameProblem = "empty" | "spaces" | "signs" | "digit" | "reserved" | "invisible" | "taken";

/** Why `typed` cannot name a new variable (null: it can). `taken`: names already in use. */
export function variableNameProblem(typed: string, taken: ReadonlySet<string> = new Set()): VariableNameProblem | null {
  const name = typed.trim().normalize("NFKC");
  if (name === "") return "empty";
  if (/\s/u.test(name)) return "spaces";
  if (invisible.test(name)) return "invisible";
  if (/^\p{N}/u.test(name)) return "digit";
  if (!variableName.test(name)) return "signs";
  if (reserved.has(name)) return "reserved";
  if (taken.has(name)) return "taken";
  return null;
}

/** The name a variable is compiled under (the engine reads names in NFKC). */
export function canonicalName(name: string): string {
  return name.trim().normalize("NFKC");
}

/** The ASCII id a variable has on screens. */
export function variableAlias(name: string): string {
  const canonical = canonicalName(name);
  // An ASCII name that looks like an alias would read back as another name: it is escaped too.
  if (asciiIdentifier.test(canonical) && !canonical.startsWith("v_")) return canonical;
  return `v_${[...canonical].map((char) => char.codePointAt(0)!.toString(16)).join("_")}`;
}

/** The variable name an alias stands for (null: not an alias of any name). */
export function aliasName(alias: string): string | null {
  if (!alias.startsWith("v_")) return asciiIdentifier.test(alias) ? alias : null;
  const parts = alias.slice(2).split("_");
  if (parts.length === 0 || parts.some((part) => !/^[0-9a-f]{1,6}$/u.test(part))) return null;
  try {
    const name = String.fromCodePoint(...parts.map((part) => Number.parseInt(part, 16)));
    return variableAlias(name) === alias ? name : null;
  } catch {
    return null;
  }
}
