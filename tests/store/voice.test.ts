// Voice by line ID (src/lib/voice/engine.ts): the recording script the
// workspace reads, the recording a line plays (.ogg first, as the Player
// looks), where a dropped file goes, and the line of a speaker block's text.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {dropTarget, recordingOf, subLine, voiceLinesFromCsv} from "../../src/lib/voice/engine.ts";

test("the recording script's CSV reads as lines with the file each expects", () => {
  const csv = "\uFEFFcharacter,speaker,id,file,line,text,notes,before,voice_file,recorded\r\n" +
    "c1,白音,story-aa,Story/main.pxstory,10,\"Oh, you came.\",\"teasing, then gentle\",,Content/Audio/Voice/story-aa.ogg,yes\r\n" +
    "c2,小春,story-bb,Story/main.pxstory,14,\"S-sorry!\",,白音: Oh,Content/Audio/Voice/story-bb.ogg,\r\n";
  const lines = voiceLinesFromCsv(csv);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0], {character: "c1", speaker: "白音", id: "story-aa", file: "Story/main.pxstory", line: 10, text: "Oh, you came.",
    notes: "teasing, then gentle", before: "", voiceFile: "Content/Audio/Voice/story-aa.ogg", recorded: true});
  assert.equal(lines[1]!.recorded, false);
});

test("a line plays its own recording, .ogg first; a dropped file keeps its name in the set's folder", () => {
  const files = new Set(["content/audio/voice/story-aa.wav", "content/audio/voice/story-aa.ogg", "content/audio/voice/ja/story-bb.mp3"]);
  assert.equal(recordingOf(files, "Content/Audio/Voice", "story-aa"), "Content/Audio/Voice/story-aa.ogg");
  assert.equal(recordingOf(files, "Content/Audio/Voice/ja", "story-bb"), "Content/Audio/Voice/ja/story-bb.mp3");
  assert.equal(recordingOf(files, "Content/Audio/Voice", "story-bb"), null);
  assert.equal(dropTarget("Content/Audio/Voice/ja", "takes/story-bb.WAV"), "Content/Audio/Voice/ja/story-bb.WAV");
  assert.equal(dropTarget("Content/Audio/Voice", "notes.txt"), null);
});

test("a speaker block's text lines are found past blank and comment lines", () => {
  const lines = ["@白音", "Oh, you came.", "", "; voice: whispering", "Today is shopping day."];
  assert.equal(subLine(9, lines, 0), 10);
  assert.equal(subLine(9, lines, 1), 13);
});
