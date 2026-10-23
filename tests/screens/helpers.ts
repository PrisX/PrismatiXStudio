import assert from "node:assert/strict";
import {walk, type NodeType, type Props, type StudioDocument, type StudioNode} from "../../src/lib/screens/model.ts";

let ids = 0;

export function n(type: NodeType, props: Props = {}, children: StudioNode[] = []): StudioNode {
  ids += 1;
  return {id: `t${ids}`, type, props, children};
}

/** A 1920x1080 screen with one root group. */
export function screen(children: StudioNode[], root: Props = {}): StudioDocument {
  return {format: "PrismatiXStudioLayout", schemaRevision: 1, scene: {kind: "scene", name: "HUD", width: 1920, height: 1080}, nodes: [n("Group", {name: "Root", fill: true, ...root}, children)]};
}

export function find(doc: StudioDocument, name: string): StudioNode {
  let found: StudioNode | undefined;
  walk(doc.nodes, (node) => {
    if (node.props.name === name) found = node;
  });
  assert.ok(found, name);
  return found;
}
