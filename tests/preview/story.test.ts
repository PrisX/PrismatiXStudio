// What the engine host keeps of a compiled game (src/lib/preview/story.ts),
// how it packs it while idle (pack.ts) and how it hands the Runtime IR to the
// WASM Preview without making it a JS string (heap.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  engineReadsFile, envelopeParts, escapedLength, lineOperation, restamp, runtimeIrBytes, storyIndex, storyStructure, writeEscaped,
} from "../../src/lib/preview/story.ts";
import {operationAtLine, seekPlan, type RuntimeIr, type SourceMap} from "../../src/lib/preview/seek.ts";
import {applyEnvelope, patchEnvelope, sameStoryStructure} from "../../src/lib/preview/protocol.ts";
import {canPack, pack, unpack} from "../../src/lib/preview/pack.ts";
import {sendWithRuntimeIr} from "../../src/lib/preview/heap.ts";

const ir: RuntimeIr = {
  documentId: "g", committedRevision: 0,
  operations: [
    {operationId: "o0", sourceId: "s0", kind: "label", arguments: {target: "a"}},
    {operationId: "o1", sourceId: "s1", kind: "background", arguments: {asset: "x.png"}},
    {operationId: "o2", sourceId: "s2", kind: "dialogue", arguments: {text: "說 \"hi\" \\ 🌙"}},
    {operationId: "o3", sourceId: "s3", kind: "choiceOption", arguments: {target: "left"}},
    {operationId: "o4", sourceId: "s4", kind: "choiceOption", arguments: {target: "b"}},
    {operationId: "o5", sourceId: "s5", kind: "label", arguments: {target: "left"}},
    {operationId: "o6", sourceId: "s6", kind: "dialogue", arguments: {}},
    {operationId: "o7", sourceId: "s7", kind: "endStory", arguments: {}},
    {operationId: "o8", sourceId: "s8", kind: "label", arguments: {target: "b"}},
    {operationId: "o9", sourceId: "s9", kind: "dialogue", arguments: {}},
    {operationId: "o10", sourceId: "s10", kind: "dialogue", arguments: {}},
  ],
};
const map: SourceMap = {mappings: [
  {operationId: "o0", sourceUri: "Story/a.pxstory", startLine: 1},
  {operationId: "o1", sourceUri: "Story/a.pxstory", startLine: 3},
  {operationId: "o2", sourceUri: "Story/a.pxstory", startLine: 4},
  {operationId: "o3", sourceUri: "Story/a.pxstory", startLine: 6},
  {operationId: "o4", sourceUri: "Story/a.pxstory", startLine: 7},
  {operationId: "o5", sourceUri: "Story/a.pxstory", startLine: 9},
  {operationId: "o6", sourceUri: "Story/a.pxstory", startLine: 10},
  {operationId: "o7", sourceUri: "Story/a.pxstory", startLine: 11},
  {operationId: "o8", sourceUri: "Story/b.pxstory", startLine: 1},
  {operationId: "o9", sourceUri: "Story/b.pxstory", startLine: 2},
  {operationId: "o10", sourceUri: "Story/b.pxstory", startLine: 5},
]};

test("the kept index answers Story lines and seeks as the whole documents do", () => {
  const index = storyIndex(ir, map);
  assert.equal(index.documentId, "g");
  for (const file of ["Story/a.pxstory", "story\\B.pxstory", "Story/none.pxstory"])
    for (let line = 0; line <= 12; line += 1)
      assert.equal(lineOperation(index.files, file, line), operationAtLine(ir, map, file, line), `${file}:${line}`);
  for (let operation = 0; operation < ir.operations.length; operation += 1)
    assert.deepEqual(seekPlan(index, operation), seekPlan(ir, operation));
  // One string per kind, and only targets kept of the arguments.
  assert.equal(index.operations[6]!.kind, index.operations[9]!.kind);
  assert.deepEqual(index.operations[1]!.arguments, {});
  assert.deepEqual(index.operations[3]!.arguments, {target: "left"});
});

test("the structure fingerprint agrees with comparing the operations", () => {
  const base = [{kind: "label", sourceId: "a"}, {kind: "dialogue", sourceId: "b"}];
  const cases = [
    [{kind: "label", sourceId: "a"}, {kind: "dialogue", sourceId: "b"}],
    [...base, {kind: "dialogue", sourceId: "c"}],
    [base[1]!, base[0]!],
    [{kind: "label", sourceId: "a"}, {kind: "choice", sourceId: "b"}],
    // Boundaries between fields count: "ab"+"c" is not "a"+"bc".
    [{kind: "label", sourceId: "a"}, {kind: "dialogu", sourceId: "eb"}],
  ];
  for (const other of cases)
    assert.equal(storyStructure(base) === storyStructure(other), sameStoryStructure({operations: base}, {operations: other}));
  assert.equal(storyStructure([{kind: "label"}]), null);
  assert.equal(storyIndex(ir, map).structure, storyStructure(ir.operations));
});

test("the Runtime IR is kept as compact UTF-8 whose revision can be changed in place", () => {
  const bytes = runtimeIrBytes(ir, 9);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.startsWith("{\"committedRevision\":9,"));
  assert.deepEqual(JSON.parse(text), {...ir, committedRevision: 9});
  const next = restamp(bytes, 10);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(next)), {...ir, committedRevision: 10});
  assert.throws(() => restamp(new TextEncoder().encode("{\"documentId\":\"g\"}"), 2));
});

test("the Runtime IR is escaped into an envelope byte for byte", () => {
  const runtimeIr = runtimeIrBytes(ir, 3);
  const token = "@@px-runtime-ir-test@@";
  const identity = {sessionId: "s", documentId: "g", revision: 3};
  for (const envelope of [applyEnvelope(identity, {runtimeIr: token, uiScene: {id: "title", label: "\"@@\""}}), patchEnvelope(identity, token)]) {
    const {head, tail} = envelopeParts(JSON.stringify(envelope), token);
    const target = new Uint8Array(head.length + escapedLength(runtimeIr) + tail.length);
    target.set(head, 0);
    const end = writeEscaped(target, head.length, runtimeIr);
    target.set(tail, end);
    assert.equal(end + tail.length, target.length);
    const parsed = JSON.parse(new TextDecoder().decode(target)) as {payload: {runtimeIr: string; uiScene?: unknown}};
    assert.equal(parsed.payload.runtimeIr, new TextDecoder().decode(runtimeIr));
    assert.equal(parsed.payload.uiScene === undefined, envelope.type === "patch");
  }
  assert.throws(() => envelopeParts("{\"a\":\"x\"}", token));
});

test("the engine is given the files it reads, not the story or its sources", () => {
  for (const path of ["Runtime/main.pxir", "Runtime/Locales/zh-TW/main.PXMAP", "Story/zh-TW/s000.pxstory", "Story/zh-TW/s000.pxstory.pxids.json", "Story/story.pxindex"])
    assert.equal(engineReadsFile(path), false, path);
  for (const path of ["project.pxproject", "Content/game.pxgame", "Content/Fonts/NotoSansTC-Bold.ttf", "Assets/room-dusk.jpg", "Characters/guide.pxcharacter", "Content/UI/title.pxui"])
    assert.equal(engineReadsFile(path), true, path);
});

test("kept bytes pack and unpack to the same bytes", {skip: !canPack()}, async () => {
  const bytes = runtimeIrBytes({...ir, operations: Array.from({length: 16000}, (_, index) => ({...ir.operations[index % ir.operations.length]!, operationId: `op-${index}`}))}, 4);
  assert.ok(bytes.length > 1 << 20, "more than one slice");
  const packed = await pack(bytes);
  assert.ok(packed.length < bytes.length / 4);
  assert.deepEqual(await unpack(packed), bytes);
  assert.deepEqual(await unpack(await pack(new Uint8Array(0))), new Uint8Array(0));
});

/** A module with a heap: malloc hands out space after what is in use. */
function fakeModule(size: number) {
  const heap = new Uint8Array(size);
  let top = 8;
  const live = new Set<number>();
  return {
    live,
    module: {
      HEAPU8: heap,
      _malloc(bytes: number) { const pointer = top; top += bytes; live.add(pointer); return pointer; },
      _free(pointer: number) { live.delete(pointer); },
    },
    text(pointer: number) {
      const end = heap.indexOf(0, pointer);
      return new TextDecoder().decode(heap.subarray(pointer, end));
    },
  };
}

test("the Runtime IR goes into the engine's own buffer when it has one, and the envelope leaves it out", () => {
  const fake = fakeModule(1 << 16);
  const runtimeIr = runtimeIrBytes(ir, 2);
  let stagedAt = 0;
  const seen: {sent?: {payload: Record<string, unknown>}} = {};
  const result = sendWithRuntimeIr(fake.module, (handle, length) => {
    assert.equal(handle, 7);
    stagedAt = fake.module._malloc(length);
    return stagedAt;
  }, (handle, pointer) => {
    assert.equal(handle, 7);
    seen.sent = JSON.parse(fake.text(pointer)) as {payload: Record<string, unknown>};
    return 1;
  }, 7, (token) => applyEnvelope({sessionId: "s", documentId: "g", revision: 2}, {runtimeIr: token}), runtimeIr);
  assert.equal(result, 1);
  assert.deepEqual(fake.module.HEAPU8.subarray(stagedAt, stagedAt + runtimeIr.length), runtimeIr);
  assert.ok(seen.sent);
  assert.equal("runtimeIr" in seen.sent.payload, false);
  // The envelope's own heap copy is freed; the staged buffer is the engine's.
  assert.deepEqual([...fake.live], [stagedAt]);
  assert.throws(() => sendWithRuntimeIr(fake.module, () => 0, () => 1, 7, (token) => patchEnvelope({sessionId: "s", documentId: "g", revision: 2}, token), runtimeIr));
});

test("an older module gets the Runtime IR escaped into the envelope in its heap, freed after", () => {
  const fake = fakeModule(1 << 16);
  const runtimeIr = runtimeIrBytes(ir, 2);
  const seen: {sent?: {type: string; payload: {runtimeIr: string}}} = {};
  const result = sendWithRuntimeIr(fake.module, null, (_handle, pointer) => {
    seen.sent = JSON.parse(fake.text(pointer)) as {type: string; payload: {runtimeIr: string}};
    return 1;
  }, 7, (token) => patchEnvelope({sessionId: "s", documentId: "g", revision: 2}, token), runtimeIr);
  assert.equal(result, 1);
  assert.equal(seen.sent?.type, "patch");
  assert.equal(seen.sent?.payload.runtimeIr, new TextDecoder().decode(runtimeIr));
  assert.equal(fake.live.size, 0);
});
