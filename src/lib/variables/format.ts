// Numbers and texts with values as the engine shows them on screens
// (PrismatiXEngine/Engine/UI/TextTemplate.cpp): a label's `template`
// ("日期：{日期}", "{gold:,} G", "{體力:.0%}") and a bound number's `format`
// ({decimals, grouping, scale, prefix, suffix}), with the thousands and
// decimal separators of the player's language. The Studio's sketch draws
// them the same way, and the 數字格式 menu offers the common ones.
//
// No React or app imports.

import {engineVariableRoot} from "./paths.ts";

export interface NumberFormat {
  decimals?: number;
  grouping?: boolean;
  scale?: number;
  prefix?: string;
  suffix?: string;
}

/** The thousands and decimal separators of a language, as the engine has them. */
export function separatorsFor(locale: string): {group: string; decimal: string} {
  const base = locale.toLowerCase().split("-")[0] ?? "";
  if (["de", "es", "it", "nl", "pt", "id", "tr", "da", "el", "vi", "ro", "hr", "sl", "sr"].includes(base)) return {group: ".", decimal: ","};
  if (base === "fr") return {group: "\u202f", decimal: ","};
  if (["ru", "uk", "pl", "cs", "sk", "sv", "fi", "nb", "no", "nn", "hu", "bg", "lt", "lv", "et"].includes(base)) return {group: "\u00a0", decimal: ","};
  return {group: ",", decimal: "."};
}

/** A number as text with a format, in a language (the engine's FormatNumber). */
export function formatNumber(value: number, format: NumberFormat, locale: string): string {
  if (!Number.isFinite(value)) return "";
  const scaled = value * (format.scale ?? 1);
  const decimals = format.decimals === undefined ? 6 : Math.min(10, Math.max(0, Math.round(format.decimals)));
  let digits = scaled.toFixed(decimals);
  if (format.decimals === undefined && digits.includes(".")) digits = digits.replace(/0+$/u, "").replace(/\.$/u, "");
  if (digits.startsWith("-") && /^-[0.]*$/u.test(digits)) digits = digits.slice(1);
  const {group, decimal} = separatorsFor(locale);
  const negative = digits.startsWith("-");
  const [whole0, fraction = ""] = (negative ? digits.slice(1) : digits).split(".");
  let whole = whole0!;
  if (format.grouping) whole = whole.replace(/\B(?=(\d{3})+(?!\d))/gu, group);
  return `${format.prefix ?? ""}${negative ? "-" : ""}${whole}${fraction ? decimal + fraction : ""}${format.suffix ?? ""}`;
}

/** A template's number spec (`,`, `.2`, `%`, `,.2`); null when the engine would not read it. */
export function parseNumberSpec(spec: string): NumberFormat | null {
  const match = /^(,)?(?:\.(\d{1,2}))?(%)?$/u.exec(spec);
  if (!match || spec === "") return null;
  const format: NumberFormat = {};
  if (match[1]) format.grouping = true;
  if (match[2] !== undefined) {
    const decimals = Number(match[2]);
    if (decimals > 10) return null;
    format.decimals = decimals;
  }
  if (match[3]) {
    format.scale = 100;
    format.suffix = "%";
  }
  return format;
}

/** The spec a format writes in a template, when it has one (prefix and suffix other than % have none). */
export function specOf(format: NumberFormat): string | null {
  const percent = format.scale === 100 && format.suffix === "%" && !format.prefix;
  if (!percent && (format.scale !== undefined && format.scale !== 1 || format.prefix || format.suffix)) return null;
  return `${format.grouping ? "," : ""}${format.decimals !== undefined ? `.${format.decimals}` : ""}${percent ? "%" : ""}` || null;
}

const pathChars = /^[A-Za-z0-9_\u0080-\uFFFF]+(?:\.[A-Za-z0-9_\u0080-\uFFFF]+|\[(?:0|[1-9][0-9]*)\])*$/u;

export interface TemplatePart {
  literal?: string;
  /** The placeholder as written, shown when nothing has a value for it. */
  written?: string;
  path?: string;
  format?: NumberFormat;
  /** The Story variable a `{name}` names. */
  variable?: string;
}

/** A template in parts, read as the engine reads it (ParseTextTemplate). */
export function parseTemplate(text: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let literal = "";
  const flush = () => {
    if (literal) parts.push({literal});
    literal = "";
  };
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at]!;
    if ((char === "{" || char === "}") && text[at + 1] === char) {
      literal += char;
      at += 1;
      continue;
    }
    const close = char === "{" ? text.indexOf("}", at + 1) : -1;
    const nested = char === "{" ? text.indexOf("{", at + 1) : -1;
    if (close < 0 || (nested >= 0 && nested < close)) {
      literal += char;
      continue;
    }
    const inside = text.slice(at + 1, close);
    const colon = inside.indexOf(":");
    const name = (colon >= 0 ? inside.slice(0, colon) : inside).replace(/^ +| +$/gu, "");
    const format = colon >= 0 ? parseNumberSpec(inside.slice(colon + 1)) : undefined;
    if (!pathChars.test(name) || name.includes("..") || format === null) {
      literal += text.slice(at, close + 1);
      at = close;
      continue;
    }
    flush();
    const variable = !/[.[]/u.test(name);
    parts.push({
      written: text.slice(at, close + 1),
      path: variable ? `${engineVariableRoot}.${name}${format ? "" : ".text"}` : name,
      ...(format ? {format} : {}),
      ...(variable ? {variable: name} : {}),
    });
    at = close;
  }
  flush();
  return parts;
}

/** The variables a template shows, by name (`{name}`, `{name:spec}` and `{vars.<name>.<field>}`). */
export function templateVariables(text: string): string[] {
  const names: string[] = [];
  for (const part of parseTemplate(text)) {
    const name = part.variable ?? (part.path?.startsWith(`${engineVariableRoot}.`) ? part.path.slice(engineVariableRoot.length + 1).split(".")[0] : undefined);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** A template filled in from `value(path)`; a placeholder with no value stays as written. */
export function renderTemplate(text: string, value: (path: string) => unknown, locale: string): string {
  let out = "";
  for (const part of parseTemplate(text)) {
    if (part.path === undefined) {
      out += part.literal ?? "";
      continue;
    }
    const found = value(part.path);
    if (found === undefined || found === null) {
      out += part.written ?? "";
      continue;
    }
    if (part.format && typeof found === "number") {
      out += formatNumber(found, part.format, locale);
      continue;
    }
    out += typeof found === "number" ? formatNumber(found, {}, locale) : typeof found === "boolean" ? String(found) : typeof found === "string" ? found : "";
  }
  return out;
}

/** The common number formats, for the 數字格式 menu. */
export type NumberFormatChoice = "plain" | "grouped" | "decimals1" | "decimals2" | "percent";
export const numberFormatChoices: NumberFormatChoice[] = ["plain", "grouped", "decimals1", "decimals2", "percent"];
/**
 * The ones the 數字格式 menu offers. A grouped or decimal number reads
 * vars.<name> itself, which the engine at acaab5c8 does not update after
 * the Story changes the variable; .text and .percent do update, so plain
 * and a ranged number's percent are offered until the engine is fixed.
 */
export const offeredFormatChoices: NumberFormatChoice[] = ["plain", "percent"];

export function formatForChoice(choice: NumberFormatChoice): NumberFormat | undefined {
  switch (choice) {
    case "plain": return undefined;
    case "grouped": return {grouping: true};
    case "decimals1": return {decimals: 1};
    case "decimals2": return {decimals: 2};
    case "percent": return {decimals: 0, scale: 100, suffix: "%"};
  }
}

/** The menu entry a format is (null: one the menu does not offer, kept as it is). */
export function choiceOf(format: NumberFormat | undefined): NumberFormatChoice | null {
  if (!format || Object.keys(format).length === 0) return "plain";
  for (const choice of numberFormatChoices) {
    const candidate = formatForChoice(choice);
    if (candidate && JSON.stringify(normalised(candidate)) === JSON.stringify(normalised(format))) return choice;
  }
  return null;
}

function normalised(format: NumberFormat): NumberFormat {
  const result: NumberFormat = {};
  if (format.decimals !== undefined) result.decimals = format.decimals;
  if (format.grouping) result.grouping = true;
  if (format.scale !== undefined && format.scale !== 1) result.scale = format.scale;
  if (format.prefix) result.prefix = format.prefix;
  if (format.suffix) result.suffix = format.suffix;
  return result;
}

/** A template as the 文字 field shows it: words, and placeholders shown as a variable's name and format. */
export interface TemplateToken {
  /** Words, as the player reads them (`{{` already one brace). */
  text?: string;
  /** A placeholder as written in the template. */
  written?: string;
  /** The Story variable it shows. */
  variable?: string;
  /** Its entry in the 數字格式 menu (null: a format the menu does not offer, or not a variable). */
  choice?: NumberFormatChoice | null;
}

export function templateTokens(text: string): TemplateToken[] {
  return parseTemplate(text).map((part) => {
    if (part.written === undefined) return {text: part.literal ?? ""};
    const share = part.path !== undefined ? new RegExp(`^${engineVariableRoot}\\.([^.]+)\\.percent$`, "u").exec(part.path) : null;
    if (share && part.format && choiceOf(part.format) === "percent") return {written: part.written, variable: share[1]!, choice: "percent" as const};
    if (part.variable) return {written: part.written, variable: part.variable, choice: choiceOf(part.format)};
    const name = part.path?.startsWith(`${engineVariableRoot}.`) ? part.path.slice(engineVariableRoot.length + 1).split(".")[0] : undefined;
    return {written: part.written, ...(name ? {variable: name} : {}), choice: null};
  });
}

/** Words put back in a template: a brace is doubled, so the engine shows it as it is. */
export function escapeTemplateText(text: string): string {
  return text.replace(/[{}]/gu, (brace) => brace + brace);
}

export function joinTemplateTokens(tokens: readonly TemplateToken[]): string {
  return tokens.map((token) => token.written ?? escapeTemplateText(token.text ?? "")).join("");
}

/**
 * The placeholder for a variable with a format: {學力}, {學力:,}, {學力:.1};
 * a ranged number's share of its range is {vars.學力.percent:.0%} (a
 * number without a range has no share and is put in as it is).
 */
export function placeholderFor(name: string, choice: NumberFormatChoice, ranged: boolean): string {
  if (choice === "plain") return `{${name}}`;
  if (choice === "percent") return ranged ? `{${engineVariableRoot}.${name}.percent:.0%}` : `{${name}}`;
  const spec = specOf(formatForChoice(choice) ?? {});
  return spec ? `{${name}:${spec}}` : `{${name}}`;
}

/** A format as a short sample on a placeholder's chip (none for a plain one). */
export const choiceSample: Record<NumberFormatChoice, string> = {plain: "", grouped: "1,234", decimals1: "0.0", decimals2: "0.00", percent: "%"};
