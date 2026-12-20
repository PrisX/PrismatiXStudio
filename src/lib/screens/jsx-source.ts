// Edits to a hand-written screen, written into its TSX in place. The canvas
// and the Inspector change the screen's compiled tree; each change of a
// control is turned into the smallest change of that control's JSX element:
// a literal attribute (`fontSize={28}`, `text="Start"`, `position={[96, 400]}`)
// gets its new value, a missing one is added, and every other character of
// the file stays as it was. What the file computes (`position={[x(0.1), 40]}`),
// controls made by a loop (`menu.map(...)`), spreads and structure (adding,
// removing or moving controls between parents) are not rewritten: the edit is
// refused and the author is pointed at the line, in 原始碼.
//
// The JSX is read with a small scanner, not a full TypeScript parser: it only
// has to find one opening element's attributes and tell literal values from
// code.
//
// This module has no React or app imports so node can run it in tests.

import {printValue, styleShorthand} from "./generate.ts";
import {record, type JsonValue, type Props, type StudioDocument, type StudioNode} from "./model.ts";

export interface JsxAttribute {
  /** Attribute name; "" for a spread (`{...rest}`). */
  name: string;
  /** Offsets of the whole attribute (name through value). */
  start: number;
  end: number;
  /** literal: a value read exactly; code: anything else; spread: `{...x}`. */
  kind: "literal" | "code" | "spread";
  value?: JsonValue;
  /** The value's own text (between the braces, or the quoted string). */
  source: string;
}

export interface JsxElement {
  tag: string;
  /** Offset of `<`. */
  start: number;
  /** Offset of the `/>` or `>` that closes the opening tag. */
  close: number;
  attributes: JsxAttribute[];
}

/** 1-based line and column to an offset (column counts UTF-16 units, as TypeScript's spans do). */
export function offsetAt(text: string, line: number, column: number): number {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf("\n", offset);
    if (next < 0) return -1;
    offset = next + 1;
  }
  return offset + Math.max(0, column - 1);
}

/** The end of a string, template or comment starting at `at`, or -1. */
function skipQuoted(text: string, at: number): number {
  const quote = text[at]!;
  if (quote === "/" && text[at + 1] === "/") {
    const end = text.indexOf("\n", at);
    return end < 0 ? text.length : end;
  }
  if (quote === "/" && text[at + 1] === "*") {
    const end = text.indexOf("*/", at + 2);
    return end < 0 ? -1 : end + 2;
  }
  for (let index = at + 1; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\") index += 1;
    else if (quote === "`" && char === "$" && text[index + 1] === "{") {
      const end = matchBrace(text, index + 1);
      if (end < 0) return -1;
      index = end;
    } else if (char === quote) return index + 1;
  }
  return -1;
}

/** The offset of the `}` matching the `{` at `at`, or -1. */
function matchBrace(text: string, at: number): number {
  let depth = 0;
  for (let index = at; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "\"" || char === "'" || char === "`" || (char === "/" && (text[index + 1] === "/" || text[index + 1] === "*"))) {
      const end = skipQuoted(text, index);
      if (end < 0) return -1;
      index = end - 1;
    } else if (char === "{" || char === "(" || char === "[") depth += 1;
    else if (char === "}" || char === ")" || char === "]") {
      depth -= 1;
      if (depth === 0) return char === "}" ? index : -1;
    }
  }
  return -1;
}

// A literal value: numbers, strings, true/false/null, arrays and objects of them.
class LiteralReader {
  at = 0;
  readonly text: string;
  constructor(text: string) {
    this.text = text;
  }
  space() {
    for (;;) {
      while (this.at < this.text.length && /\s/u.test(this.text[this.at]!)) this.at += 1;
      if (this.text.startsWith("//", this.at) || this.text.startsWith("/*", this.at)) {
        const end = skipQuoted(this.text, this.at);
        if (end < 0) throw new Error("comment");
        this.at = end;
      } else return;
    }
  }
  value(): JsonValue {
    this.space();
    const char = this.text[this.at];
    if (char === "[") {
      this.at += 1;
      const items: JsonValue[] = [];
      for (;;) {
        this.space();
        if (this.text[this.at] === "]") {
          this.at += 1;
          return items;
        }
        items.push(this.value());
        this.space();
        if (this.text[this.at] === ",") this.at += 1;
        else if (this.text[this.at] !== "]") throw new Error("array");
      }
    }
    if (char === "{") {
      this.at += 1;
      const result: Record<string, JsonValue> = {};
      for (;;) {
        this.space();
        if (this.text[this.at] === "}") {
          this.at += 1;
          return result;
        }
        let key: string;
        const quote = this.text[this.at];
        if (quote === "\"" || quote === "'") key = this.string();
        else {
          const match = /^[A-Za-z_$][A-Za-z0-9_$]*/u.exec(this.text.slice(this.at));
          if (!match) throw new Error("key");
          key = match[0];
          this.at += key.length;
        }
        this.space();
        if (this.text[this.at] !== ":") throw new Error("shorthand");
        this.at += 1;
        result[key] = this.value();
        this.space();
        if (this.text[this.at] === ",") this.at += 1;
        else if (this.text[this.at] !== "}") throw new Error("object");
      }
    }
    if (char === "\"" || char === "'") return this.string();
    const number = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/u.exec(this.text.slice(this.at));
    if (number) {
      this.at += number[0].length;
      return Number(number[0]);
    }
    for (const [word, value] of [["true", true], ["false", false], ["null", null]] as const) {
      if (this.text.startsWith(word, this.at) && !/[A-Za-z0-9_$]/u.test(this.text[this.at + word.length] ?? "")) {
        this.at += word.length;
        return value;
      }
    }
    throw new Error("code");
  }
  string(): string {
    const quote = this.text[this.at]!;
    const end = skipQuoted(this.text, this.at);
    if (end < 0) throw new Error("string");
    const body = this.text.slice(this.at + 1, end - 1);
    this.at = end;
    // JSON reads the escapes; a single-quoted string's \' and bare " are made JSON's.
    const json = quote === "'" ? body.replace(/\\'/gu, "'").replace(/(^|[^\\])"/gu, "$1\\\"") : body;
    return JSON.parse(`"${json}"`) as string;
  }
}

/** The expression's value when it is a literal; undefined when it is code. */
export function readLiteral(expression: string): JsonValue | undefined {
  try {
    const reader = new LiteralReader(expression);
    const value = reader.value();
    reader.space();
    return reader.at === expression.length ? value : undefined;
  } catch {
    return undefined;
  }
}

/** The JSX opening element at `start` (the offset of its `<`), or null. */
export function elementAt(text: string, start: number): JsxElement | null {
  if (text[start] !== "<") return null;
  const tag = /^[A-Za-z_$][A-Za-z0-9_$.]*/u.exec(text.slice(start + 1))?.[0];
  if (!tag) return null;
  const attributes: JsxAttribute[] = [];
  let at = start + 1 + tag.length;
  while (at < text.length) {
    while (at < text.length && /\s/u.test(text[at]!)) at += 1;
    const char = text[at];
    if (char === ">" || (char === "/" && text[at + 1] === ">")) return {tag, start, close: at, attributes};
    if (char === "{") {
      const end = matchBrace(text, at);
      if (end < 0) return null;
      attributes.push({name: "", start: at, end: end + 1, kind: "spread", source: text.slice(at + 1, end)});
      at = end + 1;
      continue;
    }
    const name = /^[A-Za-z_$][A-Za-z0-9_$:-]*/u.exec(text.slice(at))?.[0];
    if (!name) return null;
    const attributeStart = at;
    at += name.length;
    let look = at;
    while (look < text.length && /\s/u.test(text[look]!)) look += 1;
    if (text[look] !== "=") {
      attributes.push({name, start: attributeStart, end: at, kind: "literal", value: true, source: ""});
      continue;
    }
    look += 1;
    while (look < text.length && /\s/u.test(text[look]!)) look += 1;
    const open = text[look];
    if (open === "\"" || open === "'") {
      // JSX strings have no escapes.
      const end = text.indexOf(open, look + 1);
      if (end < 0) return null;
      attributes.push({name, start: attributeStart, end: end + 1, kind: "literal", value: text.slice(look + 1, end), source: text.slice(look, end + 1)});
      at = end + 1;
    } else if (open === "{") {
      const end = matchBrace(text, look);
      if (end < 0) return null;
      const source = text.slice(look + 1, end);
      const value = readLiteral(source);
      attributes.push(value === undefined
        ? {name, start: attributeStart, end: end + 1, kind: "code", source}
        : {name, start: attributeStart, end: end + 1, kind: "literal", value, source});
      at = end + 1;
    } else return null;
  }
  return null;
}

// What can be written into an element ---------------------------------------------------

/** Props whose JSX attribute has the Studio prop's name and value. */
export const inPlaceProps = new Set([
  "position", "size", "text", "fontSize", "font", "letterSpacing", "keepColor", "color", "opacity", "path", "scaleMode", "wrap", "bold", "italic",
  "minFontSize", "textOverflow", "maxLines",
  "outlineSize", "outlineColor", "textShadow", "textGradient", "horizontalAlignment", "verticalAlignment", "contentPadding", "visible",
  "normalPath", "hoverPath", "pressedPath", "disabledPath", "slice", "sliceScale", "sliceCenter", "hoverScale", "placeholder",
  "accessibilityLabel", "accessibilityDescription", "style",
]);

/** Other ways a JSX element sets where it is; position and size are not added next to them. */
const geometryAttributes = ["x", "y", "width", "height", "anchor", "margin", "fill", "pivot", "align", "layout", "panel"];

export type Refusal =
  /** Controls were added, removed, moved to another parent or reordered. */
  | {reason: "structure"; nodeId?: string}
  /** The control is not written as one element of this file (a loop, a component, another file). */
  | {reason: "generated"; nodeId: string}
  /** The file computes this value. */
  | {reason: "code"; nodeId: string; prop: string; line: number}
  /** The Studio does not write this prop into hand-written code. */
  | {reason: "unsupported"; nodeId: string; prop: string; line: number};

export interface SourceEdit {
  text: string;
  /** How many controls changed. */
  nodes: number;
}

/** Where each control's element starts in the file (1-based), or null when it is not one element here. */
export type Locate = (nodeId: string) => {line: number; column: number} | null;

function attributeText(name: string, value: JsonValue, indent: string): string {
  if (value === true) return name;
  if (typeof value === "string" && !/["\\\n\r{}<>&]/u.test(value)) return `${name}="${value}"`;
  return `${name}={${printValue(value, indent)}}`;
}

function lineIndent(text: string, offset: number): string {
  const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
  return /^[ \t]*/u.exec(text.slice(lineStart))![0];
}

function same(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function shape(nodes: readonly StudioNode[], parent: string | null, out: Map<string, string>) {
  nodes.forEach((node, index) => {
    out.set(node.id, `${parent ?? ""}/${index}/${node.type}`);
    shape(node.children, node.id, out);
  });
}

function index(nodes: readonly StudioNode[], out: Map<string, StudioNode>) {
  for (const node of nodes) {
    out.set(node.id, node);
    index(node.children, out);
  }
}

type Splice = {start: number; end: number; text: string};

/**
 * The file with `after`'s changes to `before` written in place, or why not.
 * Only the attributes that change are touched.
 */
export function sourceEdits(text: string, before: StudioDocument, after: StudioDocument, locate: Locate): SourceEdit | Refusal {
  const shapeBefore = new Map<string, string>();
  const shapeAfter = new Map<string, string>();
  shape(before.nodes, null, shapeBefore);
  shape(after.nodes, null, shapeAfter);
  if (shapeBefore.size !== shapeAfter.size) return {reason: "structure"};
  for (const [id, where] of shapeBefore) if (shapeAfter.get(id) !== where) return {reason: "structure", nodeId: id};
  if (!same(before.scene as unknown as JsonValue, after.scene as unknown as JsonValue)) return {reason: "structure"};
  const nodesBefore = new Map<string, StudioNode>();
  const nodesAfter = new Map<string, StudioNode>();
  index(before.nodes, nodesBefore);
  index(after.nodes, nodesAfter);
  const splices: Splice[] = [];
  let changed = 0;
  for (const [id, old] of nodesBefore) {
    const next = nodesAfter.get(id)!;
    if (next.props === old.props) continue;
    const keys = [...new Set([...Object.keys(old.props), ...Object.keys(next.props)])].filter((key) => !same(old.props[key], next.props[key]));
    if (keys.length === 0) continue;
    const where = locate(id);
    if (!where) return {reason: "generated", nodeId: id};
    const start = offsetAt(text, where.line, where.column);
    const element = start < 0 ? null : elementAt(text, start);
    if (!element || element.tag !== next.type) return {reason: "generated", nodeId: id};
    const line = where.line;
    if (element.attributes.some((attribute) => attribute.kind === "spread")) return {reason: "code", nodeId: id, prop: keys[0]!, line};
    const indent = `${lineIndent(text, element.start)}  `;
    const own = (name: string) => element.attributes.find((attribute) => attribute.name === name);
    for (const key of keys) {
      if (!inPlaceProps.has(key)) return {reason: "unsupported", nodeId: id, prop: key, line};
      if (key === "style") {
        const splice = styleSplice(text, element, next.props, indent, line, id);
        if ("reason" in splice) return splice;
        splices.push(...splice.splices);
        continue;
      }
      const attribute = own(key);
      const value = next.props[key];
      if (attribute && attribute.kind !== "literal") return {reason: "code", nodeId: id, prop: key, line};
      if (attribute) {
        // A flag written bare (`wrap`) or a value, replaced; gone: removed with the space before it.
        if (value === undefined || value === false && attribute.source === "") splices.push(removal(text, attribute));
        else splices.push({start: attribute.start, end: attribute.end, text: attributeText(key, value, indent)});
      } else if (value !== undefined) {
        if ((key === "position" || key === "size") && geometryAttributes.some((name) => own(name))) return {reason: "code", nodeId: id, prop: key, line};
        splices.push(insertion(text, element, attributeText(key, value, indent)));
      }
    }
    changed += 1;
  }
  if (changed === 0) return {text, nodes: 0};
  // Later offsets first, so earlier ones stay right.
  splices.sort((a, b) => b.start - a.start);
  for (let at = 1; at < splices.length; at += 1) if (splices[at]!.end > splices[at - 1]!.start) return {reason: "structure"};
  let result = text;
  for (const splice of splices) result = result.slice(0, splice.start) + splice.text + result.slice(splice.end);
  return {text: result, nodes: changed};
}

function removal(text: string, attribute: JsxAttribute): Splice {
  let start = attribute.start;
  while (start > 0 && (text[start - 1] === " " || text[start - 1] === "\t")) start -= 1;
  // Alone on its line: the line goes.
  if (text[start - 1] === "\n" && (text[attribute.end] === "\n" || text.startsWith("\r\n", attribute.end))) {
    return {start, end: attribute.end + (text[attribute.end] === "\n" ? 1 : 2), text: ""};
  }
  return {start, end: attribute.end, text: ""};
}

function insertion(text: string, element: JsxElement, attribute: string): Splice {
  // After the last attribute (or the tag), before any space and the closing `>` / `/>`.
  let at = element.close;
  while (at > element.start && /\s/u.test(text[at - 1]!)) at -= 1;
  return {start: at, end: at, text: ` ${attribute}`};
}

/**
 * A changed look: written back into a literal `style` (as the SDK's
 * shorthands) or a literal `appearance` (canonical names), whichever the
 * element uses; both, or either as code, is the file's to change.
 */
function styleSplice(text: string, element: JsxElement, after: Props, indent: string, line: number, nodeId: string): {splices: Splice[]} | Refusal {
  const style = element.attributes.find((attribute) => attribute.name === "style");
  const appearance = element.attributes.find((attribute) => attribute.name === "appearance");
  if ((style && style.kind !== "literal") || (appearance && appearance.kind !== "literal") || (style && appearance)) {
    return {reason: "code", nodeId, prop: "style", line};
  }
  const next = record(after.style) ?? {};
  const empty = Object.keys(next).length === 0;
  if (appearance) {
    return {splices: [empty ? removal(text, appearance) : {start: appearance.start, end: appearance.end, text: `appearance={${printValue(next, indent)}}`}]};
  }
  if (style) return {splices: [empty ? removal(text, style) : {start: style.start, end: style.end, text: `style={${printValue(styleShorthand(next), indent)}}`}]};
  return {splices: empty ? [] : [insertion(text, element, `style={${printValue(styleShorthand(next), indent)}}`)]};
}
