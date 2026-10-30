// Timelines (src/lib/motion/timeline.ts): .pxtimeline is the one timeline
// format and takes `loop`, so new timelines are always .pxtimeline; a .pxanim
// from 0.1.0 is still read and written back in its own spelling, with its
// optional `version` only when the file had one.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {newTimeline, parseTimeline, serializeTimeline} from "../../src/lib/motion/timeline.ts";

const json = (text: string) => JSON.parse(text) as Record<string, unknown>;

test("a new timeline is a .pxtimeline that says whether it loops", () => {
  const written = json(serializeTimeline(newTimeline("intro")));
  assert.equal(written.format, "PrismatiXTimeline");
  assert.equal(written.schemaRevision, 1);
  assert.equal(written.version, undefined);
  assert.equal(written.loop, false);
  assert.equal(written.id, "intro");
  assert.deepEqual(written.nestedClips, []);
  assert.equal(json(serializeTimeline(newTimeline("breathe", true))).loop, true);
});

test("a .pxtimeline's loop is read and written; one without it stays without it", () => {
  const looping = parseTimeline(JSON.stringify({format: "PrismatiXTimeline", schemaRevision: 1, id: "glow", duration: 2, loop: true, tracks: [], markers: [], nestedClips: []}), "glow.pxtimeline").doc!;
  assert.equal(looping.kind, "timeline");
  assert.equal(looping.loop, true);
  assert.equal(json(serializeTimeline(looping)).loop, true);
  assert.equal(json(serializeTimeline({...looping, loop: false})).loop, false);

  const plain = parseTimeline(JSON.stringify({format: "PrismatiXTimeline", schemaRevision: 1, id: "intro", duration: 1, tracks: [], markers: [], nestedClips: []}), "intro.pxtimeline").doc!;
  assert.equal(plain.loop, undefined);
  assert.ok(!("loop" in json(serializeTimeline(plain))));
});

test("a .pxanim keeps its spelling, and its version only when it had one", () => {
  const animation = {
    format: "PrismatiXAnimation", schemaRevision: 1, version: 4, id: "8f0e3b0c-1a2b-4c3d-8e4f-5a6b7c8d9e0f", name: "breathe", duration: 1.2, loop: true,
    tracks: [{binding: {kind: "camera", target: "main", property: "zoom"}, keys: [{time: 0, value: 1, curve: "linear"}, {time: 1.2, value: 1.05, curve: "easeInOut"}]}],
    markers: [], nested: [],
  };
  const withVersion = parseTimeline(JSON.stringify(animation), "breathe.pxanim").doc!;
  assert.equal(withVersion.kind, "animation");
  assert.deepEqual(json(serializeTimeline(withVersion)), animation);

  const {version: _version, ...withoutVersion} = animation;
  const parsed = parseTimeline(JSON.stringify(withoutVersion), "breathe.pxanim").doc!;
  assert.deepEqual(json(serializeTimeline(parsed)), withoutVersion);
});
