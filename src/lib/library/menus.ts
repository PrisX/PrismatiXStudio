// In-game menu screens of the library: save and load, settings, the
// backlog, the gallery, credits and a chapter card, each in its style's own
// manner (washi pages with a seal heading and bookmark tabs; stitched cards
// on a dotted page with bubble tabs; gold-framed night pages with diamond
// tabs and Roman numerals).

import type {JsonValue, StudioDocument, StudioNode} from "../screens/model.ts";
import {
  act, at, button, group, look, node, ornament, picture, px, say, screenDocument, show, skinButton, text, type Ctx,
} from "./kit.ts";
import {backButton, buttonLook, confirmDialog, licensesLink, menuBackdrop, screenHeading} from "./pieces.ts";
import {styles, type Style, type StyleId} from "./styles.ts";
import {pageLabel, word} from "./words.ts";
import {playerItemFields} from "../story/sdk/player-item-fields.js";

/**
 * Whether a save slot can wear the QUICK / AUTO tag: the engine's build takes
 * item.isQuick, item.isAuto and item.groupLabel (sync:sdk tries them).
 */
export const slotTags = ["isQuick", "isAuto", "groupLabel"].every((field) => playerItemFields["saveLoad.slots"]?.includes(field));

/** Pages and slots per page the save screens are laid out for (`player.saveLayout`). */
export const savePages = 6;
export const slotsPerPage = 6;

// Save and load ----------------------------------------------------------------------

/**
 * One save slot, as commercial visual novels lay them out: the save's
 * picture on the left; its number and when it was made on the first row; the
 * chapter; who spoke and the line on screen. An empty slot says so where the
 * chapter goes. Bound to `saveLoad.slots` (engine bd2abc4d): `title` is the
 * chapter (the time for a story without chapters), `subtitle` the time,
 * `speaker` and `line` the line on screen.
 */
function slotCell(ctx: Ctx, style: Style, mode: "save" | "load", cellW: number, cellH: number): StudioNode {
  const thumbH = cellH - px(ctx, 48);
  const thumbW = Math.round(thumbH * 16 / 9);
  const thumb = {x: px(ctx, 26), y: px(ctx, 24), w: thumbW, h: thumbH};
  const textX = thumb.x + thumbW + px(ctx, 30);
  const textW = cellW - textX - px(ctx, 36);
  const ignore = {mouseFilter: "Ignore"};
  const rowH = px(ctx, 40);
  const top = px(ctx, 20);
  // The slot's number, in the style's manner; the quick and auto saves wear their tag instead
  // (item.groupLabel, QUICK / 快速 in the player's language; item.isQuick and item.isAuto decide,
  // engine 84843b8b). A condition takes one path, so the number sits inside two groups that
  // hide it for either tag.
  const numberNode: StudioNode = style.id === "pastel"
    ? group("NumberBubble", {x: 0, y: 0, w: px(ctx, 52), h: rowH}, {backgroundColor: "#F38FAAFF", cornerRadius: px(ctx, 20)}, [
      text(ctx, "SlotNumber", {x: 0, y: 0, w: px(ctx, 52), h: rowH}, "", {size: 22, color: "#FFFFFFFF", align: "Center", valign: "Center", bind: {text: "item.number"}}),
    ], ignore)
    : text(ctx, "SlotNumber", {x: 0, y: 0, w: px(ctx, 120), h: rowH}, "", {
      size: style.id === "washi" ? 34 : 28, color: style.accent, valign: "Center", font: style.font, spacing: style.id === "nocturne" ? 6 : 2,
      bind: {text: "item.number"}, extra: ignore,
    });
  const numberRow = {x: textX, y: top, w: px(ctx, 130), h: rowH};
  const tag = (name: string, when: string): StudioNode => {
    const w = px(ctx, style.id === "pastel" ? 112 : style.id === "washi" ? 104 : 120);
    const h = px(ctx, style.id === "nocturne" ? 34 : 36);
    const box = {x: textX, y: top + Math.round((rowH - h) / 2), w, h};
    // Washi: a vermilion seal; After School: a sky-blue bubble beside the pink numbers; Nocturne: a gold-ruled plaque.
    const look: Record<string, JsonValue> = style.id === "washi" ? {backgroundColor: style.accent, cornerRadius: px(ctx, 3)}
      : style.id === "pastel" ? {backgroundColor: "#7CC3E6FF", cornerRadius: px(ctx, 18)}
      : {backgroundColor: "#C9A45C1F", borderColor: "#C9A45CCC", borderWidth: Math.max(1, px(ctx, 1.5)), cornerRadius: px(ctx, 2)};
    const ink = style.id === "nocturne" ? "#EAD39EFF" : style.onAccent;
    return group(name, box, look, [
      text(ctx, `${name}Label`, {x: 0, y: 0, w, h}, "", {
        size: style.id === "pastel" ? 19 : 18, color: ink, align: "Center", valign: "Center", font: style.font, spacing: style.id === "nocturne" ? 4 : 2,
        bind: {text: "item.groupLabel"}, extra: ignore,
      }),
    ], {...ignore, visibleWhen: when});
  };
  // Only where the engine's build takes the tags' fields (PXBUILD1102 otherwise): engine 1e6fd3b4 and newer
  // (the pin since 35030435) does, so the quick and auto saves wear their tag; an older engine shows the number alone.
  const number: StudioNode[] = slotTags ? [
    group("NumberUnlessQuick", numberRow, undefined, [
      group("NumberUnlessAuto", {x: 0, y: 0, w: numberRow.w, h: rowH}, undefined, [numberNode], {...ignore, visibleWhen: "!item.isAuto"}),
    ], {...ignore, visibleWhen: "!item.isQuick"}),
    tag("QuickTag", "item.isQuick"),
    tag("AutoTag", "item.isAuto"),
  ] : [group("SlotNumberRow", numberRow, undefined, [numberNode], ignore)];
  return node("Group", {name: "Cell", size: [cellW, cellH]}, [
    skinButton(ctx, style, "SlotButton", {x: 0, y: 0, w: cellW, h: cellH}, "", act(mode === "save" ? "save.slot" : "load.slot", {slot: "$key"}),
      {skin: style.art.slot, size: 20, color: style.ink}, {position: undefined, size: undefined, fill: true, enabledWhen: "item.enabled"}),
    group("ThumbWell", thumb, {backgroundColor: style.dark ? "#FFFFFF0D" : style.id === "pastel" ? "#E3F3FCFF" : "#2B252114"}, [], ignore),
    node("Image", {name: "Thumbnail", ...at(thumb), scaleMode: "Fill", bind: {path: "item.image"}, visibleWhen: "item.occupied", mouseFilter: "Ignore"}),
    picture(ctx, style, "ThumbFrame", style.art.frame, {x: thumb.x - px(ctx, 5), y: thumb.y - px(ctx, 5), w: thumbW + px(ctx, 10), h: thumbH + px(ctx, 10)}),
    ...number,
    text(ctx, "SlotDate", {x: textX + px(ctx, 140), y: top, w: textW - px(ctx, 140), h: rowH}, "", {
      size: 20, color: style.muted, align: "Right", valign: "Center", font: style.font, spacing: 1, bind: {text: "item.subtitle"}, visibleWhen: "item.occupied", extra: ignore,
    }),
    // The words below the first row stay inside the slot, however long the chapter or the line.
    group("SlotWords", {x: textX, y: top + rowH + px(ctx, 6), w: textW, h: cellH - top - rowH - px(ctx, 26)}, undefined, [
      text(ctx, "SlotTitle", {x: 0, y: 0, w: textW, h: px(ctx, 44)}, "", {
        size: 28, color: style.ink, valign: "Center", font: style.font, bind: {text: "item.title"}, visibleWhen: "item.occupied", extra: ignore,
      }),
      text(ctx, "SlotSpeaker", {x: 0, y: px(ctx, 50), w: textW, h: px(ctx, 28)}, "", {
        size: 19, color: style.accent, valign: "Center", font: style.font, spacing: 1, bind: {text: "item.speaker"}, visibleWhen: "item.occupied", extra: ignore,
      }),
      text(ctx, "SlotLine", {x: 0, y: px(ctx, 78), w: textW, h: px(ctx, 32)}, "", {
        size: 21, color: style.muted, valign: "Center", font: style.font, bind: {text: "item.line"}, visibleWhen: "item.occupied", extra: ignore,
      }),
      text(ctx, "SlotEmpty", {x: 0, y: 0, w: textW, h: px(ctx, 44)}, word(ctx, "empty"), {
        size: 26, color: style.muted, valign: "Center", font: style.font, spacing: 4, visibleWhen: "!item.occupied", extra: ignore,
      }),
    ], {...ignore, clipContent: true}),
  ]);
}

/** Page tabs: bookmark slips down the right (Washi) or a row of bubbles / diamonds under the slots. */
function pageTabs(ctx: Ctx, style: Style, area: {x: number; y: number}, vertical: boolean): StudioNode {
  const tab = style.art.tab;
  const k = style.id === "washi" ? 0.86 : 1;
  const w = px(ctx, tab.normal.w * k);
  const h = px(ctx, tab.normal.h * k);
  const gap = px(ctx, style.id === "washi" ? 4 : 22);
  const tabs: StudioNode[] = [];
  for (let page = 1; page <= savePages; page += 1) {
    const x = vertical ? 0 : (page - 1) * (w + gap);
    const y = vertical ? (page - 1) * (h + gap) : 0;
    const label = pageLabel(style.id, page);
    const textBox = {x, y: y + (style.id === "washi" ? px(ctx, 6) : 0), w, h: style.id === "washi" ? Math.round(h * 0.72) : h};
    const size = style.id === "washi" ? 28 : style.id === "pastel" ? 26 : 22;
    tabs.push(
      skinButton(ctx, style, `Page${page}`, {x, y, w, h}, "", act("saveLoad.page", {argument: String(page)}), {skin: tab, size, color: style.ink},
        {visibleWhen: `!saveLoad.page${page}`, accessibilityLabel: say(ctx, {zh: `第 ${page} 頁`, zhCN: `第 ${page} 页`, en: `Page ${page}`, ja: `${page} ページ`}), accessibilityFocusOrder: 100 + page}),
      text(ctx, `Page${page}Label`, textBox, label, {size, color: style.ink, align: "Center", valign: "Center", font: style.font, visibleWhen: `!saveLoad.page${page}`, extra: {mouseFilter: "Ignore"}}),
      picture(ctx, style, `Page${page}On`, tab.on, {x, y, w, h}, {visibleWhen: `saveLoad.page${page}`}),
      text(ctx, `Page${page}OnLabel`, textBox, label, {size, color: style.id === "nocturne" ? "#0B0F1CFF" : "#FFFFFFFF", align: "Center", valign: "Center", font: style.font,
        visibleWhen: `saveLoad.page${page}`, extra: {mouseFilter: "Ignore"}}),
    );
  }
  const total = savePages;
  const size = vertical ? [w, total * h + (total - 1) * gap] : [total * w + (total - 1) * gap, h];
  return node("Group", {name: "PageTabs", position: [Math.round(area.x), Math.round(area.y)], size, mouseFilter: "Ignore"}, tabs);
}

/** Save or load: six slot cards a page (picture, number, time, chapter, line), page tabs, delete mode and a question before deleting or saving over, back and title. */
export function saveLoad(ctx: Ctx, styleId: StyleId, mode: "save" | "load"): StudioDocument {
  const style = styles[styleId];
  const cellW = px(ctx, 820);
  const cellH = px(ctx, 196);
  const gapX = px(ctx, 28);
  const gapY = px(ctx, 22);
  const gridW = cellW * 2 + gapX;
  const gridH = cellH * 3 + gapY * 2;
  const gridX = style.id === "washi" ? px(ctx, 110) : Math.round((ctx.w - gridW) / 2);
  const gridY = px(ctx, 214);
  const heading = mode === "save" ? word(ctx, "save") : word(ctx, "loadTitle");
  const tabs = style.id === "washi"
    ? pageTabs(ctx, style, {x: gridX + gridW + px(ctx, 30), y: gridY}, true)
    : pageTabs(ctx, style, {x: Math.round(ctx.w / 2 - (savePages * px(ctx, 60) + (savePages - 1) * px(ctx, 22)) / 2), y: gridY + gridH + px(ctx, 30)}, false);
  const titleW = px(ctx, 220);
  const buttonH = px(ctx, style.art.button.normal.h);
  const barY = ctx.h - px(ctx, 60) - buttonH;
  return screenDocument(mode === "save" ? "Save" : "Load", ctx, mode === "save" ? "SaveRoot" : "LoadRoot", [
    ...menuBackdrop(ctx, style),
    ...screenHeading(ctx, style, heading),
    node("ItemsGrid", {
      name: "Slots", ...at({x: gridX, y: gridY, w: gridW, h: gridH}),
      items: {path: "saveLoad.slots", key: "key"}, columns: 2, itemExtent: [cellW, cellH], gap: [gapX, gapY],
      itemShowTransition: show(ctx, 0.45, {y: 16, ease: "cubic"}), stagger: 0.04,
    }, [slotCell(ctx, style, mode, cellW, cellH)]),
    tabs,
    ...deleteControls(ctx, style, {x: gridX, y: barY, h: buttonH}),
    skinButton(ctx, style, "ToTitle", {x: ctx.w - px(ctx, 110) - titleW * 2 - px(ctx, 24), y: barY, w: titleW, h: buttonH},
      word(ctx, "title"), act("title.open"), buttonLook(style, false, 26)),
    backButton(ctx, style),
    slotConfirm(ctx, style),
    // Loading asks through the Player's confirmations (player.confirmations.load); saving over and deleting ask in SlotConfirm.
    ...(mode === "load" ? [confirmDialog(ctx, style)] : []),
  ]);
}

/**
 * Delete at the bottom left: it turns on delete mode (`saveLoad.deleteMode`),
 * where the next save picked is deleted after SlotConfirm asks. While it is on
 * the button wears the style's primary look and a hint says what to do.
 */
function deleteControls(ctx: Ctx, style: Style, bar: {x: number; y: number; h: number}): StudioNode[] {
  const w = px(ctx, 180);
  const rect = {x: bar.x, y: bar.y, w, h: bar.h};
  const label = word(ctx, "deleteSave");
  return [
    skinButton(ctx, style, "DeleteMode", rect, label, act("saveLoad.deleteMode"), buttonLook(style, false, 26),
      {visibleWhen: "!saveLoad.deleteMode", accessibilityLabel: label}),
    skinButton(ctx, style, "DeleteModeOn", rect, label, act("saveLoad.deleteMode"), buttonLook(style, true, 26),
      {visibleWhen: "saveLoad.deleteMode", accessibilityLabel: label}),
    text(ctx, "DeleteHint", {x: bar.x + w + px(ctx, 28), y: bar.y, w: px(ctx, 760), h: bar.h}, word(ctx, "deleteHint"), {
      size: 24, color: style.accent, valign: "Center", font: style.font, spacing: 1, visibleWhen: "saveLoad.deleteMode",
      extra: {accessibilityRole: "status", mouseFilter: "Ignore"},
    }),
  ];
}

/**
 * The question before a save is written over or deleted (the Player's
 * SlotConfirm: it shows `saveLoad.confirm.overwrite` or `.delete`, focus
 * starts on SlotConfirmCancel), on the style's dialog paper.
 */
function slotConfirm(ctx: Ctx, style: Style): StudioNode {
  const width = px(ctx, 720);
  const height = px(ctx, 360);
  const card = {x: Math.round((ctx.w - width) / 2), y: Math.round((ctx.h - height) / 2), w: width, h: height};
  const buttonW = px(ctx, 220);
  const buttonH = px(ctx, style.art.button.normal.h);
  const gap = px(ctx, 28);
  const left = Math.round((width - buttonW * 2 - gap) / 2);
  const buttonY = height - px(ctx, 56) - buttonH;
  const question = (name: string, words: string, when: string) => text(ctx, name, {x: px(ctx, 60), y: px(ctx, 96), w: width - px(ctx, 120), h: px(ctx, 120)}, words, {
    size: 32, color: style.ink, align: "Center", valign: "Center", wrap: true, font: style.font, visibleWhen: when,
  });
  return group("SlotConfirm", "fill", {backgroundColor: style.dim}, [
    group("SlotConfirmCard", card, undefined, [
      picture(ctx, style, "SlotConfirmPaper", style.art.panel, {x: 0, y: 0, w: width, h: height}),
      question("SlotConfirmOverwrite", word(ctx, "overwriteAsk"), "saveLoad.confirm.overwrite"),
      question("SlotConfirmDeleteAsk", word(ctx, "deleteAsk"), "saveLoad.confirm.delete"),
      skinButton(ctx, style, "SlotConfirmCancel", {x: left, y: buttonY, w: buttonW, h: buttonH}, word(ctx, "cancel"), act("saveLoad.confirm.cancel"), buttonLook(style, false, 28)),
      skinButton(ctx, style, "SlotConfirmAccept", {x: left + buttonW + gap, y: buttonY, w: buttonW, h: buttonH}, word(ctx, "overwrite"), act("saveLoad.confirm.accept"),
        buttonLook(style, true, 28), {visibleWhen: "saveLoad.confirm.overwrite"}),
      skinButton(ctx, style, "SlotConfirmDelete", {x: left + buttonW + gap, y: buttonY, w: buttonW, h: buttonH}, word(ctx, "deleteSave"), act("saveLoad.confirm.accept"),
        buttonLook(style, true, 28), {visibleWhen: "saveLoad.confirm.delete"}),
    ], {showTransition: show(ctx, 0.28, {y: 12, scale: 0.97, ease: "cubic"})}),
  ], {visible: false, bind: {visible: "saveLoad.confirm.visible"}, modalCapture: true, accessibilityRole: "dialog", showTransition: show(ctx, 0.18)});
}

// Settings ---------------------------------------------------------------------------

function sectionHeader(ctx: Ctx, style: Style, name: string, label: string, iconName: string, x: number, y: number, width: number): StudioNode[] {
  if (style.id === "washi") {
    return [
      ornament(ctx, style, `${name}Seal`, {file: "seal-round.png", w: 40, h: 40, scale: 2}, x, y + px(ctx, 4)),
      text(ctx, name, {x: x + px(ctx, 54), y, w: width - px(ctx, 54), h: px(ctx, 48)}, label, {size: 32, color: style.accent, valign: "Center", font: style.font, spacing: 6}),
      ornament(ctx, style, `${name}Rule`, {file: "rule.png", w: 720, h: 20, scale: 2}, x, y + px(ctx, 54), {size: [width, px(ctx, 14)], opacity: 0.5}),
    ];
  }
  if (style.id === "pastel") {
    return [
      group(`${name}Badge`, {x, y, w: px(ctx, 48), h: px(ctx, 48)}, {backgroundColor: "#FDE4EBFF", cornerRadius: px(ctx, 24)}, [
        ornament(ctx, style, `${name}Icon`, {file: `icon-${iconName}-normal.png`, w: 48, h: 48, scale: 2}, px(ctx, 6), px(ctx, 6), {}, 0.75),
      ], {mouseFilter: "Ignore"}),
      text(ctx, name, {x: x + px(ctx, 62), y, w: width - px(ctx, 62), h: px(ctx, 48)}, label, {size: 30, color: style.accent, valign: "Center", spacing: 2}),
      node("ColorRect", {name: `${name}Line`, position: [x, y + px(ctx, 60)], size: [width, Math.max(2, px(ctx, 3))], color: "#F9CAD7FF"}),
    ];
  }
  return [
    ornament(ctx, style, `${name}Star`, {file: "star.png", w: 32, h: 32, scale: 2}, x, y + px(ctx, 8)),
    text(ctx, name, {x: x + px(ctx, 44), y, w: width - px(ctx, 44), h: px(ctx, 48)}, label, {size: 30, color: style.accent, valign: "Center", font: style.font, spacing: 10}),
    node("ColorRect", {name: `${name}Line`, position: [x, y + px(ctx, 58)], size: [width, Math.max(1, px(ctx, 1))], color: "#7E6838FF"}),
  ];
}

function sliderRow(ctx: Ctx, style: Style, name: string, label: string, valuePath: string, x: number, y: number, width: number): StudioNode[] {
  const labelW = px(ctx, 190);
  const valueW = px(ctx, 76);
  const sliderW = width - labelW - valueW - px(ctx, 30);
  const rowH = px(ctx, 56);
  const folder = `Content/UI/Library/${style.skin}`;
  return [
    text(ctx, `${name}Label`, {x, y, w: labelW, h: rowH}, label, {size: 28, color: style.ink, valign: "Center", font: style.font, spacing: 2}),
    node("Slider", {
      name, ...at({x: x + labelW, y, w: sliderW, h: rowH}), minimum: 0, maximum: 100, value: 80,
      railPath: `${folder}/${style.art.rail.file}`, railPressedPath: `${folder}/${style.art.fill.file}`, fillRailToValue: true,
      knobPath: `${folder}/${style.art.knob.file}`, railHeight: px(ctx, style.art.rail.h), knobSize: px(ctx, style.art.knob.w),
    }),
    text(ctx, `${name}Value`, {x: x + width - valueW, y, w: valueW, h: rowH}, "", {size: 26, color: style.accent, align: "Right", valign: "Center", font: style.font, bind: {text: valuePath}}),
  ];
}

/** A radio pair: the chosen option shows the filled mark; the words take the accent under the pointer. */
function radioRow(ctx: Ctx, style: Style, name: string, label: string, options: {key: string; text: string; action: JsonValue; on: string}[],
  x: number, y: number, width: number): StudioNode[] {
  const labelW = px(ctx, 190);
  const rowH = px(ctx, 56);
  const optionW = Math.floor((width - labelW) / options.length);
  const mark = px(ctx, 40);
  const nodes: StudioNode[] = [text(ctx, `${name}Label`, {x, y, w: labelW, h: rowH}, label, {size: 28, color: style.ink, valign: "Center", font: style.font, spacing: 2})];
  options.forEach((option, index) => {
    const ox = x + labelW + index * optionW;
    const markRect = {x: ox, y: y + Math.round((rowH - mark) / 2), w: mark, h: mark};
    nodes.push(
      picture(ctx, style, `${name}${option.key}Mark`, style.art.radioOn, markRect, {visibleWhen: option.on}),
      picture(ctx, style, `${name}${option.key}Off`, style.art.radioOff, markRect, {visibleWhen: `!${option.on}`}),
      button(ctx, `${name}${option.key}`, {x: ox + mark + px(ctx, 6), y, w: optionW - mark - px(ctx, 12), h: rowH}, option.text, option.action,
        look({backgroundColor: "#00000000", cornerRadius: 2, textColor: style.ink, hoverTextColor: style.accent}, 27, "Left", style.font)),
      button(ctx, `${name}${option.key}Hit`, markRect, "", option.action, look({backgroundColor: "#00000000", cornerRadius: 2}, 10), {accessibilityLabel: option.text}),
    );
  });
  return nodes;
}

/** Settings: sound and text on the left, the screen and skipping on the right, a live text preview below. */
export function settings(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const left = px(ctx, 150);
  const column = px(ctx, 760);
  const right = ctx.w - left - column;
  const row = px(ctx, 76);
  const top = px(ctx, 236);
  const content = top + px(ctx, 84);
  const preview = {x: left, y: px(ctx, 790), w: ctx.w - left * 2, h: px(ctx, 136)};
  const resetW = px(ctx, 240);
  return screenDocument("Settings", ctx, "SettingsRoot", [
    ...menuBackdrop(ctx, style),
    ...screenHeading(ctx, style, word(ctx, "settings")),
    ...sectionHeader(ctx, style, "SoundSection", word(ctx, "sound"), "sound", left, top, column),
    ...sliderRow(ctx, style, "BGM", word(ctx, "music"), "settings.bgmValue", left, content, column),
    ...sliderRow(ctx, style, "SE", word(ctx, "effects"), "settings.seValue", left, content + row, column),
    ...sliderRow(ctx, style, "Voice", word(ctx, "voice"), "settings.voiceValue", left, content + row * 2, column),
    ...sectionHeader(ctx, style, "TextSection", word(ctx, "text"), "text", right, top, column),
    ...sliderRow(ctx, style, "TextSpeed", word(ctx, "textSpeed"), "settings.textSpeedValue", right, content, column),
    ...radioRow(ctx, style, "SkipMode", word(ctx, "skipMode"), [
      {key: "Read", text: word(ctx, "readOnly"), action: act("set.skipread.value", {value: true}), on: "settings.skipReadOnly"},
      {key: "All", text: word(ctx, "all"), action: act("set.skipread.value", {value: false}), on: "settings.skipAll"},
    ], right, content + row, column),
    ...sectionHeader(ctx, style, "DisplaySection", word(ctx, "display"), "display", right, content + row * 2 + px(ctx, 24), column),
    ...radioRow(ctx, style, "Display", word(ctx, "screenMode"), [
      {key: "Window", text: word(ctx, "window"), action: act("set.fullscreen.value", {value: false}), on: "settings.windowed"},
      {key: "Full", text: word(ctx, "fullscreen"), action: act("set.fullscreen.value", {value: true}), on: "settings.fullscreen"},
    ], right, content + row * 3 + px(ctx, 32), column),
    group("PreviewCard", preview, undefined, [
      picture(ctx, style, "PreviewPaper", style.art.panel, {x: 0, y: 0, w: preview.w, h: preview.h}),
      text(ctx, "Preview", {x: px(ctx, 80), y: px(ctx, 30), w: preview.w - px(ctx, 220), h: px(ctx, 76)}, "", {
        size: 31, color: style.ink, valign: "Center", font: style.font, bind: {text: "settings.preview"},
      }),
      ornament(ctx, style, "PreviewGlyph", style.art.wait, preview.w - px(ctx, 120), px(ctx, 52), {visibleWhen: "settings.previewWaiting"}),
    ], {mouseFilter: "Ignore"}),
    skinButton(ctx, style, "Reset", {x: left, y: ctx.h - px(ctx, 60) - px(ctx, style.art.button.normal.h), w: resetW, h: px(ctx, style.art.button.normal.h)},
      word(ctx, "reset"), act("settings.reset"), buttonLook(style, false, 26)),
    // The licences the game ships, beside the way back (as the stock settings screen has them).
    licensesLink(ctx, style, {x: ctx.w - px(ctx, 110) - px(ctx, 220) - px(ctx, 24) - px(ctx, 160), y: ctx.h - px(ctx, 60) - px(ctx, style.art.button.normal.h),
      w: px(ctx, 160), h: px(ctx, style.art.button.normal.h)}),
    backButton(ctx, style),
    confirmDialog(ctx, style),
  ]);
}

// Backlog ----------------------------------------------------------------------------

/** The backlog: the lines read so far, the speaker set apart above each, voice replay and jump back. */
export function backlog(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const onSheet = style.id === "pastel";
  const sheet = {x: px(ctx, 220), y: px(ctx, 164), w: ctx.w - px(ctx, 440), h: px(ctx, 800)};
  const listX = onSheet ? sheet.x + px(ctx, 110) : px(ctx, 280);
  const listW = onSheet ? sheet.w - px(ctx, 220) : ctx.w - px(ctx, 560);
  const listY = onSheet ? sheet.y + px(ctx, 60) : px(ctx, 220);
  const rowH = px(ctx, 150);
  // Whole rows only, so a list scrolled to its end shows no cut-off line.
  const listH = rowH * (onSheet ? 4 : 4) + px(ctx, 10);
  const iconSize = px(ctx, 48);
  const line = style.id === "washi" ? "#5C514733" : style.id === "pastel" ? "#BFE3F6FF" : "#7E683866";
  const speakerColor = style.id === "nocturne" ? "#D9BC7CFF" : style.accent;
  const entry = node("Group", {name: "Entry", size: [listW, rowH]}, [
    text(ctx, "EntrySpeaker", {x: 0, y: px(ctx, 12), w: listW - px(ctx, 160), h: px(ctx, 40)}, "", {size: 27, color: speakerColor, valign: "Center", font: style.font, spacing: 3,
      bind: {text: "item.speaker"}}),
    text(ctx, "EntryText", {x: px(ctx, 0), y: px(ctx, 54), w: listW - px(ctx, 160), h: rowH - px(ctx, 66)}, "", {size: 29, color: style.ink, wrap: true, font: style.font,
      bind: {text: "item.text"}}),
    skinButton(ctx, style, "EntryVoice", {x: listW - iconSize * 2 - px(ctx, 20), y: px(ctx, 10), w: iconSize, h: iconSize}, "", act("backlog.voice", {index: "$index"}),
      {skin: style.art.icon("voice"), size: 10, color: style.ink}, {visibleWhen: "item.voice", accessibilityLabel: say(ctx, {zh: "重播語音", zhCN: "重播语音", en: "Replay voice", ja: "ボイス再生"})}),
    skinButton(ctx, style, "EntryJump", {x: listW - iconSize, y: px(ctx, 10), w: iconSize, h: iconSize}, "", act("backlog.rollback", {index: "$index"}),
      {skin: style.art.icon("jump"), size: 10, color: style.ink}, {accessibilityLabel: say(ctx, {zh: "回到這句", zhCN: "回到这句", en: "Jump back here", ja: "ここに戻る"})}),
    node("ColorRect", {name: "EntryRule", position: [0, rowH - Math.max(1, px(ctx, 2))], size: [listW, Math.max(1, px(ctx, 2))], color: line}),
  ]);
  return screenDocument("Backlog", ctx, "BacklogRoot", [
    ...menuBackdrop(ctx, style),
    ...(onSheet ? [picture(ctx, style, "Sheet", style.art.sheet, sheet)] : []),
    ...screenHeading(ctx, style, word(ctx, "backlog")),
    node("ItemsList", {name: "Entries", ...at({x: listX, y: listY, w: listW, h: listH}), clipContent: true,
      items: {path: "backlog.entries", key: "key"}, itemExtent: [listW, rowH], gap: [0, 0]}, [entry]),
    backButton(ctx, style),
  ]);
}

// Gallery ----------------------------------------------------------------------------

/** The gallery: unlocked pictures in the style's frames, locked ones veiled with a lock. */
export function gallery(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const left = px(ctx, 180);
  const gridW = ctx.w - left * 2;
  const columns = 4;
  const gap = px(ctx, 34);
  const cellW = Math.floor((gridW - gap * (columns - 1)) / columns);
  const imageH = Math.round(cellW * 9 / 16);
  const cellH = imageH + px(ctx, 58);
  const lockIcon = style.id === "nocturne" ? "keyhole" : "lock";
  const veil = style.dark ? "#0B0F1CF0" : style.id === "pastel" ? "#FDE4EBF2" : "#E7DCC4F2";
  const item = node("Group", {name: "Item", size: [cellW, cellH]}, [
    group("ItemWell", {x: 0, y: 0, w: cellW, h: imageH}, {backgroundColor: veil}, [], {mouseFilter: "Ignore"}),
    node("Image", {name: "ItemImage", ...at({x: 0, y: 0, w: cellW, h: imageH}), scaleMode: "Fill", bind: {path: "item.image"}, visibleWhen: "item.enabled", mouseFilter: "Ignore"}),
    ornament(ctx, style, "ItemLock", {file: `icon-${lockIcon}-normal.png`, w: 48, h: 48, scale: 2}, Math.round(cellW / 2 - px(ctx, 24)), Math.round(imageH / 2 - px(ctx, 40)),
      {visibleWhen: "!item.enabled"}),
    text(ctx, "ItemLocked", {x: 0, y: Math.round(imageH / 2 + px(ctx, 12)), w: cellW, h: px(ctx, 34)}, word(ctx, "locked"), {
      size: 22, color: style.muted, align: "Center", valign: "Center", font: style.font, spacing: 4, visibleWhen: "!item.enabled", extra: {mouseFilter: "Ignore"},
    }),
    node("TextureButton", {
      name: "ItemButton", ...at({x: -px(ctx, 6), y: -px(ctx, 6), w: cellW + px(ctx, 12), h: imageH + px(ctx, 12)}),
      normalPath: `Content/UI/Library/${style.skin}/${style.art.frame.file}`, hoverPath: `Content/UI/Library/${style.skin}/${style.art.frameHover.file}`,
      pressedPath: `Content/UI/Library/${style.skin}/${style.art.frameHover.file}`,
      slice: style.art.frame.slice!, sliceScale: Math.round((ctx.k / 2) * 10000) / 10000,
      action: act("cg.view", {resource: "$key"}), enabledWhen: "item.enabled", focusMode: "All", hoverScale: 1.03,
    }),
    text(ctx, "ItemTitle", {x: 0, y: imageH + px(ctx, 14), w: cellW, h: px(ctx, 36)}, "", {size: 23, color: style.ink, align: "Center", valign: "Center", font: style.font,
      bind: {text: "item.title"}}),
  ]);
  return screenDocument("Gallery", ctx, "GalleryRoot", [
    ...menuBackdrop(ctx, style),
    ...screenHeading(ctx, style, word(ctx, "gallery")),
    node("ItemsGrid", {name: "Items", ...at({x: left, y: px(ctx, 236), w: gridW, h: ctx.h - px(ctx, 380)}), items: {path: "gallery.items", key: "key"},
      columns, itemExtent: [cellW, cellH], gap: [gap, gap], itemShowTransition: show(ctx, 0.5, {y: 18, ease: "cubic"}), stagger: 0.05}, [item]),
    backButton(ctx, style),
  ]);
}

// Credits ----------------------------------------------------------------------------

function creditRoles(ctx: Ctx): [string, string][] {
  return [
    [say(ctx, {zh: "劇本", zhCN: "剧本", en: "Story", ja: "シナリオ"}), say(ctx, {zh: "你的名字", zhCN: "你的名字", en: "Your Name", ja: "あなたの名前"})],
    [say(ctx, {zh: "原畫", zhCN: "原画", en: "Art", ja: "原画"}), say(ctx, {zh: "畫師名稱", zhCN: "画师名称", en: "The Artist", ja: "原画家"})],
    [say(ctx, {zh: "音樂", zhCN: "音乐", en: "Music", ja: "音楽"}), say(ctx, {zh: "作曲者", zhCN: "作曲者", en: "The Composer", ja: "作曲"})],
    [say(ctx, {zh: "引擎", zhCN: "引擎", en: "Engine", ja: "エンジン"}), "PrismatiX"],
  ];
}

/** Credits: roles and names, set in the style's manner; ends with thanks and the way back to the title. */
export function credits(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const roles = creditRoles(ctx);
  const mid = Math.round(ctx.w / 2);
  const titleW = px(ctx, 240);
  const titleButton = (x: number, y: number) => skinButton(ctx, style, "TitleButton", {x, y, w: titleW, h: px(ctx, style.art.button.normal.h)}, word(ctx, "title"),
    act("title.open"), buttonLook(style, false, 26), {showTransition: show(ctx, 0.6, {delay: 1.6, ease: "cubic"})});
  const page = picture(ctx, style, "Page", style.art.page, {x: 0, y: 0, w: ctx.w, h: ctx.h});
  const rowH = px(ctx, 112);
  const top = Math.round(ctx.h / 2 - (roles.length * rowH) / 2) + px(ctx, 10);
  const roleColor = style.id === "nocturne" ? "#C9A45CFF" : style.accent;
  const rows: StudioNode[] = roles.flatMap(([role, name], index) => [
    text(ctx, `Role${index + 1}`, {x: mid - px(ctx, 500), y: top + index * rowH, w: px(ctx, 1000), h: px(ctx, 38)}, role, {
      size: 25, color: roleColor, align: "Center", valign: "Center", font: style.font, spacing: 10, extra: {showTransition: show(ctx, 0.7, {y: 14, delay: 0.4 + index * 0.18, ease: "cubic"})}}),
    text(ctx, `Name${index + 1}`, {x: mid - px(ctx, 500), y: top + index * rowH + px(ctx, 40), w: px(ctx, 1000), h: px(ctx, 58)}, name, {
      size: 42, color: style.ink, align: "Center", valign: "Center", font: style.font, spacing: 4, extra: {showTransition: show(ctx, 0.7, {y: 14, delay: 0.5 + index * 0.18, ease: "cubic"})}}),
  ]);
  const head: StudioNode[] = style.id === "nocturne" ? [
    ornament(ctx, style, "Crest", {file: "crest.png", w: 440, h: 150, scale: 2}, mid - px(ctx, 220), top - px(ctx, 290), {showTransition: show(ctx, 1.2)}),
    text(ctx, "Heading", {x: px(ctx, 300), y: top - px(ctx, 150), w: ctx.w - px(ctx, 600), h: px(ctx, 70)}, word(ctx, "credits"), {
      size: 48, color: style.ink, align: "Center", valign: "Center", font: style.font, spacing: 20, extra: {accessibilityRole: "heading", showTransition: show(ctx, 1, {delay: 0.2})}}),
  ] : style.id === "pastel" ? [
    ornament(ctx, style, "HeadingRibbon", {file: "ribbon.png", w: 360, h: 84, scale: 2}, mid - px(ctx, 180), top - px(ctx, 190), {showTransition: show(ctx, 0.6, {scale: 0.7, ease: "back"})}),
    text(ctx, "Heading", {x: mid - px(ctx, 150), y: top - px(ctx, 184), w: px(ctx, 300), h: px(ctx, 60)}, word(ctx, "credits"), {
      size: 36, color: "#FFFFFFFF", align: "Center", valign: "Center", spacing: 4, extra: {accessibilityRole: "heading", showTransition: show(ctx, 0.6, {scale: 0.7, ease: "back"})}}),
  ] : [
    ornament(ctx, style, "HeadingSeal", {file: "seal.png", w: 96, h: 96, scale: 2}, mid - px(ctx, 48), top - px(ctx, 220)),
    text(ctx, "Heading", {x: px(ctx, 300), y: top - px(ctx, 110), w: ctx.w - px(ctx, 600), h: px(ctx, 70)}, word(ctx, "credits"), {
      size: 48, color: style.ink, align: "Center", valign: "Center", font: style.font, spacing: 16, extra: {accessibilityRole: "heading"}}),
  ];
  const thanksY = top + roles.length * rowH + px(ctx, 40);
  return screenDocument("Credits", ctx, "CreditsRoot", [
    page,
    ...(style.id === "washi" ? [ornament(ctx, style, "Waves", {file: "waves.png", w: 1920, h: 150, scale: 1}, 0, ctx.h - px(ctx, 150), {size: [ctx.w, px(ctx, 150)]})] : []),
    ...(style.id === "pastel" ? [picture(ctx, style, "Sheet", style.art.sheet, {x: mid - px(ctx, 620), y: top - px(ctx, 140), w: px(ctx, 1240), h: roles.length * rowH + px(ctx, 330)})] : []),
    ...(style.id === "nocturne" ? (["tl", "tr", "bl", "br"] as const).map((corner) => ornament(ctx, style, `Corner${corner.toUpperCase()}`, {file: `corner-${corner}.png`, w: 200, h: 200, scale: 2},
      corner.endsWith("l") ? px(ctx, 24) : ctx.w - px(ctx, 224), corner.startsWith("t") ? px(ctx, 24) : ctx.h - px(ctx, 224), {opacity: 0.8})) : []),
    ...head,
    ...rows,
    text(ctx, "Thanks", {x: px(ctx, 300), y: thanksY, w: ctx.w - px(ctx, 600), h: px(ctx, 52)}, word(ctx, "thanks"), {
      size: 32, color: style.ink, align: "Center", valign: "Center", font: style.font, spacing: 6, extra: {showTransition: show(ctx, 1, {delay: 1.4})}}),
    titleButton(mid - Math.round(titleW / 2), ctx.h - px(ctx, 130)),
  ]);
}

// Chapter card -----------------------------------------------------------------------

/**
 * A full-screen card with the chapter's title ([chapter] sets it); the
 * Story opens it with [ui route=chapter operation=push] and a click closes it.
 */
export function chapterCard(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const cx = Math.round(ctx.w / 2);
  const cy = Math.round(ctx.h / 2);
  let body: StudioNode[];
  if (style.id === "washi") {
    const vertical = ctx.lang !== "en";
    const enso = px(ctx, 740);
    body = [
      picture(ctx, style, "Page", style.art.page, {x: 0, y: 0, w: ctx.w, h: ctx.h}),
      // The ring's own centre sits a little up and left of the image's.
      ornament(ctx, style, "Enso", {file: "enso.png", w: 640, h: 640, scale: 1}, cx - Math.round(enso / 2) + px(ctx, 22), cy - Math.round(enso / 2) + px(ctx, 30), {opacity: 0.8,
        size: [enso, enso], showTransition: show(ctx, 1.4, {scale: 0.9, ease: "cubic"})}),
      vertical
        ? text(ctx, "ChapterTitle", {x: cx - px(ctx, 150), y: cy - px(ctx, 330), w: px(ctx, 300), h: px(ctx, 660)}, "", {size: 52, color: style.ink, font: style.font, vertical: true,
          valign: "Center", bind: {text: "chapter.title"}, extra: {showTransition: show(ctx, 1.2, {y: -18, delay: 0.5, ease: "cubic"})}})
        : text(ctx, "ChapterTitle", {x: px(ctx, 160), y: cy - px(ctx, 50), w: ctx.w - px(ctx, 320), h: px(ctx, 100)}, "", {size: 58, color: style.ink, font: style.font,
          align: "Center", valign: "Center", spacing: 6, bind: {text: "chapter.title"}, extra: {showTransition: show(ctx, 1.2, {delay: 0.5})}}),
      ornament(ctx, style, "ChapterSeal", {file: "seal.png", w: 96, h: 96, scale: 2}, cx + px(ctx, vertical ? 120 : 330), cy + px(ctx, vertical ? 150 : 40),
        {showTransition: show(ctx, 0.5, {scale: 1.5, delay: 1.4, ease: "back"})}, 0.7),
    ];
  } else if (style.id === "pastel") {
    const cardW = px(ctx, 1100);
    const cardH = px(ctx, 300);
    body = [
      picture(ctx, style, "Sky", style.art.backdrop, {x: 0, y: 0, w: ctx.w, h: ctx.h}),
      picture(ctx, style, "Card", style.art.panel, {x: cx - Math.round(cardW / 2), y: cy - Math.round(cardH / 2), w: cardW, h: cardH}, {showTransition: show(ctx, 0.6, {scale: 0.85, ease: "back"})}),
      // A long title takes a second line on the card.
      text(ctx, "ChapterTitle", {x: cx - Math.round(cardW / 2) + px(ctx, 80), y: cy - px(ctx, 85), w: cardW - px(ctx, 160), h: px(ctx, 170)}, "", {
        size: 60, color: style.ink, align: "Center", valign: "Center", wrap: true, bind: {text: "chapter.title"}, extra: {showTransition: show(ctx, 0.6, {y: 12, delay: 0.4, ease: "back"})}}),
      ornament(ctx, style, "Sparkle", {file: "sparkle.png", w: 40, h: 40, scale: 2}, cx + Math.round(cardW / 2) - px(ctx, 40), cy - Math.round(cardH / 2) - px(ctx, 24),
        {showTransition: show(ctx, 0.5, {scale: 0.2, delay: 0.8, ease: "back"})}, 1.5),
    ];
  } else {
    const dividerW = px(ctx, 560);
    body = [
      picture(ctx, style, "Night", style.art.page, {x: 0, y: 0, w: ctx.w, h: ctx.h}),
      ornament(ctx, style, "Crest", {file: "crest.png", w: 440, h: 150, scale: 2}, cx - px(ctx, 220), cy - px(ctx, 250), {showTransition: show(ctx, 1.4, {delay: 0.2})}),
      text(ctx, "ChapterTitle", {x: px(ctx, 160), y: cy - px(ctx, 60), w: ctx.w - px(ctx, 320), h: px(ctx, 100)}, "", {size: 58, color: style.ink, font: style.font,
        align: "Center", valign: "Center", spacing: 18, bind: {text: "chapter.title"}, extra: {showTransition: show(ctx, 1.6, {delay: 0.6})}}),
      ornament(ctx, style, "Divider", {file: "divider.png", w: 560, h: 36, scale: 2}, cx - Math.round(dividerW / 2), cy + px(ctx, 60), {showTransition: show(ctx, 1.2, {scale: 0.4, delay: 1, ease: "cubic"})}),
    ];
  }
  return screenDocument("Chapter", ctx, "ChapterRoot", [
    ...body,
    text(ctx, "ContinueHint", {x: 0, y: ctx.h - px(ctx, 110), w: ctx.w, h: px(ctx, 36)}, word(ctx, "continueHint"), {size: 22, color: style.muted, align: "Center", font: style.font, spacing: 6,
      extra: {showTransition: show(ctx, 0.8, {delay: 2})}}),
    // The whole card is the button that closes it.
    node("Button", {name: "Dismiss", fill: true, text: "", style: {backgroundColor: "#00000000"}, action: act("overlay.close"), focusMode: "All"}),
  ]);
}
