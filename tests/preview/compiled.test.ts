// How the engine host reads a compiled story (src/lib/preview/compiled.ts):
// the binary Runtime IR and source map (format revision 2) straight from
// their bytes, the JSON form (revision 1) of an older CLI, either mixed with
// the other, and damaged files.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {
  binaryIdentity, CompiledFileError, isBinaryDocument, jsonRuntimeIr, readBinaryRuntimeIr, readCompiledStory, restampStory, stampRevision,
} from "../../src/lib/preview/compiled.ts";
import {lineOperation, storyIndex, type StoryIndex} from "../../src/lib/preview/story.ts";
import {seekPlan, type RuntimeIr} from "../../src/lib/preview/seek.ts";
import {runtimeIdentity} from "../../src/lib/preview/protocol.ts";
import {decodeRuntimeIr, encodeRuntimeIr, encodeSourceMap, type RuntimeIrDocument, type RuntimeSourceMap} from "../../src/lib/story/sdk/runtime-binary.js";

const hex = (index: number) => index.toString(16).padStart(16, "0").replace(/^0/u, "a");
/** A compiled story as the compiler writes it: identities with 16 hex digits, one mapping per operation, in order. */
function compiled(): {ir: RuntimeIrDocument; map: RuntimeSourceMap} {
  const rows: [kind: string, args: Record<string, string>, file: string, line: number][] = [
    ["label", {target: "a"}, "Story/a.pxstory", 1],
    ["background", {asset: "x.png"}, "Story/a.pxstory", 3],
    ["dialogue", {text: "說 \"hi\" \\ 🌙", speaker: "guide"}, "Story/a.pxstory", 4],
    ["choiceOption", {target: "left", text: "Left"}, "Story/a.pxstory", 6],
    ["choiceOption", {target: "b", text: "Right"}, "Story/a.pxstory", 7],
    ["label", {target: "left"}, "Story/a.pxstory", 9],
    ["dialogue", {text: "left"}, "Story/a.pxstory", 10],
    ["endStory", {}, "Story/a.pxstory", 11],
    ["label", {target: "b"}, "Story/B.pxstory", 1],
    ["dialogue", {text: "b"}, "Story\\B.pxstory", 2],
    ["jump", {target: "left"}, "Story/B.pxstory", 5],
  ];
  const operations = rows.map(([kind, args, , line], index) => ({
    operationId: `op-${hex(index)}`, sourceId: index === 1 ? "story-handwritten" : `story-${hex(index * 7)}`, sourceLine: line,
    kind, text: args.text ?? "", arguments: args,
  }));
  return {
    ir: {format: "PrismatiXRuntimeIR", schemaRevision: 1, documentId: "first-light", committedRevision: 0, operations},
    map: {format: "PrismatiXSourceMap", schemaRevision: 1, documentId: "first-light", mappings: rows.map(([, , file, line], index) => ({
      operationId: operations[index]!.operationId, sourceId: operations[index]!.sourceId, sourceUri: file,
      startLine: line, startColumn: 1, endLine: line + (index % 2), endColumn: 9,
    }))},
  };
}

const encoder = new TextEncoder();
const json = (value: unknown) => encoder.encode(JSON.stringify(value, null, 2));
const read = (ir: Uint8Array, map: Uint8Array, revision = 1) => readCompiledStory({path: "Runtime/main.pxir", bytes: ir}, {path: "Runtime/main.pxmap", bytes: map}, revision);

/** An index as plain data, to compare two. */
function plain(index: StoryIndex) {
  return {
    documentId: index.documentId, structure: index.structure, operations: index.operations,
    files: [...index.files].sort(([left], [right]) => left.localeCompare(right)).map(([file, lines]) => [file, [...lines.starts], [...lines.indices]]),
  };
}

test("a binary story is read from its bytes into the same index as its documents", () => {
  const {ir, map} = compiled();
  const binary = encodeRuntimeIr(ir);
  assert.equal(isBinaryDocument(binary), true);
  const story = read(binary, encodeSourceMap(map), 7);
  const reference = storyIndex(ir as unknown as RuntimeIr, map);
  assert.deepEqual(plain(story.index), plain(reference));
  assert.equal(story.index.structure, reference.structure);
  // Seeks answer the same: Story lines (either spelling of a path) and the choices to them.
  for (const file of ["Story/a.pxstory", "story/b.PXSTORY", "Story/none.pxstory"])
    for (let line = 0; line <= 12; line += 1)
      assert.equal(lineOperation(story.index.files, file, line), lineOperation(reference.files, file, line), `${file}:${line}`);
  for (let operation = 0; operation < ir.operations.length; operation += 1)
    assert.deepEqual(seekPlan(story.index, operation), seekPlan(ir, operation));
  // Kept as the binary file, at the host's revision.
  assert.equal(isBinaryDocument(story.bytes), true);
  assert.notEqual(story.revisionAt, null);
  assert.deepEqual(decodeRuntimeIr(story.bytes), {...ir, committedRevision: 7});
  // Only targets are kept of the arguments, one string per kind.
  assert.deepEqual(story.index.operations[1]!.arguments, {});
  assert.equal(story.index.operations[2]!.kind, story.index.operations[6]!.kind);
});

test("a source map out of operation order, or with operations it lacks, joins by identity", () => {
  const {ir, map} = compiled();
  const shuffled = {...map, mappings: [...map.mappings.slice(5).reverse(), ...map.mappings.slice(1, 5)]};
  const story = read(encodeRuntimeIr(ir), encodeSourceMap(shuffled));
  assert.deepEqual(plain(story.index), plain(storyIndex(ir as unknown as RuntimeIr, shuffled)));
  // A mapping of an operation the Runtime IR does not have is ignored; a later mapping of one wins.
  const extra = {...map, mappings: [...map.mappings, {...map.mappings[2]!, operationId: "op-ffffffffffffffff"}, {...map.mappings[1]!, startLine: 30, endLine: 30}]};
  assert.deepEqual(plain(read(encodeRuntimeIr(ir), encodeSourceMap(extra)).index), plain(storyIndex(ir as unknown as RuntimeIr, extra)));
});

test("a JSON story (an older CLI) reads as before, and either form beside the other", () => {
  const {ir, map} = compiled();
  const reference = plain(storyIndex(ir as unknown as RuntimeIr, map));
  const story = read(json(ir), json(map), 4);
  assert.deepEqual(plain(story.index), reference);
  assert.equal(story.revisionAt, null);
  assert.ok(new TextDecoder().decode(story.bytes).startsWith("{\"committedRevision\":4,"));
  assert.deepEqual(plain(read(encodeRuntimeIr(ir), json(map)).index), reference);
  assert.deepEqual(plain(read(json(ir), encodeSourceMap(map)).index), reference);
});

test("the kept Runtime IR takes another revision by its varint, and a JSON-only module gets JSON", () => {
  const {ir, map} = compiled();
  const story = read(encodeRuntimeIr(ir), encodeSourceMap(map), 1);
  let bytes = story.bytes;
  for (const revision of [2, 127, 128, 16_384, 300_000, 3]) {
    bytes = restampStory(bytes, story.revisionAt, revision);
    assert.deepEqual(decodeRuntimeIr(bytes), {...ir, committedRevision: revision});
    assert.deepEqual(binaryIdentity(bytes), {documentId: "first-light", committedRevision: revision, revisionAt: story.revisionAt});
  }
  assert.equal(stampRevision(bytes, story.revisionAt!, 3), bytes, "the same revision is the same bytes");
  const asJson = new TextDecoder().decode(jsonRuntimeIr(bytes, story.revisionAt));
  assert.ok(asJson.startsWith("{\"committedRevision\":3,"));
  assert.deepEqual(JSON.parse(asJson), {...ir, committedRevision: 3});
  const fromJson = read(json(ir), json(map), 5);
  assert.equal(jsonRuntimeIr(fromJson.bytes, null), fromJson.bytes);
  assert.deepEqual(runtimeIdentity(bytes, "s"), {sessionId: "s", documentId: "first-light", revision: 3});
  assert.deepEqual(runtimeIdentity(fromJson.bytes, "s"), {sessionId: "s", documentId: "first-light", revision: 5});
});

test("an edit of a line's text keeps the binary story's structure; a new line changes it", () => {
  const {ir} = compiled();
  const structure = readBinaryRuntimeIr(encodeRuntimeIr(ir)).structure;
  const edited = {...ir, operations: ir.operations.map((operation, index) => index === 2
    ? {...operation, text: "edited", arguments: {...operation.arguments, text: "edited"}} : operation)};
  assert.equal(readBinaryRuntimeIr(encodeRuntimeIr(edited)).structure, structure);
  const added = {...ir, operations: [...ir.operations.slice(0, 3), {...ir.operations[2]!, operationId: "op-bbbbbbbbbbbbbbbb", sourceId: "story-bbbbbbbbbbbbbbbb"}, ...ir.operations.slice(3)]};
  assert.notEqual(readBinaryRuntimeIr(encodeRuntimeIr(added)).structure, structure);
});

test("a damaged or unknown file is refused with its path and code, never half read", () => {
  const {ir, map} = compiled();
  const binary = encodeRuntimeIr(ir);
  const binaryMap = encodeSourceMap(map);
  const refused = (irBytes: Uint8Array, mapBytes: Uint8Array, pattern: RegExp) => {
    assert.throws(() => read(irBytes, mapBytes), (error: Error) => {
      assert.match(error.message, pattern);
      assert.ok(error.cause instanceof CompiledFileError || error.cause instanceof Error, "the reader's own error");
      return true;
    });
  };
  // Cut anywhere, in either file: a clear refusal, not a TypeError or RangeError.
  for (let length = 1; length < binary.length; length += 1) refused(binary.subarray(0, length), binaryMap, /^Runtime\/main\.pxir: PXSDKIR10(30|02)\b/u);
  for (let length = 1; length < binaryMap.length; length += 1) refused(binary, binaryMap.subarray(0, length), /^Runtime\/main\.pxmap: PXSDKMAP11(30|02)\b/u);
  refused(new Uint8Array([...binary, 0]), binaryMap, /PXSDKIR1030 Binary Runtime IR is truncated or corrupt in its end/u);
  // Every byte flipped in turn: refused or read, never thrown past the reader.
  for (let at = 8; at < binary.length; at += 1) {
    const damaged = binary.slice();
    damaged[at] = damaged[at]! ^ 0xff;
    try {
      read(damaged, binaryMap);
    } catch (error) {
      assert.match((error as Error).message, /^Runtime\/main\.pxir: PXSDKIR10\d\d /u, `byte ${at}`);
    }
  }
  const revision3 = binary.slice();
  revision3[8] = 3;
  refused(revision3, binaryMap, /PXSDKIR1003 Unsupported Runtime IR format revision 3; this Studio reads revision 1 \(JSON\) and revision 2 \(binary\)/u);
  const flagged = binary.slice();
  flagged[12] = 1;
  refused(flagged, binaryMap, /PXSDKIR1031/u);
  refused(binaryMap, binaryMap, /PXSDKIR1002 Runtime IR format is not PrismatiXRuntimeIR \(this is a binary source map\)/u);
  refused(binary, binary, /^Runtime\/main\.pxmap: PXSDKMAP1102 .*\(this is a binary Runtime IR\)/u);
  refused(encoder.encode("{\"documentId\":"), binaryMap, /^Runtime\/main\.pxir: PXSDKIR1001 Runtime IR is neither binary nor JSON/u);
  refused(json({operations: []}), binaryMap, /PXSDKIR1001 The compiled Runtime IR has no documentId or operations/u);
  refused(json(ir), encoder.encode("not json"), /^Runtime\/main\.pxmap: PXSDKMAP1101/u);
  const badUtf8 = encodeRuntimeIr({...ir, operations: [{...ir.operations[0]!, arguments: {target: "éé"}}]});
  const at = badUtf8.indexOf(0xc3);
  badUtf8[at] = 0xff;
  refused(badUtf8, binaryMap, /PXSDKIR1030 .*its string table/u);
});
