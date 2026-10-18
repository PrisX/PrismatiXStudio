// In-game HUDs: the message window, name plate, quick menu, choices, the
// NVL page, the [input] prompt and the confirmation dialog, in four looks.
// Every Player-filled control keeps its stock name (Speaker, Dialogue,
// NVLText, ChoiceList, TextInput, ModeState...).

import type {StudioDocument, StudioNode} from "../screens/model.ts";
import {group, node, px, screenDocument, surface, text, type Ctx, type Rect} from "./kit.ts";
import {choiceList, confirmDialog, inputPanel, modeState, namePlate, nvlPanel, quickMenu, waitGlyph} from "./pieces.ts";
import {styles, type Style} from "./styles.ts";

function dialogue(ctx: Ctx, style: Style, rect: Rect, size = 32): StudioNode {
  return node("RichTextLabel", {name: "Dialogue", position: [rect.x, rect.y], size: [rect.w, rect.h], fontSize: px(ctx, size), wrap: true, style: {textColor: style.ink}});
}

function hud(ctx: Ctx, style: Style, adv: StudioNode[], choicesY = 0.4): StudioDocument {
  return screenDocument("HUD", ctx, "HUDRoot", [
    nvlPanel(ctx, style),
    group("ADVPanel", "fill", undefined, adv),
    choiceList(ctx, style, {y: choicesY}),
    modeState(ctx, style),
    inputPanel(ctx, style),
    confirmDialog(ctx, style),
  ]);
}

/** Noir: a dark band fades up from the bottom edge; words float on it. */
export function hudNoirBand(ctx: Ctx): StudioDocument {
  const style = styles.noir;
  const top = ctx.h - px(ctx, 420);
  const left = px(ctx, 300);
  const textW = ctx.w - left * 2;
  return hud(ctx, style, [
    group("MessageWindow", {x: 0, y: top, w: ctx.w, h: ctx.h - top}, surface(ctx, style.window), [
      // A second, shorter shade deepens the band where the words sit.
      group("Shade", {x: 0, y: px(ctx, 140), w: ctx.w, h: ctx.h - top - px(ctx, 140)}, {backgroundColor: "#0A0A0B00", gradientColor: "#0A0A0BB3", gradientDirection: "vertical"}),
      node("ColorRect", {name: "SpeakerMark", position: [left - px(ctx, 22), px(ctx, 142)], size: [Math.max(2, px(ctx, 3)), px(ctx, 28)], color: style.ink,
        visibleWhen: "dialogue.hasSpeaker"}),
      text(ctx, "Speaker", {x: left, y: px(ctx, 132), w: px(ctx, 900), h: px(ctx, 48)}, "", {size: 30, color: style.ink, valign: "Center"}),
      dialogue(ctx, style, {x: left, y: px(ctx, 190), w: textW, h: px(ctx, 150)}),
      waitGlyph(ctx, style, left + textW + px(ctx, 12), px(ctx, 332)),
    ]),
    quickMenu(ctx, style, ctx.w - px(ctx, 96), ctx.h - px(ctx, 58), {size: 18}),
  ]);
}

/** Noir: a floating card with a light name tab above its corner. */
export function hudNoirCard(ctx: Ctx): StudioDocument {
  const style = styles.noir;
  const win: Rect = {x: px(ctx, 180), y: ctx.h - px(ctx, 320), w: ctx.w - px(ctx, 360), h: px(ctx, 260)};
  const pad = px(ctx, 56);
  return hud(ctx, style, [
    group("MessageWindow", win, surface(ctx, {backgroundColor: "#0E0E10E6", cornerRadius: 14, borderWidth: 1, borderColor: "#FFFFFF1F",
      shadowColor: "#00000099", shadowBlur: 40, shadowOffsetY: 12}), [
      dialogue(ctx, style, {x: pad, y: px(ctx, 52), w: win.w - pad * 2, h: px(ctx, 150)}),
      waitGlyph(ctx, style, win.w - pad + px(ctx, 8), px(ctx, 172)),
      quickMenu(ctx, style, win.w - px(ctx, 20), win.h - px(ctx, 50), {set: "compact", size: 17, itemWidth: 80}),
    ]),
    namePlate(ctx, {...style, plate: {backgroundColor: "#EDEDEDFF", cornerRadius: 8, textColor: "#0A0A0BFF"}}, win.x + px(ctx, 40), win.y - px(ctx, 28)),
  ]);
}

/** Paper: a soft cream sheet with a sepia name tab. */
export function hudPaper(ctx: Ctx): StudioDocument {
  const style = styles.paper;
  const win: Rect = {x: px(ctx, 240), y: ctx.h - px(ctx, 330), w: ctx.w - px(ctx, 480), h: px(ctx, 280)};
  const pad = px(ctx, 64);
  return hud(ctx, style, [
    group("MessageWindow", win, surface(ctx, style.window), [
      dialogue(ctx, style, {x: pad, y: px(ctx, 64), w: win.w - pad * 2, h: px(ctx, 156)}),
      waitGlyph(ctx, style, win.w - px(ctx, 60), win.h - px(ctx, 56), "◆"),
      quickMenu(ctx, style, win.w - px(ctx, 28), px(ctx, 14), {set: "compact", size: 17, itemWidth: 80}),
    ]),
    namePlate(ctx, style, win.x + px(ctx, 48), win.y - px(ctx, 28)),
  ], 0.38);
}

/** Glass: a frosted window floating over the scene, a prism-gradient name pill. */
export function hudGlass(ctx: Ctx): StudioDocument {
  const style = styles.glass;
  const win: Rect = {x: px(ctx, 200), y: ctx.h - px(ctx, 330), w: ctx.w - px(ctx, 400), h: px(ctx, 284)};
  const pad = px(ctx, 64);
  return hud(ctx, style, [
    group("MessageWindow", win, surface(ctx, style.window), [
      dialogue(ctx, style, {x: pad, y: px(ctx, 62), w: win.w - pad * 2, h: px(ctx, 160)}),
      waitGlyph(ctx, style, win.w - px(ctx, 60), win.h - px(ctx, 56)),
    ]),
    namePlate(ctx, style, win.x + px(ctx, 48), win.y - px(ctx, 28)),
    quickMenu(ctx, style, win.x + win.w - px(ctx, 12), win.y - px(ctx, 52), {set: "compact", size: 17, itemWidth: 84}),
  ], 0.38);
}
