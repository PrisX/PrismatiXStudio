// Title screens: five layouts across the three styles. Each has the stock
// title actions (start, continue, load, gallery, settings, quit), the game's
// name, staggered entrance motion and the confirmation dialog for quitting.

import type {JsonValue, StudioDocument, StudioNode} from "../screens/model.ts";
import {act, alpha, button, group, node, px, say, screenDocument, show, stack, surface, text, type Ctx} from "./kit.ts";
import {confirmDialog} from "./pieces.ts";
import {look, styles, type Style} from "./styles.ts";
import {word} from "./words.ts";

export interface TitleOptions {
  /** Add a Credits button (the set installs a credits route). */
  credits?: boolean;
}

interface MenuEntry {
  name: string;
  label: string;
  action: JsonValue;
}

function menu(ctx: Ctx, withCredits = false): MenuEntry[] {
  return [
    {name: "Start", label: word(ctx, "start"), action: act("game.start")},
    {name: "Continue", label: word(ctx, "continue"), action: act("game.continue")},
    {name: "Load", label: word(ctx, "load"), action: act("load.open")},
    {name: "Gallery", label: word(ctx, "gallery"), action: act("gallery.open")},
    ...(withCredits ? [{name: "Credits", label: word(ctx, "credits"), action: act("screen.open", {argument: "credits"})}] : []),
    {name: "Settings", label: word(ctx, "settings"), action: act("settings.open")},
    {name: "Quit", label: word(ctx, "quit"), action: act("app.quit")},
  ];
}

/** The style's full-screen backdrop, with its ornaments. */
export function backdrop(ctx: Ctx, style: Style): StudioNode[] {
  const base = group("Backdrop", "fill", {backgroundColor: style.backdrop.color, ...(style.backdrop.gradient ? {gradientColor: style.backdrop.gradient, gradientDirection: "vertical"} : {})});
  if (style.id === "glass") {
    // Soft light from three directions in the prism's colours.
    const orb = (name: string, x: number, y: number, size: number, color: string) => group(name, {x: px(ctx, x), y: px(ctx, y), w: px(ctx, size), h: px(ctx, size)},
      surface(ctx, {backgroundColor: alpha(color, 0), cornerRadius: size / 2, shadowColor: alpha(color, 0.26), shadowBlur: size * 0.5, shadowOffsetY: 0}));
    return [base, orb("GlowLilac", 1180, -260, 760, "#C3B2FF"), orb("GlowCyan", -280, 560, 720, "#7FD6EE"), orb("GlowPink", 1460, 760, 560, "#FFB0C6")];
  }
  if (style.id === "paper") {
    // A thin printed frame inset from the edges.
    return [base, group("Frame", {x: px(ctx, 48), y: px(ctx, 48), w: ctx.w - px(ctx, 96), h: ctx.h - px(ctx, 96)},
      surface(ctx, {backgroundColor: "#00000000", borderWidth: 1, borderColor: "#2B252126", cornerRadius: 4}))];
  }
  return [base];
}

const overline = (ctx: Ctx) => say(ctx, {zh: "A VISUAL NOVEL", en: "A VISUAL NOVEL", ja: "A VISUAL NOVEL"});
const copyright = (ctx: Ctx) => `© ${new Date().getFullYear()} ${ctx.game}`;

/** Noir: the name and a vertical menu along the left, the right half left for art. */
export function titleNoirLeft(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.noir;
  const left = px(ctx, 200);
  const itemH = px(ctx, 54);
  const gap = px(ctx, 4);
  const entries = menu(ctx, options.credits);
  const top = Math.round(ctx.h * 0.45);
  return screenDocument("Title", ctx, "TitleRoot", [
    ...backdrop(ctx, style),
    node("ColorRect", {name: "Rail", position: [px(ctx, 152), top - px(ctx, 250)], size: [Math.max(1, px(ctx, 1)), px(ctx, 250) + entries.length * (itemH + gap)], color: style.line,
      showTransition: show(ctx, 1, {wipe: "down", ease: "cubic"})}),
    text(ctx, "Overline", {x: left, y: top - px(ctx, 250), w: px(ctx, 600), h: px(ctx, 28)}, overline(ctx), {size: 18, color: style.faint,
      extra: {showTransition: show(ctx, 0.6, {x: -16, ease: "cubic"})}}),
    text(ctx, "GameTitle", {x: left - px(ctx, 6), y: top - px(ctx, 216), w: ctx.w - left - px(ctx, 160), h: px(ctx, 128)}, ctx.game, {size: 92, color: style.ink, valign: "Center",
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 0.7, {x: -24, delay: 0.05, ease: "cubic"})}}),
    node("ColorRect", {name: "TitleRule", position: [left, top - px(ctx, 64)], size: [px(ctx, 64), Math.max(1, px(ctx, 2))], color: style.ink,
      showTransition: show(ctx, 0.6, {delay: 0.25, wipe: "left"})}),
    stack("Menu", [left - px(ctx, 16), top - px(ctx, 16)], [px(ctx, 420), entries.length * itemH + (entries.length - 1) * gap], "v", gap,
      entries.map((entry, index) => button(ctx, entry.name, {x: 0, y: 0, w: px(ctx, 420), h: itemH}, entry.label, entry.action, look(style.quiet, 28, "Left"), {
        accessibilityFocusOrder: index + 1, hoverScale: 1.02, showTransition: show(ctx, 0.45, {x: -20, delay: 0.3, ease: "cubic"}),
      })), {stagger: 0.05}),
    text(ctx, "Copyright", {x: left, y: ctx.h - px(ctx, 88), w: px(ctx, 800), h: px(ctx, 28)}, copyright(ctx), {size: 17, color: style.faint}),
    text(ctx, "Version", {x: ctx.w - px(ctx, 360), y: ctx.h - px(ctx, 88), w: px(ctx, 200), h: px(ctx, 28)}, "v1.0", {size: 17, color: style.faint, align: "Right"}),
    confirmDialog(ctx, style),
  ]);
}

/** Noir: the name centred, the menu as one row of words beneath it. */
export function titleNoirCentered(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.noir;
  const entries = menu(ctx, options.credits).filter((entry) => entry.name !== "Gallery");
  const itemW = px(ctx, ctx.lang === "en" ? 190 : 200);
  const itemH = px(ctx, 58);
  const gap = px(ctx, 10);
  const rowW = entries.length * itemW + (entries.length - 1) * gap;
  const cy = Math.round(ctx.h * 0.42);
  return screenDocument("Title", ctx, "TitleRoot", [
    ...backdrop(ctx, style),
    text(ctx, "Overline", {x: 0, y: cy - px(ctx, 120), w: ctx.w, h: px(ctx, 28)}, overline(ctx), {size: 18, color: style.faint, align: "Center",
      extra: {showTransition: show(ctx, 0.8, {ease: "cubic"})}}),
    text(ctx, "GameTitle", {x: px(ctx, 120), y: cy - px(ctx, 84), w: ctx.w - px(ctx, 240), h: px(ctx, 140)}, ctx.game, {size: 104, color: style.ink, align: "Center", valign: "Center",
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 0.9, {y: 16, delay: 0.1, ease: "cubic"})}}),
    node("ColorRect", {name: "TitleRule", position: [Math.round(ctx.w / 2 - px(ctx, 32)), cy + px(ctx, 84)], size: [px(ctx, 64), Math.max(1, px(ctx, 2))], color: style.faint,
      showTransition: show(ctx, 0.6, {delay: 0.35, wipe: "left"})}),
    stack("Menu", [Math.round((ctx.w - rowW) / 2), Math.round(ctx.h * 0.72)], [rowW, itemH], "h", gap,
      entries.map((entry, index) => button(ctx, entry.name, {x: 0, y: 0, w: itemW, h: itemH}, entry.label, entry.action, look(style.quiet, 26), {
        accessibilityFocusOrder: index + 1, showTransition: show(ctx, 0.5, {y: 14, delay: 0.45, ease: "cubic"}),
      })), {stagger: 0.06}),
    text(ctx, "Copyright", {x: 0, y: ctx.h - px(ctx, 80), w: ctx.w, h: px(ctx, 28)}, copyright(ctx), {size: 16, color: style.faint, align: "Center"}),
    confirmDialog(ctx, style),
  ]);
}

/** Paper: a printed title page, the name centred over a column of pill buttons. */
export function titlePaper(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.paper;
  const entries = menu(ctx, options.credits);
  const itemW = px(ctx, 400);
  const itemH = px(ctx, 56);
  const gap = px(ctx, 12);
  const menuH = entries.length * itemH + (entries.length - 1) * gap;
  const titleY = Math.round(ctx.h * 0.17);
  return screenDocument("Title", ctx, "TitleRoot", [
    ...backdrop(ctx, style),
    text(ctx, "Ornament", {x: 0, y: titleY - px(ctx, 56), w: ctx.w, h: px(ctx, 36)}, "◆", {size: 18, color: style.accent, align: "Center", valign: "Center",
      extra: {showTransition: show(ctx, 0.8, {scale: 0.6, ease: "back"})}}),
    text(ctx, "GameTitle", {x: px(ctx, 160), y: titleY, w: ctx.w - px(ctx, 320), h: px(ctx, 124)}, ctx.game, {size: 88, color: style.ink, align: "Center", valign: "Center",
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 0.9, {y: 12, delay: 0.1, ease: "cubic"})}}),
    text(ctx, "Subtitle", {x: 0, y: titleY + px(ctx, 132), w: ctx.w, h: px(ctx, 36)}, say(ctx, {zh: "— 視覺小說 —", en: "— a visual novel —", ja: "— ビジュアルノベル —"}),
      {size: 24, color: style.accent, align: "Center", valign: "Center", extra: {showTransition: show(ctx, 0.8, {delay: 0.3, ease: "cubic"})}}),
    stack("Menu", [Math.round((ctx.w - itemW) / 2), Math.round(ctx.h * 0.42)], [itemW, menuH], "v", gap,
      entries.map((entry, index) => button(ctx, entry.name, {x: 0, y: 0, w: itemW, h: itemH}, entry.label, entry.action,
        look(index === 0 ? style.primary : style.secondary, 26), {accessibilityFocusOrder: index + 1, showTransition: show(ctx, 0.45, {y: 12, delay: 0.4, ease: "cubic"})})), {stagger: 0.05}),
    text(ctx, "Copyright", {x: 0, y: ctx.h - px(ctx, 104), w: ctx.w, h: px(ctx, 28)}, copyright(ctx), {size: 16, color: style.faint, align: "Center"}),
    confirmDialog(ctx, style),
  ]);
}

/** Glass: the name low on the left, the menu in a frosted card on the right. */
export function titleGlassCard(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.glass;
  const entries = menu(ctx, options.credits);
  const pad = px(ctx, 40);
  const itemW = px(ctx, 440);
  const itemH = px(ctx, 68);
  const gap = px(ctx, 14);
  const cardW = itemW + pad * 2;
  const cardH = entries.length * itemH + (entries.length - 1) * gap + pad * 2;
  const cardX = ctx.w - px(ctx, 180) - cardW;
  const cardY = Math.round((ctx.h - cardH) / 2);
  return screenDocument("Title", ctx, "TitleRoot", [
    ...backdrop(ctx, style),
    text(ctx, "Overline", {x: px(ctx, 160), y: ctx.h - px(ctx, 380), w: px(ctx, 700), h: px(ctx, 32)}, overline(ctx), {size: 20, color: style.accent,
      extra: {showTransition: show(ctx, 0.8, {x: -16, delay: 0.2, ease: "cubic"})}}),
    text(ctx, "GameTitle", {x: px(ctx, 152), y: ctx.h - px(ctx, 340), w: cardX - px(ctx, 240), h: px(ctx, 220)}, ctx.game, {size: 96, color: style.ink, valign: "Top", wrap: true,
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 1, {x: -24, delay: 0.1, ease: "cubic"})}}),
    group("MenuCard", {x: cardX, y: cardY, w: cardW, h: cardH}, surface(ctx, style.panel), [
      stack("Menu", [pad, pad], [itemW, cardH - pad * 2], "v", gap,
        entries.map((entry, index) => button(ctx, entry.name, {x: 0, y: 0, w: itemW, h: itemH}, entry.label, entry.action,
          look(index === 0 ? style.primary : style.secondary, 26), {accessibilityFocusOrder: index + 1, hoverScale: 1.02,
            showTransition: show(ctx, 0.45, {x: 24, delay: 0.35, ease: "cubic"})})), {stagger: 0.05}),
    ], {showTransition: show(ctx, 0.7, {x: 40, ease: "cubic"})}),
    text(ctx, "Copyright", {x: px(ctx, 160), y: ctx.h - px(ctx, 88), w: px(ctx, 800), h: px(ctx, 28)}, copyright(ctx), {size: 16, color: style.faint}),
    confirmDialog(ctx, style),
  ]);
}

/** Glass: the name centred in the light, the menu on a floating dock below. */
export function titleGlassDock(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.glass;
  const entries = menu(ctx, options.credits).filter((entry) => entry.name !== "Gallery");
  const itemW = px(ctx, 196);
  const itemH = px(ctx, 64);
  const gap = px(ctx, 10);
  const pad = px(ctx, 16);
  const rowW = entries.length * itemW + (entries.length - 1) * gap;
  const dockW = rowW + pad * 2;
  const dockH = itemH + pad * 2;
  return screenDocument("Title", ctx, "TitleRoot", [
    ...backdrop(ctx, style),
    text(ctx, "GameTitle", {x: px(ctx, 120), y: Math.round(ctx.h * 0.3), w: ctx.w - px(ctx, 240), h: px(ctx, 150)}, ctx.game, {size: 112, color: style.ink, align: "Center", valign: "Center",
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 1.1, {scale: 0.96, ease: "cubic"})}}),
    text(ctx, "Overline", {x: 0, y: Math.round(ctx.h * 0.3) + px(ctx, 160), w: ctx.w, h: px(ctx, 32)}, overline(ctx), {size: 20, color: style.accent, align: "Center",
      extra: {showTransition: show(ctx, 0.8, {delay: 0.35, ease: "cubic"})}}),
    group("Dock", {x: Math.round((ctx.w - dockW) / 2), y: ctx.h - px(ctx, 220), w: dockW, h: dockH}, surface(ctx, {...style.panel, cornerRadius: 24}), [
      stack("Menu", [pad, pad], [rowW, itemH], "h", gap,
        entries.map((entry, index) => button(ctx, entry.name, {x: 0, y: 0, w: itemW, h: itemH}, entry.label, entry.action,
          look(index === 0 ? style.primary : style.quiet, 24), {accessibilityFocusOrder: index + 1, showTransition: show(ctx, 0.4, {y: 10, delay: 0.5, ease: "cubic"})})), {stagger: 0.05}),
    ], {showTransition: show(ctx, 0.7, {y: 40, delay: 0.25, ease: "back"})}),
    confirmDialog(ctx, style),
  ]);
}
