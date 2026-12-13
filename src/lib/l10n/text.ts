// The pieces of a translated line the editor needs, pure (node tests run it):
// a CSV reader (RFC 4180, as `prismatix l10n export` writes), the tags and
// placeholders of a line that a translation must keep (`[b]…[/b]`, `{name}`,
// `[w]`, `[if gold > 2]…[else]…[/if]`), the characters a reader sees, and a
// word diff of an outdated line's old and new source.

/** Rows of a CSV text (the first is the header). Quoted cells may hold commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^﻿/u, "");
  for (let at = 0; at < source.length; at += 1) {
    const char = source[at]!;
    if (quoted) {
      if (char === "\"" && source[at + 1] === "\"") {
        cell += "\"";
        at += 1;
      } else if (char === "\"") quoted = false;
      else cell += char;
      continue;
    }
    if (char === "\"" && cell === "") quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[at + 1] === "\n") at += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Rows as objects keyed by the header's column names. */
export function csvRecords(text: string): Record<string, string>[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const names = header.map((name) => name.trim().toLowerCase());
  return rows.filter((row) => row.some((cell) => cell !== "")).map((row) => Object.fromEntries(names.map((name, at) => [name, row[at] ?? ""])));
}

/** A tag or placeholder of a line: kept whole, never typed into. */
export interface Code {
  text: string;
  start: number;
  end: number;
}

// `{…}` placeholders and calculations, `[…]` tags (closing ones too). A
// backslash-escaped bracket is text.
const codePattern = /\{[^{}\n]*\}|\[\/?[^[\]\n]*\]/gu;

/** The codes of `text`, in order. */
export function codesOf(text: string): Code[] {
  const codes: Code[] = [];
  for (const match of text.matchAll(codePattern)) {
    if (match.index > 0 && text[match.index - 1] === "\\") continue;
    codes.push({text: match[0], start: match.index, end: match.index + match[0].length});
  }
  return codes;
}

/** The text a reader sees (tags and placeholders left out), for the character limit. */
export function visibleLength(text: string): number {
  let rest = text;
  for (const code of codesOf(text).reverse()) rest = rest.slice(0, code.start) + rest.slice(code.end);
  return [...rest].length;
}

/**
 * Whether changing `before` into `after` keeps every code whole: an edit that
 * types into a tag or deletes part of one is refused. A code may be removed
 * whole (the import says if it must stay) or added whole from the source's.
 */
export function keepsCodesWhole(after: string, allowed: readonly string[]): boolean {
  const known = new Set(allowed);
  for (const code of codesOf(after)) if (!known.has(code.text)) return false;
  // A lone bracket or brace left over from a broken code.
  let rest = after;
  for (const code of codesOf(after).reverse()) rest = rest.slice(0, code.start) + rest.slice(code.end);
  return !/(?<!\\)[[\]{}]/u.test(rest);
}

/**
 * The selection to delete when Backspace or Delete lands on a code: the whole
 * code, never part of it. Returns null when the key does not touch one.
 */
export function wholeCodeRange(text: string, start: number, end: number, key: "Backspace" | "Delete"): {start: number; end: number} | null {
  const codes = codesOf(text);
  if (start !== end) {
    // A selection that cuts into a code grows to take it whole.
    let from = start;
    let to = end;
    for (const code of codes) {
      if (code.start < from && code.end > from) from = code.start;
      if (code.start < to && code.end > to) to = code.end;
    }
    return from === start && to === end ? null : {start: from, end: to};
  }
  const hit = codes.find((code) => (key === "Backspace" ? code.start < start && code.end >= start : code.start <= start && code.end > start));
  return hit ? {start: hit.start, end: hit.end} : null;
}

/** Whether a caret at `at` sits inside a code (typing there would break it). */
export function insideCode(text: string, at: number): boolean {
  return codesOf(text).some((code) => code.start < at && code.end > at);
}

export interface DiffPart {
  text: string;
  kind: "same" | "removed" | "added";
}

/** A word diff (CJK by character) of an old and a new source line. */
export function wordDiff(before: string, after: string): DiffPart[] {
  const split = (text: string) => text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[^\s\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+|\s+/gu) ?? [];
  const a = split(before);
  const b = split(after);
  // Longest common subsequence; lines are short.
  const table = Array.from({length: a.length + 1}, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1) table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const parts: DiffPart[] = [];
  const push = (text: string, kind: DiffPart["kind"]) => {
    const last = parts.at(-1);
    if (last?.kind === kind) last.text += text;
    else parts.push({text, kind});
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push(a[i]!, "same");
      i += 1;
      j += 1;
    } else if (table[i + 1]![j]! >= table[i]![j + 1]!) push(a[i++]!, "removed");
    else push(b[j++]!, "added");
  }
  while (i < a.length) push(a[i++]!, "removed");
  while (j < b.length) push(b[j++]!, "added");
  return parts;
}
