// Parts shared by the library's screens, and offered on their own: a
// confirmation dialog, the [input] name prompt, a choice list, a name plate,
// a quick menu and button rows. Each carries the names and bindings the
// Player looks for, so it works wherever it is dropped.

import type {JsonValue} from "../screens/model.ts";
import {act, at, button, group, node, px, show, stack, surface, text, type Ctx, type Rect} from "./kit.ts";
import {look, type Style} from "./styles.ts";
import {word} from "./words.ts";
import type {StudioNode} from "../screens/model.ts";

/**
 * The `player.confirmations` a route's ConfirmDialog answers. Adding a screen
 * with the dialog turns these on (operations already listed are kept as
 * they are), so the dialog is not dead weight.
 */
export const routeConfirmations: Record<string, Record<string, JsonValue>> = {
  title: {exit: {}},
  hud: {returnToTitle: {}, quickLoad: {}},
  save: {overwrite: {}, deleteSave: {}},
  load: {load: {}, deleteSave: {}},
  settings: {resetSettings: {}},
};

/**
 * The Player's confirmation dialog (`ConfirmDialog`): it opens for the
 * operations `player.confirmations` lists while this screen is showing.
 */
export function confirmDialog(ctx: Ctx, style: Style): StudioNode {
  const width = px(ctx, 640);
  const height = px(ctx, 300);
  const panel: Rect = {x: Math.round((ctx.w - width) / 2), y: Math.round((ctx.h - height) / 2), w: width, h: height};
  const pad = px(ctx, 40);
  const buttonW = px(ctx, 180);
  const buttonH = px(ctx, 60);
  const gap = px(ctx, 14);
  return node("Modal", {
    name: "ConfirmDialog", fill: true, visibleWhen: "dialog.visible",
    panel: {x: panel.x, y: panel.y, width: panel.w, height: panel.h},
    backdropColor: style.id === "paper" ? "#2B252159" : "#00000099", backdropAction: act("dialog.cancel"),
  }, [
    group("DialogCard", {x: 0, y: 0, w: width, h: height}, surface(ctx, style.panel), [], {showTransition: show(ctx, 0.28, {y: 10, scale: 0.97, ease: "cubic"})}),
    text(ctx, "DialogPrompt", {x: pad, y: px(ctx, 64), w: width - pad * 2, h: px(ctx, 96)}, word(ctx, "confirm"), {
      size: 32, color: style.ink, align: "Center", valign: "Center", wrap: true,
    }),
    button(ctx, "DialogNo", {x: width - pad - buttonW * 2 - gap, y: height - pad - buttonH, w: buttonW, h: buttonH}, word(ctx, "no"),
      act("dialog.cancel"), look(style.secondary, 26)),
    button(ctx, "DialogYes", {x: width - pad - buttonW, y: height - pad - buttonH, w: buttonW, h: buttonH}, word(ctx, "yes"),
      act("dialog.accept"), look(style.primary, 26)),
  ]);
}

/**
 * The Story [input] prompt: the game dims and a card asks for a name. The
 * Player needs the TextField named TextInput and the input.visible /
 * input.prompt data; Enter accepts and Escape takes the default.
 */
export function inputPanel(ctx: Ctx, style: Style): StudioNode {
  const width = px(ctx, 780);
  const height = px(ctx, 324);
  const card: Rect = {x: Math.round((ctx.w - width) / 2), y: Math.round((ctx.h - height) / 2), w: width, h: height};
  const pad = px(ctx, 48);
  const buttonW = px(ctx, 156);
  const buttonH = px(ctx, 60);
  const fieldH = px(ctx, 76);
  return group("TextInputPanel", "fill", {backgroundColor: style.id === "paper" ? "#2B252166" : "#000000A6"}, [
    group("TextInputCard", card, surface(ctx, style.panel), [
      text(ctx, "TextInputPrompt", {x: pad, y: px(ctx, 42), w: width - pad * 2, h: px(ctx, 44)}, "", {size: 30, color: style.ink, bind: {text: "input.prompt"}}),
      node("TextField", {
        name: "TextInput", ...at({x: pad, y: px(ctx, 108), w: width - pad * 2, h: fieldH}), fontSize: px(ctx, 32),
        style: {...surface(ctx, style.field), focusColor: style.id === "paper" ? "#A0714BFF" : style.id === "glass" ? "#9FD8FFFF" : "#FFFFFFB3"},
      }),
      text(ctx, "TextInputHint", {x: pad, y: height - pad - buttonH, w: px(ctx, 340), h: buttonH}, word(ctx, "inputHint"), {
        size: 18, color: style.faint, valign: "Center",
      }),
      button(ctx, "TextInputCancel", {x: width - pad - buttonW * 2 - px(ctx, 12), y: height - pad - buttonH, w: buttonW, h: buttonH},
        word(ctx, "cancel"), act("input.cancel"), look(style.secondary, 24)),
      button(ctx, "TextInputAccept", {x: width - pad - buttonW, y: height - pad - buttonH, w: buttonW, h: buttonH},
        word(ctx, "ok"), act("input.accept"), look(style.primary, 24)),
    ], {showTransition: show(ctx, 0.34, {y: 14, scale: 0.97, ease: "cubic"})}),
  ], {visible: false, bind: {visible: "input.visible"}, modalCapture: true, showTransition: show(ctx, 0.2)});
}

/** Story choices as bars down the middle of the screen (`dialogue.choices`). */
export function choiceList(ctx: Ctx, style: Style, options: {width?: number; height?: number; y?: number} = {}): StudioNode {
  const width = px(ctx, options.width ?? 900);
  const height = px(ctx, options.height ?? 78);
  const pitch = height + px(ctx, 22);
  const x = Math.round((ctx.w - width) / 2);
  const y = Math.round((options.y ?? 0.43) * ctx.h);
  return node("ItemsPlaced", {
    name: "ChoiceList", fill: true, items: {path: "dialogue.choices", key: "key", placement: "rect"},
    choiceLayout: {area: [x, y, width, height], pitch, rows: {2: [-0.5, 0.5], 3: [-1, 0, 1], 4: [-1.5, -0.5, 0.5, 1.5]}},
  }, [
    node("Group", {name: "Choice", size: [width, height]}, [
      node("Button", {
        name: "ChoiceButton", fill: true, fontSize: px(ctx, 30), style: surface(ctx, style.choice),
        bind: {text: "item.text"}, action: act("choice.select", {index: "$index"}), focusMode: "All", hoverScale: 1.02,
        showTransition: show(ctx, 0.3, {y: 12, ease: "cubic"}),
      }),
    ]),
  ]);
}

export interface QuickItem {
  name: string;
  label: string;
  action: JsonValue;
}

export function quickItems(ctx: Ctx, set: "full" | "compact" = "full"): QuickItem[] {
  const all: QuickItem[] = [
    {name: "QuickAuto", label: word(ctx, "auto"), action: act("mode.auto")},
    {name: "QuickSkip", label: word(ctx, "skip"), action: act("mode.skip")},
    {name: "QuickLog", label: word(ctx, "log"), action: act("backlog.open")},
    {name: "QuickSave", label: word(ctx, "save"), action: act("save.open")},
    {name: "QuickLoad", label: word(ctx, "loadTitle"), action: act("load.open")},
    {name: "QuickQSave", label: word(ctx, "qsave"), action: act("save.quick")},
    {name: "QuickQLoad", label: word(ctx, "qload"), action: act("load.quick")},
    {name: "QuickConfig", label: word(ctx, "config"), action: act("settings.open")},
    {name: "QuickTitle", label: word(ctx, "title"), action: act("title.open")},
    {name: "QuickHide", label: word(ctx, "hide"), action: act("hud.hide")},
  ];
  return set === "full" ? all : all.filter((item) => !["QuickQSave", "QuickQLoad", "QuickTitle"].includes(item.name));
}

/** A row of small text buttons, right-aligned to `right`. */
export function quickMenu(ctx: Ctx, style: Style, right: number, y: number, options: {set?: "full" | "compact"; itemWidth?: number; size?: number} = {}): StudioNode {
  const items = quickItems(ctx, options.set);
  const itemW = px(ctx, options.itemWidth ?? (ctx.lang === "en" ? 96 : 84));
  const itemH = px(ctx, 40);
  const gap = px(ctx, 4);
  const width = items.length * itemW + (items.length - 1) * gap;
  return stack("QuickMenu", [Math.round(right - width), Math.round(y)], [width, itemH], "h", gap,
    items.map((item) => button(ctx, item.name, {x: 0, y: 0, w: itemW, h: itemH}, item.label, item.action, look(style.quiet, options.size ?? 19))));
}

/** The NVL page: full-screen text the Player shows for [nvl] (NVLPanel / NVLText). */
export function nvlPanel(ctx: Ctx, style: Style): StudioNode {
  const scrim = style.id === "paper" ? "#F4EFE7F0" : style.id === "glass" ? "#0B1026E6" : "#0A0A0BE0";
  return group("NVLPanel", "fill", {backgroundColor: scrim}, [
    node("RichTextLabel", {name: "NVLText", ...at({x: px(ctx, 300), y: px(ctx, 140), w: ctx.w - px(ctx, 600), h: ctx.h - px(ctx, 280)}),
      fontSize: px(ctx, 34), wrap: true, style: {textColor: style.ink}}),
  ], {visible: false});
}

/** A wait mark that appears once the line is complete. */
export function waitGlyph(ctx: Ctx, style: Style, x: number, y: number, glyph = "▼"): StudioNode {
  return text(ctx, "WaitGlyph", {x, y, w: px(ctx, 28), h: px(ctx, 28)}, glyph, {
    size: 18, color: style.id === "paper" ? style.accent : style.muted, align: "Center", valign: "Center", visibleWhen: "dialogue.waiting",
    extra: {showTransition: show(ctx, 0.3, {y: -6})},
  });
}

/** Auto / skip indicator in the top-right corner. */
export function modeState(ctx: Ctx, style: Style): StudioNode {
  return text(ctx, "ModeState", {x: ctx.w - px(ctx, 460), y: px(ctx, 36), w: px(ctx, 400), h: px(ctx, 32)}, "", {
    size: 20, color: style.id === "paper" ? style.accent : style.accent, align: "Right", valign: "Center",
  });
}

/** A heading block for menu screens: title, faint overline and a hairline. */
export function screenHeading(ctx: Ctx, style: Style, title: string, overline: string): StudioNode[] {
  return [
    text(ctx, "Overline", {x: px(ctx, 160), y: px(ctx, 84), w: px(ctx, 600), h: px(ctx, 28)}, overline.toUpperCase(), {size: 18, color: style.faint}),
    text(ctx, "Heading", {x: px(ctx, 160), y: px(ctx, 112), w: px(ctx, 1000), h: px(ctx, 72)}, title, {size: 52, color: style.ink, valign: "Center"}),
    node("ColorRect", {name: "HeadingRule", position: [px(ctx, 160), px(ctx, 204)], size: [ctx.w - px(ctx, 320), Math.max(1, px(ctx, 1))], color: style.line}),
  ];
}

/** A back button in the top-right corner of a menu screen. */
export function backButton(ctx: Ctx, style: Style): StudioNode {
  return button(ctx, "Close", {x: ctx.w - px(ctx, 160) - px(ctx, 168), y: px(ctx, 118), w: px(ctx, 168), h: px(ctx, 60)}, word(ctx, "back"),
    act("overlay.close"), look(style.secondary, 24));
}

/** The four kinds of button of a style, side by side (a reference sheet). */
export function buttonSheet(ctx: Ctx, style: Style): StudioNode {
  const w = px(ctx, 220);
  const h = px(ctx, 64);
  const gap = px(ctx, 20);
  return stack("Buttons", [px(ctx, 160), px(ctx, 480)], [w * 3 + gap * 2, h], "h", gap, [
    button(ctx, "PrimaryButton", {x: 0, y: 0, w, h}, word(ctx, "start"), act("game.start"), look(style.primary, 26)),
    button(ctx, "SecondaryButton", {x: 0, y: 0, w, h}, word(ctx, "load"), act("load.open"), look(style.secondary, 26)),
    button(ctx, "QuietButton", {x: 0, y: 0, w, h}, word(ctx, "settings"), act("settings.open"), look(style.quiet, 26)),
  ]);
}

/** A name plate with the Player's Speaker label, hidden during narration. */
export function namePlate(ctx: Ctx, style: Style, x: number, y: number): StudioNode {
  const w = px(ctx, 280);
  const h = px(ctx, 56);
  return group("NamePlate", {x, y, w, h}, surface(ctx, style.plate), [
    text(ctx, "Speaker", {x: 0, y: 0, w, h}, "", {size: 28, color: style.plate.textColor ?? style.ink, align: "Center", valign: "Center"}),
  ], {visibleWhen: "dialogue.hasSpeaker"});
}

/** A styled panel with a heading, to start a custom screen from. */
export function card(ctx: Ctx, style: Style): StudioNode {
  const w = px(ctx, 880);
  const h = px(ctx, 560);
  const rect = {x: Math.round((ctx.w - w) / 2), y: Math.round((ctx.h - h) / 2), w, h};
  return group("Card", rect, surface(ctx, style.panel), [
    text(ctx, "CardTitle", {x: px(ctx, 56), y: px(ctx, 48), w: w - px(ctx, 112), h: px(ctx, 60)}, word(ctx, "settings"), {size: 40, color: style.ink, valign: "Center"}),
    node("ColorRect", {name: "CardRule", position: [px(ctx, 56), px(ctx, 128)], size: [w - px(ctx, 112), Math.max(1, px(ctx, 1))], color: style.line}),
    button(ctx, "CardClose", {x: w - px(ctx, 56) - px(ctx, 180), y: h - px(ctx, 48) - px(ctx, 60), w: px(ctx, 180), h: px(ctx, 60)}, word(ctx, "back"),
      act("overlay.close"), look(style.primary, 24)),
  ], {showTransition: show(ctx, 0.3, {y: 16, ease: "cubic"})});
}
