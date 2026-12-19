// Every interface language says everything (src/lib/i18n): each message table
// has the same keys in its zh (zh-TW), en, ja and zhCN (zh-CN) columns, each
// translation keeps the placeholders the code fills, and each column is
// written in its own script: no Traditional-only characters in zh-CN, no
// Simplified-only ones in zh-TW, no Chinese-only forms in Japanese. Text kept
// beside its data (help tasks, lessons, keymaps, Library items, what's new)
// is held to the same rules. A string added in one language only fails here.
// Run: pnpm test

import assert from "node:assert/strict";
import {readdirSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {pathToFileURL} from "node:url";
import {notJapanese, simplifiedOnly, traditionalOnly} from "./han-variants.ts";
import {helpTasks} from "../../src/lib/help-tasks.ts";
import {lessons} from "../../src/lib/story/tutorial/lessons.ts";
import {storyKeymap} from "../../src/workspaces/story/keymap.ts";
import {libraryItems} from "../../src/lib/library/catalog.ts";
import {styleInfo} from "../../src/lib/library/styles.ts";
import {whatsNew} from "../../src/lib/i18n/messages/whats-new.ts";

const columns = ["zh", "en", "ja", "zhCN"] as const;
type Column = (typeof columns)[number];
type Table = Record<Column, Record<string, string>>;

const folder = path.resolve(import.meta.dirname, "../../src/lib/i18n/messages");

/** Every message table, by file and export name. */
async function tables(): Promise<{name: string; table: Table}[]> {
  const out: {name: string; table: Table}[] = [];
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".ts")).sort()) {
    const module = await import(pathToFileURL(path.join(folder, file)).href) as Record<string, unknown>;
    for (const [name, value] of Object.entries(module)) {
      if (value && typeof value === "object" && "zh" in value && "en" in value && !Array.isArray((value as {zh: unknown}).zh)) {
        out.push({name: `${file.replace(/\.ts$/u, "")}:${name}`, table: value as Table});
      }
    }
  }
  return out;
}

/**
 * The values a text fills in: `{name}`, and the variable of a plural
 * `{name, one {…} other {…}}` with whatever the branches fill in (a branch's
 * own words, `{is}` in `one {is} other {are}`, are text, not placeholders).
 */
function placeholders(text: string): string[] {
  const found = new Set<string>();
  const scan = (from: number, to: number) => {
    for (let index = from; index < to; index += 1) {
      if (text[index] !== "{") continue;
      const head = /^\{(\w+)\s*(\}|,)/u.exec(text.slice(index, to));
      const end = closing(index, to);
      if (!head || end < 0) continue;
      found.add(head[1]!);
      if (head[2] === ",") {
        // Branches: `selector {body}` …; each body may fill in more.
        let at = index + head[0].length;
        if (/^\s*plural\s*,/u.test(text.slice(at, end))) at = text.indexOf(",", at) + 1;
        while (at < end) {
          const open = text.indexOf("{", at);
          if (open < 0 || open >= end) break;
          const close = closing(open, end);
          if (close < 0) break;
          scan(open + 1, close);
          at = close + 1;
        }
      }
      index = end;
    }
  };
  const closing = (open: number, limit: number) => {
    let depth = 0;
    for (let index = open; index < limit; index += 1) {
      if (text[index] === "{") depth += 1;
      else if (text[index] === "}" && (depth -= 1) === 0) return index;
    }
    return -1;
  };
  scan(0, text.length);
  return [...found].sort();
}

/** Keys whose zh-TW and English words name different values on purpose (both are passed). */
const differentByDesign = new Set([
  // zh-TW counts all the buttons ("「A、B」等 5 個按鈕"); English the ones not named ("and 3 more buttons").
  "screens:screens.check.namesMore",
  // A literal "{path}" shown as the form a binding takes, written in each language's own word.
  "screens:screens.preview.designHint",
]);

const traditional = new Set(traditionalOnly);
const simplified = new Set(simplifiedOnly);
const chineseOnly = new Set(notJapanese);

/** What is wrong with one language's text, or nothing. */
function scriptProblem(column: Column, text: string): string | null {
  const offending = (set: Set<string>) => [...new Set([...text].filter((char) => set.has(char)))].join("");
  if (column === "zhCN") {
    const found = offending(traditional);
    if (found) return `Traditional-only characters ${found}`;
  }
  if (column === "zh") {
    const found = offending(simplified);
    if (found) return `Simplified-only characters ${found}`;
  }
  if (column === "ja") {
    const found = offending(chineseOnly);
    if (found) return `Chinese-only characters ${found}`;
  }
  return null;
}

test("every message table has the same keys in all four languages", async () => {
  const missing: string[] = [];
  for (const {name, table} of await tables()) {
    const keys = new Set(columns.flatMap((column) => Object.keys(table[column] ?? {})));
    for (const column of columns) {
      for (const key of keys) {
        const text = table[column]?.[key];
        if (typeof text !== "string") missing.push(`${name} ${column} lacks "${key}"`);
        else if (text.trim() === "" && table.en[key]?.trim() !== "") missing.push(`${name} ${column} "${key}" is empty`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("every translation keeps the placeholders the code fills in", async () => {
  const wrong: string[] = [];
  for (const {name, table} of await tables()) {
    for (const key of Object.keys(table.en)) {
      const zh = placeholders(table.zh[key] ?? "").join(",");
      const en = placeholders(table.en[key] ?? "").join(",");
      if (zh !== en && !differentByDesign.has(`${name}.${key}`)) wrong.push(`${name} "${key}": zh {${zh}} / en {${en}}`);
      // Japanese and zh-CN translate one of the two: they name the same values as it does.
      for (const column of ["ja", "zhCN"] as const) {
        const own = placeholders(table[column][key] ?? "").join(",");
        if (own !== zh && own !== en) wrong.push(`${name} ${column} "${key}": {${own}}, zh {${zh}}, en {${en}}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

test("each language is written in its own script", async () => {
  const wrong: string[] = [];
  for (const {name, table} of await tables()) {
    for (const column of columns) {
      for (const [key, text] of Object.entries(table[column] ?? {})) {
        const problem = scriptProblem(column, text);
        if (problem) wrong.push(`${name} ${column} "${key}": ${problem}: ${text}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
});

/** Every `{zh, en, …}` text inside `value`, with where it was found. */
function localizedTexts(value: unknown, where: string, out: {where: string; text: Record<string, unknown>}[] = [], seen = new Set<unknown>()) {
  if (!value || typeof value !== "object" || seen.has(value)) return out;
  seen.add(value);
  if ("zh" in value && "en" in value) {
    out.push({where, text: value as Record<string, unknown>});
    return out;
  }
  for (const [key, child] of Object.entries(value)) localizedTexts(child, `${where}.${key}`, out, seen);
  return out;
}

test("text kept beside its data has all four languages, the same placeholders and the right script", () => {
  const sources = {helpTasks, lessons, storyKeymap, libraryItems, styleInfo, whatsNew};
  const wrong: string[] = [];
  let checked = 0;
  for (const [name, source] of Object.entries(sources)) {
    for (const {where, text} of localizedTexts(source, name)) {
      checked += 1;
      for (const column of columns) {
        if (!(column in text)) {
          wrong.push(`${where} lacks ${column}`);
          continue;
        }
        // A text is a string, a list of lines, or a {title, text} pair.
        const parts = (value: unknown): string[] => typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(parts) : value && typeof value === "object" ? Object.values(value).flatMap(parts) : [];
        for (const part of parts(text[column])) {
          const problem = scriptProblem(column, part);
          if (problem) wrong.push(`${where}.${column}: ${problem}: ${part}`);
        }
        const shape = (value: unknown) => parts(value).map((part) => placeholders(part).join(",")).join("|");
        if (shape(text[column]) !== shape(text.zh) && shape(text[column]) !== shape(text.en)) wrong.push(`${where}.${column}: placeholders {${shape(text[column])}} differ from zh {${shape(text.zh)}}`);
      }
    }
  }
  assert.ok(checked > 300, `only ${checked} texts found`);
  assert.deepEqual(wrong, []);
});

test("placeholders are read as the formatter reads them", () => {
  assert.deepEqual(placeholders("{count} 個檔案"), ["count"]);
  assert.deepEqual(placeholders("{resources, one {# resource} other {# resources}} {resources, one {is} other {are}} intact ({size})"), ["resources", "size"]);
  assert.deepEqual(placeholders("{count, plural, =0 {none} other {# in {folder}}}"), ["count", "folder"]);
  assert.deepEqual(placeholders("{路徑} 與 {name}"), ["name"]);
});

test("the script check knows each written form", () => {
  assert.equal(scriptProblem("zhCN", "项目设置"), null);
  assert.match(scriptProblem("zhCN", "專案設定") ?? "", /Traditional/u);
  assert.equal(scriptProblem("zh", "專案設定，在台灣吃飯"), null);
  assert.match(scriptProblem("zh", "项目") ?? "", /Simplified/u);
  assert.equal(scriptProblem("ja", "プロジェクト設定を開く"), null);
  assert.match(scriptProblem("ja", "这个项目") ?? "", /Chinese-only/u);
});

test("every field of a variable a screen can show has its name in each language", async () => {
  const {variables} = await import("../../src/lib/i18n/messages/variables.ts");
  const {fieldsByType} = await import("../../src/lib/variables/paths.ts");
  const fields = new Set(Object.values(fieldsByType).flat());
  for (const column of columns) {
    for (const field of fields) assert.ok((variables as unknown as Table)[column][`screen.field.${field}`], `${column}: screen.field.${field}`);
  }
});
