// A custom command's definition as the Story editor shows it (lib/story/
// macro-rows.ts): its `[macro]` line, body lines and `[endmacro]` as rows that
// write the file back byte for byte; its comment lines read as its words and
// changed with as little churn as possible; renames that follow the field into
// the body and the uses; and the editor's moves and deletes that keep a
// definition whole. The 存成自訂指令 dialog's naming and merging live in
// macros.ts and are tested here too.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {choiceStructure, inMacroBody, macroStructure, rowsLeadingTo, speakerScopes} from "../../src/lib/story/flat.ts";
import {
  definitionLines, fieldLabel, fieldReference, fieldUses, isMacroDocRow, macroHeaderLine, macroShapeAt, patchMacroDoc, renameCallArgument,
  splitFieldReferences, withMacroRows, type MacroShape,
} from "../../src/lib/story/macro-rows.ts";
import {finishExtraction, proposedFieldName, sameCharacterFields, type ExtractedField} from "../../src/lib/story/macros.ts";
import {parseStoryText, serializeStory} from "../../src/lib/story/parse.ts";
import {settleRowsEdit} from "../../src/lib/story/edit-guard.ts";
import {deleteUnits, moveUnits, widenToUnits} from "../../src/lib/story/choice-edit.ts";
import {isPassiveRow} from "../../src/lib/story/layout.ts";

const commands = [
  "; Shared commands.",
  "",
  "; 角色登場：角色從畫面左邊走到位置上",
  "; 誰：登場的角色",
  "; 誰@en: Who enters",
  "; @en: Character enters",
  "[macro 角色登場 誰:character 位置:position=center 台詞:text=……]",
  "[show %誰 normal offstage-left transition=none]",
  "[move %誰 %位置 duration=800ms]",
  "@%誰 %台詞",
  "[choice]",
  "- 好",
  "  @%誰 好。",
  "[endchoice]",
  "[endmacro]",
  "",
  "*start",
  "@kei 你好。",
  "[角色登場 kei left 台詞=嗨]",
  "",
].join("\n");

const rows = () => withMacroRows(parseStoryText(commands));

test("a definition is laid out as rows that write the file back exactly", () => {
  const model = rows();
  const kinds = model.blocks.map((block) => (block.kind === "command" ? `[${block.name}]` : block.kind));
  assert.deepEqual(kinds.slice(6, 15), ["[macro]", "[show]", "[move]", "dialogue", "choiceHead", "option", "dialogue", "choiceEnd", "[endmacro]"]);
  assert.equal(serializeStory(model), commands);
  // CRLF files keep their endings.
  const crlf = commands.replaceAll("\n", "\r\n");
  assert.equal(serializeStory(withMacroRows(parseStoryText(crlf))), crlf);
  // Unchanged models give the same rows (the editor's memoised rows rely on it).
  const parsed = parseStoryText(commands);
  assert.equal(withMacroRows(parsed), withMacroRows(parsed));
  // A Story without a definition is the same model.
  const plain = parseStoryText("@kei hi\n");
  assert.equal(withMacroRows(plain), plain);
});

test("an unclosed definition runs to the end; an empty one has its two rows", () => {
  const open = withMacroRows(parseStoryText("[macro a who]\n[show %who]\n"));
  assert.deepEqual(open.blocks.map((block) => block.kind === "command" ? block.name : block.kind), ["macro", "show"]);
  assert.equal(serializeStory(open), "[macro a who]\n[show %who]\n");
  const empty = withMacroRows(parseStoryText("[macro a]\n[endmacro]\n"));
  assert.deepEqual(empty.blocks.map((block) => block.kind === "command" ? block.name : block.kind), ["macro", "endmacro"]);
});

test("rows know their definition: depth, stage and speakers stay inside it", () => {
  const blocks = rows().blocks;
  const structure = macroStructure(blocks);
  assert.equal(structure.head[7], 6);
  assert.equal(structure.end.get(6), 14);
  assert.equal(structure.head[16], -1);
  assert.equal(inMacroBody(blocks, 6), false);
  assert.equal(inMacroBody(blocks, 9), true);
  assert.equal(inMacroBody(blocks, 14), false);
  // The scene's line after the definition does not run the definition's lines.
  const after = blocks.findIndex((block) => block.kind === "command" && block.name === "角色登場");
  assert.ok(!rowsLeadingTo(blocks, after).some((row) => row >= 6 && row <= 14));
  // A body line sees its definition's lines before it, nothing of the scene.
  assert.deepEqual(rowsLeadingTo(blocks, 9), [7, 8]);
  // A speaker does not run into a definition, nor out of it.
  const scopes = speakerScopes(withMacroRows(parseStoryText("@kei\n[macro a]\n他走了。\n[endmacro]\n")).blocks);
  assert.equal(scopes[2], null);
  // A choice inside a definition nests as everywhere.
  assert.equal(choiceStructure(blocks).depth[12], 1);
});

test("the comment lines above [macro] are its words, kept out of the rows", () => {
  const blocks = rows().blocks;
  const shape = macroShapeAt(blocks, 6)!;
  assert.equal(shape.name, "角色登場");
  assert.equal(shape.description, "角色登場：角色從畫面左邊走到位置上");
  assert.deepEqual(shape.labels, {en: "Character enters"});
  assert.deepEqual(shape.fields.map((field) => [field.name, field.type?.kind, field.defaultRaw, field.description, field.labels]), [
    ["誰", "character", undefined, "登場的角色", {en: "Who enters"}],
    ["位置", "position", "center", undefined, {}],
    ["台詞", "text", "……", undefined, {}],
  ]);
  assert.equal(fieldLabel(shape.fields[0]!, "en"), "Who enters");
  assert.equal(fieldLabel(shape.fields[0]!, "zh-TW"), "登場的角色");
  assert.equal(fieldLabel(shape.fields[1]!, "ja"), "位置");
  // Its documentation rows are not rows to select; the file's own comment is.
  assert.deepEqual(blocks.map((block, row) => isPassiveRow(block, blocks) ? row : -1).filter((row) => row >= 0), [2, 3, 4, 5]);
  assert.equal(isMacroDocRow(blocks[0], blocks), false);
  assert.equal(definitionLines(blocks, 6).length, 13);
  assert.equal(macroHeaderLine(shape), "[macro 角色登場 誰:character 位置:position=center 台詞:text=……]");
});

test("changing the words rewrites only the lines that changed", () => {
  const blocks = rows().blocks;
  const comments = [2, 3, 4, 5].map((row) => blocks[row]!.lines[0]!);
  const previous = macroShapeAt(blocks, 6)!;
  // Nothing changed: the same lines.
  assert.deepEqual(patchMacroDoc(comments, previous, previous), comments);
  // A field renamed keeps its lines under the new name, its separator kept; a new label lands before the command's labels.
  const renamed: MacroShape = {
    ...previous,
    labels: {...previous.labels, ja: "キャラ登場"},
    fields: previous.fields.map((field) => (field.name === "誰" ? {...field, name: "角色"} : field.name === "位置" ? {...field, labels: {en: "Where"}} : field)),
  };
  assert.deepEqual(patchMacroDoc(comments, previous, renamed, new Map([["誰", "角色"]])), [
    "; 角色登場：角色從畫面左邊走到位置上",
    "; 角色：登場的角色",
    "; 角色@en: Who enters",
    "; 位置@en: Where",
    "; @en: Character enters",
    "; @ja: キャラ登場",
  ]);
  // A new description replaces the old lines where they were; an emptied label goes.
  const described: MacroShape = {...previous, description: "新的說明", labels: {}};
  assert.deepEqual(patchMacroDoc(comments, previous, described), ["; 新的說明", "; 誰：登場的角色", "; 誰@en: Who enters"]);
});

test("a field renamed follows into the body and into every use that names it", () => {
  assert.equal(
    renameCallArgument("[角色登場 kei left 台詞=嗨]\n  [角色登場 誰=mio 台詞=\"a b\"]\r\n[其他 台詞=x]\n", "角色登場", "台詞", "開場白"),
    "[角色登場 kei left 開場白=嗨]\n  [角色登場 誰=mio 開場白=\"a b\"]\r\n[其他 台詞=x]\n",
  );
  assert.equal(fieldReference("%誰"), "誰");
  assert.equal(fieldReference("kei"), null);
  assert.equal(fieldReference("%誰 x"), null);
  assert.deepEqual(fieldUses(["[show %誰 normal]", "@%誰 %台詞的", "100%%"], ["誰", "台詞", "位置"]), new Map([["誰", 2], ["台詞", 1], ["位置", 0]]));
  assert.deepEqual(splitFieldReferences("%台詞！ 100%%", ["台詞"]), [{field: "台詞"}, {text: "！ 100%%"}]);
});

test("moves and deletes take a definition whole, with its words", () => {
  const model = rows();
  const blocks = model.blocks;
  // Its [macro] row selected: the whole definition and its comment lines.
  assert.deepEqual(widenToUnits(blocks, 6, 6), {first: 2, last: 14, options: false});
  // A body line moves inside its definition only.
  const units = widenToUnits(blocks, 7, 7)!;
  assert.deepEqual([units.first, units.last], [7, 7]);
  const moved = moveUnits(blocks, 7, 7, 1)!;
  const settled = settleRowsEdit(model, moved, "move");
  assert.ok("text" in settled);
  assert.match(settled.text, /\[move %誰 %位置 duration=800ms\]\n\[show %誰 normal offstage-left transition=none\]/u);
  // The first body line cannot leave through the top: moving it up would put it before [macro].
  const up = moveUnits(blocks, 7, 7, -1);
  if (up) {
    const result = settleRowsEdit(model, up, "move");
    assert.ok("refused" in result);
  }
  // Deleting the definition takes its comment lines and leaves the scene's lines.
  const removed = deleteUnits(blocks, 6, 6)!;
  const after = settleRowsEdit(model, removed, "delete");
  assert.ok("text" in after);
  assert.doesNotMatch(after.text, /角色登場：|\[macro|\[endmacro\]|誰@en/u);
  assert.match(after.text, /^; Shared commands\.\n\n\n\*start\n/u);
});

test("the 存成自訂指令 dialog names fields in the interface language and merges one character asked twice", () => {
  const taken = new Set<string>();
  const names = ["背景", "角色", "位置", "角色"].map((word) => {
    const name = proposedFieldName(word, taken);
    taken.add(name);
    return name;
  });
  assert.deepEqual(names, ["背景", "角色", "位置", "角色2"]);
  assert.equal(proposedFieldName("Rule image", new Set()), "rule_image");
  assert.equal(proposedFieldName("開／關", new Set()), "開關");
  assert.equal(proposedFieldName("On/off", new Set(["on_off"])), "on_off2");
  // The engine proposed koharu by alias and by name: the dialog offers one field.
  const fields: ExtractedField[] = [
    {from: "bg", name: "背景", type: "bg", value: "street", required: false},
    {from: "誰", name: "角色", type: "character", value: "koharu", required: true},
    {from: "where", name: "位置", type: "position", value: "right", required: false},
    {from: "who2", name: "角色2", type: "character", value: "小春", required: true},
  ];
  const characterOf = (value: string) => (value === "小春" || value === "koharu" ? "koharu" : undefined);
  assert.deepEqual(sameCharacterFields(fields, characterOf), [["who2", "誰"]]);
  const merged = fields.map((field) => (field.from === "who2" ? {...field, into: "誰"} : field));
  assert.deepEqual(sameCharacterFields(merged, characterOf), []);
  const made = finishExtraction({
    name: "出門",
    description: "小春出門散步",
    definition: "[macro 出門 bg:bg=street 誰:character where:position=right who2:character]\n[bg %bg]\n[show %誰 normal %where]\n@%who2 今天天氣真好。\n[hide %誰]\n[endmacro]\n",
    fields: merged,
  });
  assert.equal(made.definition, "; 小春出門散步\n[macro 出門 背景:bg=street 角色:character 位置:position=right]\n[bg %背景]\n[show %角色 normal %位置]\n@%角色 今天天氣真好。\n[hide %角色]\n[endmacro]\n");
  assert.equal(made.call, "[出門 角色=koharu]");
});

test("a custom command's [show %誰 smile %位置] reads its last field as the position, so the inspector shows the field", async () => {
  const {readParam} = await import("../../src/lib/story/edit.ts");
  const [block] = parseStoryText("[show %角色 normal %位置]\n").blocks;
  assert.equal(block!.kind, "command");
  const show = block as Parameters<typeof readParam>[0];
  assert.equal(readParam(show, "position"), "%位置");
  assert.equal(readParam(show, "expression"), "normal");
  // A position word still wins, wherever it stands; one field alone stays the expression.
  const [left] = parseStoryText("[show %角色 left %表情]\n").blocks;
  assert.equal(readParam(left as typeof show, "position"), "left");
  assert.equal(readParam(left as typeof show, "expression"), "%表情");
  const [alone] = parseStoryText("[show %角色 %表情]\n").blocks;
  assert.equal(readParam(alone as typeof show, "position"), undefined);
});
