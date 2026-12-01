// What a failed backup or restore says (src/lib/project/backup-wording.ts):
// one line in the author's language for every refusal the bridge makes, and
// whether anything was left behind.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {backupFailureLine, restoreFailureLine} from "../../src/lib/project/backup-wording.ts";
import {translate} from "../../src/lib/i18n/index.ts";
import {appBasics} from "../../src/lib/i18n/messages/app.ts";

const zh = (key: keyof typeof appBasics.zh, values?: Record<string, string | number>) => translate(appBasics, "zh-TW", key, values);
const en = (key: keyof typeof appBasics.zh, values?: Record<string, string | number>) => translate(appBasics, "en", key, values);

test("every restore refusal has its own line, in both languages, and says what was left", () => {
  const codes = ["not-a-backup", "damaged", "unsupported", "suspicious", "overlapping", "unsafe-names", "duplicate-names", "names-collide", "too-many-files", "no-room", "cannot-write", "disk-full"];
  for (const t of [zh, en]) {
    const lines = codes.map((code) => restoreFailureLine({code, data: {}}, t));
    assert.ok(lines.every((line) => typeof line === "string" && line.length > 0));
    assert.equal(new Set(lines).size, codes.length, "no two refusals read alike");
  }
  assert.equal(restoreFailureLine({code: "something-else"}, zh), null, "an unknown code falls back to the general line");
  assert.match(restoreFailureLine({code: "suspicious", data: {removed: true, folder: "D:/x"}}, zh)!, /未完成的資料夾已移除/u);
  assert.match(restoreFailureLine({code: "names-collide", data: {pairs: [["A.txt", "a.txt"]]}}, zh)!, /A\.txt.*a\.txt.*沒有寫入任何檔案/u);
  assert.match(restoreFailureLine({code: "no-room", data: {needed: 3 * 1024 ** 3, free: 1024 ** 3}}, en)!, /3(\.0)? GB.*1(\.0)? GB/u);
  assert.match(restoreFailureLine({code: "cancelled"}, zh)!, /已取消/u);
});

test("backup failures say nothing half-written was left; a cancel is not an error", () => {
  assert.match(backupFailureLine({code: "cannot-write", data: {path: "D:/Backups"}}, zh)!, /D:\/Backups.*沒有留下未完成的檔案/u);
  assert.match(backupFailureLine({code: "disk-full"}, en)!, /disk is full.*Nothing half-written/u);
  assert.equal(backupFailureLine({code: "cancelled"}, zh), null);
});
