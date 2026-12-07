// Edits to a hand-written screen written into its TSX in place
// (src/lib/screens/jsx-source.ts): a literal attribute takes its new value,
// a missing one is added, a removed one goes, and every other byte of the
// file is the author's; what the file computes, loops and structure are
// refused with the line to edit in 原始碼.
// Run: pnpm test

import assert from "node:assert/strict";
import {test} from "node:test";
import {elementAt, offsetAt, readLiteral, sourceEdits, type Locate} from "../../src/lib/screens/jsx-source.ts";
import type {StudioDocument, StudioNode} from "../../src/lib/screens/model.ts";
import {setProps} from "../../src/lib/screens/ops.ts";

const file = `import {Button, Group, Scene, Text, actions} from "@prisx/prismatix-authoring-sdk";

// The title screen.
const x = (fraction: number) => Math.round(fraction * 1920);
const menu = ["Start", "Load"];

export default (
  <Scene name="Title" width={1920} height={1080}>
    <Group name="Root" fill>
      <Text name="Heading" text="Screens Lab" position={[144, 356]}
        size={[1200, 70]} fontSize={48} font="|b"
        appearance={{textColor: "#FFFFFFF2"}} accessibilityRole="heading" />
      {/* A comment the Studio never touches: { } < > */}
      <Button name="Quit" text={'Quit'} position={[x(0.075), 700]} size={[220, 36]}
        style={{background: "#00000000", hoverBackground: "#FFFFFF14", radius: 3}} wrap
        action={actions.app.quit} />
      {menu.map((label, index) => <Button name={label} text={label} position={[100, 500 + index * 44]} size={[220, 36]} />)}
    </Group>
  </Scene>
);
`;

let ids = 0;
const node = (type: StudioNode["type"], props: StudioNode["props"], children: StudioNode[] = []): StudioNode => ({id: `n${(ids += 1)}`, type, props, children});
// The compiled tree as the Studio reads it, and where each control's element starts.
const heading = node("Text", {name: "Heading", text: "Screens Lab", position: [144, 356], size: [1200, 70], fontSize: 48, font: "|b", style: {textColor: "#FFFFFFF2"}, accessibilityRole: "heading"});
const quit = node("Button", {name: "Quit", text: "Quit", position: [144, 700], size: [220, 36], wrap: true, style: {backgroundColor: "#00000000", hoverBackgroundColor: "#FFFFFF14", cornerRadius: 3}, action: {id: "app.quit", arguments: {}}});
const start = node("Button", {name: "Start", text: "Start", position: [100, 500], size: [220, 36]});
const load = node("Button", {name: "Load", text: "Load", position: [100, 544], size: [220, 36]});
const doc: StudioDocument = {format: "PrismatiXStudioLayout", schemaRevision: 1, scene: {kind: "scene", name: "Title", width: 1920, height: 1080},
  nodes: [node("Group", {name: "Root", fill: true}, [heading, quit, start, load])]};
const lineOf = (needle: string) => file.slice(0, file.indexOf(needle)).split("\n").length;
const columnOf = (needle: string) => file.indexOf(needle) - file.lastIndexOf("\n", file.indexOf(needle) - 1);
const spans: Record<string, {line: number; column: number} | null> = {
  [heading.id]: {line: lineOf("<Text name=\"Heading\""), column: columnOf("<Text name=\"Heading\"")},
  [quit.id]: {line: lineOf("<Button name=\"Quit\""), column: columnOf("<Button name=\"Quit\"")},
  // Made by the loop: both share one element.
  [start.id]: null, [load.id]: null,
};
const locate: Locate = (id) => spans[id] ?? null;

function edit(change: (current: StudioDocument) => StudioDocument): string {
  const result = sourceEdits(file, doc, change(doc), locate);
  assert.ok("text" in result, JSON.stringify(result));
  return result.text;
}

test("literals are read exactly; anything else is code", () => {
  assert.deepEqual(readLiteral(" [144, -3.5e1] "), [144, -35]);
  assert.deepEqual(readLiteral(`{background: "#000", 'hover': 'it\\'s', radius: 3,}`), {background: "#000", hover: "it's", radius: 3});
  assert.equal(readLiteral("x(0.075)"), undefined);
  assert.equal(readLiteral("[x(0.075), 700]"), undefined);
  assert.equal(readLiteral("`a${b}`"), undefined);
  const element = elementAt(file, offsetAt(file, spans[quit.id]!.line, spans[quit.id]!.column))!;
  assert.equal(element.tag, "Button");
  assert.deepEqual(element.attributes.map((attribute) => [attribute.name, attribute.kind]),
    [["name", "literal"], ["text", "literal"], ["position", "code"], ["size", "literal"], ["style", "literal"], ["wrap", "literal"], ["action", "code"]]);
});

test("a literal attribute takes its new value and nothing else in the file changes", () => {
  const next = edit((current) => setProps(current, [heading.id], {fontSize: 56, position: [160, 356]}));
  assert.equal(next, file.replace("fontSize={48}", "fontSize={56}").replace("position={[144, 356]}", "position={[160, 356]}"));
  // Text with quotes goes into braces.
  const quoted = edit((current) => setProps(current, [heading.id], {text: "Say \"hi\""}));
  assert.equal(quoted, file.replace(`text="Screens Lab"`, `text={"Say \\"hi\\""}`));
});

test("a missing attribute is added at the end of the tag; a removed one goes with its space", () => {
  const added = edit((current) => setProps(current, [heading.id], {letterSpacing: 2}));
  assert.equal(added, file.replace(`accessibilityRole="heading" />`, `accessibilityRole="heading" letterSpacing={2} />`));
  const removed = edit((current) => setProps(current, [quit.id], {wrap: undefined}));
  assert.equal(removed, file.replace(` wrap\n`, "\n"));
});

test("the look is written back where the element keeps it: style shorthands or appearance", () => {
  const styled = edit((current) => setProps(current, [quit.id], (props) => ({...props, style: {...(props.style as object), cornerRadius: 8}})));
  assert.equal(styled, file.replace(`style={{background: "#00000000", hoverBackground: "#FFFFFF14", radius: 3}}`, `style={{background: "#00000000", radius: 8, hoverBackground: "#FFFFFF14"}}`));
  const coloured = edit((current) => setProps(current, [heading.id], {style: {textColor: "#FF0000FF"}}));
  assert.equal(coloured, file.replace(`appearance={{textColor: "#FFFFFFF2"}}`, `appearance={{textColor: "#FF0000FF"}}`));
});

test("computed values, loops, unsupported props and structure are refused with where to look", () => {
  const computed = sourceEdits(file, doc, setProps(doc, [quit.id], {position: [200, 700]}), locate);
  assert.deepEqual(computed, {reason: "code", nodeId: quit.id, prop: "position", line: lineOf("<Button name=\"Quit\"")});
  assert.deepEqual(sourceEdits(file, doc, setProps(doc, [start.id], {size: [300, 36]}), locate), {reason: "generated", nodeId: start.id});
  assert.equal((sourceEdits(file, doc, setProps(doc, [heading.id], {margin: [1, 2, 3, 4]}), locate) as {reason: string}).reason, "unsupported");
  const moved: StudioDocument = {...doc, nodes: [{...doc.nodes[0]!, children: [quit, heading, start, load]}]};
  assert.equal((sourceEdits(file, doc, moved, locate) as {reason: string}).reason, "structure");
  // No change, no edit.
  assert.deepEqual(sourceEdits(file, doc, doc, locate), {text: file, nodes: 0});
});
