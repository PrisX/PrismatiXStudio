// Engine d61b4c56: translation and voice by line ID. Every check warns once
// per language that still has lines without a translation (PXCLI1710); the
// problems list shows those as one row that opens the languages. The
// import's per-line checks (PXL10N1101–1105, PXCLI1707–1709), the voice
// check's (PXCLI1711–1713) and the Player's UI fallback (PXPLAYER5034) are
// worded in the four languages with what to do.
// Run: pnpm test

import "../support/project-env.ts";
import assert from "node:assert/strict";
import {test} from "node:test";
import {wordDiagnostic, wordVoiceProblem} from "../../src/lib/project/diagnostic-wording.ts";
import {foldProblems, shownProblemTally} from "../../src/lib/project/problem-fold.ts";
import {includedBy} from "../../src/lib/assets/library.ts";
import type {Diagnostic} from "../../src/lib/project/store.ts";

const locales = ["zh-TW", "en", "ja", "zh-CN"] as const;
const word = (code: string, message: string, hint?: string, locale: (typeof locales)[number] = "en") =>
  wordDiagnostic({code, message, ...(hint ? {hint} : {})}, locale);

test("PXCLI1710 is worded, and several languages' warnings are one row", () => {
  const ja = "ja: 40 of 120 lines and UI strings have no translation; the game shows them in en";
  const worded = word("PXCLI1710", ja, "Run prismatix l10n status --locale ja, or prismatix l10n export --locale ja --only missing for a translator");
  assert.equal(worded?.message, "ja: 40 of 120 lines have no translation; the game shows them in en");
  assert.equal(worded?.hint, "Translate them in Languages, or send them to a translator");
  for (const locale of locales) assert.ok(word("PXCLI1710", ja, undefined, locale)?.message.includes("40"), locale);

  const warning = (message: string, code = "PXCLI1710"): Diagnostic => ({severity: "warning", code, message});
  const list = [
    warning("ja: 40 of 120 lines and UI strings have no translation; the game shows them in en"),
    {severity: "error", code: "PXSTORY1102", message: "Unknown character alias: Mika", file: "C:/p/Story/main.pxstory", line: 3} as Diagnostic,
    warning("fr: 120 of 120 lines and UI strings have no translation; the game shows them in en"),
    warning("de: 2 of 120 lines and UI strings have no translation; the game shows them in en"),
  ];
  const fold = foldProblems(list);
  assert.equal(fold.lead.length, 2, "the error and one row for the three languages");
  assert.equal(fold.lead[0]!.code, "PXSTORY1102", "errors first");
  assert.equal(fold.lead[1]!.group?.length, 3);
  assert.deepEqual(shownProblemTally(list), {errors: 1, warnings: 1, total: 2, folded: 0});
  // One language: its own row, as before.
  assert.equal(foldProblems([list[0]!]).lead[0]!.group, undefined);
});

test("the import's per-line problems say what is wrong and what to do", () => {
  const line = "story-2a7f (Story/main.pxstory:12)";
  const lost = word("PXL10N1102", `${line}: the translation lost {name}`, "Put {name} back where its value belongs in the translated sentence");
  assert.equal(lost?.message, `${line}: the translation lost {name}`);
  assert.equal(lost?.hint, "Put {name} back where its value belongs in the translated sentence");
  const extra = word("PXL10N1101", `${line}: [b] is not in the source line`, "Use only the source line's tags and placeholders: {name} [w]");
  assert.equal(extra?.hint, "Use only the source line's tags and placeholders: {name} [w]");
  assert.equal(word("PXL10N1104", `${line}: [/i] closes [b] out of order`)?.message, `${line}: [/i] closes [b] out of order`);
  assert.equal(word("PXL10N1104", `${line}: [b] is never closed`, undefined, "zh-TW")?.message, `${line}：[b] 沒有關閉`);
  assert.equal(word("PXL10N1105", `${line}: the translation shows 40 characters; its screen fits 28`, undefined, "ja")?.message, `${line}：訳文は40文字ですが、画面には28文字までしか入りません`);
  assert.equal(word("PXCLI1708", "story-aa (Story/main.pxstory:4) has a new ID, story-bb: the line moved; its translation goes to the new ID")?.message,
    "story-aa (Story/main.pxstory:4) has a new ID, story-bb: the line moved, and its translation follows it");
  assert.equal(word("PXCLI1707", "story-zz is no line of the project any more")?.hint, "The line was deleted or rewritten: export again and translate the new file");
  assert.match(word("PXCLI1709", `${line} was translated from an older version of the line; it is kept and marked stale`, undefined, "zh-CN")?.message ?? "", /待更新/u);
  assert.equal(word("PXCLI1705", "The project does not list ko in supportedLocales", "Add it first: prismatix l10n add ko")?.hint, "Add ko as a language first");
  for (const locale of locales) assert.ok(word("PXCLI1706", "2 Story file(s) have lines without written IDs; their translations would be lost if those lines moved before the IDs are written", undefined, locale)?.hint, locale);
});

test("the voice check's problems and the Player's UI fallback are worded", () => {
  assert.equal(wordVoiceProblem({file: "Content/Audio/Voice/a.wav", message: "the recording is silent"}, "en")?.message, "Content/Audio/Voice/a.wav: the recording is silent");
  assert.equal(wordVoiceProblem({file: "a.wav", message: "3 place(s) at full scale: the recording clips"}, "en")?.message, "a.wav: 3 places at full scale; the recording clips");
  assert.equal(wordVoiceProblem({file: "a.wav", message: "22050 Hz, while most recordings are 48000 Hz"}, "zh-TW")?.hint, "所有錄音用同一個取樣率匯出（44100 或 48000 Hz）");
  assert.equal(wordVoiceProblem({file: "a.wav", message: "something new"}, "en"), null);
  assert.equal(word("PXCLI1713", "a.wav: 2.4 s of silence after the line ends")?.message, "a.wav: 2.4 s of silence after the line ends");
  assert.equal(word("PXCLI1711", "Content/Audio/Voice/old.ogg belongs to no line")?.hint, "Rename it to the ID of the line it records, or delete it");
  assert.equal(word("PXPLAYER5034", "12 UI string(s) have no ja text and show in en")?.message, "12 UI texts have no ja version and show in en");
});

test("the voice folder ships whole: its recordings are never unused", () => {
  assert.equal(includedBy(null, "Content/Audio/Voice/story-2a7f.ogg"), "Content/Audio/Voice");
  assert.equal(includedBy(null, "Content/Audio/Voice/ja/story-2a7f.ogg"), "Content/Audio/Voice");
  assert.equal(includedBy(null, "Content/Audio/Music/theme.ogg"), undefined);
});
