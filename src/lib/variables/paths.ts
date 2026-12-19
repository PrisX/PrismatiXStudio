// The screen data a Story variable is shown through: the one place the
// Studio decides what a binding to a variable is called.
//
// The engine (since acaab5c8) publishes every Story variable under its own
// name, in any language (docs/ui-reference.md "Story variables on any screen"):
//   vars.<name>            a number, text or flag
//   vars.<name>.text       the value as a line shows it (a list: its items' names)
//   vars.<name>.percent    a ranged number's place in its range, 0 to 1
//   vars.<name>.minimum / .maximum   a ranged number's ends
//   vars.<name>.items      a list's items (with a catalogue: each record's name, picture, description)
//   vars.<name>.count      how many items a list holds
//   vars.<name>.empty      a list, table or text that holds nothing
// A text mixing words and values is a label's own `template` ("日期：{日期}"),
// which the engine fills in; nothing is published for it.
//
// Projects made before kept the same data under `ext.vars.<alias>.<field>`,
// published by a Studio-written extension; parseVariablePath still reads
// those so the migration (migrate.ts) and old screens show names.
//
// No React or app imports.

import {aliasName, canonicalName} from "./names.ts";
import type {StoryValueType} from "./meta.ts";

/** The engine's root for Story variables. */
export const engineVariableRoot = "vars";
/** Where the Studio's story-data extension published them before the engine did (migrate.ts). */
export const legacyVariableRoot = "ext.vars";

export type VariableField = "value" | "text" | "percent" | "minimum" | "maximum" | "items" | "count" | "empty";

/** What each type can show; a number's percent, minimum and maximum need a range. */
export const fieldsByType: Record<StoryValueType, VariableField[]> = {
  integer: ["text", "value", "percent", "minimum", "maximum"],
  number: ["text", "value", "percent", "minimum", "maximum"],
  string: ["text", "value", "empty"],
  boolean: ["value", "text"],
  list: ["items", "text", "count", "empty"],
  table: ["items", "text", "count", "empty"],
};

/** Fields that exist only for a number with a range. */
export const rangedFields: readonly VariableField[] = ["percent", "minimum", "maximum"];

/** The fields a variable shows: a number's range fields only when it has a range. */
export function fieldsFor(type: StoryValueType, ranged: boolean): VariableField[] {
  return (fieldsByType[type] ?? []).filter((field) => ranged || !rangedFields.includes(field));
}

/** Fields true or false, for showing, hiding or disabling a control. */
export const conditionFields = (type: StoryValueType): VariableField[] =>
  (type === "boolean" ? ["value"] : type === "list" || type === "table" || type === "string" ? ["empty"] : []);

/** Fields a condition compares with a number: a number's value, a list's item count. */
export const comparableFields = (type: StoryValueType): VariableField[] =>
  (type === "integer" || type === "number" ? ["value"] : type === "list" || type === "table" ? ["count"] : []);

/** Whether a field of a variable of this type is a number (a side of a comparison). */
export const numberField = (type: StoryValueType, field: VariableField): boolean =>
  type === "integer" || type === "number" ? field === "value" || field === "minimum" || field === "maximum" || field === "percent" : (type === "list" || type === "table") && field === "count";

/** Fields of a list's items (`item.<field>` in its item design). */
export const itemFields = ["name", "description", "picture", "hasPicture", "text", "id", "key", "value", "known"] as const;

export function variablePath(name: string, field: VariableField): string {
  const canonical = canonicalName(name);
  return field === "value" ? `${engineVariableRoot}.${canonical}` : `${engineVariableRoot}.${canonical}.${field}`;
}

const fields = new Set<VariableField>(["value", "text", "percent", "minimum", "maximum", "items", "count", "empty"]);
const legacyFields = new Set(["value", "text", "percent", "items", "count", "empty"]);

/** The variable and field a binding path shows (null: not a variable's). Reads the old `ext.vars.<alias>.<field>` too. */
export function parseVariablePath(path: string | undefined): {name: string; field: VariableField; legacy?: true} | null {
  if (!path) return null;
  const bare = path.startsWith("!") ? path.slice(1) : path;
  const legacy = `${legacyVariableRoot}.`;
  if (bare.startsWith(legacy)) {
    const rest = bare.slice(legacy.length);
    const dot = rest.lastIndexOf(".");
    if (dot <= 0) return null;
    const field = rest.slice(dot + 1);
    const name = aliasName(rest.slice(0, dot));
    return name !== null && legacyFields.has(field) ? {name, field: field as VariableField, legacy: true} : null;
  }
  if (!bare.startsWith(`${engineVariableRoot}.`)) return null;
  const parts = bare.slice(engineVariableRoot.length + 1).split(".");
  if (parts.length === 1 && parts[0]) return {name: parts[0], field: "value"};
  if (parts.length === 2 && parts[0] && fields.has(parts[1] as VariableField) && parts[1] !== "value") return {name: parts[0], field: parts[1] as VariableField};
  return null;
}
