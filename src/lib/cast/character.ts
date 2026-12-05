import type {CharacterDocument, CharacterExpression, CharacterInfo} from "../project/types.ts";
import {validateNameStyle} from "./name-style.ts";
import {isStoryName, normalizeStoryName} from "../story/sdk/story-syntax.js";

// The `.pxcharacter` source document as the Cast workspace edits it. Every
// edit is a pure function from one document to the next; unknown fields and
// key order are kept, and the text is written back in a compact, diffable
// layout (one expression per line) that the CLI and SDK read unchanged.

/** Contract identifier pattern (common.schema.json#/$defs/identifier). */
export const identifierPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;
/** What `prismatix add character` accepts as the alias of a new character. */
export const newAliasPattern = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/u;

/**
 * A character or expression alias: a Story name in any script (`小明`, `ｶﾈ`
 * read as `カネ`), as the character contract has it (common.schema.json
 * storyName) since the engine's 7760dd28; once the ASCII identifier pattern.
 */
export function isIdentifier(value: string): boolean {
  return value.length > 0 && value.length <= 256 && isStoryName(value);
}

export function parseCharacter(text: string): {doc: CharacterDocument | null; error?: string} {
  try {
    const value = JSON.parse(text.startsWith("﻿") ? text.slice(1) : text) as unknown;
    if (value === null || typeof value !== "object" || Array.isArray(value)) return {doc: null, error: "not-an-object"};
    const doc = value as CharacterDocument;
    if (!Array.isArray(doc.expressions)) doc.expressions = [];
    if (!Array.isArray(doc.aliases)) doc.aliases = [];
    for (const expression of doc.expressions) if (!Array.isArray(expression.aliases)) expression.aliases = [];
    return {doc};
  } catch (error) {
    return {doc: null, error: (error as Error).message};
  }
}

/**
 * Top-level keys one per line, each expression on one line. Values keep the
 * order they were authored in; nothing is added or dropped.
 */
export function formatCharacter(doc: CharacterDocument): string {
  const lines = Object.entries(doc).map(([key, value]) => {
    if (key === "expressions" && Array.isArray(value)) {
      if (value.length === 0) return `  "expressions": []`;
      const items = value.map((expression) => `    ${JSON.stringify(expression)}`).join(",\n");
      return `  "expressions": [\n${items}\n  ]`;
    }
    return `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`;
  });
  return `{\n${lines.join(",\n")}\n}\n`;
}

const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;

/** The expression the game shows when Story names none (as the SDK resolves it). */
export function defaultIndex(doc: CharacterDocument): number {
  const reference = doc.defaultExpressionId;
  if (typeof reference === "string") {
    const index = doc.expressions.findIndex((expression) => uuidPattern.test(reference)
      ? expression.id === reference
      : expression.name === reference || expression.aliases.includes(reference) || expression.id === reference);
    if (index >= 0) return index;
  }
  return doc.expressions.length > 0 ? 0 : -1;
}

/** The index carrying the conventional `default` alias, if any. */
export function defaultAliasIndex(doc: CharacterDocument): number {
  return doc.expressions.findIndex((expression) => expression.aliases.includes("default"));
}

function clone(doc: CharacterDocument): CharacterDocument {
  return structuredClone(doc);
}

/** A stable way to point at an expression from `defaultExpressionId`. */
function referenceOf(expression: CharacterExpression): string {
  if (expression.id) return expression.id;
  if (expression.aliases.includes("default")) return "default";
  return expression.aliases[0] ?? expression.name;
}

/**
 * Makes `index` the default: the `default` alias moves to it, and
 * `defaultExpressionId` is written whenever the first expression is not it.
 */
export function setDefault(doc: CharacterDocument, index: number): CharacterDocument {
  const next = clone(doc);
  next.expressions.forEach((expression, at) => {
    if (at !== index) expression.aliases = expression.aliases.filter((alias) => alias !== "default");
  });
  const target = next.expressions[index];
  if (!target) return next;
  if (!target.aliases.includes("default")) target.aliases = [...target.aliases, "default"];
  if (index !== 0 || next.defaultExpressionId !== undefined) next.defaultExpressionId = referenceOf(target);
  return next;
}

/** Keeps the default expression the same after the list changes order. */
function pinDefault(before: CharacterDocument, after: CharacterDocument): CharacterDocument {
  const previous = before.expressions[defaultIndex(before)];
  if (!previous) return after;
  const now = after.expressions.findIndex((expression) => sameExpression(expression, previous));
  if (now < 0) return after;
  if (defaultIndex(after) === now) return after;
  return {...after, defaultExpressionId: referenceOf(after.expressions[now]!)};
}

function sameExpression(left: CharacterExpression, right: CharacterExpression) {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

export function moveExpressions(doc: CharacterDocument, from: number, to: number): CharacterDocument {
  const next = clone(doc);
  const [moved] = next.expressions.splice(from, 1);
  if (!moved) return doc;
  next.expressions.splice(to, 0, moved);
  return pinDefault(doc, next);
}

export function updateExpression(doc: CharacterDocument, index: number, changes: Partial<CharacterExpression>): CharacterDocument {
  const next = clone(doc);
  const current = next.expressions[index];
  if (!current) return doc;
  const merged: CharacterExpression = {...current};
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  next.expressions[index] = merged;
  // Story and the default may point at the old name; keep them working.
  if (changes.name !== undefined && changes.name !== current.name && next.defaultExpressionId === current.name)
    next.defaultExpressionId = changes.name;
  return next;
}

export function removeExpressions(doc: CharacterDocument, indexes: readonly number[]): CharacterDocument {
  const drop = new Set(indexes);
  const next = clone(doc);
  const defaultExpression = doc.expressions[defaultIndex(doc)];
  next.expressions = next.expressions.filter((_, index) => !drop.has(index));
  if (defaultExpression && drop.has(defaultIndex(doc))) {
    // The default went away: the first remaining one becomes the default.
    if (typeof next.defaultExpressionId === "string") delete next.defaultExpressionId;
    return next;
  }
  return pinDefault(doc, next);
}

/** Every Story lookup key of the character (expression ids, names, aliases). */
export function lookupKeys(doc: CharacterDocument, except?: number): Set<string> {
  const keys = new Set<string>(doc.aliases);
  doc.expressions.forEach((expression, index) => {
    if (index === except) return;
    if (expression.id) keys.add(expression.id);
    keys.add(expression.name);
    for (const alias of expression.aliases) keys.add(alias);
  });
  return keys;
}

export function uniqueKey(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let counter = 2; ; counter += 1) {
    const candidate = `${base}-${counter}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export function duplicateExpressions(doc: CharacterDocument, indexes: readonly number[]): {doc: CharacterDocument; added: number[]} {
  const next = clone(doc);
  const added: number[] = [];
  const sorted = [...indexes].sort((a, b) => a - b);
  let offset = 0;
  for (const index of sorted) {
    const source = doc.expressions[index];
    if (!source) continue;
    const taken = lookupKeys(next);
    const copy: CharacterExpression = structuredClone(source);
    delete copy.id;
    copy.name = uniqueKey(`${source.name}-copy`, taken);
    taken.add(copy.name);
    copy.aliases = source.aliases.filter((alias) => alias !== "default").map((alias) => {
      const value = uniqueKey(`${alias}-copy`, taken);
      taken.add(value);
      return value;
    });
    const at = index + offset + 1;
    next.expressions.splice(at, 0, copy);
    added.push(at);
    offset += 1;
  }
  return {doc: pinDefault(doc, next), added};
}

/** Expressions that show the same image file, grouped by path. */
export function sharedImages(doc: CharacterDocument): Map<string, number[]> {
  const byPath = new Map<string, number[]>();
  doc.expressions.forEach((expression, index) => {
    if (!expression.assetPath) return;
    const list = byPath.get(expression.assetPath) ?? [];
    list.push(index);
    byPath.set(expression.assetPath, list);
  });
  for (const [path, list] of byPath) if (list.length < 2) byPath.delete(path);
  return byPath;
}

export function expressionKey(expression: CharacterExpression): string {
  return expression.aliases.find((alias) => alias !== "default") ?? expression.aliases[0] ?? expression.name;
}

/** Finds the expression a Story key names (name, alias or id). */
export function findExpression(doc: CharacterDocument, key: string): number {
  return doc.expressions.findIndex((expression) => expression.name === key || expression.aliases.includes(key) || expression.id === key);
}

export function isPortrait(path: string | undefined): boolean {
  return !!path && path.toLowerCase().endsWith(".pxportrait");
}

// Validation -----------------------------------------------------------------

export type CastIssueKey =
  | "issue.aliasPattern"
  | "issue.aliasTaken"
  | "issue.aliasMissing"
  | "issue.nameMissing"
  | "issue.keyDuplicate"
  | "issue.expressionAliasPattern"
  | "issue.expressionAliasCharacter"
  | "issue.imageMissing"
  | "issue.imageNotFound"
  | "issue.faceNotFound"
  | "issue.colorPattern"
  | "issue.defaultMismatch"
  | "issue.unsafePath"
  | "issue.localeName"
  | "issue.nameStyleValue"
  | "issue.nameStyleRange"
  | "issue.nameFontNotFound"
  | "issue.plateNotFound";

export interface CastIssue {
  severity: "error" | "warning";
  key: CastIssueKey;
  values?: Record<string, string | number>;
  /** Expression index the issue belongs to, when it has one. */
  expression?: number;
  field?: "alias" | "name" | "image" | "face" | "color" | "default" | "displayNames" | "nameStyle";
}

const safePathPattern = /^(?!asset:)(?![A-Za-z]:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\\).+$/u;
export function isSafePath(path: string): boolean {
  return safePathPattern.test(path);
}
const localePattern = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u;

/**
 * Checks a character the way the SDK will (identifier patterns, unique
 * lookup keys, unique aliases in the cast) so problems show while editing.
 */
export function validateCharacter(doc: CharacterDocument, others: readonly CharacterInfo[], fileExists: (rel: string) => boolean): CastIssue[] {
  const issues: CastIssue[] = [];
  if (!doc.displayName?.trim()) issues.push({severity: "error", key: "issue.nameMissing", field: "name"});
  if (doc.aliases.length === 0) issues.push({severity: "error", key: "issue.aliasMissing", field: "alias"});
  const otherKeys = new Map<string, string>();
  for (const other of others) {
    for (const alias of other.doc?.aliases ?? [other.alias]) otherKeys.set(alias, other.displayName);
    otherKeys.set(other.displayName, other.displayName);
  }
  for (const alias of doc.aliases) {
    if (!isIdentifier(alias)) issues.push({severity: "error", key: "issue.aliasPattern", values: {alias}, field: "alias"});
    const owner = otherKeys.get(alias);
    if (owner !== undefined) issues.push({severity: "error", key: "issue.aliasTaken", values: {alias, owner}, field: "alias"});
  }
  if (otherKeys.has(doc.displayName) && !doc.aliases.includes(doc.displayName))
    issues.push({severity: "warning", key: "issue.aliasTaken", values: {alias: doc.displayName, owner: otherKeys.get(doc.displayName)!}, field: "name"});
  if (doc.nameColor !== undefined && !/^#(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/u.test(doc.nameColor))
    issues.push({severity: "error", key: "issue.colorPattern", values: {value: String(doc.nameColor)}, field: "color"});
  issues.push(...validateNameStyle(doc.nameStyle, fileExists, isSafePath));
  for (const locale of Object.keys(doc.displayNames ?? {}))
    if (!localePattern.test(locale)) issues.push({severity: "error", key: "issue.localeName", values: {locale}, field: "displayNames"});

  // Lookup keys: every id, name and alias must be unambiguous (PXSDKSEM1117).
  const counts = new Map<string, number[]>();
  const add = (key: string | undefined, index: number) => {
    if (!key) return;
    const list = counts.get(key) ?? [];
    list.push(index);
    counts.set(key, list);
  };
  doc.expressions.forEach((expression, index) => {
    add(expression.id, index);
    add(expression.name, index);
    for (const alias of expression.aliases) add(alias, index);
  });
  for (const [key, list] of counts) {
    if (list.length < 2) continue;
    for (const index of new Set(list)) issues.push({severity: "error", key: "issue.keyDuplicate", values: {key}, expression: index, field: "alias"});
  }
  const characterAliases = new Set(doc.aliases);
  doc.expressions.forEach((expression, index) => {
    if (!expression.name?.trim()) issues.push({severity: "error", key: "issue.nameMissing", expression: index, field: "name"});
    for (const alias of expression.aliases) {
      if (!isIdentifier(alias)) issues.push({severity: "error", key: "issue.expressionAliasPattern", values: {alias}, expression: index, field: "alias"});
      if (characterAliases.has(alias)) issues.push({severity: "error", key: "issue.expressionAliasCharacter", values: {alias}, expression: index, field: "alias"});
    }
    if (!expression.assetPath && !expression.assetId) issues.push({severity: "error", key: "issue.imageMissing", expression: index, field: "image"});
    if (expression.assetPath) {
      if (!isSafePath(expression.assetPath)) issues.push({severity: "error", key: "issue.unsafePath", values: {path: expression.assetPath}, expression: index, field: "image"});
      else if (!fileExists(expression.assetPath)) issues.push({severity: "error", key: "issue.imageNotFound", values: {path: expression.assetPath}, expression: index, field: "image"});
    }
    if (expression.facePath) {
      if (!isSafePath(expression.facePath)) issues.push({severity: "error", key: "issue.unsafePath", values: {path: expression.facePath}, expression: index, field: "face"});
      else if (!fileExists(expression.facePath)) issues.push({severity: "error", key: "issue.faceNotFound", values: {path: expression.facePath}, expression: index, field: "face"});
    }
  });
  const aliasIndex = defaultAliasIndex(doc);
  if (aliasIndex >= 0 && aliasIndex !== defaultIndex(doc))
    issues.push({severity: "warning", key: "issue.defaultMismatch", values: {name: doc.expressions[aliasIndex]!.name}, expression: aliasIndex, field: "default"});
  return issues;
}

// Inferring expressions from file names ------------------------------------------

const defaultStems = ["default", "normal", "neutral", "base", "idle"];

export function isDefaultStem(stem: string): boolean {
  return defaultStems.includes(stem.toLowerCase());
}

/** An identifier made from a file stem, or undefined when nothing usable is left. */
export function slugify(value: string): string | undefined {
  const slug = value.normalize("NFKD").replace(/[̀-ͯ]/gu, "")
    .replace(/[^A-Za-z0-9._-]+/gu, "_").replace(/^[._-]+|[._-]+$/gu, "").replace(/_{2,}/gu, "_");
  return slug && isIdentifier(slug) ? slug : undefined;
}

/** Strips a prefix every stem shares (`hikari-smile`, `hikari-happy` -> `smile`, `happy`). */
export function stripCommonPrefix(stems: readonly string[], alias?: string): string[] {
  const strip = (stem: string, prefix: string) => (stem.length > prefix.length ? stem.slice(prefix.length) : stem);
  let result = [...stems];
  if (alias) {
    const pattern = new RegExp(`^${alias.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}[-_ .]`, "iu");
    result = result.map((stem) => {
      const match = pattern.exec(stem);
      return match ? strip(stem, match[0]) : stem;
    });
  }
  if (result.length < 2) return result;
  let prefix = result[0]!;
  for (const stem of result) while (prefix && !stem.startsWith(prefix)) prefix = prefix.slice(0, -1);
  const cut = Math.max(prefix.lastIndexOf("-"), prefix.lastIndexOf("_"), prefix.lastIndexOf(" "), prefix.lastIndexOf("."));
  if (cut < 0) return result;
  const shared = prefix.slice(0, cut + 1);
  return result.map((stem) => strip(stem, shared));
}

/** `face_smile`, `face-smile`, `smile_face`, `smile-face` -> `smile`. */
export function faceTarget(stem: string): string | undefined {
  const match = /^(?:face|f)[-_ ](.+)$/iu.exec(stem) ?? /^(.+)[-_ ]face$/iu.exec(stem);
  return match?.[1];
}

export {normalizeStoryName};

export function newCharacterDocument(alias: string, displayName: string): CharacterDocument {
  return {format: "PrismatiXCharacter", schemaRevision: 1, revision: 1, displayName, aliases: [alias], expressions: []};
}

/** Whether `alias` may be a new character's script name: a Story name in any language (storySyntaxRevision 4). */
export function isNewAlias(alias: string): boolean {
  return alias.length <= 64 && isStoryName(alias) && !/^[0-9]/u.test(alias);
}

/**
 * The script name a new character gets without the author typing one: the
 * name itself when it is a Story name (店長 → `@店長`, names are written in
 * any language), spaces joined with `_`; else the name's ASCII form
 * ("Hikari ★" → "hikari"), else `char1`, `char2`… (the first free).
 */
export function autoAlias(name: string, taken: ReadonlySet<string>): string {
  const lowerTaken = new Set([...taken].map((item) => normalizeStoryName(item).toLowerCase()));
  const own = normalizeStoryName(name.trim()).replace(/[\s\u3000]+/gu, "_");
  // A name in another script is its own alias; an ASCII one keeps its lower-case slug ("Hikari" → "hikari").
  if (own && /[^\x00-\x7f]/u.test(own) && isNewAlias(own) && !lowerTaken.has(own.toLowerCase())) return own;
  const ascii = /[A-Za-z]/u.test(name) ? slugify(name)?.replace(/^[^A-Za-z]+/u, "").replace(/\./gu, "-").slice(0, 64).toLowerCase() : undefined;
  if (ascii && newAliasPattern.test(ascii) && !lowerTaken.has(ascii)) return ascii;
  const base = ascii && newAliasPattern.test(ascii) ? ascii : "char";
  for (let number = 1; ; number += 1) {
    const candidate = `${base}${number}`;
    if (!lowerTaken.has(candidate)) return candidate;
  }
}
