// Where a Story names music: every track of `[bgm a then b ...]`, however
// many, read as the SDK reads the tracks (storyMusicTracks), not by word
// position; `then` and the other arguments are not tracks.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
// references.ts is written for the app's build ("@/" imports): loaded at run time, outside the tests' type check.
const referencesModule = "../../src/lib/assets/references.ts";
const {extractStoryRefs} = await import(referencesModule) as {
  extractStoryRefs(file: string, source: string): {category: string; written: string; start: number; end: number}[];
};

test("every chained music track is a reference, with where it is written", () => {
  const line = "[bgm intro then a then b then c then d then e fade=1s]";
  const refs = extractStoryRefs("Story/a.pxstory", `${line}\n[bgm.queue x then y]\n[bgm asset=theme]\n`);
  assert.deepEqual(refs.map((ref) => ref.written), ["intro", "a", "b", "c", "d", "e", "x", "y", "theme"]);
  assert.ok(refs.every((ref) => ref.category === "bgm"));
  const e = refs.find((ref) => ref.written === "e")!;
  assert.equal(line.slice(e.start, e.end), "e");
});
