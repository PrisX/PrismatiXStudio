// The first-hour fixes of the beginner walkthrough that run without a browser:
// one mistake shows as one problem and every count agrees; "did you mean"
// becomes a one-click fix; every engine message on screen is in the author's
// language; new projects get a folder named as typed and an ID of their own;
// a new character gets its alias made for it; a game that closes right after
// starting says so; Help finds tasks from Chinese queries; recent projects of
// the same name differ by folder; timeline labels never overlap.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {foldProblems, followOnCodes, shownProblemCount, shownProblemTally} from "../../src/lib/project/problem-fold.ts";
import {problemCountsOf} from "../../src/lib/project/diagnostics.ts";
import {missingAssetCategory, replaceInLine, suggestedReplacement} from "../../src/lib/project/diagnostic-fixes.ts";
import {wordDiagnostic} from "../../src/lib/project/diagnostic-wording.ts";
import {folderNameFor, projectIdFor, randomSuffix, slugOf} from "../../src/lib/project/create-flow.ts";
import {middleTruncate} from "../../src/lib/project/recent.ts";
import {autoAlias, isNewAlias} from "../../src/lib/cast/character.ts";
import {isQuickExit, playerStartedAt} from "../../src/lib/play/quick-exit.ts";
import {helpTasks, searchHelp} from "../../src/lib/help-tasks.ts";
import {fitMarkers} from "../../src/lib/play/timeline-markers.ts";
import type {Diagnostic} from "../../src/lib/project/store.ts";

const file = "D:/games/rain/Story/main.pxstory";
const problem = (code: string, line: number, severity: "error" | "warning" = "error", message = code): Diagnostic =>
  ({code, line, severity, message, file} as Diagnostic);

describe("one mistake, one problem", () => {
  test("a bad label folds the save-ID problems of the same file under one line", () => {
    const list = [
      ...Array.from({length: 34}, (_, at) => problem("PXSTORY1405", at + 1)),
      problem("PXSTORY1010", 20),
      problem("PXSTORY1117", 8),
    ];
    const fold = foldProblems(list);
    assert.deepEqual(fold.lead.map((item) => item.code), ["PXSTORY1117", "PXSTORY1010"], "real errors first, by line");
    assert.equal(fold.followers.length, 34);
    assert.equal(shownProblemCount(list), 2);
    assert.deepEqual(shownProblemTally(list), {errors: 2, warnings: 0, total: 2, folded: 34});
  });

  test("save-ID problems alone are listed (nothing to fold them under), as are other files' problems", () => {
    const ids = [problem("PXSTORY1405", 1, "warning"), problem("PXSTORY1409", 2, "warning")];
    assert.equal(shownProblemCount(ids), 2);
    const other = {...problem("PXSTORY1405", 3), file: "D:/games/rain/Story/day2.pxstory"} as Diagnostic;
    const fold = foldProblems([problem("PXSTORY1010", 1), other]);
    assert.equal(fold.lead.length, 2);
    assert.equal(fold.followers.length, 0);
  });

  test("the title bar, the editor badge and the Problems list count the same for one scene", () => {
    const list = [problem("PXSTORY1010", 4), problem("PXSTORY1182", 6, "warning"), problem("PXSTORY1405", 1)];
    // Title bar: the project's problems; editor: this file's; list: the shown rows.
    const titleBar = shownProblemTally(list).total;
    const badge = shownProblemCount(list.filter((item) => item.file === file));
    const rows = foldProblems(list).lead.length;
    assert.equal(titleBar, badge);
    assert.equal(badge, rows);
  });

  test("an error that exists on its own is never folded: a missing label and [input max=999] are two problems everywhere", () => {
    // The engine's codes for "*start\n[jump target=nowhere]\n[input var=x max=999]\n" (authoring-sdk compileStory).
    const list = [problem("PXSTORY1118", 2), problem("PXSTORY1421", 3)];
    const fold = foldProblems(list);
    assert.deepEqual(fold.lead.map((item) => item.code), ["PXSTORY1118", "PXSTORY1421"]);
    assert.equal(fold.followers.length, 0);
    assert.deepEqual(shownProblemTally(list), {errors: 2, warnings: 0, total: 2, folded: 0}, "title bar");
    assert.equal(shownProblemCount(list), 2, "the editor's badge");
    assert.equal(problemCountsOf({diagnostics: list})[file.toLowerCase()], 2, "the scene list");
  });

  test("only the save-identity follow-ons fold (1405, 1408, 1409); 1407, 1420, 1421 and the rest of 14xx stay", () => {
    assert.deepEqual([...followOnCodes].sort(), ["PXSTORY1405", "PXSTORY1408", "PXSTORY1409"]);
    for (const code of ["PXSTORY1402", "PXSTORY1403", "PXSTORY1404", "PXSTORY1406", "PXSTORY1407", "PXSTORY1410", "PXSTORY1411", "PXSTORY1420", "PXSTORY1421"]) {
      const list = [problem("PXSTORY1118", 2), problem(code, 3)];
      assert.equal(shownProblemCount(list), 2, code);
      assert.equal(problemCountsOf({diagnostics: list})[file.toLowerCase()], 2, code);
    }
    const followers = [problem("PXSTORY1118", 2), problem("PXSTORY1405", 3), problem("PXSTORY1408", 4), problem("PXSTORY1409", 5)];
    assert.equal(shownProblemCount(followers), 1);
    assert.equal(problemCountsOf({diagnostics: followers})[file.toLowerCase()], 1, "the scene list agrees with the badge");
  });
});

describe("problems to fixes", () => {
  test("a wrong label with a suggestion is changed on its line", () => {
    const record = {code: "PXSTORY1117", message: "Unknown choice target: rejion", hint: "Did you mean rejoin?"};
    assert.deepEqual(suggestedReplacement(record), {from: "rejion", to: "rejoin"});
    assert.equal(replaceInLine("- 回家 -> rejion", {from: "rejion", to: "rejoin"}), "- 回家 -> rejoin");
    assert.equal(replaceInLine("- rejionx -> other", {from: "rejion", to: "rejoin"}), null, "never part of another name");
  });

  test("an unknown command, a character and a missing image", () => {
    assert.deepEqual(suggestedReplacement({code: "PXSTORY1199", message: "Unknown Story command: shwo", hint: "Did you mean [show]?"}), {from: "shwo", to: "show"});
    assert.deepEqual(suggestedReplacement({code: "PXSTORY1102", message: "Unknown character alias: mai", hint: "Did you mean mia?"}), {from: "mai", to: "mia"});
    assert.equal(suggestedReplacement({code: "PXSTORY1102", message: "Unknown character alias: mai", hint: "Add it with prismatix add character mai"}), null);
    assert.equal(missingAssetCategory({code: "PXSTORY1160", message: "No bg asset named stret under Assets"}), "bg");
    assert.deepEqual(suggestedReplacement({code: "PXSTORY1160", message: "No bg asset named stret under Assets", hint: "Did you mean street?"}), {from: "stret", to: "street"});
  });
});

describe("engine messages in the author's language", () => {
  test("PXSTORY1010 and the unclosed tag read in Chinese", () => {
    assert.equal(wordDiagnostic({code: "PXSTORY1010", message: "Label must be a stable identifier"}, "zh-TW")?.message, "標籤名稱只能用英文字母、數字和 . _ -");
    assert.equal(wordDiagnostic({code: "PXSTORY1182", message: "[b] is not closed; it lasts to the end of the line"}, "zh-TW")?.message, "[b] 沒有對應的 [/b]，效果會持續到這一行結束");
    assert.equal(wordDiagnostic({code: "PXSTORY1182", message: "[/i] closes no open [i]"}, "zh-TW")?.message, "前面沒有可以結束的 [i]");
    assert.equal(wordDiagnostic({code: "PXSTORY1116", message: "choice requires text and goto"}, "zh-TW")?.message, "選項要有文字，也要寫要前往的標籤");
    assert.equal(wordDiagnostic({code: "PXSTORY1180", message: "[blink] is not a text tag; the Player hides it"}, "en")?.message, "[blink] is not a text tag; the game hides it");
  });
});

describe("new projects", () => {
  test("the folder is named as typed; Chinese and Japanese stay", () => {
    assert.equal(folderNameFor("雨停之後", "game-x"), "雨停之後");
    assert.equal(folderNameFor("夏の終わり", "game-x"), "夏の終わり");
    assert.equal(folderNameFor("A/B: Story?", "game-x"), "A B Story");
    assert.equal(folderNameFor("  ...  ", "game-x"), "game-x");
    assert.equal(folderNameFor("CON", "game-x"), "CON-game");
    assert.equal(folderNameFor("trailing dots...", "x"), "trailing dots");
  });

  test("the project ID is the name's ASCII form, or game- and six random characters (never a shared my-game)", () => {
    assert.equal(projectIdFor("First Light"), "first-light");
    const a = projectIdFor("雨停之後", "abc123");
    assert.equal(a, "game-abc123");
    assert.match(projectIdFor("雨停之後"), /^game-[a-z0-9]{6}$/u);
    assert.notEqual(projectIdFor("雨停之後"), projectIdFor("雨停之後"), "two Chinese-titled games get different IDs");
    assert.match(projectIdFor("2048"), /^game-/u, "no ASCII letters: random too");
    assert.match(randomSuffix(() => 0.5), /^[a-z0-9]{6}$/u);
    assert.equal(slugOf("Rain, Stops!"), "rain-stops");
  });
});

test("a new character's alias is made for the author", () => {
  assert.equal(autoAlias("Hikari", new Set()), "hikari");
  // Names in any language (revision 4): a new character named 店長 is written @店長.
  assert.equal(autoAlias("店長", new Set()), "店長");
  assert.equal(autoAlias("店長", new Set(["店長", "char1", "shirone"])), "char2");
  assert.equal(autoAlias("白音 小姐", new Set()), "白音_小姐");
  assert.equal(autoAlias("Hikari", new Set(["hikari"])), "hikari1");
  for (const alias of [autoAlias("小春", new Set()), autoAlias("Mia 2", new Set()), autoAlias("ｶﾈ", new Set())]) assert.ok(isNewAlias(alias), alias);
  assert.equal(autoAlias("ｶﾈ", new Set()), "カネ", "NFKC");
});

describe("a game that closes right after starting", () => {
  const log = [{at: 1000, text: "$ prismatix play"}, {at: 5000, text: "info PXCLI1313 run.player started"}];
  test("an exit within three seconds of the Player starting says so", () => {
    assert.equal(playerStartedAt(log, 0), 5000);
    assert.equal(isQuickExit({startedAt: 1000, playerAt: 5000, exitedAt: 6500, stopped: false, code: 0}), true);
    assert.equal(isQuickExit({startedAt: 1000, playerAt: null, exitedAt: 2500, stopped: false, code: 0}), true);
  });
  test("a stop the author asked for, or a long session, does not", () => {
    assert.equal(isQuickExit({startedAt: 1000, playerAt: 5000, exitedAt: 6500, stopped: true, code: 0}), false);
    assert.equal(isQuickExit({startedAt: 1000, playerAt: 5000, exitedAt: 60_000, stopped: false, code: 0}), false);
  });
});

describe("Help → How do I…?", () => {
  test("about a dozen tasks, each in every interface language", () => {
    assert.ok(helpTasks.length >= 12);
    for (const task of helpTasks) for (const column of ["zh", "en", "ja", "zhCN"] as const) assert.ok(task[column].title && task[column].text, `${task.id} ${column}`);
  });
  test("Chinese queries find the task", () => {
    assert.equal(searchHelp("加音樂")[0]?.id, "music");
    assert.equal(searchHelp("背景")[0]?.id, "background");
    assert.equal(searchHelp("表情")[0]?.id, "expression");
    assert.equal(searchHelp("分支")[0]?.id, "choice");
    assert.equal(searchHelp("備份")[0]?.id, "backup");
    assert.equal(searchHelp("字太小")[0]?.id, "bigger");
    assert.equal(searchHelp("英文")[0]?.id, "language");
    assert.equal(searchHelp("music")[0]?.id, "music");
    assert.deepEqual(searchHelp("zzzz"), []);
    assert.equal(searchHelp("").length, helpTasks.length);
  });
  test("Japanese and Simplified Chinese queries find the task", () => {
    assert.equal(searchHelp("BGMを追加したい")[0]?.id, "music");
    assert.equal(searchHelp("キャラクターを追加")[0]?.id, "character");
    assert.equal(searchHelp("表示言語")[0]?.id, "language");
    assert.equal(searchHelp("バックアップ")[0]?.id, "backup");
    assert.equal(searchHelp("加音乐")[0]?.id, "music");
    assert.equal(searchHelp("备份")[0]?.id, "backup");
    assert.equal(searchHelp("界面语言")[0]?.id, "language");
    assert.equal(searchHelp("").length, helpTasks.length);
  });
});

test("recent projects of the same name differ by folder; long paths are cut in the middle", () => {
  assert.equal(middleTruncate("D:/short", 20), "D:/short");
  const cut = middleTruncate("C:/Users/someone/Documents/PrismatiX/stories/雨停之後", 24);
  assert.ok([...cut].length <= 24);
  assert.ok(cut.startsWith("C:/") && cut.endsWith("雨停之後") && cut.includes("…"));
});

test("storyboard timeline labels never overlap", () => {
  const markers = fitMarkers<{x: number; kind: "label" | "scene"; room?: number}>([
    {x: 100, kind: "label"},
    {x: 112, kind: "label"},
    {x: 300, kind: "label"},
    {x: 105, kind: "scene"},
  ]);
  assert.equal(markers[0]!.room, 6);
  assert.equal(markers[1]!.room, 182);
  assert.equal(markers[2]!.room, undefined);
  assert.equal(markers[3]!.room, undefined, "rows are separate");
});
