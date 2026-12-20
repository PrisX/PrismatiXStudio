// The AI assistant's tools in the Studio's page (src/lib/mcp): the real
// project store, Story history and editor operations against the fake
// bridge. Checked: reading and editing a scene with the editor's operations
// (structured lines, choices, moves, arguments, words, the stage); one undo
// step per assistant request; the conflict rule (a stale revision, the
// author typing in the scene, a disk conflict: refused, nothing written);
// the editor's guard; path confinement; reverting a change by its own lines
// while keeping the author's later edits; pack data and settings checks;
// asking the author before deleting; the tool table matching the bridge's;
// and AGENTS.md for new projects.
// Run: pnpm test

import assert from "node:assert/strict";
import {afterEach, describe, test} from "node:test";
import {setupHarness, storyPath, useProject} from "../support/project-harness.ts";
import {mcpTools} from "../../bridge/mcp-tools.ts";
import {canUndo, undo, writeWithHistory} from "../../src/lib/project/history.ts";
import {agentsGuide, writeAgentsGuide} from "../../src/lib/mcp/agents-guide.ts";
import {askAuthor, askSurfaceMounted, useAssistantAsk} from "../../src/lib/mcp/ask.ts";
import {batchFor, clearChanges, keepChanges, nodeMark, pendingChanges, revertBatch, revertChange, screenMarks, storyMarks, useAiChanges} from "../../src/lib/mcp/changes.ts";
import {McpToolError} from "../../src/lib/mcp/errors.ts";
import {runCall} from "../../src/lib/mcp/host.ts";
import {projectPath} from "../../src/lib/mcp/paths.ts";
import {editorProbes} from "../../src/lib/mcp/probes.ts";
import {revisionOf} from "../../src/lib/mcp/revision.ts";
import {revertInto} from "../../src/lib/mcp/text-patch.ts";
import {toolHandlers} from "../../src/lib/mcp/tools.ts";
import {extensionCommandSpec, setExtensionCommands} from "../../src/lib/story/catalog.ts";
import {useScreenContract} from "../../src/lib/screens/client.ts";
import {usePerformances} from "../../src/lib/story/performances.ts";

const h = setupHarness();
const client = {key: "http:test", name: "Test assistant"};
const scene = [
  "*start",
  "[bg street]",
  "@aoi Hello.",
  "@kei Hi.",
  "",
  "[choice]",
  "- Go",
  "  @aoi Let's go.",
  "- Stay",
  "  @kei Let's stay.",
  "[endchoice]",
  "Narration.",
  "[end]",
].join("\n") + "\n";

afterEach(() => {
  clearChanges();
  editorProbes.typing = null;
  editorProbes.selection = null;
});

async function open(text = scene, files: Record<string, string> = {}, manifest?: Record<string, unknown>) {
  h.project({"Story/main.pxstory": text, ...files}, manifest);
  h.bridge.handle("fs.within", (params) => ({inside: String(params.path).startsWith(h.root) && !String(params.path).includes("/linked/")}));
  h.bridge.handle("story.check", () => ({status: "project", diagnostics: [], variables: [], ms: 1}));
  await h.open();
  await h.load(storyPath);
}

/** A call as the bridge carries it, answered as the page answers it. */
async function call(tool: string, args: Record<string, unknown>) {
  const running = runCall({id: `c${Math.random()}`, pageId: "p", tool, args, client});
  await h.clock.advance(20);
  const reply = await running;
  return reply;
}

async function ok(tool: string, args: Record<string, unknown>) {
  const reply = await call(tool, args);
  assert.ok(reply.ok, `${tool} refused: ${reply.ok ? "" : `${reply.code}: ${reply.message}`}`);
  return (reply as {ok: true; result: {structured: Record<string, unknown>}}).result.structured;
}

async function refused(tool: string, args: Record<string, unknown>, code: string) {
  const reply = await call(tool, args);
  assert.equal(reply.ok, false, `${tool} should be refused`);
  assert.equal((reply as {code: string}).code, code, (reply as {message: string}).message);
  return reply as {code: string; message: string; data?: unknown};
}

const text = () => useProject.getState().documents[storyPath]!.text;

describe("the tool table", () => {
  test("the page runs exactly the tools the bridge offers", () => {
    assert.deepEqual(Object.keys(toolHandlers).sort(), mcpTools.map((tool) => tool.name).sort());
  });

  test("every tool description says what it does in a model's terms, and destructive tools ask", () => {
    for (const tool of mcpTools) {
      assert.ok(tool.description.length > 80, tool.name);
      assert.equal(tool.inputSchema.type, "object", tool.name);
    }
    assert.deepEqual(mcpTools.filter((tool) => tool.annotations.destructiveHint).map((tool) => tool.name).sort(), ["delete_file", "remove_pack"]);
    assert.ok(mcpTools.filter((tool) => tool.annotations.destructiveHint).every((tool) => tool.asks));
  });

  test("an unknown tool and a closed project are refusals, not crashes", async () => {
    await open();
    assert.equal((await call("run_shell", {})).ok, false);
    useProject.getState().close();
    await refused("read_story", {scene: "main"}, "no-project");
  });
});

describe("read_story", () => {
  test("blocks with lines, kinds, depth and the revision", async () => {
    await open();
    const read = await ok("read_story", {scene: "Story/main.pxstory"});
    assert.equal(read.revision, revisionOf(scene));
    const blocks = read.blocks as {line: number; kind: string; depth: number; speaker?: string; command?: string; text?: string}[];
    assert.deepEqual(blocks.slice(0, 4).map((block) => [block.line, block.kind]), [[1, "label"], [2, "command"], [3, "say"], [4, "say"]]);
    assert.equal(blocks.find((block) => block.kind === "say")?.speaker, "aoi");
    const inBranch = blocks.find((block) => block.text === "Let's go.");
    assert.equal(inBranch?.depth, 1);
    await refused("read_story", {scene: "nowhere"}, "unknown-scene");
    await refused("read_story", {scene: "../outside.pxstory"}, "bad-path");
  });
});

describe("edit_story", () => {
  test("structured lines become Story lines, indented by the Studio inside a choice", async () => {
    await open();
    const revision = revisionOf(scene);
    const edit = await ok("edit_story", {scene: "Story/main.pxstory", revision, operations: [{op: "insert", after: 4, items: [
      {type: "say", speaker: "aoi", text: "Which way?", expression: "smile"},
      {type: "command", name: "bg", args: {asset: "park"}},
      {type: "choice", options: [{text: "Left", items: [{type: "narration", text: "Left it is."}]}, {text: "Right", jump: "start"}]},
    ]}]});
    assert.equal(edit.changed, true);
    const now = text();
    assert.match(now, /@aoi Hello\.\n@kei Hi\.\n@aoi\[smile\] Which way\?\n\[bg park\]\n\[choice\]\n- Left\n {2}Left it is\.\n- Right -> start\n\[endchoice\]\n/u);
    assert.equal(edit.revision, revisionOf(now));
    assert.deepEqual((edit.operations as {lines: number[]}[])[0]!.lines, [5, 11]);
  });

  test("operations in one call refer to the revision read; the Studio follows the lines", async () => {
    await open();
    await ok("edit_story", {scene: "main", revision: revisionOf(scene), operations: [
      {op: "insert", after: 1, items: [{type: "narration", text: "One."}, {type: "narration", text: "Two."}]},
      {op: "set_text", line: 12, text: "Narration, changed."},
      {op: "set_args", line: 2, args: {asset: "night"}},
    ]});
    assert.match(text(), /^\*start\nOne\.\nTwo\.\n\[bg night\]\n/u);
    assert.match(text(), /Narration, changed\.\n\[end\]\n$/u);
  });

  test("a move keeps the lines and puts them after the line named; delete takes whole blocks", async () => {
    await open();
    await ok("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "move", from: 4, after: 2}]});
    assert.match(text(), /\[bg street\]\n@kei Hi\.\n@aoi Hello\.\n/u);
    const read = await ok("read_story", {scene: "main"});
    await ok("edit_story", {scene: "main", revision: read.revision, operations: [{op: "delete", from: 6, to: 11}]});
    assert.doesNotMatch(text(), /\[choice\]/u);
  });

  test("the stage: placing a character writes the position on the line that shows it", async () => {
    await open("*start\n[show aoi]\n@aoi Hello.\n[end]\n");
    await ok("edit_story", {scene: "main", revision: revisionOf("*start\n[show aoi]\n@aoi Hello.\n[end]\n"), operations: [{op: "stage", line: 3, action: "place", character: "aoi", position: "left"}]});
    assert.match(text(), /\[show aoi left\]/u);
  });

  test("the editor's guard: part of a choice is not deleted, and nothing is written", async () => {
    await open();
    const refusal = await refused("edit_story", {scene: "main", revision: revisionOf(scene), operations: [
      {op: "insert", after: 1, items: [{type: "narration", text: "Written?"}]},
      {op: "delete", from: 6, to: 7},
    ]}, "refused");
    assert.match(refusal.message, /whole block/u);
    assert.equal(text(), scene);
    assert.equal(canUndo(storyPath), false);
  });

  test("bad input is refused with a code: an unknown command, argument, item or line", async () => {
    await open();
    const revision = revisionOf(scene);
    await refused("edit_story", {scene: "main", revision, operations: [{op: "insert", after: 1, items: [{type: "command", name: "rm"}]}]}, "unknown-command");
    await refused("edit_story", {scene: "main", revision, operations: [{op: "insert", after: 1, items: [{type: "command", name: "bg", args: {asset: "x", evil: "1"}}]}]}, "unknown-argument");
    await refused("edit_story", {scene: "main", revision, operations: [{op: "insert", after: 1, items: [{type: "say", speaker: "a b", text: "x"}]}]}, "bad-request");
    await refused("edit_story", {scene: "main", revision, operations: [{op: "delete", from: 400}]}, "bad-line");
    assert.equal(text(), scene);
  });
});

describe("variables, conditions and results without typed syntax", () => {
  test("a variable, its changes and lines under a condition are written by the Studio from fields", async () => {
    await open("*start\n[end]\n");
    await ok("edit_story", {scene: "main", revision: revisionOf("*start\n[end]\n"), operations: [{op: "insert", after: 1, items: [
      {type: "variable", name: "金錢", valueType: "integer", value: 50, min: 0, max: 999},
      {type: "variable", name: "已見面", valueType: "boolean"},
      {type: "variable", name: "背包", valueType: "list"},
      {type: "set", variable: "金錢", add: 20},
      {type: "set", variable: "已見面", toggle: true},
      {type: "set", variable: "背包", listAdd: "麵包"},
      {type: "if", when: {all: [{variable: "金錢", is: "atLeast", value: 60}, {variable: "已見面", is: "isFalse"}]},
        items: [{type: "narration", text: "Rich."}], elseIf: [{when: "金錢 > 10", items: [{type: "narration", text: "Some."}]}], else: [{type: "narration", text: "Poor."}]},
      {type: "choice", options: [{text: "Buy", condition: {any: [{variable: "背包", is: "contains", value: "麵包"}]}, items: [{type: "set", variable: "金錢", to: 0}]}, {text: "Leave", jump: "start"}]},
    ]}]});
    const now = text();
    assert.match(now, /\[var 金錢=50 min=0 max=999 clamp\]\n\[var 已見面=false\]\n\[var 背包=\[\]\]\n/u);
    assert.match(now, /\[set 金錢=金錢\+20\]\n\[set 已見面=!已見面\]\n\[list\.add 背包 "麵包"\]\n/u);
    // Indentation means nothing in a scene (the formatter lays it out).
    assert.match(now, /\[if 金錢 >= 60 && !已見面\]\n\s*Rich\.\n\[elseif 金錢 > 10\]\n\s*Some\.\n\[else\]\n\s*Poor\.\n\[endif\]\n/u);
    assert.match(now, /- Buy -> if has\(背包, "麵包"\)\n\s*\[set 金錢=0\]\n/u);
    // Read back, the conditions come as clauses too.
    const read = await ok("read_story", {scene: "main"});
    const blocks = read.blocks as {command?: string; text?: string; when?: unknown}[];
    assert.deepEqual(blocks.find((block) => block.command === "if")?.when, {all: [{variable: "金錢", is: "atLeast", value: "60"}, {variable: "已見面", is: "isFalse"}]});
    assert.deepEqual(blocks.find((block) => block.text === "Buy")?.when, {all: [{variable: "背包", is: "contains", value: "麵包"}]});
  });

  test("a variable's type decides how a value and a comparison are written, and a wrong one is refused", async () => {
    const start = "*start\n[var 速度=1.5]\n[var 名字=\"\"]\n[var 開心=true]\n[end]\n";
    await open(start);
    await ok("edit_story", {scene: "main", revision: revisionOf(start), operations: [{op: "insert", after: 4, items: [
      {type: "set", variable: "速度", to: 2},
      {type: "set", variable: "名字", to: "Aoi"},
      {type: "if", when: {all: [{variable: "名字", is: "is", value: "Aoi"}]}, items: [{type: "blank"}]},
    ]}]});
    assert.match(text(), /\[set 速度=2\.0\]\n\[set 名字="Aoi"\]\n\[if 名字 == "Aoi"\]\n/u);
    const revision = revisionOf(text());
    const refusal = await refused("edit_story", {scene: "main", revision, operations: [{op: "insert", after: 1, items: [{type: "if", when: {all: [{variable: "開心", is: "greater", value: 1}]}, items: [{type: "blank"}]}]}]}, "bad-request");
    assert.match(refusal.message, /isTrue, isFalse/u);
    await refused("edit_story", {scene: "main", revision, operations: [{op: "insert", after: 1, items: [{type: "set", variable: "速度", add: 1, to: 3}]}]}, "bad-request");
    await refused("edit_story", {scene: "main", revision, operations: [{op: "insert", after: 1, items: [{type: "variable", name: "1st", valueType: "integer"}]}]}, "bad-request");
  });

  test("a command that gives a value keeps it in the variable named; list_commands says so", async () => {
    setExtensionCommands([extensionCommandSpec("quiz.ask", [{name: "prompt", type: "string"}, {name: "place", type: "string", editorHint: "target"}],
      {extension: "Extensions/quiz/quiz.pxextension", result: "string", previewSkipped: {effect: "asks the player"}})]);
    try {
      await open("*start\n[var answer=\"\"]\n[end]\n");
      const detail = await ok("list_commands", {command: "quiz.ask"});
      assert.equal((detail.result as {type: string}).type, "string");
      assert.equal(detail.skippedInPreview, "asks the player");
      assert.equal((detail.params as {name: string; kind: string}[]).find((param) => param.name === "place")?.kind, "label");
      await ok("edit_story", {scene: "main", revision: revisionOf(text()), operations: [{op: "insert", after: 2, items: [{type: "command", name: "quiz.ask", args: {prompt: "Where?", place: "start"}, result: "answer"}]}]});
      assert.match(text(), /\[quiz\.ask prompt=Where\? place=start -> answer\]/u);
      await refused("edit_story", {scene: "main", revision: revisionOf(text()), operations: [{op: "insert", after: 1, items: [{type: "command", name: "bg", args: {asset: "x"}, result: "answer"}]}]}, "bad-request");
    } finally {
      setExtensionCommands([]);
    }
  });

  test("an extension's data file is read with its schema and written only when it fits", async () => {
    const schema = {type: "object", required: ["format", "questions"], properties: {format: {const: "Quiz"}, questions: {type: "array", items: {type: "object", required: ["id"], properties: {id: {type: "string"}, points: {type: "integer", minimum: 0}}}}}};
    const manifest = JSON.stringify({id: "acme/quiz", version: "1.0.0", commands: [], actions: [], data: [{path: "Content/Quiz/questions.json", schema, default: {format: "Quiz", questions: []}}]});
    await open("*s\n", {"Extensions/quiz/quiz.pxextension": manifest}, {extensions: ["Extensions/quiz/quiz.pxextension"]});
    const missing = await refused("read_pack_data", {pack: "quiz"}, "no-data");
    assert.deepEqual((missing.data as {starts: unknown}).starts, {format: "Quiz", questions: []});
    h.bridge.seed(`${h.root}/Content/Quiz/questions.json`, JSON.stringify({format: "Quiz", questions: []}));
    const read = await ok("read_pack_data", {pack: "acme/quiz"});
    assert.deepEqual(read.schema, schema);
    const bad = await refused("write_pack_data", {pack: "quiz", revision: read.revision, document: {format: "Quiz", questions: [{points: -1}]}}, "invalid");
    assert.match(bad.message, /questions\[0\]: needs id/u);
    assert.match(bad.message, /questions\[0\]\.points: at least 0/u);
    await ok("write_pack_data", {pack: "quiz", revision: read.revision, document: {format: "Quiz", questions: [{id: "q1", points: 2}]}});
    assert.match(useProject.getState().documents[`${h.root}/Content/Quiz/questions.json`]!.text, /"id": "q1"/u);
    await refused("read_pack_data", {pack: "nobody"}, "pack-not-installed");
  });
});

describe("the conflict rule", () => {
  test("an edit to a revision the author has changed since is refused, and the author's text stays", async () => {
    await open();
    const read = await ok("read_story", {scene: "main"});
    // The author types (unsaved) after the assistant read.
    useProject.getState().setText(storyPath, scene.replace("Hello.", "Hello there."));
    const refusal = await refused("edit_story", {scene: "main", revision: read.revision, operations: [{op: "delete", from: 3}]}, "conflict");
    assert.equal((refusal.data as {revision: string}).revision, revisionOf(text()));
    assert.match(text(), /Hello there\./u);
    // Read again: the edit goes on top of the author's unsaved text.
    const again = await ok("read_story", {scene: "main"});
    await ok("edit_story", {scene: "main", revision: again.revision, operations: [{op: "insert", after: 4, items: [{type: "narration", text: "Added."}]}]});
    assert.match(text(), /Hello there\.\n@kei Hi\.\nAdded\./u);
  });

  test("while the author types in the scene, the assistant's edits wait", async () => {
    await open();
    editorProbes.typing = (path) => (path === storyPath ? 3 : null);
    const refusal = await refused("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "delete", from: 12}]}, "author-editing");
    assert.match(refusal.message, /line 3/u);
    assert.equal(text(), scene);
  });

  test("a scene that changed on disk outside the Studio is not edited until the author settles it", async () => {
    await open();
    useProject.setState((state) => ({documents: {...state.documents, [storyPath]: {...state.documents[storyPath]!, conflict: true}}}));
    await refused("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "delete", from: 12}]}, "conflict");
  });
});

describe("undo and the changed-by-AI record", () => {
  test("a request's calls are one undo step per scene, however far apart", async () => {
    await open();
    await ok("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "insert", after: 1, items: [{type: "narration", text: "First."}]}]});
    await h.clock.advance(30_000);
    const read = await ok("read_story", {scene: "main"});
    await ok("edit_story", {scene: "main", revision: read.revision, operations: [{op: "insert", after: 2, items: [{type: "narration", text: "Second."}]}]});
    assert.equal(useAiChanges.getState().batches.length, 1);
    assert.equal(pendingChanges().length, 2);
    undo(storyPath, text());
    assert.equal(text(), scene);
    assert.equal(canUndo(storyPath), false);
  });

  test("an author's edit between two calls splits the undo steps", async () => {
    await open();
    await ok("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "insert", after: 1, items: [{type: "narration", text: "First."}]}]});
    // The Story editor writes the author's typing with its own undo group.
    writeWithHistory(storyPath, text().replace("[end]", "[end]\n; mine"), {group: "text:12"});
    const read = await ok("read_story", {scene: "main"});
    await ok("edit_story", {scene: "main", revision: read.revision, operations: [{op: "insert", after: 2, items: [{type: "narration", text: "Second."}]}]});
    undo(storyPath, text());
    assert.match(text(), /First\./u);
    assert.doesNotMatch(text(), /Second\./u);
  });

  test("marks follow the lines; revert takes one change back and keeps the author's later edits elsewhere", async () => {
    await open();
    await ok("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "insert", after: 1, items: [{type: "narration", text: "By AI."}]}]});
    const change = pendingChanges()[0]!;
    assert.deepEqual([...storyMarks(storyPath, text()).keys()], [1]);
    // The author edits another line afterwards.
    useProject.getState().setText(storyPath, text().replace("Narration.", "Narration, by the author."));
    assert.deepEqual([...storyMarks(storyPath, text()).keys()], [1]);
    assert.deepEqual(await revertChange(change.id), {ok: true});
    assert.equal(text(), scene.replace("Narration.", "Narration, by the author."));
    assert.equal(pendingChanges().length, 0);
  });

  test("a change the author edited since is not reverted on its own", async () => {
    await open();
    await ok("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "insert", after: 1, items: [{type: "narration", text: "By AI."}]}]});
    useProject.getState().setText(storyPath, text().replace("By AI.", "By AI, then the author."));
    const outcome = await revertChange(pendingChanges()[0]!.id);
    assert.deepEqual(outcome, {ok: false, reason: "edited", path: storyPath});
    assert.match(text(), /then the author/u);
  });

  test("revert the whole request, newest first; keep drops the marks", async () => {
    await open();
    await ok("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "insert", after: 1, items: [{type: "narration", text: "A."}]}]});
    const read = await ok("read_story", {scene: "main"});
    await ok("edit_story", {scene: "main", revision: read.revision, operations: [{op: "set_text", line: 2, text: "B."}]});
    assert.deepEqual(await revertBatch(useAiChanges.getState().batches[0]!.id), {ok: true});
    assert.equal(text(), scene);
    await ok("edit_story", {scene: "main", revision: revisionOf(scene), operations: [{op: "insert", after: 1, items: [{type: "narration", text: "C."}]}]});
    keepChanges(pendingChanges().map((item) => item.id));
    assert.equal(storyMarks(storyPath, text()).size, 0);
  });

  test("revertInto undoes only the change's lines and refuses when its neighbours moved under it", () => {
    const before = "a\nb\nc\n";
    const after = "a\nX\nb\nc\n";
    assert.equal(revertInto(before, after, "a\nX\nb\nc\nd\n"), "a\nb\nc\nd\n");
    assert.equal(revertInto(before, after, "a\nY\nb\nc\n"), null);
  });

  test("a new client or a long pause starts a new request", () => {
    const first = batchFor(client, 1000);
    assert.equal(batchFor(client, 2000).id, first.id);
    assert.notEqual(batchFor({key: "stdio:other", name: "Other"}, 3000).id, first.id);
    assert.notEqual(batchFor(client, 3000 + 200_000).id, first.id);
  });
});

describe("paths stay inside the project", () => {
  test("absolute, climbing, drive, hidden and package paths are refused", () => {
    for (const bad of ["../x.png", "Assets/../../x.png", "/etc/passwd", "C:/Windows/win.ini", "C:\\x", "\\\\server\\share", ".git/config", "Assets/.hidden/x.png", "node_modules/a/b.js", "", "a\u0000b"]) {
      assert.throws(() => projectPath("/work/game", bad), (error: unknown) => error instanceof McpToolError && error.code === "bad-path", bad);
    }
    assert.equal(projectPath("/work/game", "Assets\\bg\\street.png"), "/work/game/Assets/bg/street.png");
  });

  test("a path through a link or junction out of the project is refused before anything is written", async () => {
    await open("*s\n", {"linked/secret.png": "x", "Assets/bg/ok.png": "y", "Characters/aoi.pxcharacter": JSON.stringify({format: "PrismatiXCharacter", schemaRevision: 1, displayName: "Aoi", aliases: ["aoi"], expressions: []})});
    await refused("edit_character", {alias: "aoi", addExpressions: [{name: "smile", image: "linked/secret.png"}]}, "bad-path");
    await refused("delete_file", {path: "../game2/x.png"}, "bad-path");
    await refused("read_pack_data", {pack: "map", file: "../../x.map.json"}, "bad-path");
  });
});

describe("other edits", () => {
  test("pack data: a stale revision and a document the Studio cannot read are refused", async () => {
    const tips = JSON.stringify({format: "PrismatiXTips", schemaRevision: 1, categories: [], entries: []});
    await open("*s\n", {"Content/Tips/tips.json": tips});
    const read = await ok("read_pack_data", {pack: "tips"});
    await refused("write_pack_data", {pack: "tips", revision: "stale", document: read.document}, "conflict");
    await refused("write_pack_data", {pack: "tips", revision: read.revision, document: {nonsense: true}}, "invalid");
  });

  test("pack data and settings written as one recorded change each, revertable", async () => {
    const tips = JSON.stringify({format: "PrismatiXTips", schemaRevision: 1, categories: [], entries: []});
    await open("*s\n", {"Content/Tips/tips.json": tips});
    const read = await ok("read_pack_data", {pack: "tips"});
    const document = {...(read.document as Record<string, unknown>), categories: [{id: "terms", title: "Terms"}]};
    const written = await ok("write_pack_data", {pack: "tips", revision: read.revision, document});
    assert.equal(written.revision, revisionOf(useProject.getState().documents[`${h.root}/Content/Tips/tips.json`]!.text));
    await ok("update_project_settings", {changes: [{key: "name", value: "Renamed"}, {key: "settings.textSpeed", value: 40}]});
    await h.clock.advance(2000);
    assert.equal(useProject.getState().manifest?.name, "Renamed");
    assert.equal(pendingChanges().length, 2);
    assert.deepEqual(await revertChange(pendingChanges()[0]!.id), {ok: true});
    assert.equal(useProject.getState().documents[`${h.root}/Content/Tips/tips.json`]!.text, tips);
  });

  test("settings: only the project's settings, never other keys", async () => {
    await open();
    await refused("update_project_settings", {changes: [{key: "extensions", value: []}]}, "not-allowed");
    await refused("update_project_settings", {changes: [{key: "settings.../x", value: 1}]}, "not-allowed");
  });
});

describe("screens and characters", () => {
  const layout = {
    format: "PrismatiXStudioLayout", schemaRevision: 1, scene: {kind: "scene", name: "Title", width: 1920, height: 1080},
    nodes: [{id: "root", type: "Group", props: {name: "Root", fill: true}, children: [
      {id: "title", type: "Text", props: {name: "GameTitle", text: "Old", position: [100, 100], size: [800, 120]}, children: []},
      {id: "dialog", type: "Modal", props: {name: "ConfirmDialog", fill: true, visibleWhen: "dialog.visible"}, children: []},
    ]}],
  };
  const studio = "Content/UI/Title.studio.json";

  async function openScreen() {
    await open("*s\n", {[studio]: `${JSON.stringify(layout, null, 2)}\n`, "Content/UI/Title.tsx": "// generated\n"}, {name: "Test Game", defaultLocale: "en", uiEntryPoints: {title: "Content/UI/Title.tsx"}});
  }

  test("edit_screen: a new layer goes under the dialog; its nodes are marked until reverted, and the revert restores the layout", async () => {
    await openScreen();
    const read = await ok("read_screen", {screen: "title"});
    const edited = await ok("edit_screen", {screen: "title", revision: read.revision, operations: [
      {op: "set", node: "title", props: {text: "New"}},
      {op: "add", type: "Text", props: {name: "Subtitle", text: "Hello"}},
    ]});
    const [added] = edited.added as string[];
    const after = JSON.parse(useProject.getState().documents[h.abs(studio)]!.text) as typeof layout;
    assert.deepEqual(after.nodes[0]!.children.map((node) => node.props.name), ["GameTitle", "Subtitle", "ConfirmDialog"], "inside the root, under the dialog");
    const marks = screenMarks(h.abs(studio));
    assert.deepEqual([...marks.keys()].sort(), [added, "title"].sort());
    assert.equal(nodeMark(h.abs(studio), "dialog"), null, "an untouched node is not marked");
    assert.notEqual(useProject.getState().documents[h.abs("Content/UI/Title.tsx")]!.text, "// generated\n", "the TSX follows the layout");

    assert.deepEqual(await revertChange(marks.get("title")!), {ok: true});
    assert.equal(useProject.getState().documents[h.abs(studio)]!.text, `${JSON.stringify(layout, null, 2)}\n`);
    assert.equal(useProject.getState().documents[h.abs("Content/UI/Title.tsx")]!.text, "// generated\n");
    assert.equal(screenMarks(h.abs(studio)).size, 0, "no mark is left");
  });

  test("read_screen: what a screen can show, by the variables' names and the extensions' words", async () => {
    await open("*s\n[var HP=5 min=0 max=10 clamp]\n[var 已見面=false]\n[var 背包=[]]\n", {[studio]: `${JSON.stringify(layout, null, 2)}\n`, "Content/UI/Title.tsx": "// generated\n"},
      {name: "Test Game", defaultLocale: "en", uiEntryPoints: {title: "Content/UI/Title.tsx"}});
    h.bridge.handle("screens.contract", () => ({dataPaths: ["vars.HP", "settings.textSpeed", "ext.quiz.score"], authorDataPaths: [], localeStrings: [], strings: {}, inputActions: [], lookupNames: [], lookupPrefixes: [],
      playerActions: {}, options: {}, version: "test", extensionData: {"ext.quiz.score": {type: "integer", description: "Correct answers", extension: "acme/quiz", manifest: "Extensions/quiz/quiz.pxextension"}}}));
    useScreenContract.setState({root: null});
    const data = (await ok("read_screen", {screen: "title"})).data as {variables: {name: string; type: string; paths: Record<string, string>}[]; extensions: {path: string; description?: string}[]; player: string[]};
    const hp = data.variables.find((variable) => variable.name === "HP");
    assert.equal(hp?.paths.percent, "vars.HP.percent", "a ranged number's place in its range");
    assert.equal(data.variables.find((variable) => variable.name === "已見面")?.paths.value, "vars.已見面");
    assert.equal(data.variables.find((variable) => variable.name === "背包")?.paths.count, "vars.背包.count");
    assert.deepEqual(data.extensions.map((item) => [item.path, item.description]), [["ext.quiz.score", "Correct answers"]]);
    assert.deepEqual(data.player, ["settings.textSpeed"], "the variables and the extension's data are not listed twice");
  });

  test("edit_screen: conditions as the engine reads them, comparisons included; anything else is refused", async () => {
    await openScreen();
    const read = await ok("read_screen", {screen: "title"});
    await ok("edit_screen", {screen: "title", revision: read.revision, operations: [
      {op: "set", node: "title", props: {visibleWhen: "vars.coins ≥ 10", enabledWhen: "vars.coins>=vars.price"}},
    ]});
    const after = JSON.parse(useProject.getState().documents[h.abs(studio)]!.text) as typeof layout;
    const title = after.nodes[0]!.children[0]!.props as Record<string, unknown>;
    assert.equal(title.visibleWhen, "vars.coins >= 10", "written the engine's way");
    assert.equal(title.enabledWhen, "vars.coins >= vars.price");
    const again = await ok("read_screen", {screen: "title"});
    await refused("edit_screen", {screen: "title", revision: again.revision, operations: [{op: "set", node: "title", props: {visibleWhen: "vars.coins > lots!"}}]}, "bad-request");
  });

  test("add_to_place: a control in the HUD corner without touching the HUD; the project's uiSlots name its screen; a revert takes it back", async () => {
    await openScreen();
    const manifestBefore = h.bridge.text(`${h.root}/prismatix.json`)!;
    const listed = await ok("read_screen", {});
    const places = listed.places as {place: string; name: string; filledBy: string[]}[];
    assert.deepEqual(places.filter((item) => item.place.startsWith("hud.")).map((item) => [item.place, item.name]),
      [["hud.quick-menu", "Quick menu"], ["hud.corner", "Top right corner"]]);
    await refused("add_to_place", {place: "hud.nowhere", control: "button"}, "unknown-place");
    const added = await ok("add_to_place", {place: "hud.corner", control: "button"});
    assert.equal(added.screen, "slot:hud.corner:0");
    assert.deepEqual(useProject.getState().manifest?.uiSlots, [{slot: "hud.corner", screen: "Content/UI/Slots/HudCorner.tsx"}]);
    const read = await ok("read_screen", {screen: added.screen});
    assert.ok(JSON.stringify(read.nodes).includes(String(added.node)), "the new button is in the place's screen");
    assert.deepEqual(((await ok("read_screen", {})).places as {place: string; filledBy: string[]}[]).find((item) => item.place === "hud.corner")?.filledBy, ["slot:hud.corner:0"]);
    const change = pendingChanges().at(-1)!;
    assert.ok(change.files.some((file) => file.path === `${h.root}/prismatix.json`), "the uiSlots entry is part of the change");
    assert.deepEqual(await revertChange(change.id), {ok: true});
    await h.clock.advance(2000);
    assert.equal(h.bridge.text(`${h.root}/prismatix.json`), manifestBefore);
  });

  test("edit_character: a new character's revert takes back its file and its entry in the project file", async () => {
    // Written by the page itself (a project whose code does not run uses no CLI), with its entry in the project file.
    h.bridge.handle("project.trustState", (params) => ({state: "untrusted", ownCli: false, engine: "bundled", identity: {realRoot: String(params.root), id: "1", created: 1}}));
    await open("*s\n", {"Assets/c/smile.png": "png"});
    const manifestBefore = h.bridge.text(`${h.root}/prismatix.json`)!;
    let reply: Awaited<ReturnType<typeof runCall>> | null = null;
    void runCall({id: "c1", pageId: "p", tool: "edit_character", args: {alias: "mika", create: true, displayName: "Mika", addExpressions: [{name: "smile", image: "Assets/c/smile.png"}]}, client})
      .then((answer) => (reply = answer));
    for (let step = 0; step < 50 && !reply; step += 1) await h.clock.advance(200);
    assert.ok((reply as {ok: boolean} | null)?.ok, JSON.stringify(reply));
    const [change] = pendingChanges();
    assert.deepEqual(change!.files.map((file) => file.path).sort(), [h.abs("Characters/mika.pxcharacter"), `${h.root}/prismatix.json`].sort());
    assert.ok(useProject.getState().characters.some((item) => item.alias === "mika"));
    assert.deepEqual(await revertChange(change!.id), {ok: true});
    await h.clock.advance(2000);
    assert.equal(h.bridge.text(`${h.root}/prismatix.json`), manifestBefore);
    assert.ok(!useProject.getState().characters.some((item) => item.alias === "mika"));
  });
});

describe("asking the author", () => {
  test("delete_file runs only after a yes; a no or no answer leaves the file", async () => {
    await open("*s\n", {"Assets/bg/old.png": "x"});
    const unmount = askSurfaceMounted();
    try {
      const declined = runCall({id: "d1", pageId: "p", tool: "delete_file", args: {path: "Assets/bg/old.png", reason: "unused"}, client});
      await h.clock.advance(20);
      assert.equal(useAssistantAsk.getState().question?.target, "Assets/bg/old.png");
      assert.equal(useAssistantAsk.getState().question?.reason, "unused");
      useAssistantAsk.getState().answer?.("no");
      assert.equal(((await declined) as {code: string}).code, "declined");
      assert.equal(h.bridge.trashed.length, 0);

      const timedOut = runCall({id: "d2", pageId: "p", tool: "delete_file", args: {path: "Assets/bg/old.png"}, client});
      await h.clock.advance(130_000);
      assert.equal(((await timedOut) as {code: string}).code, "timeout");
      assert.equal(h.bridge.trashed.length, 0);

      const agreed = runCall({id: "d3", pageId: "p", tool: "delete_file", args: {path: "Assets/bg/old.png"}, client});
      await h.clock.advance(20);
      useAssistantAsk.getState().answer?.("yes");
      await h.clock.advance(100);
      assert.equal((await agreed).ok, true);
      assert.equal(h.bridge.trashed.length, 1);
    } finally {
      unmount();
    }
  });

  test("with no window to ask in, the answer is no", async () => {
    assert.equal(await askAuthor({kind: "removePack", client: "x", target: "prisx/tips", reason: ""}), "no");
  });
});

describe("AGENTS.md", () => {
  test("under a page, and written into a new project only when it has none", async () => {
    const guide = agentsGuide();
    assert.ok(guide.split("\n").length <= 40, "under a page");
    assert.match(guide, /Indentation never changes the meaning/u);
    assert.match(guide, /npx prismatix validate/u);
    await open();
    assert.equal(await writeAgentsGuide(h.root), true);
    assert.equal(h.bridge.text(`${h.root}/AGENTS.md`), guide);
    h.bridge.seed(`${h.root}/AGENTS.md`, "mine");
    assert.equal(await writeAgentsGuide(h.root), false);
    assert.equal(h.bridge.text(`${h.root}/AGENTS.md`), "mine");
  });
});

describe("depth, camera moves and performances", () => {
  const words = (en: string, ja: string) => ({"zh-TW": en, "zh-CN": en, ja, en});
  const who = (required: boolean) => ({name: "who", kind: "who", labels: words("Who", "対象"), ...(required ? {} : {default: ""})});
  const stock = [
    {name: "impact", labels: words("Impact", "衝撃"), description: words("A shake and a white flash", "揺れと白い閃光"), parameters: [who(false)], length: 950, steps: [{at: 0, command: "[shake 200ms 8]"}, {at: 0, command: "[flash white 120ms]"}]},
    {name: "heartbeat", labels: words("Heartbeat", "鼓動"), parameters: [], length: 900, steps: [{at: 0, command: "[tone red 100ms]"}]},
    {name: "reveal", labels: words("Reveal", "見せ場"), parameters: [who(true)], length: 2400, steps: [{at: 0, command: "[camera rack-focus %who]"}]},
    {name: "tension", labels: words("Tension push-in", "緊迫の寄り"), parameters: [who(false)], length: 4000, steps: [{at: 0, command: "[camera push-in %who]"}]},
  ];
  const doorSlam = {name: "door-slam", labels: words("Door slam", "ドアを閉める"), origin: "Story/door-slam.pxperform", length: 1200,
    parameters: [who(false), {name: "strength", kind: "number", labels: words("Strength", "強さ"), default: "1"}],
    steps: [{at: 0, command: "[shake 250ms %strength]"}, {at: 300, command: "[camera push-in %who]"}]};
  const listed = {status: "ok", performances: [...stock, doorSlam],
    files: [{path: "Story/door-slam.pxperform", exists: true}, {path: "Story/broken.pxperform", exists: true}],
    diagnostics: [{severity: "error", code: "PXSTORY1450", message: "A performance has no \"speed\"", hint: "Remove speed", path: "Story/broken.pxperform"}]};
  const start = "*start\n[show koharu]\n[show shirone]\n@koharu Hello.\n[end]\n";

  async function openStage(text = start) {
    usePerformances.setState({root: null, revision: -1, status: "idle", performances: [], files: [], problems: []});
    await open(text);
    h.bridge.handle("story.performances", () => listed);
  }

  const insert = (items: unknown[]) => ({scene: "main", revision: revisionOf(text()), operations: [{op: "insert", after: 3, items}]});
  const command = (name: string, args: Record<string, unknown>) => ({type: "command", name, args});

  test("depth and named camera moves are written in the engine's word order", async () => {
    await openStage();
    await ok("edit_story", insert([
      command("depth", {value: "far", target: "bg"}),
      command("depth", {target: "koharu", value: "near", duration: "800ms"}),
      command("camera", {target: "koharu", move: "push-in"}),
      command("camera", {move: "rack-focus", duration: "1s", target: "shirone"}),
      command("camera", {focus: "koharu", blur: 0.6}),
    ]));
    assert.match(text(), /\[show shirone\]\n\[depth bg far\]\n\[depth koharu near 800ms\]\n\[camera push-in koharu\]\n\[camera rack-focus shirone 1s\]\n\[camera focus=koharu blur=0\.6\]\n@koharu/u);
  });

  test("what the engine refuses in [depth] and [camera] is refused before anything is written", async () => {
    await openStage();
    const cases: [string, Record<string, unknown>, string, RegExp][] = [
      ["depth", {target: "bg", value: "farther"}, "bad-request", /far, back, stage, near/u],
      ["depth", {target: "bg", value: 51}, "bad-request", /-0\.9 to 50/u],
      ["depth", {value: "far"}, "missing-argument", /needs target/u],
      ["camera", {move: "zoom-in"}, "bad-request", /push-in, pull-back/u],
      ["camera", {move: "rack-focus"}, "missing-argument", /needs target/u],
      ["camera", {move: "push-in", zoom: 1.2}, "bad-request", /cannot be combined with zoom/u],
      ["camera", {move: "push-in", amount: 5}, "bad-request", /0 to 4/u],
      ["camera", {move: "pan-left", target: "koharu"}, "bad-request", /not about anyone/u],
      ["camera", {target: "koharu"}, "bad-request", /goes with a named move/u],
      ["camera", {blur: 2}, "bad-request", /0 \(off\) to 1/u],
      ["camera", {rotate: -400}, "bad-request", /-360 to 360/u],
    ];
    for (const [name, args, code, message] of cases) {
      const refusal = await refused("edit_story", insert([command(name, args)]), code);
      assert.match(refusal.message, message, `${name} ${JSON.stringify(args)}`);
    }
    // set_args on a written move: adding values to it is refused too.
    await ok("edit_story", insert([command("camera", {move: "push-in"})]));
    await refused("edit_story", {scene: "main", revision: revisionOf(text()), operations: [{op: "set_args", line: 4, args: {sway: 0.5}}]}, "bad-request");
    assert.match(text(), /\[camera push-in\]\n@koharu/u);
  });

  test("[perform]: a stock one with who as its second word, a project one with its own parameter, and the refusals", async () => {
    await openStage();
    await ok("edit_story", insert([
      command("perform", {name: "impact", who: "koharu"}),
      command("perform", {name: "reveal", who: "shirone", wait: false}),
      command("perform", {name: "heartbeat"}),
      command("perform", {name: "door-slam", strength: 2, who: "koharu"}),
    ]));
    assert.match(text(), /\[perform impact koharu\]\n\[perform reveal shirone wait=false\]\n\[perform heartbeat\]\n\[perform door-slam koharu strength=2\]\n/u);
    const missing = await refused("edit_story", insert([command("perform", {name: "reveal"})]), "missing-argument");
    assert.match(missing.message, /reveal needs who/u);
    const unknown = await refused("edit_story", insert([command("perform", {name: "explode"})]), "unknown-performance");
    assert.deepEqual((unknown.data as {performances: string[]}).performances, ["impact", "heartbeat", "reveal", "tension", "door-slam"]);
    const param = await refused("edit_story", insert([command("perform", {name: "door-slam", speed: 3})]), "unknown-argument");
    assert.match(param.message, /door-slam has no parameter speed\. Its parameters: who \(who\), strength \(number\)/u);
    await refused("edit_story", insert([command("perform", {name: "door-slam", strength: "hard"})]), "bad-request");
    await refused("edit_story", insert([command("perform", {name: "impact", wait: "maybe"})]), "bad-request");
    // set_args reads the line as the engine binds it and writes it back the same way.
    await ok("edit_story", {scene: "main", revision: revisionOf(text()), operations: [
      {op: "set_args", line: 7, args: {strength: null, who: "shirone"}},
      {op: "set_args", line: 4, args: {name: "tension"}},
    ]});
    assert.match(text(), /\[perform tension koharu\]\n\[perform reveal shirone wait=false\]\n\[perform heartbeat\]\n\[perform door-slam shirone\]\n/u);
  });

  test("list_performances: stock and project ones with parameters, labels in the language asked, and the files' problems", async () => {
    await openStage();
    const en = await ok("list_performances", {});
    const performances = en.performances as {name: string; label: string; source: string; file?: string; lengthMs: number; steps: number; parameters: {name: string; kind: string; label: string; required: boolean; default?: string}[]; example: string}[];
    assert.deepEqual(performances.map((item) => [item.name, item.source]), [["impact", "built-in"], ["heartbeat", "built-in"], ["reveal", "built-in"], ["tension", "built-in"], ["door-slam", "project"]]);
    const slam = performances.find((item) => item.name === "door-slam")!;
    assert.equal(slam.file, "Story/door-slam.pxperform");
    assert.equal(slam.lengthMs, 1200);
    assert.equal(slam.steps, 2);
    assert.deepEqual(slam.parameters, [{name: "who", kind: "who", label: "Who", required: false, default: ""}, {name: "strength", kind: "number", label: "Strength", required: false, default: "1"}]);
    assert.equal(performances.find((item) => item.name === "reveal")!.example, "[perform reveal koharu]");
    const problems = en.problems as {code: string; what: string; file: string}[];
    assert.deepEqual(problems.map((item) => [item.code, item.file]), [["PXSTORY1450", "Story/broken.pxperform"]]);
    const ja = await ok("list_performances", {language: "ja"});
    const jaList = ja.performances as {name: string; label: string; description: string | null; parameters: {label: string}[]}[];
    assert.equal(jaList.find((item) => item.name === "impact")!.label, "衝撃");
    assert.equal(jaList.find((item) => item.name === "impact")!.description, "揺れと白い閃光");
    assert.equal(jaList.find((item) => item.name === "door-slam")!.parameters[1]!.label, "強さ");
    assert.notEqual((ja.problems as {what: string}[])[0]!.what, problems[0]!.what, "the problem is worded in the language asked");
  });

  test("list_commands describes depth, the performance kind and who a command can name besides a character", async () => {
    await openStage();
    const depth = await ok("list_commands", {command: "depth"});
    const params = depth.params as {name: string; kind: string; values?: Record<string, number>; min?: number; max?: number; alsoAccepts?: string[]}[];
    assert.deepEqual(params.find((param) => param.name === "value")?.values, {far: 3, back: 1, stage: 0, near: -0.3});
    assert.equal(params.find((param) => param.name === "value")?.min, -0.9);
    assert.deepEqual(params.find((param) => param.name === "target")?.alsoAccepts, ["bg", "particles", "particles-front", "particles-back"]);
    const perform = await ok("list_commands", {command: "perform"});
    assert.match(String((perform.params as {name: string; format?: string}[]).find((param) => param.name === "name")?.format), /list_performances/u);
    assert.match(String((await ok("list_commands", {command: "camera"})).note), /never both/u);
  });

  test("a project whose code may not run: only the stock names, and [perform] still written", async () => {
    h.bridge.handle("project.trustState", (params) => ({state: "untrusted", ownCli: false, engine: "bundled", identity: {realRoot: String(params.root), id: "1", created: 1}}));
    await openStage();
    const listedNames = await ok("list_performances", {language: "zh-TW"});
    assert.equal(listedNames.parametersKnown, false);
    assert.deepEqual((listedNames.performances as {name: string; label: string}[]).map((item) => [item.name, item.label]),
      [["impact", "衝擊"], ["heartbeat", "心跳"], ["reveal", "揭示"], ["flashback-in", "進入回憶"], ["flashback-out", "結束回憶"], ["tension", "緊張推近"]]);
    assert.equal(h.bridge.callsTo("story.performances").length, 0, "the SDK is not asked");
    await ok("edit_story", insert([command("perform", {name: "reveal", who: "shirone"}), command("perform", {name: "my-own", who: "koharu"})]));
    assert.match(text(), /\[perform reveal shirone\]\n\[perform my-own who=koharu\]\n/u);
    await refused("edit_story", insert([command("perform", {name: "Not A Name"})]), "unknown-performance");
  });
});
