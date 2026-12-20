// Studio layout -> Content/UI/<Name>.tsx. The output is the TSX a careful
// author would write: the SDK's typed components, `actions` builders, the
// `style` shorthands, `skin` for state images, one prop group per line.

import {actionBuilder, type UiActionValue} from "./actions.ts";
import {
  generatedHeader, paddingSides, record, type JsonValue, type Props, type StudioDocument, type StudioNode,
} from "./model.ts";

export interface GeneratedScreen {
  text: string;
  /** Studio node id -> 1-based line of its opening tag. */
  lines: Map<string, number>;
}

const identifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/u;

function key(name: string) {
  return identifier.test(name) ? name : JSON.stringify(name);
}

/** A JS literal; short values stay on one line, long arrays/objects break. */
export function printValue(value: JsonValue | undefined, indent = "", width = 96): string {
  if (value === undefined) return "undefined";
  if (value === null || typeof value !== "object") return typeof value === "string" ? JSON.stringify(value) : String(value);
  const inline = Array.isArray(value)
    ? `[${value.map((item) => printValue(item, indent, Infinity)).join(", ")}]`
    : `{${Object.entries(value).filter(([, item]) => item !== undefined).map(([name, item]) => `${key(name)}: ${printValue(item, indent, Infinity)}`).join(", ")}}`;
  if (inline.length + indent.length <= width) return inline;
  const inner = `${indent}  `;
  if (Array.isArray(value)) return `[\n${value.map((item) => `${inner}${printValue(item, inner, width)},`).join("\n")}\n${indent}]`;
  return `{\n${Object.entries(value).filter(([, item]) => item !== undefined).map(([name, item]) => `${inner}${key(name)}: ${printValue(item, inner, width)},`).join("\n")}\n${indent}}`;
}

/** A JSX attribute: `name="text"`, `flag`, or `name={expression}`. */
function attribute(name: string, value: JsonValue | undefined, indent: string, expression?: string): string | null {
  if (value === undefined && expression === undefined) return null;
  if (expression !== undefined) return `${name}={${expression}}`;
  if (value === true) return name;
  // JSX attribute strings neither unescape backslashes nor keep entities literal.
  if (typeof value === "string" && !/["\\\n\r{}<>&]/u.test(value)) return `${name}="${value}"`;
  if (value !== null && typeof value === "object") {
    const printed = printValue(value, indent);
    return `${name}={${printed}}`;
  }
  return `${name}={${printValue(value, indent)}}`;
}

// Appearance -> the `style` shorthands the SDK documents.
export function styleShorthand(style: Record<string, JsonValue>): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  const rest = {...style};
  const take = (name: string) => {
    const value = rest[name];
    delete rest[name];
    return value;
  };
  const background = rest.backgroundColor;
  const gradient = rest.gradientColor;
  const direction = rest.gradientDirection;
  if (typeof gradient === "string" && typeof background === "string") {
    take("backgroundColor");
    take("gradientColor");
    if (direction === "horizontal" || direction === "vertical") {
      take("gradientDirection");
      out.gradient = [background, gradient, direction];
    } else out.gradient = [background, gradient];
  } else if (background !== undefined) out.background = take("backgroundColor")!;
  if (rest.textColor !== undefined) out.color = take("textColor")!;
  if (typeof rest.cornerRadius === "number") out.radius = take("cornerRadius")!;
  if (typeof rest.borderWidth === "number" && typeof rest.borderColor === "string") out.border = [take("borderWidth")!, take("borderColor")!];
  if (typeof rest.shadowColor === "string" && typeof rest.shadowBlur === "number" && typeof rest.shadowOffsetX === "number" && typeof rest.shadowOffsetY === "number") {
    const shadow: Record<string, JsonValue> = {color: take("shadowColor")!};
    const blur = take("shadowBlur") as number;
    const x = take("shadowOffsetX") as number;
    const y = take("shadowOffsetY") as number;
    if (blur !== 12) shadow.blur = blur;
    if (x !== 0) shadow.x = x;
    if (y !== 4) shadow.y = y;
    out.shadow = shadow;
  }
  if (rest.hoverBackgroundColor !== undefined) out.hoverBackground = take("hoverBackgroundColor")!;
  // pressedBorderColor, pressedTextColor, disabledBorderColor and disabledTextColor go as they are (below).
  if (rest.pressedBackgroundColor !== undefined) out.pressedBackground = take("pressedBackgroundColor")!;
  if (rest.disabledBackgroundColor !== undefined) out.disabledBackground = take("disabledBackgroundColor")!;
  if (rest.focusColor !== undefined) out.focus = take("focusColor")!;
  if (rest.styleToken !== undefined) out.token = take("styleToken")!;
  for (const [name, value] of Object.entries(rest)) if (value !== undefined) out[name] = value;
  return out;
}

// State images -> `skin` when they follow <stem>-<state><ext>.
export function skinFor(props: Props): {skin?: JsonValue; paths: Props} {
  const paths: Props = {normalPath: props.normalPath, hoverPath: props.hoverPath, pressedPath: props.pressedPath, disabledPath: props.disabledPath};
  const normal = typeof props.normalPath === "string" ? /^(.*)-normal(\.[A-Za-z0-9]+)$/u.exec(props.normalPath) : null;
  if (!normal) return {paths};
  const [, stem, extension] = normal as unknown as [string, string, string];
  const state = (name: string) => `${stem}-${name}${extension}`;
  const states: string[] = [];
  if (props.hoverPath === state("hover")) states.push("hover");
  if (props.pressedPath === state("pressed")) states.push("pressed");
  if (props.disabledPath === state("disabled")) states.push("disabled");
  const hover = states.includes("hover") ? state("hover") : undefined;
  const derived: Props = {
    normalPath: state("normal"),
    hoverPath: hover,
    pressedPath: states.includes("pressed") ? state("pressed") : hover,
    disabledPath: states.includes("disabled") ? state("disabled") : undefined,
  };
  // The skin may not add a state the button does not have.
  for (const name of ["hoverPath", "pressedPath", "disabledPath"]) if (derived[name] !== undefined && props[name] === undefined) return {paths};
  const remaining: Props = {};
  let derivedCount = 0;
  for (const name of Object.keys(paths)) {
    if (paths[name] === undefined) continue;
    if (paths[name] === derived[name]) derivedCount += 1;
    else remaining[name] = paths[name];
  }
  if (derivedCount < 2) return {paths};
  const skin: JsonValue = states.length === 1 && states[0] === "hover" && extension === ".png"
    ? stem
    : {base: stem, states, ...(extension === ".png" ? {} : {extension})};
  return {skin, paths: remaining};
}

function actionExpression(value: JsonValue | undefined, used: Set<string>): {expression?: string; value?: JsonValue} {
  const action = record(value) as unknown as UiActionValue | undefined;
  if (!action || typeof action.id !== "string") return {value};
  const builder = actionBuilder(action);
  if (builder) {
    used.add("actions");
    return {expression: builder};
  }
  const args = action.arguments ?? {};
  if (Object.keys(args).length === 0) return {value: action.id};
  return {value: {id: action.id, arguments: args}};
}

// Prop order: identity, geometry, content, text styling, look, behaviour,
// data, interaction, motion, accessibility, escape hatches.
const order = [
  "name", "id", "stableId", "key",
  "kind", "runtimeType",
  "fill", "anchor", "position", "size", "x", "y", "width", "height", "pivot", "margin", "align", "layout", "panel",
  "visible", "locked",
  "text", "textKey", "template", "markup", "placeholder", "path", "assetId", "region", "scaleMode", "lockAspectRatio", "opacity", "color",
  "skin", "normalPath", "hoverPath", "pressedPath", "disabledPath", "on", "off", "selected",
  "glyphs", "advance", "autoplay", "playing", "speed", "playhead",
  "items", "columns", "itemExtent", "gap", "overscan", "choiceLayout",
  "minimum", "maximum", "step", "value", "option", "onValue", "offValue", "checked",
  "railPath", "railHoverPath", "railPressedPath", "knobPath", "knobHoverPath", "knobPressedPath", "railHeight", "knobSize", "fillRailToValue",
  "bindingAction", "bindingPrompt", "unboundText", "bindingConflictText", "bindingConfirmText", "bindingLimitText", "wheelUpText", "wheelDownText", "wheelThreshold",
  "escapeCancelsBinding", "allowSharedBinding", "confirmSharedBinding", "deleteClearsBinding", "addCapturedBinding", "selectableBindingKeys",
  "font", "fontSize", "letterSpacing", "lineHeight", "keepColor", "wrap", "minFontSize", "textOverflow", "maxLines", "outlineSize", "outlineColor", "textShadow", "textGradient", "bold", "italic",
  "horizontalAlignment", "verticalAlignment", "contentPadding", "vertical", "verticalRows",
  "style",
  "action", "backdropPath", "backdropColor", "backdropAction", "backdropLabel",
  "bind", "visibleWhen", "enabledWhen",
  "focusMode", "mouseFilter", "modalCapture", "clipContent", "hoverSoundPath", "activateSoundPath",
  "showTransition", "hideTransition", "linearTransition", "stagger", "hoverScale", "itemShowTransition", "itemHoverScale", "showSound", "hideSound",
  "accessibilityLabel", "accessibilityRole", "accessibilityDescription", "accessibilityFocusOrder",
  "componentInstance", "componentSlot", "itemSource",
  "runtimeProperties",
];
// Props written together on one line.
const groups: string[][] = [
  ["fill", "anchor", "position", "size", "pivot", "margin", "align"],
  ["font", "fontSize", "letterSpacing", "lineHeight", "keepColor", "wrap", "outlineSize", "outlineColor"],
  ["minFontSize", "textOverflow", "maxLines"],
  ["textShadow", "textGradient", "bold", "italic"],
  ["horizontalAlignment", "verticalAlignment", "contentPadding"],
  ["minimum", "maximum", "step", "value"],
  ["items", "columns", "itemExtent", "gap", "overscan"],
];

function sortedEntries(props: Props): [string, JsonValue][] {
  const entries = Object.entries(props).filter((entry): entry is [string, JsonValue] => entry[1] !== undefined);
  const rank = (name: string) => {
    const index = order.indexOf(name);
    return index < 0 ? order.length : index;
  };
  return entries.sort((a, b) => rank(a[0]) - rank(b[0]));
}

function printNode(node: StudioNode, indent: string, out: string[], lines: Map<string, number>, used: Set<string>) {
  used.add(node.type);
  let props: Props = {...node.props};
  // Normalised forms -> idiomatic TSX.
  if (["TextureButton", "KeyBindingButton", "WheelBindingButton"].includes(node.type)) {
    const {skin, paths} = skinFor(props);
    props = {...props, normalPath: undefined, hoverPath: undefined, pressedPath: undefined, disabledPath: undefined, ...paths};
    if (skin !== undefined) props.skin = skin;
  }
  // Equal sides print as one number: contentPadding={12}.
  const padding = paddingSides(props.contentPadding);
  if (padding && padding.every((side) => side === padding[0])) props.contentPadding = padding[0];
  const expressions: Record<string, string> = {};
  for (const name of ["action", "backdropAction"]) {
    if (props[name] === undefined) continue;
    const result = actionExpression(props[name], used);
    if (result.expression) expressions[name] = result.expression;
    else props[name] = result.value;
  }
  const style = record(props.style);
  if (style) props.style = styleShorthand(style);

  const inner = `${indent}  `;
  const attributes = sortedEntries(props).map(([name, value]) => ({name, text: attribute(name, value, inner, expressions[name])}))
    .filter((item): item is {name: string; text: string} => item.text !== null);
  lines.set(node.id, out.length + 1);
  const close = node.children.length > 0 ? ">" : " />";
  const single = `${indent}<${node.type}${attributes.map((item) => ` ${item.text}`).join("")}${close}`;
  if (single.length <= 100 && !single.includes("\n") && attributes.length <= 4) out.push(single);
  else {
    const [first, ...rest] = attributes;
    const head = first && !first.text.includes("\n") ? `${indent}<${node.type} ${first.text}` : `${indent}<${node.type}`;
    out.push(head);
    const remaining = first && !first.text.includes("\n") ? rest : attributes;
    let buffer: string[] = [];
    let bufferGroup: string[] | null = null;
    const flush = () => {
      if (buffer.length > 0) out.push(`${inner}${buffer.join(" ")}`);
      buffer = [];
      bufferGroup = null;
    };
    for (const item of remaining) {
      const group = groups.find((list) => list.includes(item.name)) ?? null;
      const candidate = [...buffer, item.text].join(" ");
      if (group && group === bufferGroup && !item.text.includes("\n") && inner.length + candidate.length <= 100) {
        buffer.push(item.text);
        continue;
      }
      flush();
      if (item.text.includes("\n")) out.push(`${inner}${item.text}`);
      else {
        buffer = [item.text];
        bufferGroup = group;
      }
    }
    flush();
    out[out.length - 1] += close;
  }
  if (node.children.length > 0) {
    for (const child of node.children) printNode(child, inner, out, lines, used);
    out.push(`${indent}</${node.type}>`);
  }
}

export function generateTsx(document: StudioDocument, studioFileName: string): GeneratedScreen {
  const used = new Set<string>();
  const lines = new Map<string, number>();
  const body: string[] = [];
  const scene = document.scene;
  const root = scene.kind === "component" ? "Component" : "Scene";
  used.add(root);
  const sceneProps: Props = {name: scene.name, ...(scene.extra ?? {}), width: scene.width, height: scene.height};
  const sceneAttributes = sortedEntries(sceneProps).map(([name, value]) => attribute(name, value, "    ")).filter(Boolean) as string[];
  const sceneLine = `  <${root} ${sceneAttributes.join(" ")}>`;
  if (sceneLine.length <= 100 && !sceneLine.includes("\n")) body.push(sceneLine);
  else {
    body.push(`  <${root} ${sceneAttributes[0]}`);
    for (const item of sceneAttributes.slice(1)) body.push(`    ${item}`);
    body[body.length - 1] += ">";
  }
  // Lines before the body: header, import, blank, "export default (".
  const offset = 4 + body.length;
  const nodeLines: string[] = [];
  const localLines = new Map<string, number>();
  for (const node of document.nodes) printNode(node, "    ", nodeLines, localLines, used);
  body.push(...nodeLines);
  body.push(`  </${root}>`);

  const components = [...used].filter((name) => name !== "actions").sort();
  const names = [...components, ...(used.has("actions") ? ["actions"] : [])];
  const importLine = `import {${names.join(", ")}} from "@prisx/prismatix-authoring-sdk";`;
  const text = [
    generatedHeader(studioFileName),
    importLine,
    "",
    "export default (",
    ...body,
    ");",
    "",
  ].join("\n");
  for (const [id, line] of localLines) lines.set(id, line + offset);
  return {text, lines};
}
