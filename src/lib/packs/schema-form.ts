// A pack's data file edited as a form, from the JSON Schema its manifest
// declares (`data[].schema`, engine acaab5c8): which field each part of the
// schema is, what a new item starts as, and what an item is called in a list.
// Only what a form can show is read; anything else is left to the source.

import {pickText} from "./declarations.ts";

export type JsonSchema = Record<string, unknown>;

export type FieldKind =
  | "object" | "array" | "string" | "number" | "integer" | "boolean" | "enum" | "const"
  /** A text in each of the game's languages: a string, or an object of strings by language. */
  | "localized"
  | "unknown";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The schema with its `$ref` (`#/$defs/name`, `#/definitions/name`) followed, against the document's root schema. */
export function resolveSchema(schema: unknown, root: unknown): JsonSchema {
  let current = schema;
  for (let depth = 0; depth < 8 && isObject(current) && typeof current.$ref === "string"; depth += 1) {
    const match = /^#\/(\$defs|definitions)\/(.+)$/u.exec(current.$ref);
    const target = match && isObject(root) && isObject(root[match[1]!]) ? (root[match[1]!] as Record<string, unknown>)[decodeURIComponent(match[2]!)] : undefined;
    if (!isObject(target)) return {};
    // Keywords beside the $ref (a title, a description) stay.
    const {$ref: _ref, ...rest} = current;
    current = {...target, ...rest};
  }
  return isObject(current) ? current : {};
}

function alternatives(schema: JsonSchema, root: unknown): JsonSchema[] {
  const list = Array.isArray(schema.oneOf) ? schema.oneOf : Array.isArray(schema.anyOf) ? schema.anyOf : [];
  return list.map((item) => resolveSchema(item, root));
}

function typeOf(schema: JsonSchema): string | undefined {
  if (typeof schema.type === "string") return schema.type;
  if (Array.isArray(schema.type)) return schema.type.find((item): item is string => typeof item === "string" && item !== "null");
  if (isObject(schema.properties)) return "object";
  if (schema.items !== undefined) return "array";
  return undefined;
}

/** Which field a part of the schema is edited with. */
export function fieldKind(schema: unknown, root: unknown): FieldKind {
  const resolved = resolveSchema(schema, root);
  if ("const" in resolved) return "const";
  if (Array.isArray(resolved.enum) && resolved.enum.length > 0) return "enum";
  const options = alternatives(resolved, root);
  if (options.length > 0) {
    const words = options.some((option) => typeOf(option) === "string" && !Array.isArray(option.enum));
    const byLanguage = options.some((option) => typeOf(option) === "object" && isObject(option.additionalProperties) && typeOf(option.additionalProperties) === "string");
    return words && byLanguage ? "localized" : "unknown";
  }
  const type = typeOf(resolved);
  return type === "object" || type === "array" || type === "string" || type === "number" || type === "integer" || type === "boolean" ? type : "unknown";
}

/** What a new value of this schema starts as: its default, else the least that is valid (required properties filled in). */
export function blankValue(schema: unknown, root: unknown): unknown {
  const resolved = resolveSchema(schema, root);
  if ("default" in resolved) return structuredClone(resolved.default);
  if ("const" in resolved) return resolved.const;
  switch (fieldKind(resolved, root)) {
    case "enum": return (resolved.enum as unknown[])[0];
    case "object": {
      const properties = isObject(resolved.properties) ? resolved.properties : {};
      const required = Array.isArray(resolved.required) ? resolved.required.filter((key): key is string => typeof key === "string") : [];
      return Object.fromEntries(required.filter((key) => key in properties).map((key) => [key, blankValue(properties[key], root)]));
    }
    case "array": return [];
    case "number":
    case "integer": return typeof resolved.minimum === "number" ? resolved.minimum : 0;
    case "boolean": return false;
    default: return "";
  }
}

/** A property's name as a field label: the schema's title, else its key in words (`speakerNames` → "Speaker names"). */
export function fieldTitle(key: string, schema: unknown, root: unknown): string {
  const resolved = resolveSchema(schema, root);
  if (typeof resolved.title === "string" && resolved.title.trim()) return resolved.title.trim();
  const words = key.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").replace(/[_-]+/gu, " ").trim().toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
}

/** The properties a form shows, in the schema's order: a `const` (the file's format) is kept as it is, not shown. */
export function shownProperties(schema: unknown, root: unknown): [string, JsonSchema][] {
  const resolved = resolveSchema(schema, root);
  const properties = isObject(resolved.properties) ? resolved.properties : {};
  return Object.entries(properties).filter(([, value]) => fieldKind(value, root) !== "const").map(([key, value]) => [key, resolveSchema(value, root)]);
}

const nameKeys = ["title", "name", "label", "displayName", "text", "id", "key"];

/** An item of a list as the list names it: its title, name, label or id (in the interface language), else its place. */
export function itemName(item: unknown, index: number, locale: string): string {
  if (typeof item === "string" || typeof item === "number") return String(item);
  if (isObject(item)) {
    for (const key of nameKeys) {
      const words = pickText(item[key], locale);
      if (words) return words;
    }
  }
  return `#${index + 1}`;
}
