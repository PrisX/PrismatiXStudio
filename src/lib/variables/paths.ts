// The screen data a Story variable is shown through: the one place the
// Studio decides what a binding to a variable is called.
//
// The pinned engine (d61b4c56) publishes only a list's or table's
// `vars.<name>.items` / `.count`, and only for ASCII names a binding can
// spell. Until it publishes every variable, the Studio's story-data runtime
// (runtime.ts, an extension the Studio writes into the project) publishes
// them under `ext.vars.<alias>.<field>` (extensions may only publish under
// `ext.`). When the engine publishes them itself, `variableRoot` and the
// fields change here, and `parseVariablePath` keeps reading the old paths so
// existing screens are rewritten (rewriteVariablePath).
//
// No React or app imports.

import {aliasName, variableAlias} from "./names.ts";
import type {StoryValueType} from "./meta.ts";

export const variableRoot = "ext.vars";

/**
 * value    the value itself (number, text, true/false)
 * text     the value as text (a list: its items' names joined)
 * percent  a number's place in its range, 0 to 100 (what a meter shows)
 * items    a list's items: key, id, text, name, picture, description, hasPicture
 * count    how many items a list holds
 * empty    whether a list is empty
 */
export type VariableField = "value" | "text" | "percent" | "items" | "count" | "empty";

export const fieldsByType: Record<StoryValueType, VariableField[]> = {
  integer: ["text", "value", "percent"],
  number: ["text", "value", "percent"],
  string: ["text", "value"],
  boolean: ["value", "text"],
  list: ["items", "text", "count", "empty"],
  table: ["items", "text", "count", "empty"],
};

/** Fields true or false, for showing, hiding or disabling a control. */
export const conditionFields = (type: StoryValueType): VariableField[] => (type === "boolean" ? ["value"] : type === "list" || type === "table" ? ["empty"] : []);

/** Fields of a list's items (`item.<field>` in its item design). */
export const itemFields = ["name", "description", "picture", "hasPicture", "text", "id", "key"] as const;

export function variablePath(name: string, field: VariableField): string {
  return `${variableRoot}.${variableAlias(name)}.${field}`;
}

const fields = new Set<VariableField>(["value", "text", "percent", "items", "count", "empty"]);

/** The variable and field a binding path shows (null: not a variable's). Reads `vars.<name>.items` too. */
export function parseVariablePath(path: string | undefined): {name: string; field: VariableField} | null {
  if (!path) return null;
  const bare = path.startsWith("!") ? path.slice(1) : path;
  const prefix = `${variableRoot}.`;
  if (bare.startsWith(prefix)) {
    const rest = bare.slice(prefix.length);
    const dot = rest.lastIndexOf(".");
    if (dot <= 0) return null;
    const field = rest.slice(dot + 1) as VariableField;
    const name = aliasName(rest.slice(0, dot));
    return name !== null && fields.has(field) ? {name, field} : null;
  }
  const engine = /^vars\.([^.]+)\.(items|count)$/u.exec(bare);
  return engine ? {name: engine[1]!, field: engine[2] as VariableField} : null;
}

/** A template's text on screens ("日期：{日期}"): its own path, which the runtime fills in. */
export function templatePath(template: string): string {
  let hash = 0x811c9dc5;
  for (const char of template) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${variableRoot}.tpl.t${hash.toString(16).padStart(8, "0")}`;
}

/** The names a template shows: `{name}` pieces (`{{` is a brace). */
export function templateNames(template: string): string[] {
  const names: string[] = [];
  for (const match of template.matchAll(/\{\{|\{([^{}]+)\}/gu)) if (match[1] !== undefined && !names.includes(match[1].trim())) names.push(match[1].trim());
  return names;
}

/** A template with each `{name}` replaced by `value(name)`. */
export function fillTemplate(template: string, value: (name: string) => string): string {
  return template.replace(/\{\{|\{([^{}]+)\}/gu, (_whole, name: string | undefined) => (name === undefined ? "{" : value(name.trim())));
}
