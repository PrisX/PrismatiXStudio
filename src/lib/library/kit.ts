// Building blocks for the preset library's screens: a layout context that
// scales a 1920x1080 design to the project's resolution, and terse node
// constructors that write the same props the Screens editor writes.
//
// No React or app imports: node runs the presets to check them in the Player.

import {newId, type JsonValue, type NodeType, type Props, type StudioDocument, type StudioNode} from "../screens/model.ts";
import type {Art, Skin, Style} from "./styles.ts";
import {fitTypes} from "../screens/text-fit.ts";

export type Lang = "zh" | "zhCN" | "en" | "ja";

export interface Ctx {
  /** Project resolution. */
  w: number;
  h: number;
  /** Design scale: 1 at 1920x1080. */
  k: number;
  lang: Lang;
  /** The game's name, for title screens and splashes. */
  game: string;
}

export function makeCtx(width: number, height: number, locale: string, game: string): Ctx {
  const language = locale.toLowerCase();
  // Simplified Chinese (zh-CN, zh-SG, zh-Hans) has its own column; other Chinese is Traditional.
  const lang: Lang = language.startsWith("ja") ? "ja" : /^zh-(cn|sg|hans)/u.test(language) ? "zhCN" : language.startsWith("zh") ? "zh" : "en";
  return {w: width, h: height, k: Math.min(width / 1920, height / 1080), lang, game};
}

/** A design length (1920x1080 pixels) at the project's scale. */
export const px = (ctx: Ctx, value: number) => Math.round(value * ctx.k);
/** A design font size, never below 10. */
export const fs = (ctx: Ctx, value: number) => Math.max(10, Math.round(value * ctx.k));

/** Picks the text for the project's language. */
export function say(ctx: Ctx, text: {zh: string; zhCN: string; en: string; ja?: string}): string {
  return ctx.lang === "ja" ? text.ja ?? text.zh : ctx.lang === "zhCN" ? text.zhCN : ctx.lang === "zh" ? text.zh : text.en;
}

export const node = (type: NodeType, props: Props, children: StudioNode[] = []): StudioNode => ({id: newId(), type, props, children});
export const act = (id: string, args: Record<string, JsonValue> = {}): JsonValue => ({id, arguments: args});

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** position/size props from a rectangle already in project pixels. */
export const at = (rect: Rect): Props => ({position: [Math.round(rect.x), Math.round(rect.y)], size: [Math.round(rect.w), Math.round(rect.h)]});

/** A rectangle given in design pixels, scaled. */
export const box = (ctx: Ctx, x: number, y: number, w: number, h: number): Rect => ({x: px(ctx, x), y: px(ctx, y), w: px(ctx, w), h: px(ctx, h)});

export interface Surface {
  backgroundColor?: string;
  gradientColor?: string;
  gradientDirection?: "vertical" | "horizontal";
  cornerRadius?: number;
  borderWidth?: number;
  borderColor?: string;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetY?: number;
  hoverBackgroundColor?: string;
  hoverBorderColor?: string;
  hoverTextColor?: string;
  textColor?: string;
}

/** A surface with its lengths scaled (radius, border, shadow). */
export function surface(ctx: Ctx, value: Surface): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined) continue;
    if (key === "cornerRadius" || key === "shadowBlur" || key === "shadowOffsetY") out[key] = px(ctx, item as number);
    else if (key === "borderWidth") out[key] = Math.max(1, px(ctx, item as number));
    else out[key] = item as JsonValue;
  }
  if (out.shadowColor !== undefined && out.shadowOffsetX === undefined) out.shadowOffsetX = 0;
  return out;
}

export function group(name: string, rect: Rect | "fill", style?: Record<string, JsonValue>, children: StudioNode[] = [], extra: Props = {}): StudioNode {
  return node("Group", {name, ...(rect === "fill" ? {fill: true} : at(rect)), ...(style ? {style} : {}), ...extra}, children);
}

/**
 * A group whose children sit one after another (down for "v", across for
 * "h") at fixed positions. Unlike VBox/HBox the Player keeps every child at
 * exactly its authored size, so a menu looks the same at every resolution.
 */
export function stack(name: string, position: [number, number], size: [number, number], axis: "v" | "h", gap: number, children: StudioNode[], extra: Props = {}): StudioNode {
  let offset = 0;
  const placed = children.map((child) => {
    const childSize = (child.props.size as [number, number] | undefined) ?? [0, 0];
    const at: [number, number] = axis === "v" ? [0, offset] : [offset, 0];
    offset += (axis === "v" ? childSize[1] : childSize[0]) + gap;
    return {...child, props: {...child.props, position: at}};
  });
  return node("Group", {name, position: [Math.round(position[0]), Math.round(position[1])], size: [Math.round(size[0]), Math.round(size[1])], ...extra}, placed);
}

export function fillColor(name: string, color: string): StudioNode {
  return node("ColorRect", {name, fill: true, color});
}

export interface TextOptions {
  size: number;
  color: string;
  align?: "Left" | "Center" | "Right";
  valign?: "Top" | "Center" | "Bottom";
  wrap?: boolean;
  bind?: Record<string, string>;
  visibleWhen?: string;
  /** A project font file (the theme font otherwise). */
  font?: string;
  /** Extra design pixels between characters (one line only). */
  spacing?: number;
  /** An outline in design pixels, to keep text readable over a scene. */
  outline?: [number, string];
  /** RichTextLabel with vertical (top-to-bottom, right-to-left) lines. */
  vertical?: boolean;
  extra?: Props;
}

export function text(ctx: Ctx, name: string, rect: Rect, value: string, options: TextOptions): StudioNode {
  return node(options.vertical ? "RichTextLabel" : "Text", {
    name, ...at(rect), ...(value ? {text: value} : {}), fontSize: fs(ctx, options.size), style: {textColor: options.color},
    ...(options.font ? {font: options.font} : {}),
    ...(options.spacing ? {letterSpacing: px(ctx, options.spacing)} : {}),
    ...(options.outline ? {outlineSize: Math.max(1, px(ctx, options.outline[0])), outlineColor: options.outline[1]} : {}),
    ...(options.vertical ? {vertical: true} : {}),
    ...(options.align && options.align !== "Left" ? {horizontalAlignment: options.align} : {}),
    ...(options.valign && options.valign !== "Top" ? {verticalAlignment: options.valign} : {}),
    ...(options.wrap ? {wrap: true} : {}),
    ...(options.bind ? {bind: options.bind} : {}),
    ...(options.visibleWhen ? {visibleWhen: options.visibleWhen} : {}),
    ...options.extra,
  });
}

export interface ButtonLook {
  surface: Surface;
  size: number;
  align?: "Left" | "Center";
  font?: string;
}

export function button(ctx: Ctx, name: string, rect: Rect, label: string, action: JsonValue, look: ButtonLook, extra: Props = {}): StudioNode {
  return node("Button", {
    name, ...at(rect), text: label, fontSize: fs(ctx, look.size), ...(look.font ? {font: look.font} : {}), style: surface(ctx, look.surface), action, focusMode: "All",
    ...(look.align === "Left" ? {horizontalAlignment: "Left"} : {}),
    ...extra,
  });
}

/** A show transition with its slide offset scaled. */
export function show(ctx: Ctx, seconds: number, options: {x?: number; y?: number; delay?: number; scale?: number; ease?: "quad" | "linear" | "cubic" | "back"; wipe?: string; fade?: boolean} = {}): JsonValue {
  return {
    seconds,
    offset: [px(ctx, options.x ?? 0), px(ctx, options.y ?? 0)],
    ...(options.ease ? {ease: options.ease} : {}),
    ...(options.delay ? {delay: options.delay} : {}),
    ...(options.scale !== undefined ? {scale: options.scale} : {}),
    ...(options.wipe ? {wipe: options.wipe} : {}),
    ...(options.fade === false ? {fade: false} : {}),
  };
}

export function screenDocument(name: string, ctx: Ctx, rootName: string, children: StudioNode[], extra?: Record<string, JsonValue>): StudioDocument {
  return {
    format: "PrismatiXStudioLayout",
    schemaRevision: 1,
    scene: {kind: "scene", name, width: ctx.w, height: ctx.h, ...(extra ? {extra} : {})},
    nodes: [node("Group", {name: rootName, fill: true}, withTextFit(children))],
  };
}

/** The Story's lines keep their size: a typewriter draws them, and the window is made for them. */
const storyText = new Set(["dialogue.text", "nvl.text"]);

/**
 * Text that fits its box (engine dff69300), as the Player's stock screens do:
 * a label or caption too long in a language shrinks to 70% of its size (not
 * under 12 px), then ends with "…"; a button's caption stays on one line.
 * Not the Story's lines, nor text that already says how it fits.
 */
export function withTextFit(nodes: StudioNode[]): StudioNode[] {
  return nodes.map((item) => {
    const children = item.children.length > 0 ? withTextFit(item.children) : item.children;
    const props = item.props;
    const bound = props.bind && typeof props.bind === "object" && !Array.isArray(props.bind) ? (props.bind as Record<string, JsonValue>).text : undefined;
    const path = typeof bound === "string" ? bound : bound && typeof bound === "object" && !Array.isArray(bound) && typeof bound.path === "string" ? bound.path : undefined;
    const button = item.type === "Button" || item.type === "TextureButton";
    // A label the Player fills by its name (Speaker, ChapterNotice) has no text of its own; a button without a caption has nothing to fit.
    const shown = !button || typeof props.text === "string" && props.text !== "" || path !== undefined || typeof props.textKey === "string" || typeof props.template === "string";
    if (!fitTypes.has(item.type) || !shown || (path && storyText.has(path)) || item.props.name === "Dialogue" || item.props.name === "NVLText" ||
      props.minFontSize !== undefined || props.textOverflow !== undefined || props.maxLines !== undefined) return children === item.children ? item : {...item, children};
    const size = typeof props.fontSize === "number" ? props.fontSize : 18;
    const least = Math.max(12, Math.round(size * 0.7));
    return {...item, children, props: {...props, ...(least < size ? {minFontSize: least} : {}), textOverflow: "ellipsis", ...(button && props.wrap !== true ? {maxLines: 1} : {})}};
  });
}

/** Colour with its alpha replaced (`#RRGGBB` or `#RRGGBBAA` in, `#RRGGBBAA` out). */
export function alpha(color: string, value: number): string {
  const hex = color.replace("#", "").slice(0, 6);
  return `#${hex}${Math.round(Math.min(1, Math.max(0, value)) * 255).toString(16).padStart(2, "0").toUpperCase()}`;
}

// The library's art ------------------------------------------------------------------

/** Where a style's images go in a project. */
export const libraryFolder = "Content/UI/Library";
export const artPath = (style: Style, file: string) => `${libraryFolder}/${style.skin}/${file}`;

/** Nine-slice props for an image of the style at the project's scale. */
function sliceProps(ctx: Ctx, art: Art): Props {
  if (!art.slice) return {};
  return {slice: art.slice, sliceScale: Math.round((ctx.k / art.scale) * 10000) / 10000, ...(art.center === false ? {sliceCenter: false} : {})};
}

/** One of the style's images in `rect` (nine-sliced when the art says so); it ignores the pointer. */
export function picture(ctx: Ctx, style: Style, name: string, art: Art, rect: Rect, extra: Props = {}): StudioNode {
  return node("Image", {
    name, ...at(rect), path: artPath(style, art.file), ...(art.slice ? sliceProps(ctx, art) : {scaleMode: "Stretch"}), mouseFilter: "Ignore", ...extra,
  });
}

/** `art` at its own design size, scaled, with its top-left at (x, y) in project pixels. */
export function ornament(ctx: Ctx, style: Style, name: string, art: Art, x: number, y: number, extra: Props = {}, size = 1): StudioNode {
  return picture(ctx, style, name, art, {x, y, w: px(ctx, art.w * size), h: px(ctx, art.h * size)}, extra);
}

export interface SkinLook {
  skin: Skin;
  /** Caption size in design pixels. */
  size: number;
  color: string;
  hover?: string;
  font?: string;
  align?: "Left" | "Center" | "Right";
}

/** A button drawn with the style's state images; the caption changes colour under the pointer. */
export function skinButton(ctx: Ctx, style: Style, name: string, rect: Rect, label: string, action: JsonValue, look: SkinLook, extra: Props = {}): StudioNode {
  const pressed = look.skin.pressed ?? look.skin.hover;
  return node("TextureButton", {
    name, ...at(rect), ...(label ? {text: label} : {}), fontSize: fs(ctx, look.size), ...(look.font ? {font: look.font} : {}),
    normalPath: artPath(style, look.skin.normal.file), hoverPath: artPath(style, look.skin.hover.file), pressedPath: artPath(style, pressed.file),
    ...sliceProps(ctx, look.skin.hover.slice ? look.skin.hover : look.skin.normal),
    style: {textColor: look.color, hoverTextColor: look.hover ?? look.color},
    ...(look.align && look.align !== "Center" ? {horizontalAlignment: look.align} : {}),
    action, focusMode: "All", ...extra,
  });
}

/** Every library file a set of nodes uses (images and fonts), by project path. */
export function usedFiles(nodes: readonly StudioNode[]): string[] {
  const found = new Set<string>();
  const visit = (value: JsonValue | undefined) => {
    if (typeof value === "string") {
      if (value.startsWith(`${libraryFolder}/`) || value.startsWith("Content/Fonts/")) found.add(value);
    } else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === "object") Object.values(value).forEach(visit);
  };
  const walkNodes = (list: readonly StudioNode[]) => {
    for (const item of list) {
      Object.values(item.props).forEach(visit);
      walkNodes(item.children);
    }
  };
  walkNodes(nodes);
  return [...found].sort();
}

export const look = (surface: Surface, size: number, align?: "Left" | "Center", font?: string): ButtonLook => ({surface, size, align, font});
