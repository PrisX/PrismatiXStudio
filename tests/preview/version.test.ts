// Which WASM Preview may draw a project (src/lib/preview/version.ts and the
// bridge's lookup, bridge/methods-preview.ts): the engine's rule
// (checkPreviewContract, vendored from the Authoring SDK), held to the
// engine's own cases (Contracts/fixtures/preview-compatibility.json) when an
// engine checkout is at hand; and Story positions in a compiled game
// (src/lib/preview/seek.ts).
// Run: pnpm test

import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import path from "node:path";
import {test} from "node:test";
import {contractNotice, contractProblem, engineLine, lookupProblem, noticeMessage, problemMessage, type PreviewContract} from "../../src/lib/preview/version.ts";
import {choicePaths, operationAtLine, seekPlan, type RuntimeIr, type SourceMap} from "../../src/lib/preview/seek.ts";
import {contractProblem as bridgeProblem, parseRecords, runtimeCandidates} from "../../bridge/methods-preview.ts";

const good: PreviewContract = {format: "PrismatiXPreviewContract", schemaRevision: 1, protocolVersion: 1, engineVersion: "0.1.0", surfaces: ["canvas", "memory"]};

test("a Preview of the project's engine version and this protocol fits, saying nothing", () => {
  assert.equal(contractProblem(good, "0.1.0"), null);
  assert.equal(contractNotice(good, "0.1.0"), null);
  assert.equal(bridgeProblem(good, "0.1.0"), null);
  // Without a CLI there is nothing to compare against: any version is used.
  assert.equal(contractProblem(good, null), null);
  assert.equal(contractNotice(good, null), null);
});

test("the same engine line draws and says which side is older (PXPREVIEW-VERSION-002)", () => {
  assert.equal(contractProblem({...good, engineVersion: "0.1.3"}, "0.1.0"), null);
  assert.equal(bridgeProblem({...good, engineVersion: "0.1.0-rc.2"}, "0.1.0"), null);
  const newer = contractNotice({...good, engineVersion: "0.1.3"}, "0.1.0")!;
  assert.deepEqual(newer, {code: "PXPREVIEW-VERSION-002", preview: "0.1.3", project: "0.1.0", older: "project"});
  assert.deepEqual(noticeMessage(newer), {key: "notice.sameLine.projectOlder", values: {preview: "0.1.3", project: "0.1.0", line: "0.1"}});
  assert.deepEqual(contractNotice({...good, engineVersion: "0.1.0-rc.2"}, "0.1.0"), {code: "PXPREVIEW-VERSION-002", preview: "0.1.0-rc.2", project: "0.1.0", older: "preview"});
});

test("another engine line is refused, naming the older side and the line to update to (PXPREVIEW-VERSION-001)", () => {
  const problem = contractProblem({...good, engineVersion: "0.2.0"}, "0.1.0", "E:/engine");
  assert.deepEqual(problem, {kind: "version", preview: "0.2.0", project: "0.1.0", dir: "E:/engine", older: "project"});
  assert.deepEqual(problemMessage(problem!), {key: "problem.version.projectOlder", values: {preview: "0.2.0", project: "0.1.0", line: "0.2"}});
  const older = contractProblem({...good, engineVersion: "0.1.4"}, "0.2.0-rc.1")!;
  assert.deepEqual(problemMessage(older), {key: "problem.version.previewOlder", values: {preview: "0.1.4", project: "0.2.0-rc.1", line: "0.2"}});
  assert.equal(bridgeProblem({...good, engineVersion: "0.2.0"}, "0.1.0"), "version");
  assert.equal(engineLine("1.12.3-rc.1"), "1.12");
});

test("a version that cannot be read draws, with a warning naming whose (PXPREVIEW-VERSION-003)", () => {
  // A build from before the contract named its version.
  assert.equal(contractProblem({...good, engineVersion: undefined}, "0.1.0"), null);
  assert.deepEqual(contractNotice({...good, engineVersion: undefined}, "0.1.0"), {code: "PXPREVIEW-VERSION-003", preview: "", project: "0.1.0", side: "preview"});
  assert.deepEqual(contractNotice(good, "latest"), {code: "PXPREVIEW-VERSION-003", preview: "0.1.0", project: "latest", side: "project"});
  assert.deepEqual(noticeMessage(contractNotice(good, "latest")!), {key: "notice.unread.project", values: {version: "latest"}});
  assert.equal(bridgeProblem({...good, engineVersion: "@PRISMATIX_ENGINE_VERSION@"}, "0.1.0"), null);
});

test("another protocol or no memory surface is refused before the version", () => {
  assert.equal(contractProblem({...good, protocolVersion: 2, engineVersion: "9"}, "0.1.0")?.kind, "protocol");
  assert.equal(contractProblem({...good, format: "Other"}, "0.1.0")?.kind, "protocol");
  assert.equal(contractProblem({...good, surfaces: ["canvas"]}, "0.1.0")?.kind, "surface");
  assert.equal(contractProblem({...good, surfaces: undefined}, "0.1.0")?.kind, "surface");
  assert.equal(bridgeProblem({...good, protocolVersion: 2}, "0.1.0"), "protocol");
  assert.equal(bridgeProblem({...good, surfaces: ["canvas"]}, "0.1.0"), "surface");
});

test("a contract with no format is an older or unknown build: shown with a warning when it speaks this protocol, else refused as such (PXPREVIEW-VERSION-004)", () => {
  const unknown: PreviewContract = {...good, format: undefined};
  assert.equal(contractProblem(unknown, "0.1.0"), null);
  assert.equal(bridgeProblem(unknown, "0.1.0"), null);
  const notice = contractNotice(unknown, "0.1.0")!;
  assert.deepEqual(notice, {code: "PXPREVIEW-VERSION-004"});
  assert.deepEqual(noticeMessage(notice), {key: "notice.unknownBuild", values: {}});
  // Not this protocol, or no memory surface: its own problem, not a version or protocol mismatch.
  const refused = contractProblem({...unknown, protocolVersion: 2}, "0.1.0", "E:/old")!;
  assert.deepEqual(refused, {kind: "unknownBuild", dir: "E:/old"});
  assert.deepEqual(problemMessage(refused), {key: "problem.unknownBuild", values: {}});
  assert.equal(contractProblem({...unknown, format: null, surfaces: ["canvas"]}, "0.1.0")?.kind, "unknownBuild");
  assert.equal(bridgeProblem({...unknown, protocolVersion: 2}, "0.1.0"), "unknownBuild");
  assert.deepEqual(lookupProblem({ok: false, reason: "unknownBuild", engineVersion: "0.1.0", searched: [], found: {dir: "d", engineVersion: null, protocolVersion: 2, schemaRevision: 1}}),
    {kind: "unknownBuild", dir: "d"});
  // Another engine line still says so.
  assert.equal(contractProblem({...unknown, engineVersion: "0.2.0"}, "0.1.0")?.kind, "version");
});

const engineRoot = [process.env.PRISMATIX_ENGINE_ROOT, path.resolve(import.meta.dirname, "..", "..", "..", "PrismatiXEngine")]
  .find((root): root is string => !!root && existsSync(path.join(root, "Contracts", "fixtures", "preview-compatibility.json")));

test("the Studio and the bridge follow the engine's own version cases", {skip: engineRoot ? false : "no engine checkout (PRISMATIX_ENGINE_ROOT)"}, () => {
  const {cases} = JSON.parse(readFileSync(path.join(engineRoot!, "Contracts", "fixtures", "preview-compatibility.json"), "utf8")) as
    {cases: {preview: string; project: string; compatible: boolean; code: string; older: string}[]};
  assert.ok(cases.length >= 10);
  for (const item of cases) {
    const contract = {...good, engineVersion: item.preview};
    const project = item.project === "" ? null : item.project;
    const problem = contractProblem(contract, project);
    const notice = contractNotice(contract, project);
    const label = `${item.preview} / ${item.project}`;
    assert.equal(problem === null, item.compatible, label);
    assert.equal(bridgeProblem(contract, project) === null, item.compatible, label);
    if (!item.compatible) assert.equal(problem?.kind === "version" && problem.older, item.older, label);
    assert.equal(problem ? "PXPREVIEW-VERSION-001" : notice?.code ?? "", item.code, label);
    if (notice?.code === "PXPREVIEW-VERSION-002") assert.equal(notice.older, item.older, label);
  }
});

test("the bridge's answers become the same problems", () => {
  assert.deepEqual(lookupProblem({ok: false, reason: "missing", engineVersion: "0.1.0", searched: ["a", "b"]}), {kind: "missing", searched: ["a", "b"]});
  assert.deepEqual(
    lookupProblem({ok: false, reason: "version", engineVersion: "0.1.0", searched: [], found: {dir: "d", engineVersion: "0.0.9", protocolVersion: 1, schemaRevision: 1}}),
    {kind: "version", preview: "0.0.9", project: "0.1.0", dir: "d", older: "preview"});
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
