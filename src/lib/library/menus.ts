// In-game menu screens of the library: save and load, settings, history
// (backlog), gallery, credits and a chapter title card. Each opens over the
// game (or the title) on a scrim of its style.

import type {JsonValue, StudioDocument, StudioNode} from "../screens/model.ts";
import {act, at, button, group, node, px, say, screenDocument, show, surface, text, type Ctx} from "./kit.ts";
import {backButton, confirmDialog, screenHeading} from "./pieces.ts";
import {look, styles, type Style, type StyleId} from "./styles.ts";
import {word} from "./words.ts";

/** Slider images per style, written to Content/UI/Library/<skin>/. */
export const sliderSkinFiles = ["slider-rail.png", "slider-fill.png", "slider-knob.png"] as const;
export const skinFolder = (style: Style) => `Content/UI/Library/${style.skin}`;

function scrim(style: Style): StudioNode {
  return node("ColorRect", {name: "Scrim", fill: true, color: style.scrim});
}

// Save and load ----------------------------------------------------------------------

/** Save or load: two columns of slot cards with thumbnail, chapter and date. */
export function saveLoad(ctx: Ctx, styleId: StyleId, mode: "save" | "load"): StudioDocument {
  const style = styles[styleId];
  const left = px(ctx, 160);
  const gridW = ctx.w - left * 2;
  const columns = 2;
  const gap = px(ctx, 24);
  const cellW = Math.floor((gridW - gap * (columns - 1)) / columns);
  const cellH = px(ctx, 164);
  const gridY = px(ctx, 248);
  const gridH = ctx.h - gridY - px(ctx, 72);
  const pad = px(ctx, 14);
  const thumbH = cellH - pad * 2;
  const thumbW = Math.round(thumbH * 16 / 9);
  const textX = pad + thumbW + px(ctx, 28);
  const textW = cellW - textX - px(ctx, 24);
  const slot = act(mode === "save" ? "save.slot" : "load.slot", {slot: "$key"});
  const cell = node("Group", {name: "Cell", size: [cellW, cellH]}, [
    node("Button", {name: "SlotButton", fill: true, text: "", style: surface(ctx, style.well), action: slot, focusMode: "All", hoverScale: 1.01}),
    group("ThumbWell", {x: pad, y: pad, w: thumbW, h: thumbH}, surface(ctx, {backgroundColor: style.id === "paper" ? "#2B25210F" : "#FFFFFF0A", cornerRadius: Math.max(4, style.radius - 6)}), [], {mouseFilter: "Ignore"}),
    node("Image", {name: "Thumbnail", ...at({x: pad, y: pad, w: thumbW, h: thumbH}), scaleMode: "Fill", bind: {path: "item.image"}, visibleWhen: "item.occupied", mouseFilter: "Ignore"}),
    text(ctx, "SlotTitle", {x: textX, y: px(ctx, 30), w: textW, h: px(ctx, 40)}, "", {size: 28, color: style.ink, bind: {text: "item.title"},
      visibleWhen: "item.occupied", extra: {mouseFilter: "Ignore"}}),
    text(ctx, "SlotNote", {x: textX, y: px(ctx, 74), w: textW, h: px(ctx, 32)}, "", {size: 20, color: style.muted, bind: {text: "item.comment"},
      visibleWhen: "item.occupied", extra: {mouseFilter: "Ignore"}}),
    text(ctx, "SlotDate", {x: textX, y: cellH - px(ctx, 52), w: textW, h: px(ctx, 28)}, "", {size: 18, color: style.faint, bind: {text: "item.subtitle"},
      extra: {mouseFilter: "Ignore"}}),
    text(ctx, "SlotEmpty", {x: textX, y: 0, w: textW, h: cellH}, word(ctx, "empty"), {size: 22, color: style.faint, valign: "Center", visibleWhen: "!item.occupied",
      extra: {mouseFilter: "Ignore"}}),
  ]);
  const heading = mode === "save" ? word(ctx, "save") : word(ctx, "loadTitle");
  return screenDocument(mode === "save" ? "Save" : "Load", ctx, mode === "save" ? "SaveRoot" : "LoadRoot", [
    scrim(style),
    ...screenHeading(ctx, style, heading, mode === "save" ? "Save" : "Load"),
    backButton(ctx, style),
    node("ItemsGrid", {
      name: "Slots", ...at({x: left, y: gridY, w: gridW, h: gridH}),
      items: {path: "saveLoad.slots", key: "key"}, columns, itemExtent: [cellW, cellH], gap: [gap, gap],
      itemShowTransition: show(ctx, 0.4, {y: 14, ease: "cubic"}), stagger: 0.03,
    }, [cell]),
    confirmDialog(ctx, style),
  ]);
}

// Settings ---------------------------------------------------------------------------

function sliderRow(ctx: Ctx, style: Style, name: string, label: string, valuePath: string, x: number, y: number, width: number): StudioNode[] {
  const labelW = px(ctx, 220);
  const valueW = px(ctx, 70);
  const sliderW = width - labelW - valueW - px(ctx, 24);
  const rowH = px(ctx, 52);
  const folder = skinFolder(style);
  return [
    text(ctx, `${name}Label`, {x, y, w: labelW, h: rowH}, label, {size: 24, color: style.muted, valign: "Center"}),
    node("Slider", {
      name, ...at({x: x + labelW, y, w: sliderW, h: rowH}), minimum: 0, maximum: 100, value: 80,
      railPath: `${folder}/slider-rail.png`, railPressedPath: `${folder}/slider-fill.png`, fillRailToValue: true,
      knobPath: `${folder}/slider-knob.png`, railHeight: Math.max(4, px(ctx, 8)), knobSize: px(ctx, 30),
    }),
    text(ctx, `${name}Value`, {x: x + width - valueW, y, w: valueW, h: rowH}, "", {size: 22, color: style.ink, align: "Right", valign: "Center", bind: {text: valuePath}}),
  ];
}

/** Two buttons that pick one setting; the chosen one is marked by its style. */
function segmented(ctx: Ctx, style: Style, name: string, label: string, options: {key: string; text: string; action: JsonValue; on: string}[],
  x: number, y: number, width: number): StudioNode[] {
  const labelW = px(ctx, 220);
  const rowH = px(ctx, 52);
  const segW = Math.floor((width - labelW - px(ctx, 12) * (options.length - 1)) / options.length);
  const nodes: StudioNode[] = [text(ctx, `${name}Label`, {x, y, w: labelW, h: rowH}, label, {size: 24, color: style.muted, valign: "Center"})];
  options.forEach((option, index) => {
    const rect = {x: x + labelW + index * (segW + px(ctx, 12)), y, w: segW, h: rowH};
    // The chosen option shows as the primary button; the other as a plain one.
    nodes.push(button(ctx, `${name}${option.key}On`, rect, option.text, option.action, look(style.primary, 22), {visibleWhen: option.on}));
    nodes.push(button(ctx, `${name}${option.key}`, rect, option.text, option.action, look(style.secondary, 22), {visibleWhen: `!${option.on}`}));
  });
  return nodes;
}

/** Settings: sound and text on the left, display and skipping on the right, a live text preview. */
export function settings(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const left = px(ctx, 160);
  const column = Math.round((ctx.w - left * 2 - px(ctx, 120)) / 2);
  const right = left + column + px(ctx, 120);
  const row = px(ctx, 76);
  const top = px(ctx, 300);
  const section = (name: string, label: string, x: number, y: number) =>
    text(ctx, name, {x, y, w: column, h: px(ctx, 30)}, label.toUpperCase(), {size: 18, color: style.faint});
  const previewY = top + row * 5 + px(ctx, 40);
  return screenDocument("Settings", ctx, "SettingsRoot", [
    scrim(style),
    ...screenHeading(ctx, style, word(ctx, "settings"), "Settings"),
    backButton(ctx, style),
    section("SoundSection", word(ctx, "sound"), left, top - px(ctx, 52)),
    ...sliderRow(ctx, style, "BGM", word(ctx, "music"), "settings.bgmValue", left, top, column),
    ...sliderRow(ctx, style, "SE", word(ctx, "effects"), "settings.seValue", left, top + row, column),
    ...sliderRow(ctx, style, "Voice", word(ctx, "voice"), "settings.voiceValue", left, top + row * 2, column),
    section("TextSection", word(ctx, "text"), left, top + row * 3 + px(ctx, 10)),
    ...sliderRow(ctx, style, "TextSpeed", word(ctx, "textSpeed"), "settings.textSpeedValue", left, top + row * 3 + px(ctx, 52), column),
    section("DisplaySection", word(ctx, "display"), right, top - px(ctx, 52)),
    ...segmented(ctx, style, "Display", word(ctx, "display"), [
      {key: "Window", text: word(ctx, "window"), action: act("set.fullscreen.value", {value: false}), on: "settings.windowed"},
      {key: "Full", text: word(ctx, "fullscreen"), action: act("set.fullscreen.value", {value: true}), on: "settings.fullscreen"},
    ], right, top, column),
    ...segmented(ctx, style, "SkipMode", word(ctx, "skipMode"), [
      {key: "Read", text: word(ctx, "readOnly"), action: act("set.skipread.value", {value: true}), on: "settings.skipReadOnly"},
      {key: "All", text: word(ctx, "all"), action: act("set.skipread.value", {value: false}), on: "settings.skipAll"},
    ], right, top + row, column),
    button(ctx, "Reset", {x: right + px(ctx, 220), y: top + row * 2 + px(ctx, 8), w: px(ctx, 240), h: px(ctx, 52)}, word(ctx, "reset"), act("settings.reset"),
      look(style.quiet, 22)),
    group("PreviewCard", {x: left, y: previewY, w: ctx.w - left * 2, h: px(ctx, 120)}, surface(ctx, style.well), [
      text(ctx, "PreviewLabel", {x: px(ctx, 32), y: px(ctx, 20), w: px(ctx, 300), h: px(ctx, 26)}, word(ctx, "preview").toUpperCase(), {size: 16, color: style.faint}),
      text(ctx, "Preview", {x: px(ctx, 32), y: px(ctx, 52), w: ctx.w - left * 2 - px(ctx, 120), h: px(ctx, 44)}, "", {size: 28, color: style.ink, bind: {text: "settings.preview"}}),
      text(ctx, "PreviewGlyph", {x: ctx.w - left * 2 - px(ctx, 64), y: px(ctx, 60), w: px(ctx, 28), h: px(ctx, 28)}, "▼", {
        size: 16, color: style.id === "paper" ? style.accent : style.muted, align: "Center", visibleWhen: "settings.previewWaiting"}),
    ], {mouseFilter: "Ignore"}),
    confirmDialog(ctx, style),
  ]);
}

// History ----------------------------------------------------------------------------

/** History: the lines read so far, speaker beside each, voice replay and jump back. */
export function backlog(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const left = px(ctx, 240);
  const listW = ctx.w - left * 2;
  const rowH = px(ctx, 112);
  const nameW = px(ctx, 240);
  const entry = node("Group", {name: "Entry", size: [listW, rowH]}, [
    text(ctx, "EntrySpeaker", {x: 0, y: px(ctx, 16), w: nameW - px(ctx, 24), h: px(ctx, 36)}, "", {size: 24,
      color: style.id === "noir" ? style.ink : style.accent, align: "Right", bind: {text: "item.speaker"}}),
    text(ctx, "EntryText", {x: nameW, y: px(ctx, 16), w: listW - nameW - px(ctx, 170), h: rowH - px(ctx, 32)}, "", {size: 26, color: style.ink, wrap: true,
      bind: {text: "item.text"}}),
    button(ctx, "EntryVoice", {x: listW - px(ctx, 148), y: px(ctx, 12), w: px(ctx, 52), h: px(ctx, 44)}, "♪", act("backlog.voice", {index: "$index"}),
      look(style.quiet, 22), {visibleWhen: "item.voice"}),
    button(ctx, "EntryJump", {x: listW - px(ctx, 88), y: px(ctx, 12), w: px(ctx, 88), h: px(ctx, 44)}, say(ctx, {zh: "跳回", en: "Jump", ja: "戻る"}),
      act("backlog.rollback", {index: "$index"}), look(style.quiet, 20)),
    node("ColorRect", {name: "EntryRule", position: [0, rowH - Math.max(1, px(ctx, 1))], size: [listW, Math.max(1, px(ctx, 1))], color: style.line}),
  ]);
  return screenDocument("Backlog", ctx, "BacklogRoot", [
    scrim(style),
    ...screenHeading(ctx, style, word(ctx, "backlog"), "History"),
    backButton(ctx, style),
    node("ItemsList", {name: "Entries", ...at({x: left, y: px(ctx, 240), w: listW, h: ctx.h - px(ctx, 320)}),
      items: {path: "backlog.entries", key: "key"}, itemExtent: [listW, rowH], gap: [0, 0]}, [entry]),
  ]);
}

// Gallery ----------------------------------------------------------------------------

/** Gallery: unlocked CGs as framed thumbnails, locked ones as quiet placeholders. */
export function gallery(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const left = px(ctx, 160);
  const gridW = ctx.w - left * 2;
  const columns = 4;
  const gap = px(ctx, 24);
  const cellW = Math.floor((gridW - gap * (columns - 1)) / columns);
  const imageH = Math.round(cellW * 9 / 16);
  const cellH = imageH + px(ctx, 56);
  const item = node("Group", {name: "Item", size: [cellW, cellH]}, [
    node("Button", {name: "ItemButton", ...at({x: 0, y: 0, w: cellW, h: imageH}), text: "", style: surface(ctx, style.well),
      action: act("cg.view", {resource: "$key"}), enabledWhen: "item.enabled", focusMode: "All", hoverScale: 1.03}),
    node("Image", {name: "ItemImage", ...at({x: px(ctx, 6), y: px(ctx, 6), w: cellW - px(ctx, 12), h: imageH - px(ctx, 12)}), scaleMode: "Fill",
      bind: {path: "item.image"}, visibleWhen: "item.enabled", mouseFilter: "Ignore"}),
    text(ctx, "ItemLocked", {x: 0, y: 0, w: cellW, h: imageH}, word(ctx, "locked"), {size: 20, color: style.faint, align: "Center", valign: "Center",
      visibleWhen: "!item.enabled", extra: {mouseFilter: "Ignore"}}),
    text(ctx, "ItemTitle", {x: px(ctx, 4), y: imageH + px(ctx, 12), w: cellW - px(ctx, 8), h: px(ctx, 32)}, "", {size: 20, color: style.muted, bind: {text: "item.title"}}),
  ]);
  return screenDocument("Gallery", ctx, "GalleryRoot", [
    scrim(style),
    ...screenHeading(ctx, style, word(ctx, "gallery"), "Gallery"),
    backButton(ctx, style),
    node("ItemsGrid", {name: "Items", ...at({x: left, y: px(ctx, 250), w: gridW, h: ctx.h - px(ctx, 330)}), items: {path: "gallery.items", key: "key"},
      columns, itemExtent: [cellW, cellH], gap: [gap, gap], itemShowTransition: show(ctx, 0.45, {y: 16, ease: "cubic"}), stagger: 0.04}, [item]),
  ]);
}

// Credits ----------------------------------------------------------------------------

/** Credits: roles and names in two centred columns, rising in one after another. */
export function credits(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const roles: [string, string][] = [
    [say(ctx, {zh: "劇本", en: "Story", ja: "シナリオ"}), say(ctx, {zh: "你的名字", en: "Your Name", ja: "あなたの名前"})],
    [say(ctx, {zh: "原畫", en: "Art", ja: "原画"}), say(ctx, {zh: "畫師名稱", en: "Artist", ja: "原画家"})],
    [say(ctx, {zh: "音樂", en: "Music", ja: "音楽"}), say(ctx, {zh: "作曲者", en: "Composer", ja: "作曲"})],
    [say(ctx, {zh: "程式", en: "Engine", ja: "エンジン"}), "PrismatiX"],
  ];
  const rowH = px(ctx, 88);
  const top = Math.round(ctx.h / 2 - (roles.length * rowH) / 2) + px(ctx, 30);
  const mid = Math.round(ctx.w / 2);
  const rows: StudioNode[] = roles.flatMap(([role, name], index) => [
    text(ctx, `Role${index + 1}`, {x: mid - px(ctx, 520), y: top + index * rowH, w: px(ctx, 480), h: px(ctx, 44)}, role, {
      size: 24, color: style.faint, align: "Right", valign: "Center", extra: {showTransition: show(ctx, 0.6, {y: 16, delay: 0.25 + index * 0.12, ease: "cubic"})}}),
    text(ctx, `Name${index + 1}`, {x: mid + px(ctx, 40), y: top + index * rowH, w: px(ctx, 560), h: px(ctx, 44)}, name, {
      size: 30, color: style.ink, valign: "Center", extra: {showTransition: show(ctx, 0.6, {y: 16, delay: 0.3 + index * 0.12, ease: "cubic"})}}),
  ]);
  return screenDocument("Credits", ctx, "CreditsRoot", [
    style.id === "noir" ? node("ColorRect", {name: "Backdrop", fill: true, color: "#0A0A0BFF"})
      : group("Backdrop", "fill", {backgroundColor: style.backdrop.color, gradientColor: style.backdrop.gradient ?? style.backdrop.color, gradientDirection: "vertical"}),
    text(ctx, "Heading", {x: 0, y: top - px(ctx, 170), w: ctx.w, h: px(ctx, 64)}, word(ctx, "credits"), {size: 48, color: style.ink, align: "Center", valign: "Center",
      extra: {showTransition: show(ctx, 0.8, {y: 12, ease: "cubic"})}}),
    node("ColorRect", {name: "HeadingRule", position: [mid - px(ctx, 24), top - px(ctx, 90)], size: [px(ctx, 48), Math.max(1, px(ctx, 2))],
      color: style.id === "noir" ? style.faint : style.accent}),
    ...rows,
    text(ctx, "Thanks", {x: 0, y: top + roles.length * rowH + px(ctx, 60), w: ctx.w, h: px(ctx, 40)}, word(ctx, "thanks"), {
      size: 24, color: style.muted, align: "Center", valign: "Center", extra: {showTransition: show(ctx, 0.8, {delay: 0.9, ease: "cubic"})}}),
    button(ctx, "TitleButton", {x: mid - px(ctx, 130), y: ctx.h - px(ctx, 170), w: px(ctx, 260), h: px(ctx, 60)}, word(ctx, "title"), act("title.open"),
      look(style.secondary, 24), {showTransition: show(ctx, 0.6, {delay: 1.2, ease: "cubic"})}),
  ]);
}

// Chapter card -----------------------------------------------------------------------

/**
 * A full-screen card with the chapter's title ([chapter] sets it); the
 * Story opens it with [ui route=chapter operation=push] and a click closes it.
 */
export function chapterCard(ctx: Ctx, styleId: StyleId): StudioDocument {
  const style = styles[styleId];
  const cy = Math.round(ctx.h / 2);
  const backdropNode = style.id === "noir" ? node("ColorRect", {name: "Backdrop", fill: true, color: "#0A0A0BFA"})
    : group("Backdrop", "fill", {backgroundColor: style.backdrop.color, gradientColor: style.backdrop.gradient ?? style.backdrop.color, gradientDirection: "vertical"});
  return screenDocument("Chapter", ctx, "ChapterRoot", [
    backdropNode,
    node("ColorRect", {name: "RuleLeft", position: [Math.round(ctx.w / 2 - px(ctx, 220)), cy - px(ctx, 64)], size: [px(ctx, 440), Math.max(1, px(ctx, 1))],
      color: style.id === "noir" ? style.line : style.accent, showTransition: show(ctx, 0.9, {wipe: "left", delay: 0.2})}),
    text(ctx, "ChapterTitle", {x: px(ctx, 160), y: cy - px(ctx, 44), w: ctx.w - px(ctx, 320), h: px(ctx, 88)}, "", {size: 56, color: style.ink, align: "Center", valign: "Center",
      bind: {text: "chapter.title"}, extra: {showTransition: show(ctx, 1, {y: 14, delay: 0.35, ease: "cubic"})}}),
    node("ColorRect", {name: "RuleRight", position: [Math.round(ctx.w / 2 - px(ctx, 220)), cy + px(ctx, 64)], size: [px(ctx, 440), Math.max(1, px(ctx, 1))],
      color: style.id === "noir" ? style.line : style.accent, showTransition: show(ctx, 0.9, {wipe: "right", delay: 0.2})}),
    text(ctx, "ContinueHint", {x: 0, y: ctx.h - px(ctx, 120), w: ctx.w, h: px(ctx, 32)}, word(ctx, "continueHint"), {size: 18, color: style.faint, align: "Center",
      extra: {showTransition: show(ctx, 0.8, {delay: 1.6})}}),
    // The whole card is the button that closes it.
    node("Button", {name: "Dismiss", fill: true, text: "", style: {backgroundColor: "#00000000"}, action: act("overlay.close"), focusMode: "All"}),
  ]);
}
