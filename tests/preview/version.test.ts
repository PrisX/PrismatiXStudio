// Which WASM Preview may draw a project (src/lib/preview/version.ts and the
// bridge's lookup, bridge/methods-preview.ts), and Story positions in a
// compiled game (src/lib/preview/seek.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {contractProblem, lookupProblem, problemMessage, type PreviewContract} from "../../src/lib/preview/version.ts";
import {choicePaths, operationAtLine, seekPlan, type RuntimeIr, type SourceMap} from "../../src/lib/preview/seek.ts";
import {contractProblem as bridgeProblem, parseRecords, runtimeCandidates} from "../../bridge/methods-preview.ts";

const good: PreviewContract = {format: "PrismatiXPreviewContract", schemaRevision: 1, protocolVersion: 1, engineVersion: "0.1.0", surfaces: ["canvas", "memory"]};

test("a Preview of the project's engine version and this protocol fits", () => {
  assert.equal(contractProblem(good, "0.1.0"), null);
  assert.equal(bridgeProblem(good, "0.1.0"), null);
  // Without a CLI there is nothing to compare against: any version is used.
  assert.equal(contractProblem(good, null), null);
});

test("another engine version is named with both versions", () => {
  const problem = contractProblem({...good, engineVersion: "0.2.0"}, "0.1.0", "E:/engine");
  assert.deepEqual(problem, {kind: "version", preview: "0.2.0", project: "0.1.0", dir: "E:/engine"});
  assert.deepEqual(problemMessage(problem!), {key: "problem.version", values: {preview: "0.2.0", project: "0.1.0"}});
  assert.equal(bridgeProblem({...good, engineVersion: "0.2.0"}, "0.1.0"), "version");
  // A build from before the contract named its version is not this version either.
  assert.equal(contractProblem({...good, engineVersion: undefined}, "0.1.0")?.kind, "version");
});

test("another protocol or no memory surface is refused before the version", () => {
  assert.equal(contractProblem({...good, protocolVersion: 2, engineVersion: "9"}, "0.1.0")?.kind, "protocol");
  assert.equal(contractProblem({...good, format: "Other"}, "0.1.0")?.kind, "protocol");
  assert.equal(contractProblem({...good, surfaces: ["canvas"]}, "0.1.0")?.kind, "surface");
  assert.equal(contractProblem({...good, surfaces: undefined}, "0.1.0")?.kind, "surface");
  assert.equal(bridgeProblem({...good, protocolVersion: 2}, "0.1.0"), "protocol");
  assert.equal(bridgeProblem({...good, surfaces: ["canvas"]}, "0.1.0"), "surface");
});

test("the bridge's answers become the same problems", () => {
  assert.deepEqual(lookupProblem({ok: false, reason: "missing", engineVersion: "0.1.0", searched: ["a", "b"]}), {kind: "missing", searched: ["a", "b"]});
  assert.deepEqual(
    lookupProblem({ok: false, reason: "version", engineVersion: "0.1.0", searched: [], found: {dir: "d", engineVersion: "0.0.9", protocolVersion: 1, schemaRevision: 1}}),
    {kind: "version", preview: "0.0.9", project: "0.1.0", dir: "d"});
  assert.equal(lookupProblem({ok: true, dir: "d", module: "m", wasm: "w", contract: good, source: "engine-build", engineVersion: "0.1.0", moduleBytes: 1, wasmBytes: 1, mtime: 1}), null);
});

test("the bridge looks in the override, each engine's build output then package, then the bundled engine", () => {
  const found = runtimeCandidates({env: "X:/override", engines: ["E:/engine", "E:/engine"], bundled: "S:/studio/engine/preview"});
  assert.deepEqual(found.map((item) => item.source), ["env", "engine-build", "engine-package", "bundled"]);
  assert.match(found[1]!.dir.replaceAll("\\", "/"), /E:\/engine\/out\/build\/wasm-preview\/PrismatiXEngine$/u);
  assert.match(found[2]!.dir.replaceAll("\\", "/"), /E:\/engine\/out\/package\/wasm-preview$/u);
  assert.deepEqual(runtimeCandidates({engines: [], bundled: "S:/b"}).map((item) => item.source), ["bundled"]);
});

test("CLI output is read as records, skipping other lines", () => {
  const records = parseRecords('noise\n{"built":true,"output":"o"}\r\n{"severity":"error","code":"PX1","message":"m"}\n{broken\n');
  assert.deepEqual(records, [{built: true, output: "o"}, {severity: "error", code: "PX1", message: "m"}]);
});

// A game: two scenes; scene b is reached only through the second option of a choice.
const ir: RuntimeIr = {
  documentId: "g", committedRevision: 0,
  operations: [
    {operationId: "o0", kind: "label", arguments: {target: "a"}},
    {operationId: "o1", kind: "background", arguments: {asset: "x.png"}},
    {operationId: "o2", kind: "dialogue", arguments: {}},
    {operationId: "o3", kind: "choiceOption", arguments: {target: "left"}},
    {operationId: "o4", kind: "choiceOption", arguments: {target: "b"}},
    {operationId: "o5", kind: "label", arguments: {target: "left"}},
    {operationId: "o6", kind: "dialogue", arguments: {}},
    {operationId: "o7", kind: "endStory", arguments: {}},
    {operationId: "o8", kind: "label", arguments: {target: "b"}},
    {operationId: "o9", kind: "dialogue", arguments: {}},
    {operationId: "o10", kind: "dialogue", arguments: {}},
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

test("a Story line is the last operation at or before it, in its own file", () => {
  assert.equal(operationAtLine(ir, map, "Story/a.pxstory", 4), 2);
  // A blank line under a line still shows that line.
  assert.equal(operationAtLine(ir, map, "Story/a.pxstory", 5), 2);
  // Above the first command (only a label there): the first command.
  assert.equal(operationAtLine(ir, map, "Story/a.pxstory", 2), 1);
  assert.equal(operationAtLine(ir, map, "story\\B.pxstory", 4), 9);
  assert.equal(operationAtLine(ir, map, "Story/none.pxstory", 1), -1);
});

test("the choices leading to a line are found, fewest first, and a seek tries none first", () => {
  assert.deepEqual(choicePaths(ir, 10), [[1]]);
  assert.deepEqual(choicePaths(ir, 6), [[0]]);
  assert.deepEqual(choicePaths(ir, 2), [[]]);
  const plan = seekPlan(ir, 10);
  assert.deepEqual(plan.slice(0, 2), [[], [1]]);
  assert.equal(new Set(plan.map((path) => path.join(","))).size, plan.length);
  assert.ok(plan.length <= 40);
});
