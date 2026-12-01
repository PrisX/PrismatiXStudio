// Help → How do I…? (src/lib/help-tasks.ts): the words beginners actually
// type find the right task in either language, and every task points at a
// control that exists where it takes the author: the control's data-help /
// data-tour / data-setting hook is in the source of the place the task opens
// (or in the shell, which is always there); a control a narrow toolbar moves
// into its ⋯ menu carries the same hook there, and the menu button names it.
// Run: pnpm test

import assert from "node:assert/strict";
import {readdirSync, readFileSync, statSync} from "node:fs";
import path from "node:path";
import {describe, test} from "node:test";
import {helpTasks, highlightsOf, searchHelp, type HelpTask} from "../../src/lib/help-tasks.ts";
import {categories} from "../../src/lib/library/catalog.ts";

const root = path.resolve(import.meta.dirname, "../..");

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const file = path.join(directory, name);
    return statSync(file).isDirectory() ? files(file) : /\.tsx?$/u.test(name) ? [file] : [];
  });
}
const sourceOf = (directories: readonly string[]) => directories.flatMap((directory) => files(path.join(root, directory))).map((file) => readFileSync(file, "utf8")).join("\n");

/** Where a task takes the author: the sources drawn there (the shell is always drawn). */
function destination(task: HelpTask): string[] {
  const shell = ["src/components/shell"];
  switch (task.go.kind) {
    case "workspace": return [`src/workspaces/${task.go.workspace}`, ...shell];
    case "library": return ["src/components/library"];
    case "dialog": return task.go.dialog === "preferences" ? ["src/components/shell", "src/workspaces/project/sections"] : shell;
  }
}

/** The hook a selector looks for: [attribute, value]. */
function hookOf(selector: string): [string, string] {
  const match = /\[(data-help|data-tour|data-setting)=['"]?([\w.-]+)['"]?\]/u.exec(selector);
  assert.ok(match, `a selector by data-help, data-tour or data-setting: ${selector}`);
  return [match[1]!, match[2]!];
}

describe("How do I…? finds tasks", () => {
  const expected: Record<string, string> = {
    // The reviewer's misses.
    "匯出": "export", "background music": "music", "手機": "phone", "字體": "fonts", "全螢幕": "window",
    // Synonyms, both languages.
    "輸出": "export", "打包": "export", "發行": "export", "Android": "phone", "iOS": "phone", "字型": "fonts", "font": "fonts",
    "BGM": "music", "配樂": "music", "歌": "music", "立繪": "expression", "CG": "gallery", "存檔": "saves", "語音": "voice", "配音": "voice",
    "翻譯": "translate", "多語": "translate", "解析度": "window", "復原": "undo", "加角色": "character", "結局": "choice",
    "how do I make a choice": "choice", "加背景音樂": "music", "ＢＧＭ": "music", "share with a friend": "share",
  };
  for (const [query, id] of Object.entries(expected)) {
    test(`“${query}” → ${id}`, () => assert.equal(searchHelp(query)[0]?.id, id, searchHelp(query).map((task) => task.id).join(", ")));
  }

  test("any word may match: a query with one unknown word still finds the task", () => {
    assert.equal(searchHelp("加 背景 xyzzy")[0]?.id, "background");
    assert.equal(searchHelp("zzzz").length, 0);
    assert.equal(searchHelp("how do I").length, 0, "filler alone finds nothing rather than everything");
  });
});

describe("How do I…? points at something that is there", () => {
  test("every task but the backup dialog (the dialog itself is the answer) points at a control", () => {
    for (const task of helpTasks) if (!(task.go.kind === "dialog" && task.go.dialog === "backup")) assert.ok(highlightsOf(task).length > 0, task.id);
  });

  for (const task of helpTasks) {
    for (const selector of highlightsOf(task)) {
      test(`${task.id}: ${selector} is drawn where the task goes`, () => {
        const [attribute, value] = hookOf(selector);
        const source = sourceOf(destination(task));
        // The Library's category list: help={`library-${id}`} on every category of the catalog.
        const library = /^library-(.+)$/u.exec(value);
        const hooked = attribute === "data-setting" ? source.includes(`settingKey="${value}"`)
          : library ? source.includes("help={`library-${id}`}") && categories.includes(library[1] as never)
          : source.includes(`${attribute}="${value}"`) || source.includes(`help: "${value}"`);
        assert.ok(hooked, `${attribute}=${value} in ${destination(task).join(", ")}`);
      });
    }
  }

  test("the Library tasks open the category whose entry they point at", () => {
    for (const task of helpTasks) if (task.go.kind === "library") assert.deepEqual(highlightsOf(task), [`[data-help=library-${task.go.category}]`], task.id);
  });

  test("Insert and Undo stay reachable when the Story toolbar moves them into ⋯", () => {
    const editor = readFileSync(path.join(root, "src/workspaces/story/BlockEditor.tsx"), "utf8");
    for (const id of ["story-insert", "story-undo"]) {
      assert.ok(editor.includes(`data-help="${id}"`), `${id} on the toolbar`);
      assert.ok(editor.includes(`help: "${id}"`), `${id} in the ⋯ menu`);
      assert.match(editor, new RegExp(`data-help-more=\\{roomy \\? undefined : "[^"]*\\b${id}\\b`, "u"), `the ⋯ button names ${id}`);
    }
  });
});
