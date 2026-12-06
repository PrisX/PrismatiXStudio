// The Studio's wording of engine problems (src/lib/project/diagnostic-wording.ts):
// known codes read in the author's language with the names, suggestions and
// fix commands filled in from the record; an unknown code, or a record of a
// shape the table does not know, keeps the engine's own text.
// Run: pnpm test

import assert from "node:assert/strict";
import {describe, test} from "node:test";
import {wordDiagnostic, wordedCodes} from "../../src/lib/project/diagnostic-wording.ts";

describe("known codes", () => {
  test("an unknown character, with the suggestion from the hint", () => {
    const record = {code: "PXSTORY1113", message: "Unknown character alias: mai", hint: "Did you mean mia?"};
    assert.deepEqual(wordDiagnostic(record, "zh-TW"), {message: "找不到角色「mai」", hint: "你是不是要寫 mia？"});
    assert.deepEqual(wordDiagnostic(record, "en"), {message: "No character named mai", hint: "Did you mean mia?"});
  });

  test("the CLI's command in a hint becomes where to do it in the Studio", () => {
    const record = {code: "PXSTORY1102", message: "Unknown character alias: ken", hint: "Known characters: mia, sora; add another with prismatix add character ken"};
    assert.deepEqual(wordDiagnostic(record, "zh-TW"), {message: "找不到角色「ken」", hint: "現有角色：mia、sora。要用新角色，先在「角色」新增「ken」"});
  });

  test("a record without a hint gets none, or the Studio's own advice", () => {
    assert.deepEqual(wordDiagnostic({code: "PXSTORY1199", message: "Unknown Story command: bgg"}, "en"), {message: "There is no command [bgg]"});
    assert.deepEqual(wordDiagnostic({code: "PXSTUDIOUI1003", message: "The screen did not finish within 20 s and was stopped (a loop that never ends?)"}, "zh-TW")?.message,
      "介面在 20 秒內沒有算完，已停止");
  });

  test("an empty jump target, a scene label, an argument", () => {
    assert.deepEqual(wordDiagnostic({code: "PXSTORY1118", message: "Unknown jump target: ", hint: "Write the label to jump to: [jump name]"}, "en"),
      {message: "[jump] does not say where to go", hint: "Write the label: [jump name]"});
    assert.deepEqual(wordDiagnostic({code: "PXSTORY1305", message: "Story scene day2 does not define label shop",
      hint: "Did you mean shops? The labels of day2 are in Story/day2.pxstory"}, "zh-TW"),
    {message: "場景「day2」裡沒有標籤「shop」", hint: "你是不是要寫 shops？day2 的標籤在 Story/day2.pxstory"});
    assert.deepEqual(wordDiagnostic({code: "PXSTORY1017", message: "Unknown act argument: durtion", hint: "Did you mean duration=?"}, "zh-TW"),
      {message: "「角色動作」沒有「durtion」這個設定", hint: "你是不是要「時間」？"});
    // An argument this language spells another way: the hint is the corrected line, which the fix writes.
    assert.deepEqual(wordDiagnostic({code: "PXSTORY1017", message: "Unknown act argument: time", hint: "[act kei hop duration=400ms]"}, "en"),
      {message: "Character action has no setting “time”", hint: "This is written another way here: use the fix"});
  });

  test("unsaved lines: the counts and the release advice", () => {
    const record = {code: "PXSTORY1405", message: "Story lines changed since their save IDs were written (2 new, 1 removed); checks and playtests use temporary IDs for them",
      hint: "Before you release, check old saves, then run prismatix ids --sync --write --accept-removals"};
    assert.deepEqual(wordDiagnostic(record, "zh-TW"), {
      message: "有些行還沒有存檔 ID（新增 2 行、刪除 1 行）；檢查和試玩先用暫時的 ID",
      hint: "有行被刪除：發佈前先確認舊存檔，再在「發佈 › 存檔相容」寫入識別碼",
    });
    assert.equal(wordDiagnostic({...record, message: record.message.replace("2 new, 1 removed", "moved or rewritten")}, "en")?.message,
      "Some lines have no save ID yet (lines moved or rewritten); checks and playtests use temporary ones");
  });

  test("the pinned CLI: the restore command is taken from the hint", () => {
    const record = {code: "PXCLI0002", message: "Project tool preparation failed",
      hint: "Error: The project's pinned CLI is missing. Restore dependencies with pnpm install --frozen-lockfile in the project directory."};
    assert.deepEqual(wordDiagnostic(record, "zh-TW"), {message: "專案指定的引擎版本還沒有安裝", hint: "在專案資料夾執行 pnpm install --frozen-lockfile"});
  });

  test("advice the engine puts in details is worded as the hint and not shown twice", () => {
    const record = {code: "PXSTORY1253", message: "Text shows {hp}, but no variable hp is declared; the Player shows nothing there", details: "Declare it with [var hp=\"\"] or fix the name"};
    assert.deepEqual(wordDiagnostic(record, "en"), {
      message: "The text shows {hp}, but there is no such variable, so it shows nothing there",
      hint: "Declare it with [var hp=\"\"] or fix the name", details: null,
    });
  });

  test("a missing file, unused media, a never-set variable, missing glyphs, a TypeScript error", () => {
    assert.deepEqual(wordDiagnostic({code: "PXBUILD1044", message: "Project dependency source is missing: Images/bg/room.png",
      hint: "Referenced from Story/main.pxstory:4. Add the file, or fix the path: it starts at the project folder and its letter case must match"}, "zh-TW"),
    {message: "找不到檔案 Images/bg/room.png", hint: "在 Story/main.pxstory:4 用到。把檔案放進專案，或修正路徑：路徑從專案資料夾算起，大小寫也要相同"});
    assert.equal(wordDiagnostic({code: "PXBUILD1140", message: "Audio/old.ogg is not used by any Story, screen or character, but the game still ships it",
      hint: "Remove it if you no longer need it. To stop this check, list PXBUILD1140 in ignoreWarnings in prismatix.json"}, "zh-TW")?.message,
    "沒有劇本、介面或角色用到 Audio/old.ogg，但遊戲仍會帶著它");
  // The advice names no code and no file: what to do, in the author's words.
  for (const locale of ["zh-TW", "en"] as const) {
    const hint = wordDiagnostic({code: "PXBUILD1140", message: "Audio/old.ogg is not used by any Story, screen or character",
      hint: "Remove it if you no longer need it. To stop this check, list PXBUILD1140 in ignoreWarnings in prismatix.json"}, locale)?.hint ?? "";
    assert.ok(hint.length > 0);
    assert.doesNotMatch(hint, /PXBUILD|ignoreWarnings|prismatix\.json/u);
  }
    assert.equal(wordDiagnostic({code: "PXBUILD1141", message: "Story reads met_mia, but nothing sets it, so it is always false",
      hint: "Set it somewhere with [set met_mia=...], or list PXBUILD1141 in ignoreWarnings in prismatix.json if something else sets it"}, "en")?.hint,
    "Set it with [set met_mia=...]; if something else (an extension) sets it, list PXBUILD1141 in ignoreWarnings in prismatix.json");
    assert.equal(wordDiagnostic({code: "PXCLI1060", message: "3 character(s) of Story, UI or locale strings have no glyph in any zh-TW fontChain font and would show as empty boxes; add a font that covers them to the locale's fontChain",
      details: "鑫 U+946B first at Story/main.pxstory:3"}, "zh-TW")?.message, "3 個字在 zh-TW 的字型裡都沒有，遊戲中會顯示成空白方框");
    assert.deepEqual(wordDiagnostic({code: "TS2552", message: "Cannot find name 'Buton'. Did you mean 'Button'?"}, "zh-TW"),
      {message: "找不到「Buton」", hint: "你是不是要寫 Button？"});
  });

  test("the table covers what a beginner meets", () => {
    for (const code of ["PXSTORY1102", "PXSTORY1113", "PXSTORY1114", "PXSTORY1117", "PXSTORY1118", "PXSTORY1304", "PXSTORY1305", "PXSTORY1199", "PXSTORY1017",
      "PXSTORY1122", "PXBUILD1044", "PXSTORY1160", "PXSTORY1405", "PXSTORY1408", "PXSTORY1409", "PXBUILD1140", "PXBUILD1141", "PXCLI1060", "PXSTUDIOUI1003", "PXCLI0002", "TS2304", "TS17008"]) {
      assert.ok(wordedCodes.includes(code), code);
    }
  });
});

describe("degrading to the engine's text", () => {
  test("an unknown code", () => {
    assert.equal(wordDiagnostic({code: "PXSTORY9999", message: "Something new"}, "zh-TW"), null);
    assert.equal(wordDiagnostic({message: "No code at all"}, "zh-TW"), null);
  });

  test("a known code whose message has another shape", () => {
    assert.equal(wordDiagnostic({code: "PXSTORY1113", message: "Character alias mai is not known"}, "zh-TW"), null);
    assert.equal(wordDiagnostic({code: "PXSTORY1405", message: "Story lines changed since their save IDs were written (3 shuffled); checks and playtests use temporary IDs for them"}, "zh-TW"), null);
    assert.equal(wordDiagnostic({code: "PXSTORY1160", message: "No poster asset named a under Images"}, "zh-TW"), null, "a category the table does not name");
  });

  test("a known message with a hint of another shape: the message is worded, the engine's hint passed on as it is (bfd31802)", () => {
    // Every diagnostic carries a hint now; an own hint the Studio has no words for no longer drops the Studio's message.
    const unknownHint = wordDiagnostic({code: "PXSTORY1113", message: "Unknown character alias: mai", hint: "Characters live in Characters/"}, "zh-TW");
    assert.deepEqual(unknownHint, {message: "找不到角色「mai」", engineHint: true});
    assert.equal(wordDiagnostic({code: "PXSTORY1110", message: "bg requires a resource", hint: "Something new to say"}, "zh-TW")?.engineHint, true);
    // A rule that reads its message out of the hint still gives way.
    assert.equal(wordDiagnostic({code: "PXCLI0002", message: "Project tool preparation failed", hint: "Error: package.json is too large: x"}, "zh-TW"), null);
  });

  test("a record of the wrong types does not throw", () => {
    assert.equal(wordDiagnostic({code: "PXSTORY1113", message: undefined, hint: 42}, "en"), null);
    assert.equal(wordDiagnostic({code: "PXSTORY1113", message: "Unknown character alias: mai", hint: 42}, "en")?.message, "No character named mai");
  });
});
