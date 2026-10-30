// The engine view's protocol client (src/lib/preview/client.ts and protocol.ts)
// against a fake worker: requests and replies pair up by id, animated frames'
// events reach listeners, a dead worker fails what is pending, and the
// envelopes carry the identity the WASM Preview checks.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {PreviewClient, localPort, type PreviewPort} from "../../src/lib/preview/client.ts";
import type {CoreReply, CoreRequest} from "../../src/lib/preview/messages.ts";
import {
  applyEnvelope, controlEnvelope, crashOf, diagnosticsOf, lastFocus, parseEvents, patchedInPlace, patchEnvelope, protocolName,
  protocolVersion, runtimeIdentity, sameStoryStructure, schemaRevision, seekRetryable, toLogical, type PreviewEvent,
} from "../../src/lib/preview/protocol.ts";

function reply(extra: Partial<CoreReply> = {}): CoreReply {
  return {ok: true, events: [], diagnostics: [], focus: null, ms: 1, ...extra};
}

/** A worker that answers each request after `delay` ms (later requests may answer first). */
class FakeWorker implements PreviewPort {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  received: {id: number; request: CoreRequest}[] = [];
  terminated = false;
  private readonly answer: (request: CoreRequest) => {reply: CoreReply; delay: number} | null;
  constructor(answer: (request: CoreRequest) => {reply: CoreReply; delay: number} | null) {
    this.answer = answer;
  }
  postMessage(message: unknown) {
    const data = message as {id: number; request: CoreRequest};
    this.received.push(data);
    const answer = this.answer(data.request);
    if (!answer) return;
    setTimeout(() => this.onmessage?.({data: {id: data.id, reply: answer.reply}} as MessageEvent), answer.delay);
  }
  push(events: PreviewEvent[]) {
    this.onmessage?.({data: {events, frame: {serial: 9, width: 4, height: 2, ms: 1}}} as MessageEvent);
  }
  terminate() {
    this.terminated = true;
  }
}

test("replies are matched to their requests by id, whatever order they arrive in", async () => {
  const worker = new FakeWorker((request) => request.op === "resize"
    ? {reply: reply({error: "slow"}), delay: 30}
    : {reply: reply({error: "fast"}), delay: 1});
  const client = new PreviewClient(worker);
  const [slow, fast] = await Promise.all([
    client.request({op: "resize", width: 10, height: 10, dpr: 1}),
    client.request({op: "render"}),
  ]);
  assert.equal(slow.error, "slow");
  assert.equal(fast.error, "fast");
  assert.deepEqual(worker.received.map((item) => item.id), [1, 2]);
  assert.equal(client.busy, false);
});

test("events of replies and of animated frames reach listeners", async () => {
  const focus: PreviewEvent = {type: "runtimeFocus", vmState: "waitingClick", line: 12, operationIndex: 5, operationTotal: 40, blockId: "b"};
  const worker = new FakeWorker(() => ({reply: reply({events: [focus]}), delay: 1}));
  const client = new PreviewClient(worker);
  const seen: PreviewEvent[][] = [];
  const off = client.onEvents((events) => seen.push(events));
  await client.request({op: "control", command: "advance"});
  worker.push([{type: "output", level: "info", message: "hi"}]);
  off();
  worker.push([{type: "output", level: "info", message: "unheard"}]);
  assert.equal(seen.length, 2);
  assert.equal(seen[0]![0]!.type, "runtimeFocus");
  assert.equal(seen[1]![0]!.message, "hi");
});

test("a worker that fails ends every pending request, and later ones fail at once", async () => {
  const worker = new FakeWorker(() => null);
  const client = new PreviewClient(worker);
  const pending = client.request({op: "render"});
  worker.onerror?.({message: "SyntaxError in worker"} as ErrorEvent);
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error, "SyntaxError in worker");
  const later = await client.request({op: "render"});
  assert.equal(later.error, "SyntaxError in worker");
});

test("dispose fails what is pending, asks the host to free the engine and ends the worker", async () => {
  const worker = new FakeWorker(() => null);
  const client = new PreviewClient(worker);
  const pending = client.request({op: "render"});
  client.dispose();
  assert.equal((await pending).error, "Disposed");
  assert.equal(worker.received.at(-1)?.request.op, "dispose");
  assert.equal(worker.terminated, true);
  assert.equal((await client.request({op: "render"})).ok, false);
});

test("the same-thread port runs requests one at a time, in order", async () => {
  const order: string[] = [];
  let emit: ((events: PreviewEvent[]) => void) | null = null;
  const port = localPort(async (request) => {
    order.push(`start ${request.op}`);
    await new Promise((resolve) => setTimeout(resolve, request.op === "load" ? 20 : 1));
    order.push(`end ${request.op}`);
    return reply();
  }, (callback) => {
    emit = callback;
  });
  const client = new PreviewClient(port);
  const heard: PreviewEvent[][] = [];
  client.onEvents((events) => heard.push(events));
  await Promise.all([client.request({op: "load", files: [], runtimeIr: {path: "Runtime/main.pxir", url: "", sha256: "a"}, sourceMap: {path: "Runtime/main.pxmap", url: "", sha256: "b"}}), client.request({op: "render"})]);
  assert.deepEqual(order, ["start load", "end load", "start render", "end render"]);
  emit!([{type: "state", status: "running"}]);
  assert.equal(heard.length, 1);
});

test("envelopes carry the protocol, the Runtime IR's identity and the command", () => {
  const ir = JSON.stringify({format: "PrismatiXRuntimeIR", documentId: "first-light", committedRevision: 3, operations: []});
  const identity = runtimeIdentity(ir, "s1");
  assert.deepEqual(identity, {sessionId: "s1", documentId: "first-light", revision: 3});
  const apply = applyEnvelope(identity, {runtimeIr: ir});
  assert.equal(apply.protocol, protocolName);
  assert.equal(apply.protocolVersion, protocolVersion);
  assert.equal(apply.schemaRevision, schemaRevision);
  assert.equal(apply.type, "apply");
  assert.equal(apply.revision, 3);
  assert.equal(apply.payload.runtimeIr, ir);
  assert.equal("uiScene" in apply.payload, false);
  const screen = applyEnvelope(identity, {runtimeIr: ir, uiScene: {id: "title"}});
  assert.deepEqual(screen.payload.uiComponents, []);
  const seek = controlEnvelope(identity, "seekStory", {operation: 4, branchPath: [1]});
  assert.deepEqual(seek.payload, {operation: 4, branchPath: [1], command: "seekStory"});
  assert.notEqual(seek.requestId, apply.requestId);
  assert.throws(() => runtimeIdentity("{}", "s1"));
});

test("drained events are read for problems, crashes, focus and retryable seeks", () => {
  const events = parseEvents(JSON.stringify([
    {type: "state", status: "applying"},
    {type: "diagnostics", diagnostics: [{severity: "error", code: "PXPREVIEW1104", message: "needs a choice path"}]},
    {type: "runtimeFocus", vmState: "paused", line: 7, operationIndex: 3, operationTotal: 9, blockId: "x"},
    {nope: true},
  ]));
  assert.equal(events.length, 3);
  assert.equal(diagnosticsOf(events)[0]!.code, "PXPREVIEW1104");
  assert.equal(seekRetryable(events), true);
  assert.equal(seekRetryable(parseEvents(JSON.stringify([{type: "diagnostics", diagnostics: [{severity: "error", code: "PXPREVIEW1105", message: "unsafe"}]}]))), false);
  assert.deepEqual(lastFocus(events), {vmState: "paused", blockId: "x", line: 7, operationIndex: 3, operationTotal: 9});
  assert.equal(crashOf(events), null);
  assert.deepEqual(crashOf([{type: "crashed", code: "PXWASM-STARTUP-001", message: "no SDL"}]), {code: "PXWASM-STARTUP-001", message: "no SDL"});
  assert.deepEqual(parseEvents("not json"), []);
});

test("a click on the letterboxed picture is mapped to game coordinates", () => {
  // A 1600x700 surface shows a 1920x1080 game 700/1080 high, centred.
  const scale = 700 / 1080;
  const left = (1600 - 1920 * scale) / 2;
  const point = toLogical({x: left + 960 * scale, y: 540 * scale}, {width: 1600, height: 700}, {width: 1920, height: 1080});
  assert.ok(point);
  assert.ok(Math.abs(point.x - 960) < 1e-6 && Math.abs(point.y - 540) < 1e-6);
  assert.equal(toLogical({x: 2, y: 2}, {width: 1600, height: 700}, {width: 1920, height: 1080}), null);
  assert.equal(toLogical({x: 2, y: 2}, {width: 0, height: 0}, {width: 1920, height: 1080}), null);
});

test("an edit of Story text patches the played story in place; any other change starts it again", () => {
  const identity = {sessionId: "s", documentId: "main", revision: 4};
  const patch = patchEnvelope(identity, "{\"documentId\":\"main\"}");
  assert.equal(patch.type, "patch");
  assert.equal(patch.revision, 4);
  assert.deepEqual(patch.payload, {runtimeIr: "{\"documentId\":\"main\"}"});
  const before = {operations: [{kind: "label", sourceId: "a"}, {kind: "dialogue", sourceId: "b"}]};
  // Same lines, new text: the same structure.
  assert.equal(sameStoryStructure(before, {operations: [{kind: "label", sourceId: "a"}, {kind: "dialogue", sourceId: "b"}]}), true);
  // A line added, removed, reordered or changed to another command is structure.
  assert.equal(sameStoryStructure(before, {operations: [...before.operations, {kind: "dialogue", sourceId: "c"}]}), false);
  assert.equal(sameStoryStructure(before, {operations: [before.operations[1]!, before.operations[0]!]}), false);
  assert.equal(sameStoryStructure(before, {operations: [{kind: "label", sourceId: "a"}, {kind: "choice", sourceId: "b"}]}), false);
  // Without stable line identities nothing can be matched.
  assert.equal(sameStoryStructure({operations: [{kind: "label"}]}, {operations: [{kind: "label"}]}), false);
  assert.equal(patchedInPlace([{type: "state", reloadPlan: "inPlaceRuntimeIrPatch"}]), true);
  assert.equal(patchedInPlace([{type: "state", reloadPlan: "structuralRuntimeRestart"}]), false);
  assert.equal(patchedInPlace([{type: "runtimeFocus"}]), false);
});
