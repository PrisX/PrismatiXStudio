// The canonical PrismatiX UI document (Contracts/ui.schema.json), as the SDK's
// compileJsxUi produces it and the Player reads it.

import type {JsonValue} from "./model.ts";
import type {CanonicalLayout} from "./layout.ts";

export type UiNodeKind = "control" | "label" | "button" | "image" | "stack" | "hbox" | "vbox" | "grid" | "group" | "leaf";

export interface UiAppearance {
  backgroundColor?: string;
  textColor?: string;
  opacity?: number;
  styleToken?: string | null;
  hoverBackgroundColor?: string | null;
  focusColor?: string | null;
  disabledOpacity?: number;
  cornerRadius?: number;
  borderWidth?: number;
  borderColor?: string | null;
  hoverBorderColor?: string | null;
  hoverTextColor?: string | null;
  /** Held down (engine 7c098a9d); left out: the hover fill a shade darker, the hover border and text. */
  pressedBackgroundColor?: string | null;
  pressedBorderColor?: string | null;
  pressedTextColor?: string | null;
  /** Disabled, as written; left out: the control's own colours at disabledOpacity. */
  disabledBackgroundColor?: string | null;
  disabledBorderColor?: string | null;
  disabledTextColor?: string | null;
  gradientColor?: string | null;
  gradientDirection?: "vertical" | "horizontal";
  shadowColor?: string | null;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
}

export interface UiBinding {
  path: string;
  formatter?: string;
  /** A label's words with values in them (TSX `template`, engine e682a3a6); `path` holds its translations. */
  template?: string;
  /** How a number shows: decimals, grouping, scale, prefix, suffix. */
  format?: Record<string, JsonValue>;
  /** A condition on a number: compared with a number or another path (engine 81876838). */
  compare?: {op: string; value?: number; path?: string};
}

export interface CanonicalNode {
  id: string;
  parentId: string | null;
  order: number;
  kind: UiNodeKind;
  runtimeType?: string;
  name: string;
  visible: boolean;
  locked: boolean;
  layout: CanonicalLayout;
  text?: string;
  assetId?: string | null;
  appearance?: UiAppearance;
  onClick?: {id: string; arguments: Record<string, JsonValue>};
  accessibilityLabel?: string;
  accessibilityRole?: string;
  accessibilityDescription?: string;
  accessibilityFocusOrder?: number;
  runtimeProperties: Record<string, JsonValue>;
  bindings: Record<string, UiBinding>;
  componentInstance?: Record<string, JsonValue>;
  componentSlot?: Record<string, JsonValue>;
  itemSource?: {path: string; key: string; placement?: string};
}

export interface CanonicalDocument {
  format: "PrismatiXUIScene" | "PrismatiXUIComponent";
  schemaRevision: 1;
  id: string;
  revision: number;
  name: string;
  width: number;
  height: number;
  rootId: string;
  nodes: CanonicalNode[];
  theme: {id: string; name: string; value: string}[];
  behaviorGraph?: {nodes: JsonValue[]; links: JsonValue[]; groups: JsonValue[]};
  behaviorTriggers?: JsonValue[];
  visualStateGroups?: JsonValue[];
  animations?: JsonValue;
  componentInterface?: Record<string, JsonValue>;
}

export interface CanonicalTree {
  node: CanonicalNode;
  index: number;
  children: CanonicalTree[];
}

export function canonicalTree(document: CanonicalDocument): CanonicalTree | null {
  const byParent = new Map<string | null, {node: CanonicalNode; index: number}[]>();
  document.nodes.forEach((node, index) => {
    const list = byParent.get(node.parentId) ?? [];
    list.push({node, index});
    byParent.set(node.parentId, list);
  });
  const build = (entry: {node: CanonicalNode; index: number}): CanonicalTree => ({
    ...entry,
    children: (byParent.get(entry.node.id) ?? []).sort((a, b) => a.node.order - b.node.order).map(build),
  });
  const root = document.nodes.findIndex((node) => node.id === document.rootId);
  return root >= 0 ? build({node: document.nodes[root]!, index: root}) : null;
}
