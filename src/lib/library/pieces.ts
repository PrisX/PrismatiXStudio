// Parts shared by the library's screens, and offered on their own: the
// confirmation dialog, the [input] name prompt, story choices, the name
// plate, the quick menu, the NVL page, button rows and the menu screens'
// heading and back button. Each carries the names and bindings the Player
// looks for, so it works wherever it is dropped, and each is drawn in its
// style's own manner (paper and ink, stitched cards, gold filigree).

import type {JsonValue, Props, StudioNode} from "../screens/model.ts";
import {
  act, at, button, group, look, node, ornament, picture, px, say, show, skinButton, stack, text, type Ctx, type Rect, type SkinLook,
} from "./kit.ts";
import type {Style} from "./styles.ts";
import {word} from "./words.ts";

/**
 * The `player.confirmations` a route's ConfirmDialog answers. Adding a screen
 * with the dialog turns these on (operations already listed are kept as
 * they are), so the dialog is not dead weight.
 */
export const routeConfirmations: Record<string, Record<string, JsonValue>> = {
  title: {exit: {}},
  hud: {returnToTitle: {}, quickLoad: {}},
  // Saving over and deleting ask in the save screens' own SlotConfirm (lib/library/menus.ts).
  load: {load: {}},
  settings: {resetSettings: {}},
};

/** The style's plain and primary button looks. */
export function buttonLook(style: Style, primary = false, size = 26): SkinLook {
  if (primary) {
    const color = style.id === "nocturne" ? "#F2E2B8FF" : style.onAccent;
    return {skin: style.art.primary, size, color, hover: style.id === "nocturne" ? "#FFFFFFFF" : color, font: style.font};
  }
  return {skin: style.art.button, size, color: style.buttonText, hover: style.buttonHover, font: style.font};
}

/** A small seal, heart or star above a dialog's text. */
function dialogMark(ctx: Ctx, style: Style, width: number, y: number): StudioNode {
  if (style.id === "washi") return ornament(ctx, style, "DialogSeal", {file: "seal-round.png", w: 40, h: 40, scale: 2}, Math.round(width / 2 - px(ctx, 20)), y);
  if (style.id === "pastel") return ornament(ctx, style, "DialogHeart", {file: "heart.png", w: 32, h: 32, scale: 2}, Math.round(width / 2 - px(ctx, 16)), y + px(ctx, 4));
  return ornament(ctx, style, "DialogDivider", {file: "divider.png", w: 360, h: 23, scale: 2}, Math.round(width / 2 - px(ctx, 180)), y + px(ctx, 8));
}

/**
 * The Player's confirmation dialog (`ConfirmDialog`): it opens for the
 * operations `player.confirmations` lists while this screen is showing.
 */
export function confirmDialog(ctx: Ctx, style: Style): StudioNode {
  const width = px(ctx, 720);
  const height = px(ctx, 360);
  const panel: Rect = {x: Math.round((ctx.w - width) / 2), y: Math.round((ctx.h - height) / 2), w: width, h: height};
  const buttonW = px(ctx, 220);
  const buttonH = px(ctx, style.art.button.normal.h);
  const gap = px(ctx, 28);
  const left = Math.round((width - buttonW * 2 - gap) / 2);
  const buttonY = height - px(ctx, 56) - buttonH;
  return node("Modal", {
    name: "ConfirmDialog", fill: true, visibleWhen: "dialog.visible",
    panel: {x: panel.x, y: panel.y, width: panel.w, height: panel.h},
    backdropColor: style.dim, backdropAction: act("dialog.cancel"),
  }, [
    group("DialogCard", {x: 0, y: 0, w: width, h: height}, undefined, [
      picture(ctx, style, "DialogPaper", style.art.panel, {x: 0, y: 0, w: width, h: height}),
      dialogMark(ctx, style, width, px(ctx, 52)),
    ], {mouseFilter: "Ignore", showTransition: show(ctx, 0.28, {y: 12, scale: 0.97, ease: "cubic"})}),
    text(ctx, "DialogPrompt", {x: px(ctx, 60), y: px(ctx, 104), w: width - px(ctx, 120), h: px(ctx, 100)}, word(ctx, "confirm"), {
      size: 34, color: style.ink, align: "Center", valign: "Center", wrap: true, font: style.font,
    }),
    skinButton(ctx, style, "DialogYes", {x: left, y: buttonY, w: buttonW, h: buttonH}, word(ctx, "yes"), act("dialog.accept"), buttonLook(style, true, 28)),
    skinButton(ctx, style, "DialogNo", {x: left + buttonW + gap, y: buttonY, w: buttonW, h: buttonH}, word(ctx, "no"), act("dialog.cancel"), buttonLook(style, false, 28)),
  ]);
}

/**
 * The Story [input] prompt: the game dims and a card asks for a name. The
 * Player needs the TextField named TextInput and the input.visible /
 * input.prompt data; Enter accepts and Escape takes the default.
 */
export function inputPanel(ctx: Ctx, style: Style): StudioNode {
  const width = px(ctx, 840);
  const height = px(ctx, 400);
  const card: Rect = {x: Math.round((ctx.w - width) / 2), y: Math.round((ctx.h - height) / 2), w: width, h: height};
  const pad = px(ctx, 76);
  const buttonW = px(ctx, 200);
  const buttonH = px(ctx, style.art.button.normal.h);
  const buttonY = height - px(ctx, 54) - buttonH;
  return group("TextInputPanel", "fill", {backgroundColor: style.dim}, [
    group("TextInputCard", card, undefined, [
      picture(ctx, style, "TextInputPaper", style.art.panel, {x: 0, y: 0, w: width, h: height}),
      text(ctx, "TextInputPrompt", {x: pad, y: px(ctx, 62), w: width - pad * 2, h: px(ctx, 52)}, "", {
        size: 34, color: style.ink, align: "Center", valign: "Center", bind: {text: "input.prompt"}, font: style.font,
      }),
      node("TextField", {
        name: "TextInput", ...at({x: pad, y: px(ctx, 138), w: width - pad * 2, h: px(ctx, 84)}), fontSize: px(ctx, 36),
        style: {
          backgroundColor: style.field.backgroundColor, borderWidth: Math.max(1, px(ctx, 2)), borderColor: style.field.borderColor,
          cornerRadius: px(ctx, style.id === "pastel" ? 42 : style.id === "nocturne" ? 2 : 4), textColor: style.field.textColor, focusColor: style.field.focusColor,
        },
      }),
      text(ctx, "TextInputHint", {x: pad, y: px(ctx, 230), w: width - pad * 2, h: px(ctx, 34)}, word(ctx, "inputHint"), {
        size: 21, color: style.muted, align: "Center", valign: "Center", font: style.font,
      }),
      skinButton(ctx, style, "TextInputAccept", {x: Math.round(width / 2 - buttonW - px(ctx, 14)), y: buttonY, w: buttonW, h: buttonH},
        word(ctx, "ok"), act("input.accept"), buttonLook(style, true, 27)),
      skinButton(ctx, style, "TextInputCancel", {x: Math.round(width / 2 + px(ctx, 14)), y: buttonY, w: buttonW, h: buttonH},
        word(ctx, "cancel"), act("input.cancel"), buttonLook(style, false, 27)),
    ], {showTransition: show(ctx, 0.34, {y: 14, scale: 0.97, ease: "cubic"})}),
  ], {visible: false, bind: {visible: "input.visible"}, modalCapture: true, showTransition: show(ctx, 0.2)});
}

/**
 * The Player's notice (`NoticePanel`): when the chapter or the music changes
 * it slides the panel in from the top for a few seconds with the new title
 * in ChapterNotice / MusicNotice, on the style's name plate art.
 */
export function noticePanel(ctx: Ctx, style: Style): StudioNode {
  const art = style.art.plate;
  const w = px(ctx, 640);
  // Tall enough for both lines (a new chapter often comes with new music).
  const h = px(ctx, Math.max(art.h, 80));
  const rect: Rect = {x: px(ctx, 48), y: px(ctx, 40), w, h};
  const inset = px(ctx, style.id === "pastel" ? 56 : 44);
  return node("Control", {
    name: "NoticePanel", runtimeType: "EdgeRevealContainer", ...at(rect), mouseFilter: "Ignore",
    runtimeProperties: {edge: "Top", revealTrigger: "Manual", revealDistance: rect.y + rect.h, fadeWithReveal: true},
  }, [
    picture(ctx, style, "NoticePlate", art, {x: 0, y: 0, w, h}),
    text(ctx, "ChapterNotice", {x: inset, y: px(ctx, 8), w: w - inset * 2, h: px(ctx, 38)}, "", {
      size: 25, color: style.plateText, valign: "Center", font: style.font, spacing: 2,
    }),
    text(ctx, "MusicNotice", {x: inset, y: px(ctx, 46), w: w - inset * 2, h: px(ctx, 28)}, "", {
      size: 18, color: style.plateText, valign: "Center", font: style.font, extra: {style: {textColor: style.plateText, opacity: 0.8}},
    }),
  ]);
}

/** Story choices down the middle of the screen (`dialogue.choices`), on the style's choice skin. */
export function choiceList(ctx: Ctx, style: Style, options: {y?: number} = {}): StudioNode {
  const art = style.art.choice.normal;
  const width = px(ctx, art.w);
  const height = px(ctx, art.h);
  const pitch = height + px(ctx, 26);
  const x = Math.round((ctx.w - width) / 2);
  const y = Math.round((options.y ?? 0.4) * ctx.h);
  const colors = style.id === "washi" ? [style.ink, style.accent] : style.id === "pastel" ? [style.ink, "#FFFFFFFF"] : [style.ink, "#F4DFA8FF"];
  return node("ItemsPlaced", {
    // It covers the screen: clicks between the choices must reach the story
    // and the quick menu under it. Pass would still take them here (a passing
    // control is a hit target; it only lets the dialogue advance), so it ignores.
    name: "ChoiceList", fill: true, mouseFilter: "Ignore", items: {path: "dialogue.choices", key: "key", placement: "rect"},
    choiceLayout: {area: [x, y, width, height], pitch, rows: {2: [-0.5, 0.5], 3: [-1, 0, 1], 4: [-1.5, -0.5, 0.5, 1.5]}},
  }, [
    node("Group", {name: "Choice", size: [width, height]}, [
      skinButton(ctx, style, "ChoiceButton", {x: 0, y: 0, w: width, h: height}, "", act("choice.select", {index: "$index"}),
        {skin: style.art.choice, size: 30, color: colors[0]!, hover: colors[1], font: style.font},
        {bind: {text: "item.text"}, position: undefined, size: undefined, fill: true, hoverScale: style.id === "pastel" ? 1.03 : 1.01,
          showTransition: show(ctx, 0.32, {x: style.id === "washi" ? -24 : 0, y: style.id === "washi" ? 0 : 14, ease: "cubic"})}),
    ]),
  ]);
}

export interface QuickItem {
  name: string;
  label: string;
  icon: string;
  action: JsonValue;
}

export function quickItems(ctx: Ctx): QuickItem[] {
  return [
    {name: "QuickAuto", label: word(ctx, "auto"), icon: "play", action: act("mode.auto")},
    {name: "QuickSkip", label: word(ctx, "skip"), icon: "skip", action: act("mode.skip")},
    {name: "QuickLog", label: word(ctx, "log"), icon: "log", action: act("backlog.open")},
    {name: "QuickSave", label: word(ctx, "save"), icon: "save", action: act("save.open")},
    {name: "QuickLoad", label: word(ctx, "loadTitle"), icon: "load", action: act("load.open")},
    {name: "QuickConfig", label: word(ctx, "config"), icon: "config", action: act("settings.open")},
    {name: "QuickHide", label: word(ctx, "hide"), icon: "hide", action: act("hud.hide")},
  ];
}

/** Width of the quick menu, to place it. */
export function quickMenuWidth(ctx: Ctx, style: Style): number {
  const items = quickItems(ctx).length;
  if (style.id === "pastel") return items * px(ctx, 56) + (items - 1) * px(ctx, 10);
  // Each word in one line at 21 px: スキップ is four full-width characters.
  return items * px(ctx, ctx.lang === "en" ? 84 : ctx.lang === "ja" ? 88 : 70);
}

/**
 * The quick menu, right-aligned to `right`: round icon buttons (After
 * School) or small serif words that warm to the accent under the pointer.
 */
export function quickMenu(ctx: Ctx, style: Style, right: number, y: number, options: {color?: string; hover?: string; outline?: boolean} = {}): StudioNode {
  const items = quickItems(ctx);
  const width = quickMenuWidth(ctx, style);
  if (style.id === "pastel") {
    const size = px(ctx, 56);
    return stack("QuickMenu", [Math.round(right - width), Math.round(y)], [width, size], "h", px(ctx, 10), items.map((item) =>
      node("TextureButton", {
        name: item.name, ...at({x: 0, y: 0, w: size, h: size}),
        normalPath: `Content/UI/Library/Pastel/q-${item.icon}-normal.png`, hoverPath: `Content/UI/Library/Pastel/q-${item.icon}-hover.png`,
        pressedPath: `Content/UI/Library/Pastel/q-${item.icon}-hover.png`, action: item.action, focusMode: "All", hoverScale: 1.08,
        accessibilityLabel: item.label,
      })));
  }
  const itemW = Math.round(width / items.length);
  const itemH = px(ctx, 40);
  const color = options.color ?? style.muted;
  return stack("QuickMenu", [Math.round(right - width), Math.round(y)], [width, itemH], "h", 0, items.map((item) => ({
    ...button(ctx, item.name, {x: 0, y: 0, w: itemW, h: itemH}, item.label, item.action,
      look({backgroundColor: "#00000000", cornerRadius: 2, textColor: color, hoverTextColor: options.hover ?? style.accent}, 21, "Center", style.font)),
  })));
}

/** The NVL page: full-screen text on a sheet the Player shows for [nvl] (NVLPanel / NVLText). */
export function nvlPanel(ctx: Ctx, style: Style): StudioNode {
  const sheet = style.art.sheet;
  const w = px(ctx, sheet.w);
  const h = px(ctx, sheet.h);
  const x = Math.round((ctx.w - w) / 2);
  const y = Math.round((ctx.h - h) / 2);
  return group("NVLPanel", "fill", {backgroundColor: style.dim}, [
    picture(ctx, style, "NVLSheet", sheet, {x, y, w, h}),
    node("RichTextLabel", {
      name: "NVLText", ...at({x: x + px(ctx, 150), y: y + px(ctx, 120), w: w - px(ctx, 300), h: h - px(ctx, 240)}),
      fontSize: px(ctx, 32), wrap: true, ...(style.font ? {font: style.font} : {}), style: {textColor: style.ink},
    }),
  ], {visible: false});
}

/** The mark that appears once the line is complete. */
export function waitGlyph(ctx: Ctx, style: Style, x: number, y: number): StudioNode {
  return ornament(ctx, style, "WaitGlyph", style.art.wait, x, y, {visibleWhen: "dialogue.waiting", showTransition: show(ctx, 0.35, {y: -8, ease: "back"})});
}

/** Auto / skip indicator in the top-right corner, outlined to read over any scene. */
export function modeState(ctx: Ctx, style: Style): StudioNode {
  return text(ctx, "ModeState", {x: ctx.w - px(ctx, 460), y: px(ctx, 32), w: px(ctx, 400), h: px(ctx, 40)}, "", {
    size: 24, color: style.accent, align: "Right", valign: "Center", font: style.font, outline: [3, style.halo],
  });
}

/**
 * A character's own name plate (its nameStyle.plate, which the Player
 * publishes as dialogue.speakerPlate) in `rect`; the plate art it replaces
 * shows only while there is none.
 */
export function speakerPlate(rect: Rect): StudioNode {
  return node("Image", {
    name: "NamePlateCustom", ...at(rect), scaleMode: "Stretch", mouseFilter: "Ignore",
    bind: {path: "dialogue.speakerPlate"}, visibleWhen: "dialogue.hasSpeakerPlate",
  });
}
export const defaultPlate: Props = {visibleWhen: "!dialogue.hasSpeakerPlate"};

/** A soft drop shadow under a speaker's name, with the style's outline keeping it legible. */
export function nameShadow(ctx: Ctx): Props {
  return {textShadow: {color: "#00000059", x: 0, y: px(ctx, 2), blur: px(ctx, 3)}};
}

/** A name plate with the Player's Speaker label, hidden during narration. */
export function namePlate(ctx: Ctx, style: Style, x: number, y: number): StudioNode {
  const art = style.art.plate;
  const w = px(ctx, art.w);
  const h = px(ctx, art.h);
  // The same inset on both sides, so the name sits in the middle of the
  // plate (Pastel's heart is narrower than the inset).
  const inset = px(ctx, style.id === "pastel" ? 64 : 48);
  return group("NamePlate", {x, y, w, h}, undefined, [
    picture(ctx, style, "NamePlateArt", art, {x: 0, y: 0, w, h}, defaultPlate),
    speakerPlate({x: 0, y: 0, w, h}),
    // The plate's art is centred in its image and the Player centres the
    // name on its letters, so the name box is the plate's full height. A
    // name on a plate keeps the plate's colour (keepColor): a character's
    // name colour would not read on sakura pink, sumi ink or a night plaque.
    text(ctx, "Speaker", {x: inset, y: 0, w: w - inset * 2, h}, "", {
      size: style.id === "pastel" ? 28 : 30, color: style.plateText, align: "Center", valign: "Center", font: style.font, spacing: style.id === "nocturne" ? 4 : 2,
      outline: style.nameOutline, extra: {...nameShadow(ctx), keepColor: true},
    }),
  ], {visibleWhen: "dialogue.hasSpeaker", showTransition: show(ctx, 0.25, {x: -10, ease: "cubic"})});
}

// Menu screens -------------------------------------------------------------------------

/** The style's page behind a menu screen (the game shows faintly through it). */
export function menuBackdrop(ctx: Ctx, style: Style, opacity = 0.97): StudioNode[] {
  return [
    node("ColorRect", {name: "Shade", fill: true, color: style.dark ? "#05070FFF" : "#00000000"}),
    picture(ctx, style, "Page", style.art.page, {x: 0, y: 0, w: ctx.w, h: ctx.h}, {opacity}),
  ];
}

/** The heading of a menu screen, in the style's manner. */
export function screenHeading(ctx: Ctx, style: Style, title: string): StudioNode[] {
  if (style.id === "washi") {
    const glyph = [...title][0] ?? "";
    return [
      ornament(ctx, style, "HeadingSeal", {file: "seal.png", w: 96, h: 96, scale: 2}, px(ctx, 110), px(ctx, 50)),
      text(ctx, "HeadingSealGlyph", {x: px(ctx, 110), y: px(ctx, 50), w: px(ctx, 96), h: px(ctx, 94)}, glyph, {
        size: 52, color: "#FBF1E2FF", align: "Center", valign: "Center", font: style.font,
      }),
      text(ctx, "Heading", {x: px(ctx, 236), y: px(ctx, 58), w: px(ctx, 900), h: px(ctx, 84)}, title, {
        size: 54, color: style.ink, valign: "Center", font: style.font, spacing: 8, extra: {accessibilityRole: "heading"},
      }),
      ornament(ctx, style, "HeadingRule", {file: "rule.png", w: 720, h: 20, scale: 2}, px(ctx, 100), px(ctx, 160), {showTransition: show(ctx, 0.7, {wipe: "left", fade: false, ease: "cubic"})}),
      ornament(ctx, style, "HeadingCloud", {file: "cloud.png", w: 220, h: 72, scale: 2}, ctx.w - px(ctx, 340), px(ctx, 66), {opacity: 0.85}),
      ornament(ctx, style, "Waves", {file: "waves.png", w: 1920, h: 150, scale: 1}, 0, ctx.h - px(ctx, 150), {size: [ctx.w, px(ctx, 150)]}),
    ];
  }
  if (style.id === "pastel") {
    return [
      ornament(ctx, style, "HeadingRibbon", {file: "ribbon.png", w: 360, h: 84, scale: 2}, px(ctx, 90), px(ctx, 44)),
      text(ctx, "Heading", {x: px(ctx, 120), y: px(ctx, 50), w: px(ctx, 300), h: px(ctx, 60)}, title, {
        size: 36, color: "#FFFFFFFF", align: "Center", valign: "Center", spacing: 4, extra: {accessibilityRole: "heading"},
      }),
      ornament(ctx, style, "HeadingSparkle", {file: "sparkle.png", w: 40, h: 40, scale: 2}, px(ctx, 466), px(ctx, 40)),
      ornament(ctx, style, "HeadingSparkleSmall", {file: "sparkle.png", w: 40, h: 40, scale: 2}, px(ctx, 500), px(ctx, 84), {}, 0.6),
    ];
  }
  const dividerW = px(ctx, 560);
  return [
    ...(["tl", "tr", "bl", "br"] as const).map((corner) => ornament(ctx, style, `Corner${corner.toUpperCase()}`, {file: `corner-${corner}.png`, w: 200, h: 200, scale: 2},
      corner.endsWith("l") ? px(ctx, 16) : ctx.w - px(ctx, 216), corner.startsWith("t") ? px(ctx, 16) : ctx.h - px(ctx, 216), {opacity: 0.8})),
    text(ctx, "Heading", {x: px(ctx, 360), y: px(ctx, 52), w: ctx.w - px(ctx, 720), h: px(ctx, 76)}, title, {
      size: 50, color: style.ink, align: "Center", valign: "Center", font: style.font, spacing: 14, extra: {accessibilityRole: "heading"},
    }),
    ornament(ctx, style, "HeadingDivider", {file: "divider.png", w: 560, h: 36, scale: 2}, Math.round((ctx.w - dividerW) / 2), px(ctx, 132),
      {showTransition: show(ctx, 0.8, {scale: 0.6, ease: "cubic"})}),
  ];
}

/**
 * A quiet text button that opens the Licenses screen (the licences the game
 * ships, its Notices/ folder). The stock title and settings carry one; a
 * game that replaces both keeps it this way (pack warns otherwise, PXCLI1229).
 * `at`: the button's box.
 */
export function licensesLink(ctx: Ctx, style: Style, box: Rect): StudioNode {
  return button(ctx, "Licenses", box, word(ctx, "licenses"), act("licenses.open"),
    {surface: {backgroundColor: "#00000000"}, size: 18, font: style.font}, {
      style: {backgroundColor: "#00000000", hoverBackgroundColor: "#FFFFFF14", textColor: style.muted, hoverTextColor: style.ink, cornerRadius: px(ctx, 6)},
      accessibilityLabel: word(ctx, "licenses"),
    });
}

/** The Licenses link in a title's top-right corner. */
export function titleLicensesLink(ctx: Ctx, style: Style): StudioNode {
  const w = px(ctx, 160);
  return licensesLink(ctx, style, {x: ctx.w - px(ctx, 40) - w, y: px(ctx, 28), w, h: px(ctx, 40)});
}

/** The back button in the bottom-right corner of a menu screen. */
export function backButton(ctx: Ctx, style: Style, label = word(ctx, "back")): StudioNode {
  const w = px(ctx, 220);
  const h = px(ctx, style.art.button.normal.h);
  return skinButton(ctx, style, "Close", {x: ctx.w - px(ctx, 110) - w, y: ctx.h - px(ctx, 60) - h, w, h}, label, act("overlay.close"), buttonLook(style, false, 26),
    {accessibilityLabel: label});
}

/** The style's buttons side by side (a reference sheet). */
export function buttonSheet(ctx: Ctx, style: Style): StudioNode {
  const w = px(ctx, 220);
  const h = px(ctx, style.art.button.normal.h);
  const gap = px(ctx, 24);
  return stack("Buttons", [px(ctx, 160), px(ctx, 480)], [w * 2 + gap, h], "h", gap, [
    skinButton(ctx, style, "PrimaryButton", {x: 0, y: 0, w, h}, word(ctx, "start"), act("game.start"), buttonLook(style, true)),
    skinButton(ctx, style, "SecondaryButton", {x: 0, y: 0, w, h}, word(ctx, "load"), act("load.open"), buttonLook(style, false)),
  ]);
}

/** A panel with a heading and a back button, to start a custom screen from. */
export function card(ctx: Ctx, style: Style): StudioNode {
  const w = px(ctx, 900);
  const h = px(ctx, 560);
  const rect = {x: Math.round((ctx.w - w) / 2), y: Math.round((ctx.h - h) / 2), w, h};
  const buttonW = px(ctx, 220);
  const buttonH = px(ctx, style.art.button.normal.h);
  return group("Card", rect, undefined, [
    picture(ctx, style, "CardPaper", style.art.panel, {x: 0, y: 0, w, h}),
    text(ctx, "CardTitle", {x: px(ctx, 80), y: px(ctx, 64), w: w - px(ctx, 160), h: px(ctx, 64)}, say(ctx, {zh: "標題", zhCN: "标题", en: "Heading", ja: "見出し"}), {
      size: 42, color: style.ink, align: "Center", valign: "Center", font: style.font, spacing: 6,
    }),
    skinButton(ctx, style, "CardClose", {x: Math.round((w - buttonW) / 2), y: h - px(ctx, 64) - buttonH, w: buttonW, h: buttonH}, word(ctx, "back"),
      act("overlay.close"), buttonLook(style, false)),
  ], {showTransition: show(ctx, 0.3, {y: 16, ease: "cubic"})});
}
