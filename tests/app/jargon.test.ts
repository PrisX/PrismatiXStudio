// Words that expose an internal mechanism or a file format never show in the
// interface text (the owner's ruling for the beginner round): "hand-written
// TSX" and "convert to a Studio layout" are a code layout and Make editable,
// a choice is not a "choice block", and no string says Runtime IR, source map
// or stable identifier. Every message table is read as data.
// Run: pnpm test

import assert from "node:assert/strict";
import {readdirSync, readFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";

const folder = path.resolve(import.meta.dirname, "../../src/lib/i18n/messages");

/** Every string value of every message table (comments and keys left out). */
function values(): {file: string; text: string}[] {
  const out: {file: string; text: string}[] = [];
  for (const name of readdirSync(folder).filter((file) => file.endsWith(".ts"))) {
    const source = readFileSync(path.join(folder, name), "utf8");
    for (const match of source.matchAll(/^\s*"[^"]+":\s*"((?:[^"\\]|\\.)*)",?\s*$/gmu)) out.push({file: name, text: match[1]!});
  }
  return out;
}

const banned: [RegExp, string][] = [
  [/手寫 ?TSX|手寫的畫面|手寫的程式碼/u, "手寫 TSX → 程式版面"],
  [/轉換成 Studio 版面|轉成 Studio 版面/u, "轉換成 Studio 版面 → 改成可拖曳編輯"],
  [/hand-written TSX|Convert (?:it )?to a Studio layout|converted to a Studio layout/iu, "Handwritten TSX / Convert to a Studio layout"],
  [/選項區塊|Choice block/u, "選項區塊 → 選項"],
  [/手書き ?TSX|手写 ?TSX|手写的(?:画面|程序代码|代码)/u, "手書きTSX / 手写 TSX → コードレイアウト / 代码布局"],
  [/Studio ?(?:レイアウト|版面|布局)に変換|转换成 ?Studio ?(?:版面|布局)/u, "Studio レイアウトに変換 / 转换成 Studio 布局 → ドラッグ編集にする / 改为可拖动编辑"],
  [/選択肢ブロック|选项区块/u, "選択肢ブロック / 选项区块 → 選択肢 / 选项"],
  [/Runtime IR|source map|stable identifier/iu, "implementation terms"],
];

test("no mechanism or file-format term survives in the message tables", () => {
  const found: string[] = [];
  for (const {file, text} of values()) {
    for (const [pattern, rule] of banned) if (pattern.test(text)) found.push(`${file}: ${text} (${rule})`);
  }
  assert.deepEqual(found, []);
});

test("the beginner-facing defaults do not name prismatix.json or the SDK", () => {
  const keys = ["home.subtitle", "home.openHint", "general.description", "player.description", "targets.subtitle", "overview.unregistered", "unavailable.plain"];
  const offenders: string[] = [];
  for (const name of readdirSync(folder).filter((file) => file.endsWith(".ts"))) {
    const source = readFileSync(path.join(folder, name), "utf8");
    for (const key of keys) {
      for (const match of source.matchAll(new RegExp(`"${key.replaceAll(".", "\\.")}":\\s*"((?:[^"\\\\]|\\\\.)*)"`, "gu"))) {
        if (/prismatix\.json|SDK|build:wasm|pnpm/u.test(match[1]!)) offenders.push(`${name} ${key}: ${match[1]}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});
