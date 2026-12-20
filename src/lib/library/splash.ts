// Startup (splash) screens, written as Studio layouts. The PrismatiX one shows
// what `prismatix create` puts in every new project, which is now hand-owned
// TSX with the typed animation API (`animate={fadeIn(600)}`, `exit=`) and no
// Splash.studio.json. The two play the same (opacity 0 to 1 in 0.6 s, 1 to 0
// in 0.7 s, linear). The Studio previews and keeps such a TSX screen as code
// (lib/screens/files.ts usesAuthoredAnimation); installing this preset writes
// a new file beside it, never over it.

import type {JsonValue} from "../screens/model.ts";
import {node, ornament, picture, px, say, screenDocument, show, text, type Ctx} from "./kit.ts";
import type {StudioDocument, StudioNode} from "../screens/model.ts";
import {styles, type Style, type StyleId} from "./styles.ts";
import {word} from "./words.ts";

/** Where the logo images go in a project. */
export const prismatixLogo = {
  folder: "Content/UI/PrismatiX",
  /** The engine's logo (PrismatiXEngine/Resources/Branding), white wordmark on transparent. */
  path: "Content/UI/PrismatiX/PrismatiXEngine_Logo.png",
  notice: "Content/UI/PrismatiX/NOTICE.md",
  size: [1024, 320] as const,
};

// Fixed ids: the splash's enter/exit animation targets its Logo group.
const ids = {
  logo: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b11",
  enter: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b12",
  exit: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b13",
  enterTrack: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b14",
  exitTrack: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b15",
  enterState: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b16",
  exitState: "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b17",
  keys: ["5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b18", "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b19",
    "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b1a", "5b1f0c3e-7a4d-4e2a-9c1b-2f6d8e9a0b1b"],
};

/**
 * The `enter` and `exit` animations the Player plays on a startup screen
 * (`player.splashes` enterAnimation/exitAnimation): `target` fades in, then out.
 */
export function splashAnimations(target: string, enterSeconds = 0.6, exitSeconds = 0.7): JsonValue {
  const track = (id: string, keys: [string, number, number, string][]) => ({
    id, nodeId: target, property: "opacity",
    keys: keys.map(([key, time, value, easing]) => ({id: key, time, value, easing, interpolation: "linear"})),
  });
  return {
    clips: [
      {id: ids.enter, name: "enter", duration: enterSeconds, loop: false,
        tracks: [track(ids.enterTrack, [[ids.keys[0]!, 0, 0, "easeOut"], [ids.keys[1]!, enterSeconds, 1, "linear"]])]},
      {id: ids.exit, name: "exit", duration: exitSeconds, loop: false,
        tracks: [track(ids.exitTrack, [[ids.keys[2]!, 0, 1, "easeIn"], [ids.keys[3]!, exitSeconds, 0, "linear"]])]},
    ],
    stateMachine: {
      entryStateId: ids.enterState, parameters: [], transitions: [],
      states: [
        {id: ids.enterState, name: "enter", clipId: ids.enter, position: {x: 0, y: 0}},
        {id: ids.exitState, name: "exit", clipId: ids.exit, position: {x: 240, y: 0}},
      ],
    },
  };
}

/** The `player.splashes` entry that shows a splash route's screen. */
export function splashEntry(source: string, minimumDuration = 2.8): Record<string, JsonValue> {
  return {scene: source, minimumDuration, skippable: true, skipAllowedAfter: 0.4};
}

/**
 * The PrismatiX Engine logo centred on pure black, fading in and out: the
 * same screen `prismatix create` puts in new projects.
 */
export function prismatixSplash(ctx: Ctx): StudioDocument {
  const w = px(ctx, prismatixLogo.size[0]);
  const h = px(ctx, prismatixLogo.size[1]);
  const children = [
    node("Image", {
      name: "LogoImage", path: prismatixLogo.path,
      position: [Math.round((ctx.w - w) / 2), Math.round((ctx.h - h) / 2)], size: [w, h], scaleMode: "Fit",
    }),
  ];
  const logo = node("Group", {name: "Logo", id: ids.logo, fill: true}, children);
  const doc = screenDocument("Splash", ctx, "SplashRoot", [node("ColorRect", {name: "Backdrop", fill: true, color: "#000000FF"}), logo],
    {animations: splashAnimations(ids.logo)});
  return doc;
}

/** Each startup screen's own animation ids (the first block of the template ids). */
const splashIds: Record<"studio" | "notice", Record<StyleId, string>> = {
  studio: {washi: "6c2a1d4f", pastel: "6c2a1d50", nocturne: "6c2a1d51"},
  notice: {washi: "7d3b2e5a", pastel: "7d3b2e5b", nocturne: "7d3b2e5c"},
};

function splashDocument(ctx: Ctx, name: string, prefix: string, _style: Style, behind: StudioNode[], logo: StudioNode[]): StudioDocument {
  const id = `${prefix}-8b5e-4f3b-8d2c-3a7e9f0b1c21`;
  return screenDocument(name, ctx, "SplashRoot", [...behind, node("Group", {name: "Logo", id, fill: true}, logo)], {
    animations: renameAnimation(splashAnimations(ids.logo), prefix, id),
  });
}

/** The circle's or studio's name as the card before the title, in the style's manner. */
export function studioSplash(ctx: Ctx, brand: string, styleId: StyleId = "washi"): StudioDocument {
  const style = styles[styleId];
  const cx = Math.round(ctx.w / 2);
  const cy = Math.round(ctx.h / 2);
  const presents = word(ctx, "presents");
  if (style.id === "washi") {
    return splashDocument(ctx, "StudioSplash", splashIds.studio.washi, style, [picture(ctx, style, "Page", style.art.page, {x: 0, y: 0, w: ctx.w, h: ctx.h})], [
      ornament(ctx, style, "Seal", {file: "seal.png", w: 96, h: 96, scale: 2}, cx - px(ctx, 48), cy - px(ctx, 190), {showTransition: show(ctx, 0.5, {scale: 1.5, delay: 0.3, ease: "back"})}),
      text(ctx, "Brand", {x: px(ctx, 160), y: cy - px(ctx, 64), w: ctx.w - px(ctx, 320), h: px(ctx, 100)}, brand, {
        size: 84, color: style.ink, align: "Center", valign: "Center", font: style.font, spacing: 16}),
      ornament(ctx, style, "Rule", {file: "rule.png", w: 720, h: 20, scale: 2}, cx - px(ctx, 240), cy + px(ctx, 52), {size: [px(ctx, 480), px(ctx, 14)], showTransition: show(ctx, 0.9, {wipe: "left", fade: false, delay: 0.5})}),
      text(ctx, "Presents", {x: 0, y: cy + px(ctx, 84), w: ctx.w, h: px(ctx, 40)}, presents, {size: 26, color: style.muted, align: "Center", valign: "Center", font: style.font, spacing: 12}),
    ]);
  }
  if (style.id === "pastel") {
    return splashDocument(ctx, "StudioSplash", splashIds.studio.pastel, style, [picture(ctx, style, "Page", style.art.page, {x: 0, y: 0, w: ctx.w, h: ctx.h})], [
      ornament(ctx, style, "Heart", {file: "heart.png", w: 32, h: 32, scale: 2}, cx - px(ctx, 24), cy - px(ctx, 150), {showTransition: show(ctx, 0.5, {scale: 0.3, delay: 0.3, ease: "back"})}, 1.5),
      text(ctx, "Brand", {x: px(ctx, 160), y: cy - px(ctx, 70), w: ctx.w - px(ctx, 320), h: px(ctx, 110)}, brand, {
        size: 88, color: style.ink, align: "Center", valign: "Center", outline: [7, "#FFFFFFFF"], spacing: 6}),
      text(ctx, "Presents", {x: 0, y: cy + px(ctx, 60), w: ctx.w, h: px(ctx, 40)}, presents, {size: 28, color: style.accent, align: "Center", valign: "Center", spacing: 8}),
    ]);
  }
  return splashDocument(ctx, "StudioSplash", splashIds.studio.nocturne, style, [node("ColorRect", {name: "Backdrop", fill: true, color: "#05070FFF"})], [
    text(ctx, "Brand", {x: px(ctx, 160), y: cy - px(ctx, 70), w: ctx.w - px(ctx, 320), h: px(ctx, 100)}, brand, {
      size: 76, color: style.ink, align: "Center", valign: "Center", font: style.font, spacing: 22}),
    ornament(ctx, style, "Divider", {file: "divider.png", w: 560, h: 36, scale: 2}, cx - px(ctx, 210), cy + px(ctx, 44), {size: [px(ctx, 420), px(ctx, 27)], showTransition: show(ctx, 1, {scale: 0.4, delay: 0.4, ease: "cubic"})}),
    text(ctx, "Presents", {x: 0, y: cy + px(ctx, 86), w: ctx.w, h: px(ctx, 40)}, presents, {size: 24, color: style.accent, align: "Center", valign: "Center", font: style.font, spacing: 14}),
  ]);
}

/** A content notice ("this is a work of fiction..."), common before a VN's title. */
export function noticeSplash(ctx: Ctx, styleId: StyleId = "washi"): StudioDocument {
  const style = styles[styleId];
  const cx = Math.round(ctx.w / 2);
  const cy = Math.round(ctx.h / 2);
  const width = Math.min(ctx.w - px(ctx, 200), px(ctx, 1240));
  const heading = say(ctx, {zh: "注意事項", zhCN: "注意事项", en: "Before you play", ja: "ご注意"});
  const body = say(ctx, {
    zh: "本作品純屬虛構，與真實人物、團體及事件無關。\n遊玩時請保持室內明亮，並與螢幕保持適當距離。",
    zhCN: "本作品纯属虚构，与真实人物、团体及事件无关。\n游玩时请保持室内明亮，并与屏幕保持适当距离。",
    en: "This story is a work of fiction. Any resemblance to real people,\ngroups or events is coincidental. Please play in a well-lit room.",
    ja: "この物語はフィクションです。実在の人物・団体・事件とは関係ありません。\n部屋を明るくして、画面から離れてお楽しみください。",
  });
  const panelH = px(ctx, 400);
  const panel = {x: cx - Math.round((width + px(ctx, 120)) / 2), y: cy - Math.round(panelH / 2), w: width + px(ctx, 120), h: panelH};
  const behind = style.id === "nocturne" ? [node("ColorRect", {name: "Backdrop", fill: true, color: "#05070FFF"})]
    : [picture(ctx, style, "Page", style.art.page, {x: 0, y: 0, w: ctx.w, h: ctx.h})];
  const mark = style.id === "washi" ? ornament(ctx, style, "Mark", {file: "seal-round.png", w: 40, h: 40, scale: 2}, cx - px(ctx, 20), panel.y + px(ctx, 52))
    : style.id === "pastel" ? ornament(ctx, style, "Mark", {file: "heart.png", w: 32, h: 32, scale: 2}, cx - px(ctx, 16), panel.y + px(ctx, 56))
      : ornament(ctx, style, "Mark", {file: "divider.png", w: 560, h: 36, scale: 2}, cx - px(ctx, 180), panel.y + px(ctx, 158), {size: [px(ctx, 360), px(ctx, 23)]});
  return splashDocument(ctx, "Notice", splashIds.notice[style.id], style, behind, [
    picture(ctx, style, "Panel", style.art.panel, panel),
    mark,
    text(ctx, "Heading", {x: panel.x, y: panel.y + px(ctx, 96), w: panel.w, h: px(ctx, 56)}, heading, {
      size: 38, color: style.id === "nocturne" ? "#EAD39EFF" : style.ink, align: "Center", valign: "Center", font: style.font, spacing: 12}),
    text(ctx, "Body", {x: cx - Math.round(width / 2), y: panel.y + px(ctx, 196), w: width, h: px(ctx, 130)}, body, {
      size: 28, color: style.ink, align: "Center", wrap: true, font: style.font}),
  ]);
}

/** The same animations with fresh ids (each document's ids are its own). */
function renameAnimation(value: JsonValue, prefix: string, target: string): JsonValue {
  return JSON.parse(JSON.stringify(value).replaceAll(ids.logo, target).replaceAll("5b1f0c3e", prefix)) as JsonValue;
}
