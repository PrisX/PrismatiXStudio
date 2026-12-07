// What's new after an update (src/lib/update/whats-new.ts) and the bundled
// highlights (src/lib/i18n/messages/whats-new.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {highlightsFor, whatsNewOnStart, type HighlightTable} from "../../src/lib/update/whats-new.ts";
import {whatsNew} from "../../src/lib/i18n/messages/whats-new.ts";

const table: HighlightTable = {
  "0.2.0": {zh: ["一", "二", "三"], en: ["One", "Two", "Three"], ja: ["一", "二", "三"], zhCN: ["一", "二", "三"]},
};

test("a first install shows nothing and remembers the version", () => {
  assert.deepEqual(whatsNewOnStart({current: "0.2.0", lastSeen: undefined, table}), {show: false, record: "0.2.0"});
  assert.deepEqual(whatsNewOnStart({current: "0.2.0", lastSeen: "not a version", table}), {show: false, record: "0.2.0"});
});

test("the first start of a newer version shows once", () => {
  const first = whatsNewOnStart({current: "0.2.0", lastSeen: "0.1.0", table});
  assert.deepEqual(first, {show: true, record: "0.2.0"});
  // The next start reads what the first one stored.
  assert.deepEqual(whatsNewOnStart({current: "0.2.0", lastSeen: first.record, table}), {show: false, record: null});
});

test("a version without highlights shows nothing but is remembered", () => {
  assert.deepEqual(whatsNewOnStart({current: "0.3.0", lastSeen: "0.2.0", table}), {show: false, record: "0.3.0"});
  assert.equal(highlightsFor(table, "0.3.0"), null);
  assert.equal(highlightsFor({"0.3.0": {zh: [], en: [], ja: [], zhCN: []}}, "0.3.0"), null);
  assert.equal(highlightsFor(table, "v0.2.0"), table["0.2.0"]);
});

test("the same or an older version shows nothing", () => {
  assert.deepEqual(whatsNewOnStart({current: "0.2.0", lastSeen: "0.2.0", table}), {show: false, record: null});
  assert.deepEqual(whatsNewOnStart({current: "0.2.0", lastSeen: "0.3.0", table}), {show: false, record: null});
});

test("forcing (testing) shows the highlights without storing anything", () => {
  assert.deepEqual(whatsNewOnStart({current: "0.2.0", lastSeen: "0.2.0", table, forced: true}), {show: true, record: null});
  assert.deepEqual(whatsNewOnStart({current: "0.3.0", lastSeen: undefined, table, forced: true}), {show: false, record: null});
});

test("every bundled entry is a version with three to six lines in every language", () => {
  for (const [version, entry] of Object.entries(whatsNew)) {
    assert.match(version, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u, version);
    assert.ok(entry.zh.length >= 3 && entry.zh.length <= 6, `${version} zh has ${entry.zh.length} lines`);
    for (const column of ["en", "ja", "zhCN"] as const) assert.equal(entry[column].length, entry.zh.length, `${version}: zh and ${column} differ`);
    for (const line of [...entry.zh, ...entry.en, ...entry.ja, ...entry.zhCN]) assert.ok(line.trim().length > 0 && line.length <= 120, `${version}: "${line}"`);
  }
});
