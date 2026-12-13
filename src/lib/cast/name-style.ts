import type {CharacterDocument, NameStyle} from "../project/types.ts";
import {mapNode, record, str, walk, type JsonValue, type Props, type StudioDocument} from "../screens/model.ts";
import {isEffectColor, maxFauxBold, maxFauxItalic, maxOutlineSize, maxShadowBlur} from "../screens/text-effects.ts";
import type {CastIssue} from "./character.ts";

// A character's nameStyle (character.schema.json): how the HUD's Speaker
// label draws its name, and the name plate the HUD shows behind it. Each
// field overrides only that part of the label's own look; the effects take
// the same forms as a Text's props (text-effects.ts). The character's plain
// nameColor (the engine reads both; story-reference.md) is drawn unless
// nameStyle.color is set, which wins; the Cast writes nameStyle.color once
// the author changes the colour.
//
// No React or app imports so node can run it in tests.

/** The colour the name is drawn in: nameStyle.color, else nameColor. */
export function nameColorOf(doc: CharacterDocument | null | undefined): string | undefined {
  const color = doc?.nameStyle?.color;
  if (typeof color === "string" && color) return color;
  return typeof doc?.nameColor === "string" && doc.nameColor ? doc.nameColor : undefined;
}

export type NameStyleChange = {[K in keyof NameStyle]?: NameStyle[K] | undefined};

/**
 * Sets (or, with undefined, removes) nameStyle fields. Changing the colour
 * moves it from nameColor into nameStyle; an empty nameStyle is removed. The
 * key goes where nameColor was, else after the aliases.
 */
export function updateNameStyle(doc: CharacterDocument, change: NameStyleChange): CharacterDocument {
  const style: NameStyle = {...(doc.nameStyle ?? {})};
  for (const [key, value] of Object.entries(change)) {
    if (value === undefined) delete style[key];
    else style[key] = value;
  }
  const moveColor = Object.hasOwn(change, "color");
  const entries: [string, unknown][] = [];
  let placed = false;
  const place = () => {
    if (!placed && Object.keys(style).length > 0) entries.push(["nameStyle", style]);
    placed = true;
  };
  for (const [key, value] of Object.entries(doc)) {
    if (value === undefined) continue;
    if (key === "nameStyle") {
      place();
      continue;
    }
    if (key === "nameColor") {
      if (moveColor) {
        place();
        continue;
      }
      entries.push([key, value]);
      if (!doc.nameStyle) place();
      continue;
    }
    entries.push([key, value]);
    if (key === "aliases" && doc.nameStyle === undefined && doc.nameColor === undefined) place();
  }
  place();
  return Object.fromEntries(entries) as CharacterDocument;
}

/** The colour written for a picked colour: upper-case, opaque alpha dropped. */
export function normalizeColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const hex = `#${value.replace(/^#/u, "").toUpperCase()}`;
  if (!/^#(?:[0-9A-F]{6}|[0-9A-F]{8})$/u.test(hex)) return undefined;
  return hex.length === 9 && hex.endsWith("FF") ? hex.slice(0, 7) : hex;
}

/** The Text props a name style puts on the HUD's Speaker label (only what it sets). */
export function nameStyleProps(style: NameStyle | undefined, nameColor?: string): Props {
  const props: Props = {};
  const color = typeof style?.color === "string" ? style.color : nameColor;
  if (color) props.style = {textColor: color};
  if (!style) return props;
  if (Array.isArray(style.gradient)) props.textGradient = style.gradient as JsonValue;
  if (typeof style.outlineColor === "string") props.outlineColor = style.outlineColor;
  if (typeof style.outlineSize === "number") props.outlineSize = style.outlineSize;
  if (style.shadow && typeof style.shadow === "object") props.textShadow = style.shadow as unknown as JsonValue;
  if (typeof style.font === "string" && style.font) props.font = style.font;
  if (style.bold !== undefined) props.bold = style.bold;
  if (style.italic !== undefined) props.italic = style.italic;
  return props;
}

/** A HUD with the character's style on its Speaker label(s), as the Player draws its line. */
export function applySpeakerStyle(doc: StudioDocument, style: NameStyle | undefined, nameColor?: string): StudioDocument {
  const extra = nameStyleProps(style, nameColor);
  if (Object.keys(extra).length === 0) return doc;
  const ids: string[] = [];
  walk(doc.nodes, (node) => {
    if (node.props.name === "Speaker") ids.push(node.id);
  });
  let nodes = doc.nodes;
  for (const id of ids) {
    nodes = mapNode(nodes, id, (node) => {
      // keepColor (engine d707182f): the label keeps the screen's colour and gradient; outline, shadow, font and plate still apply.
      const kept = node.props.keepColor === true;
      const {style: _style, textGradient: _gradient, ...rest} = extra;
      const applied = kept ? rest : extra;
      const own = (node.props.style ?? {}) as Record<string, JsonValue>;
      const ownStyle = extra.style && !kept ? {...own, ...(extra.style as Record<string, JsonValue>)} : node.props.style;
      return {...node, props: {...node.props, ...applied, style: ownStyle}};
    });
  }
  return nodes === doc.nodes ? doc : {...doc, nodes};
}

/** Whether the HUD shows a character's own plate (an Image bound to dialogue.speakerPlate). */
export function showsSpeakerPlate(doc: StudioDocument): boolean {
  let found = false;
  walk(doc.nodes, (node) => {
    const path = record(node.props.bind)?.path;
    if ((typeof path === "string" ? path : str(record(path)?.path)) === "dialogue.speakerPlate") found = true;
  });
  return found;
}

// Validation (as the SDK checks it) ----------------------------------------------------

export function validateNameStyle(style: unknown, fileExists: (rel: string) => boolean, isSafePath: (path: string) => boolean): CastIssue[] {
  const issues: CastIssue[] = [];
  if (style === undefined) return issues;
  const invalid = (field: string) => issues.push({severity: "error", key: "issue.nameStyleValue", values: {field}, field: "nameStyle"});
  if (style === null || typeof style !== "object" || Array.isArray(style)) {
    invalid("nameStyle");
    return issues;
  }
  const value = style as Record<string, unknown>;
  const color = (item: unknown) => {
    if (item !== undefined && !isEffectColor(item)) issues.push({severity: "error", key: "issue.colorPattern", values: {value: String(item)}, field: "nameStyle"});
  };
  const range = (field: string, item: unknown, min: number, max: number) => {
    if (item === undefined) return;
    if (typeof item !== "number" || !Number.isFinite(item)) invalid(field);
    else if (item < min || item > max) issues.push({severity: "error", key: "issue.nameStyleRange", values: {field, min, max, value: item}, field: "nameStyle"});
  };
  color(value.color);
  color(value.outlineColor);
  range("outlineSize", value.outlineSize, 0, maxOutlineSize);
  if (value.gradient !== undefined) {
    const gradient = value.gradient;
    if (!Array.isArray(gradient) || gradient.length < 2 || gradient.length > 3) invalid("gradient");
    else {
      color(gradient[0]);
      color(gradient[1]);
      if (gradient.length === 3 && gradient[2] !== "vertical" && gradient[2] !== "horizontal") invalid("gradient");
    }
  }
  if (value.shadow !== undefined) {
    const shadow = value.shadow;
    if (!shadow || typeof shadow !== "object" || Array.isArray(shadow) || (shadow as {color?: unknown}).color === undefined) invalid("shadow");
    else {
      const item = shadow as Record<string, unknown>;
      color(item.color);
      for (const axis of ["x", "y"]) if (item[axis] !== undefined && (typeof item[axis] !== "number" || !Number.isFinite(item[axis]))) invalid(`shadow.${axis}`);
      range("shadow.blur", item.blur, 0, maxShadowBlur);
    }
  }
  if (value.bold !== undefined && typeof value.bold !== "boolean") range("bold", value.bold, 0, maxFauxBold);
  if (value.italic !== undefined && typeof value.italic !== "boolean") range("italic", value.italic, -maxFauxItalic, maxFauxItalic);
  for (const [field, missing] of [["font", "issue.nameFontNotFound"], ["plate", "issue.plateNotFound"]] as const) {
    const path = value[field];
    if (path === undefined) continue;
    if (typeof path !== "string" || !path) invalid(field);
    else if (!isSafePath(path)) issues.push({severity: "error", key: "issue.unsafePath", values: {path}, field: "nameStyle"});
    else if (!fileExists(path)) issues.push({severity: "error", key: missing, values: {path}, field: "nameStyle"});
  }
  return issues;
}
