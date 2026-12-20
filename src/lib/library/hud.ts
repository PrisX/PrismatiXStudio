// In-game HUDs: the message window with its name plate, the quick menu, the
// click-wait mark, choices, the NVL page, the notice plate ([notice], a new
// chapter or song: the Player keeps [caption]s clear of it), the [input]
// prompt and the confirmation dialog, two layouts per style. Every Player-filled control
// keeps its stock name (Speaker, Dialogue, NVLText, ChoiceList, TextInput,
// ModeState...).

import type {StudioDocument, StudioNode} from "../screens/model.ts";
import {group, node, ornament, picture, px, screenDocument, show, text, type Ctx, type Rect} from "./kit.ts";
import {choiceList, confirmDialog, defaultPlate, inputPanel, modeState, namePlate, nameShadow, noticePanel, nvlPanel, quickMenu, quickMenuWidth, speakerPlate, waitGlyph} from "./pieces.ts";
import {styles, type Style} from "./styles.ts";

function dialogue(ctx: Ctx, style: Style, rect: Rect, size = 31): StudioNode {
  return node("RichTextLabel", {
    name: "Dialogue", position: [rect.x, rect.y], size: [rect.w, rect.h], fontSize: px(ctx, size), wrap: true,
    ...(style.font ? {font: style.font} : {}), style: {textColor: style.ink},
  });
}

function hud(ctx: Ctx, style: Style, adv: StudioNode[], choicesY = 0.36): StudioDocument {
  return screenDocument("HUD", ctx, "HUDRoot", [
    nvlPanel(ctx, style),
    group("ADVPanel", "fill", undefined, adv),
    choiceList(ctx, style, {y: choicesY}),
    modeState(ctx, style),
    noticePanel(ctx, style),
    inputPanel(ctx, style),
    confirmDialog(ctx, style),
  ]);
}

const rise = (ctx: Ctx) => show(ctx, 0.4, {y: 24, ease: "cubic"});

/** Washi: a ruled washi letter along the foot of the screen, the name on a sumi brush stroke. */
export function hudWashiLetter(ctx: Ctx): StudioDocument {
  const style = styles.washi;
  const win: Rect = {x: px(ctx, 140), y: ctx.h - px(ctx, 296), w: ctx.w - px(ctx, 280), h: px(ctx, 276)};
  return hud(ctx, style, [
    group("MessageWindow", win, undefined, [
      picture(ctx, style, "WindowPaper", style.art.window, {x: 0, y: 0, w: win.w, h: win.h}),
      dialogue(ctx, style, {x: px(ctx, 116), y: px(ctx, 70), w: win.w - px(ctx, 300), h: px(ctx, 140)}),
      waitGlyph(ctx, style, win.w - px(ctx, 168), px(ctx, 176)),
      quickMenu(ctx, style, win.w - px(ctx, 64), win.h - px(ctx, 62)),
    ], {showTransition: rise(ctx)}),
    namePlate(ctx, style, win.x + px(ctx, 54), win.y - px(ctx, 40)),
  ]);
}

/** Washi: a full-width paper band; the speaker's name in vermilion above the line, after a seal. */
export function hudWashiBand(ctx: Ctx): StudioDocument {
  const style = styles.washi;
  const top = ctx.h - px(ctx, 262);
  const left = px(ctx, 330);
  return hud(ctx, style, [
    group("MessageWindow", {x: 0, y: top, w: ctx.w, h: ctx.h - top}, undefined, [
      picture(ctx, style, "WindowPaper", style.art.window, {x: -px(ctx, 24), y: 0, w: ctx.w + px(ctx, 48), h: ctx.h - top + px(ctx, 24)}),
      group("NameLine", {x: left - px(ctx, 52), y: px(ctx, 40), w: px(ctx, 700), h: px(ctx, 48)}, undefined, [
        ornament(ctx, style, "NameSeal", {file: "seal-round.png", w: 40, h: 40, scale: 2}, 0, px(ctx, 6), defaultPlate, 0.9),
        speakerPlate({x: -px(ctx, 24), y: -px(ctx, 18), w: px(ctx, 420), h: px(ctx, 84)}),
        text(ctx, "Speaker", {x: px(ctx, 52), y: 0, w: px(ctx, 640), h: px(ctx, 48)}, "", {size: 32, color: style.accent, valign: "Center", font: style.font, spacing: 4,
          outline: [2, "#F6EEDCFF"], extra: nameShadow(ctx)}),
      ], {visibleWhen: "dialogue.hasSpeaker"}),
      dialogue(ctx, style, {x: left, y: px(ctx, 96), w: ctx.w - left * 2, h: px(ctx, 134)}),
      waitGlyph(ctx, style, ctx.w - left + px(ctx, 16), px(ctx, 196)),
    ], {showTransition: rise(ctx)}),
    quickMenu(ctx, style, ctx.w - px(ctx, 60), top + px(ctx, 22)),
  ]);
}

/** After School: a white stitched card, a pink name capsule, round icon buttons on its edge. */
export function hudPastelCard(ctx: Ctx): StudioDocument {
  const style = styles.pastel;
  const win: Rect = {x: px(ctx, 180), y: ctx.h - px(ctx, 290), w: ctx.w - px(ctx, 360), h: px(ctx, 268)};
  return hud(ctx, style, [
    group("MessageWindow", win, undefined, [
      picture(ctx, style, "WindowCard", style.art.window, {x: 0, y: 0, w: win.w, h: win.h}),
      dialogue(ctx, style, {x: px(ctx, 92), y: px(ctx, 72), w: win.w - px(ctx, 210), h: px(ctx, 140)}, 32),
      waitGlyph(ctx, style, win.w - px(ctx, 112), px(ctx, 178)),
    ], {showTransition: show(ctx, 0.4, {y: 24, ease: "back"})}),
    namePlate(ctx, style, win.x + px(ctx, 60), win.y - px(ctx, 30)),
    quickMenu(ctx, style, win.x + win.w - px(ctx, 56), win.y - px(ctx, 34)),
  ]);
}

/** After School: a rounded balloon centred low, the name on a ribbon, icon buttons in the corner. */
export function hudPastelBalloon(ctx: Ctx): StudioDocument {
  const style = styles.pastel;
  const win: Rect = {x: px(ctx, 250), y: ctx.h - px(ctx, 276), w: ctx.w - px(ctx, 500), h: px(ctx, 250)};
  const ribbonW = px(ctx, 360);
  return hud(ctx, style, [
    group("MessageWindow", win, undefined, [
      picture(ctx, style, "WindowCard", style.art.window, {x: 0, y: 0, w: win.w, h: win.h}),
      dialogue(ctx, style, {x: px(ctx, 96), y: px(ctx, 70), w: win.w - px(ctx, 210), h: px(ctx, 140)}, 32),
      waitGlyph(ctx, style, win.w - px(ctx, 104), px(ctx, 168)),
    ], {showTransition: show(ctx, 0.4, {y: 24, ease: "back"})}),
    group("NamePlate", {x: Math.round((ctx.w - ribbonW) / 2), y: win.y - px(ctx, 44), w: ribbonW, h: px(ctx, 84)}, undefined, [
      ornament(ctx, style, "NameRibbon", {file: "ribbon.png", w: 360, h: 84, scale: 2}, 0, 0, defaultPlate),
      speakerPlate({x: 0, y: 0, w: ribbonW, h: px(ctx, 84)}),
      // White on the pink ribbon whoever speaks (keepColor).
      text(ctx, "Speaker", {x: px(ctx, 40), y: px(ctx, 8), w: ribbonW - px(ctx, 80), h: px(ctx, 56)}, "", {size: 29, color: "#FFFFFFFF", align: "Center", valign: "Center", spacing: 2,
        outline: style.nameOutline, extra: {...nameShadow(ctx), keepColor: true}}),
    ], {visibleWhen: "dialogue.hasSpeaker", showTransition: show(ctx, 0.3, {y: 10, ease: "back"})}),
    quickMenu(ctx, style, ctx.w - px(ctx, 40), px(ctx, 28)),
  ], 0.34);
}

/** Nocturne: a gold-framed window with scrolled corners and a pointed name plaque. */
export function hudNocturneFrame(ctx: Ctx): StudioDocument {
  const style = styles.nocturne;
  const win: Rect = {x: px(ctx, 180), y: ctx.h - px(ctx, 300), w: ctx.w - px(ctx, 360), h: px(ctx, 280)};
  return hud(ctx, style, [
    group("MessageWindow", win, undefined, [
      picture(ctx, style, "WindowFrame", style.art.window, {x: 0, y: 0, w: win.w, h: win.h}),
      dialogue(ctx, style, {x: px(ctx, 120), y: px(ctx, 70), w: win.w - px(ctx, 250), h: px(ctx, 140)}),
      waitGlyph(ctx, style, win.w - px(ctx, 120), px(ctx, 178)),
      quickMenu(ctx, style, Math.round(win.w / 2 + quickMenuWidth(ctx, style) / 2), win.h - px(ctx, 64), {color: "#9C8655FF", hover: "#F4DFA8FF"}),
    ], {showTransition: show(ctx, 0.5, {y: 16, ease: "cubic"})}),
    namePlate(ctx, style, win.x + px(ctx, 70), win.y - px(ctx, 30)),
  ]);
}

/** Nocturne: a cinematic shadow rising from the foot of the screen, the name centred over a gold flourish. */
export function hudNocturneCinema(ctx: Ctx): StudioDocument {
  const style = styles.nocturne;
  const top = ctx.h - px(ctx, 360);
  const column = px(ctx, 1240);
  const left = Math.round((ctx.w - column) / 2);
  const dividerW = px(ctx, 420);
  return hud(ctx, style, [
    group("MessageWindow", {x: 0, y: top, w: ctx.w, h: ctx.h - top}, undefined, [
      group("Shadow", {x: 0, y: 0, w: ctx.w, h: px(ctx, 150)}, {backgroundColor: "#05070F00", gradientColor: "#05070FD9", gradientDirection: "vertical"}, [], {mouseFilter: "Ignore"}),
      group("ShadowBody", {x: 0, y: px(ctx, 150), w: ctx.w, h: ctx.h - top - px(ctx, 150)}, {backgroundColor: "#05070FD9", gradientColor: "#05070FF7", gradientDirection: "vertical"}, [], {mouseFilter: "Ignore"}),
      group("NameLine", {x: left, y: px(ctx, 70), w: column, h: px(ctx, 80)}, undefined, [
        speakerPlate({x: Math.round((column - px(ctx, 420)) / 2), y: -px(ctx, 19), w: px(ctx, 420), h: px(ctx, 84)}),
        text(ctx, "Speaker", {x: 0, y: 0, w: column, h: px(ctx, 46)}, "", {size: 32, color: "#EAD39EFF", align: "Center", valign: "Center", font: style.font, spacing: 8,
          outline: style.nameOutline, extra: nameShadow(ctx)}),
        ornament(ctx, style, "NameDivider", {file: "divider.png", w: 560, h: 36, scale: 2}, Math.round((column - dividerW) / 2), px(ctx, 48), {size: [dividerW, px(ctx, 27)], ...defaultPlate}),
      ], {visibleWhen: "dialogue.hasSpeaker"}),
      dialogue(ctx, style, {x: left, y: px(ctx, 158), w: column, h: px(ctx, 136)}),
      waitGlyph(ctx, style, left + column + px(ctx, 12), px(ctx, 256)),
    ], {showTransition: show(ctx, 0.6, {y: 0, ease: "cubic"})}),
    quickMenu(ctx, style, ctx.w - px(ctx, 60), ctx.h - px(ctx, 58), {color: "#9C8655FF", hover: "#F4DFA8FF"}),
  ]);
}
