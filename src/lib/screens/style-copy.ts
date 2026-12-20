// Copy a control's look and paste it onto others: its panel (fill,
// corners, border, gradient, shadow and their pointer-over and focus forms),
// its text styling, its opacity and pointer-over growth, and, between
// picture-based controls, its state images and nine-slice. Pasting makes the
// target look like the source: a look prop the source does not set is
// removed from the target. Position, size, text, actions and data stay.
//
// This module has no React or app imports so node can run it in tests.

import {mapNode, nodeSpecs, type JsonValue, type NodeType, type Props, type StudioDocument, type StudioNode} from "./model.ts";
import {withNodes} from "./ops.ts";

/** The panel and the control's own look. */
const lookProps = ["style", "opacity", "hoverScale"] as const;
/** Text styling (controls with a caption). */
const textProps = [
  "font", "fontSize", "letterSpacing", "outlineSize", "outlineColor", "textShadow", "textGradient", "bold", "italic",
  "horizontalAlignment", "verticalAlignment", "contentPadding", "minFontSize", "textOverflow", "maxLines",
] as const;
/** Pictures, between controls drawn from pictures. */
const pictureProps = ["normalPath", "hoverPath", "pressedPath", "disabledPath", "slice", "sliceScale", "sliceCenter"] as const;
/** A flat colour (ColorRect). */
const colourProps = ["color"] as const;

const pictured = new Set<NodeType>(["TextureButton", "KeyBindingButton", "WheelBindingButton"]);

export interface StyleClip {
  type: NodeType;
  props: Props;
}

function groupsFor(type: NodeType): readonly (readonly string[])[] {
  const groups: (readonly string[])[] = [lookProps];
  if (nodeSpecs[type].text) groups.push(textProps);
  if (pictured.has(type)) groups.push(pictureProps);
  if (type === "ColorRect") groups.push(colourProps);
  return groups;
}

/** The look of `node`, to paste elsewhere. */
export function copyStyle(node: StudioNode): StyleClip {
  const props: Props = {};
  for (const group of groupsFor(node.type)) {
    for (const name of group) if (node.props[name] !== undefined) props[name] = structuredClone(node.props[name]) as JsonValue;
  }
  return {type: node.type, props};
}

/** The props `clip` sets on `node`: each group both share, taken whole (unset in the source: removed). */
function pasted(node: StudioNode, clip: StyleClip): Props {
  const source = new Set(groupsFor(clip.type));
  const next: Props = {...node.props};
  for (const group of groupsFor(node.type)) {
    if (!source.has(group)) continue;
    for (const name of group) {
      const value = clip.props[name];
      if (value === undefined) delete next[name];
      else next[name] = structuredClone(value) as JsonValue;
    }
  }
  return next;
}

/** Pastes `clip` onto each of `ids` as one change (nodes it would not change are left as they are). */
export function pasteStyle(document: StudioDocument, ids: readonly string[], clip: StyleClip): StudioDocument {
  let nodes = document.nodes;
  let changed = false;
  for (const id of ids) {
    nodes = mapNode(nodes, id, (node) => {
      const props = pasted(node, clip);
      const same = Object.keys(props).length === Object.keys(node.props).length &&
        Object.entries(props).every(([name, value]) => JSON.stringify(value) === JSON.stringify(node.props[name]));
      if (same) return node;
      changed = true;
      return {...node, props};
    });
  }
  return changed ? withNodes(document, nodes) : document;
}

let clipboard: StyleClip | null = null;
/** The copied look, for the session. */
export const styleClipboard = {
  get: () => clipboard,
  set: (clip: StyleClip | null) => {
    clipboard = clip;
  },
};
