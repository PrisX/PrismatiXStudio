// Title screens, two per style. Each has the stock title actions (start,
// continue, load, gallery, settings, quit), the game's name set as a logo,
// a painted backdrop to replace with key art, staggered entrance motion and
// the confirmation dialog for quitting.

import type {JsonValue, StudioDocument, StudioNode} from "../screens/model.ts";
import {act, group, ornament, picture, px, screenDocument, show, skinButton, stack, text, type Ctx} from "./kit.ts";
import {confirmDialog, titleLicensesLink} from "./pieces.ts";
import {styles, type Style} from "./styles.ts";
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

const copyright = (ctx: Ctx) => `© ${new Date().getFullYear()} ${ctx.game}`;

/** The style's painted backdrop; an author lays key art over it or replaces it. */
function backdrop(ctx: Ctx, style: Style): StudioNode {
  return picture(ctx, style, "Backdrop", style.art.backdrop, {x: 0, y: 0, w: ctx.w, h: ctx.h}, {showTransition: show(ctx, 1.2)});
}

/** A column of menu buttons on the style's menu skin. */
function menuColumn(ctx: Ctx, style: Style, entries: MenuEntry[], x: number, y: number, w: number, h: number, gap: number,
  colors: [string, string], size: number, enter: {x?: number; y?: number}): StudioNode {
  return stack("Menu", [x, y], [w, entries.length * h + (entries.length - 1) * gap], "v", gap, entries.map((entry, index) =>
    skinButton(ctx, style, entry.name, {x: 0, y: 0, w, h}, entry.label, entry.action, {skin: style.art.menu, size, color: colors[0], hover: colors[1], font: style.font}, {
      accessibilityFocusOrder: index + 1, hoverScale: style.id === "pastel" ? 1.04 : 1.02,
      showTransition: show(ctx, 0.5, {...enter, delay: 0.5, ease: "cubic"}),
    })), {stagger: 0.07});
}

/** A name short enough to stand in one vertical column. */
const verticalName = (ctx: Ctx) => ctx.lang !== "en" && [...ctx.game].length <= 7 && !/[A-Za-z]{3}/u.test(ctx.game);

/** Washi: the name written down the right in brush serif with a seal, the menu as ink strokes on the left. */
export function titleWashiScroll(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.washi;
  const entries = menu(ctx, options.credits);
  const itemH = px(ctx, 80);
  const menuH = entries.length * itemH;
  const vertical = verticalName(ctx);
  const nameNodes: StudioNode[] = vertical ? [
    ornament(ctx, style, "Enso", {file: "enso.png", w: 640, h: 640, scale: 1}, ctx.w - px(ctx, 640), px(ctx, 60), {opacity: 0.55, showTransition: show(ctx, 1.6, {scale: 0.92, delay: 0.2, ease: "cubic"})}),
    text(ctx, "GameTitle", {x: ctx.w - px(ctx, 330), y: px(ctx, 130), w: px(ctx, 150), h: px(ctx, 760)}, ctx.game, {
      size: 104, color: style.ink, font: style.font, vertical: true, spacing: 14, extra: {accessibilityRole: "heading", showTransition: show(ctx, 1.2, {y: -20, delay: 0.3, ease: "cubic"})},
    }),
    ornament(ctx, style, "TitleSeal", {file: "seal.png", w: 96, h: 96, scale: 2}, ctx.w - px(ctx, 410), px(ctx, 60 + [...ctx.game].length * 125),
      {showTransition: show(ctx, 0.5, {scale: 1.4, delay: 1.1, ease: "back"})}, 0.8),
  ] : [
    text(ctx, "GameTitle", {x: px(ctx, 150), y: px(ctx, 110), w: ctx.w - px(ctx, 300), h: px(ctx, 140)}, ctx.game, {
      size: 92, color: style.ink, font: style.font, valign: "Center", spacing: 6, extra: {accessibilityRole: "heading", showTransition: show(ctx, 1.2, {x: -20, delay: 0.3, ease: "cubic"})},
    }),
    ornament(ctx, style, "TitleRule", {file: "rule.png", w: 720, h: 20, scale: 2}, px(ctx, 140), px(ctx, 262), {showTransition: show(ctx, 0.9, {wipe: "left", fade: false, delay: 0.8})}),
  ];
  return screenDocument("Title", ctx, "TitleRoot", [
    backdrop(ctx, style),
    ...nameNodes,
    menuColumn(ctx, style, entries, px(ctx, 130), Math.round(ctx.h - px(ctx, 120) - menuH), px(ctx, 384), itemH, 0,
      [style.ink, style.plateText], 31, {x: -24}),
    text(ctx, "Copyright", {x: ctx.w - px(ctx, 760), y: ctx.h - px(ctx, 70), w: px(ctx, 680), h: px(ctx, 32)}, copyright(ctx), {size: 20, color: style.muted, align: "Right", font: style.font}),
    titleLicensesLink(ctx, style),
    confirmDialog(ctx, style),
  ]);
}

/** Washi: the name centred over the mountains, the menu along a paper band at the foot. */
export function titleWashiBand(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.washi;
  const entries = menu(ctx, options.credits);
  const itemW = px(ctx, ctx.lang === "en" ? 220 : 200);
  const itemH = px(ctx, 76);
  const rowW = entries.length * itemW;
  const bandY = ctx.h - px(ctx, 200);
  return screenDocument("Title", ctx, "TitleRoot", [
    backdrop(ctx, style),
    text(ctx, "GameTitle", {x: px(ctx, 160), y: px(ctx, 150), w: ctx.w - px(ctx, 320), h: px(ctx, 150)}, ctx.game, {
      size: 108, color: style.ink, font: style.font, align: "Center", valign: "Center", spacing: 18,
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 1.3, {y: 12, delay: 0.2, ease: "cubic"})},
    }),
    ornament(ctx, style, "TitleRule", {file: "rule.png", w: 720, h: 20, scale: 2}, Math.round(ctx.w / 2 - px(ctx, 360)), px(ctx, 318), {showTransition: show(ctx, 1, {wipe: "left", fade: false, delay: 0.9})}),
    ornament(ctx, style, "TitleSeal", {file: "seal.png", w: 96, h: 96, scale: 2}, Math.round(ctx.w / 2 + px(ctx, 330)), px(ctx, 282), {showTransition: show(ctx, 0.45, {scale: 1.5, delay: 1.5, ease: "back"})}, 0.62),
    group("MenuBand", {x: 0, y: bandY, w: ctx.w, h: px(ctx, 140)}, undefined, [
      picture(ctx, style, "BandPaper", style.art.window, {x: -px(ctx, 30), y: 0, w: ctx.w + px(ctx, 60), h: px(ctx, 140)}),
    ], {showTransition: show(ctx, 0.7, {y: 30, delay: 0.4, ease: "cubic"})}),
    stack("Menu", [Math.round((ctx.w - rowW) / 2), bandY + px(ctx, 32)], [rowW, itemH], "h", 0, entries.map((entry, index) =>
      skinButton(ctx, style, entry.name, {x: 0, y: 0, w: itemW, h: itemH}, entry.label, entry.action,
        {skin: style.art.menu, size: 28, color: style.ink, hover: style.plateText, font: style.font},
        {accessibilityFocusOrder: index + 1, showTransition: show(ctx, 0.45, {y: 10, delay: 0.8, ease: "cubic"})})), {stagger: 0.06}),
    text(ctx, "Copyright", {x: 0, y: ctx.h - px(ctx, 46), w: ctx.w, h: px(ctx, 30)}, copyright(ctx), {size: 19, color: style.muted, align: "Center", font: style.font}),
    titleLicensesLink(ctx, style),
    confirmDialog(ctx, style),
  ]);
}

/** After School: the name as a sticker logo in the sky, the menu as a column of cards on the right. */
export function titlePastelSky(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.pastel;
  const entries = menu(ctx, options.credits);
  const itemH = px(ctx, 76);
  const gap = px(ctx, 12);
  const menuH = entries.length * itemH + (entries.length - 1) * gap;
  return screenDocument("Title", ctx, "TitleRoot", [
    backdrop(ctx, style),
    text(ctx, "GameTitle", {x: px(ctx, 140), y: px(ctx, 150), w: px(ctx, 1080), h: px(ctx, 300)}, ctx.game, {
      size: 124, color: style.ink, wrap: true, outline: [9, "#FFFFFFFF"], spacing: 4,
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 0.8, {scale: 0.8, delay: 0.2, ease: "back"})},
    }),
    ornament(ctx, style, "LogoSparkle", {file: "sparkle.png", w: 40, h: 40, scale: 2}, px(ctx, 110), px(ctx, 130), {showTransition: show(ctx, 0.5, {scale: 0.2, delay: 0.9, ease: "back"})}, 1.4),
    ornament(ctx, style, "LogoHeart", {file: "heart.png", w: 32, h: 32, scale: 2}, px(ctx, 150), px(ctx, 450), {showTransition: show(ctx, 0.5, {scale: 0.2, delay: 1.05, ease: "back"})}, 1.3),
    menuColumn(ctx, style, entries, ctx.w - px(ctx, 140) - px(ctx, 420), Math.round((ctx.h - menuH) / 2 + px(ctx, 40)), px(ctx, 420), itemH, gap,
      [style.ink, "#FFFFFFFF"], 29, {x: 40}),
    text(ctx, "Copyright", {x: px(ctx, 140), y: ctx.h - px(ctx, 74), w: px(ctx, 800), h: px(ctx, 32)}, copyright(ctx), {size: 20, color: style.muted}),
    titleLicensesLink(ctx, style),
    confirmDialog(ctx, style),
  ]);
}

/** After School: the name centred, the menu as a row of capsules along the bottom. */
export function titlePastelRow(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.pastel;
  const entries = menu(ctx, options.credits).filter((entry) => entry.name !== "Gallery" || !options.credits);
  const itemW = px(ctx, 236);
  const itemH = px(ctx, 76);
  const gap = px(ctx, 14);
  const rowW = entries.length * itemW + (entries.length - 1) * gap;
  return screenDocument("Title", ctx, "TitleRoot", [
    backdrop(ctx, style),
    text(ctx, "GameTitle", {x: px(ctx, 160), y: px(ctx, 240), w: ctx.w - px(ctx, 320), h: px(ctx, 180)}, ctx.game, {
      size: 132, color: style.ink, align: "Center", valign: "Center", outline: [10, "#FFFFFFFF"], spacing: 6,
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 0.9, {scale: 0.75, delay: 0.2, ease: "back"})},
    }),
    ornament(ctx, style, "LogoSparkleLeft", {file: "sparkle.png", w: 40, h: 40, scale: 2}, Math.round(ctx.w / 2 - px(ctx, 520)), px(ctx, 250), {showTransition: show(ctx, 0.5, {scale: 0.2, delay: 1, ease: "back"})}, 1.5),
    ornament(ctx, style, "LogoSparkleRight", {file: "sparkle-white.png", w: 40, h: 40, scale: 2}, Math.round(ctx.w / 2 + px(ctx, 470)), px(ctx, 370), {showTransition: show(ctx, 0.5, {scale: 0.2, delay: 1.15, ease: "back"})}, 1.2),
    stack("Menu", [Math.round((ctx.w - rowW) / 2), ctx.h - px(ctx, 230)], [rowW, itemH], "h", gap, entries.map((entry, index) =>
      skinButton(ctx, style, entry.name, {x: 0, y: 0, w: itemW, h: itemH}, entry.label, entry.action, {skin: style.art.menu, size: 27, color: style.ink, hover: "#FFFFFFFF"},
        {accessibilityFocusOrder: index + 1, hoverScale: 1.06, showTransition: show(ctx, 0.5, {y: 30, delay: 0.6, ease: "back"})})), {stagger: 0.06}),
    text(ctx, "Copyright", {x: 0, y: ctx.h - px(ctx, 70), w: ctx.w, h: px(ctx, 32)}, copyright(ctx), {size: 20, color: style.muted, align: "Center"}),
    titleLicensesLink(ctx, style),
    confirmDialog(ctx, style),
  ]);
}

/** Nocturne: a gold crest over the name, the menu centred beneath with light under each word. */
export function titleNocturneCrest(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.nocturne;
  const entries = menu(ctx, options.credits);
  const itemW = px(ctx, 440);
  const itemH = px(ctx, 66);
  const crestW = px(ctx, 440);
  const dividerW = px(ctx, 560);
  return screenDocument("Title", ctx, "TitleRoot", [
    backdrop(ctx, style),
    ornament(ctx, style, "Crest", {file: "crest.png", w: 440, h: 150, scale: 2}, Math.round((ctx.w - crestW) / 2), px(ctx, 70), {showTransition: show(ctx, 1.4, {delay: 0.3})}),
    text(ctx, "GameTitle", {x: px(ctx, 160), y: px(ctx, 220), w: ctx.w - px(ctx, 320), h: px(ctx, 140)}, ctx.game, {
      // A long name reaches the moon in the backdrop: a dark outline and glow keep its letters readable there.
      size: 96, color: style.ink, font: style.font, align: "Center", valign: "Center", spacing: 26, outline: [3, style.halo],
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 1.6, {delay: 0.6}),
        textShadow: {color: "#05070FD9", x: 0, y: 0, blur: Math.min(8, px(ctx, 8))}},
    }),
    ornament(ctx, style, "TitleDivider", {file: "divider.png", w: 560, h: 36, scale: 2}, Math.round((ctx.w - dividerW) / 2), px(ctx, 370), {showTransition: show(ctx, 1, {scale: 0.4, delay: 1.1, ease: "cubic"})}),
    menuColumn(ctx, style, entries, Math.round((ctx.w - itemW) / 2), px(ctx, 452), itemW, itemH, px(ctx, 2), [style.ink, "#F4DFA8FF"], 30, {y: 10}),
    text(ctx, "Copyright", {x: 0, y: ctx.h - px(ctx, 52), w: ctx.w, h: px(ctx, 30)}, copyright(ctx), {size: 19, color: style.muted, align: "Center", font: style.font, spacing: 2}),
    titleLicensesLink(ctx, style),
    confirmDialog(ctx, style),
  ]);
}

/** Nocturne: the name low on the left under the moon, the menu down the right edge. */
export function titleNocturneMoon(ctx: Ctx, options: TitleOptions = {}): StudioDocument {
  const style = styles.nocturne;
  const entries = menu(ctx, options.credits);
  const itemW = px(ctx, 440);
  const itemH = px(ctx, 64);
  const menuH = entries.length * itemH;
  return screenDocument("Title", ctx, "TitleRoot", [
    backdrop(ctx, style),
    ornament(ctx, style, "CornerTL", {file: "corner-tl.png", w: 200, h: 200, scale: 2}, px(ctx, 24), px(ctx, 24), {opacity: 0.85}),
    ornament(ctx, style, "CornerBR", {file: "corner-br.png", w: 200, h: 200, scale: 2}, ctx.w - px(ctx, 224), ctx.h - px(ctx, 224), {opacity: 0.85}),
    text(ctx, "GameTitle", {x: px(ctx, 150), y: ctx.h - px(ctx, 420), w: px(ctx, 1000), h: px(ctx, 130)}, ctx.game, {
      size: 92, color: style.ink, font: style.font, valign: "Center", spacing: 18, outline: [2, "#05070F99"],
      extra: {accessibilityRole: "heading", showTransition: show(ctx, 1.4, {x: -30, delay: 0.3, ease: "cubic"})},
    }),
    ornament(ctx, style, "TitleDivider", {file: "divider.png", w: 560, h: 36, scale: 2}, px(ctx, 140), ctx.h - px(ctx, 284), {showTransition: show(ctx, 1, {wipe: "left", fade: false, delay: 0.9})}),
    menuColumn(ctx, style, entries, ctx.w - px(ctx, 170) - itemW, Math.round((ctx.h - menuH) / 2 + px(ctx, 60)), itemW, itemH, 0, [style.ink, "#F4DFA8FF"], 29, {x: 30}),
    text(ctx, "Copyright", {x: px(ctx, 150), y: ctx.h - px(ctx, 210), w: px(ctx, 800), h: px(ctx, 30)}, copyright(ctx), {size: 19, color: style.muted, font: style.font, spacing: 2}),
    titleLicensesLink(ctx, style),
    confirmDialog(ctx, style),
  ]);
}
