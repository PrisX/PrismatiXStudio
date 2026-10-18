// 夜想 Nocturne: dark and elegant, for mystery, gothic and drama. Midnight
// navy, antique gold filigree, double rules with scrolled corners, diamond
// marks and a moonlit sky.

import {filled, icon, svg} from "./common.mjs";

const night = "#0B0F1C";
const navy = "#18213F";
const gold = "#C9A45C";
const goldLight = "#EAD39E";
const goldDim = "#7E6838";
const ivory = "#EEE7D7";

const out = [];
const add = (file, w, h, body, {scale = 2, defs = "", jpg = false} = {}) =>
  out.push({file, width: Math.round(w * scale), height: Math.round(h * scale), svg: svg(Math.round(w * scale), Math.round(h * scale), body, {scale, defs}), jpg});

const glow = (id, color = gold, blur = 3, opacity = 0.6) =>
  `<filter id="${id}" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur in="SourceAlpha" stdDeviation="${blur}" result="b"/>
    <feFlood flood-color="${color}" flood-opacity="${opacity}"/><feComposite in2="b" operator="in" result="g"/>
    <feMerge><feMergeNode in="g"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;

// One quarter of the filigree: scrolls along the top and left edges from the
// corner at (0, 0), a leaf on the diagonal and a diamond at the joint.
function flourish(size, color, weight = 1.6) {
  const k = size / 100;
  const scroll = `<path d="M6 6 C 26 4, 44 8, 58 16 C 70 23, 74 34, 66 39 C 59 43, 52 37, 56 31 C 59 27, 64 29, 63 33"/>
    <path d="M30 7 C 36 12, 37 18, 33 21"/><path d="M58 16 C 70 14, 82 15, 94 18"/><circle cx="94.5" cy="18.2" r="1.4" stroke="none" fill="${color}"/>`;
  return `<g transform="scale(${k})" fill="none" stroke="${color}" stroke-width="${weight / k}" stroke-linecap="round">
    ${scroll}<g transform="matrix(0 1 1 0 0 0)">${scroll}</g>
    <path d="M10 10 C 22 18, 30 30, 34 34 C 26 30, 16 24, 10 10 Z" fill="${color}" stroke="none" opacity="0.9"/>
    <path d="M6 1 L11 6 L6 11 L1 6 Z" fill="${color}" stroke="none"/></g>`;
}

const corner = (size, color, weight, x, y, sx, sy) => `<g transform="translate(${x} ${y}) scale(${sx} ${sy})">${flourish(size, color, weight)}</g>`;

function corners(w, h, size, color, weight, inset) {
  return corner(size, color, weight, inset, inset, 1, 1) + corner(size, color, weight, w - inset, inset, -1, 1) +
    corner(size, color, weight, inset, h - inset, 1, -1) + corner(size, color, weight, w - inset, h - inset, -1, -1);
}

// A dark framed panel: gradient fill, a gold double rule, filigree corners.
function framed(id, w, h, {opacity = 0.9, flourishSize = 96, inset = 8} = {}) {
  const defs = `<linearGradient id="${id}-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${navy}" stop-opacity="${opacity - 0.06}"/><stop offset="1" stop-color="${night}" stop-opacity="${opacity + 0.04}"/></linearGradient>`;
  const body = `<rect x="${inset}" y="${inset}" width="${w - inset * 2}" height="${h - inset * 2}" fill="url(#${id}-fill)"/>
    <rect x="${inset + 6}" y="${inset + 6}" width="${w - inset * 2 - 12}" height="${h - inset * 2 - 12}" fill="none" stroke="${gold}" stroke-width="1.4" opacity="0.9"/>
    <rect x="${inset + 12}" y="${inset + 12}" width="${w - inset * 2 - 24}" height="${h - inset * 2 - 24}" fill="none" stroke="${goldDim}" stroke-width="0.8"/>
    ${corners(w, h, flourishSize, gold, 1.5, inset + 6)}`;
  return {defs, body};
}

function stars(w, h, count, seed, maxR, opacity) {
  let rand = seed * 7919;
  const random = () => ((rand = (rand * 16807) % 2147483647) / 2147483647);
  const items = [];
  for (let index = 0; index < count; index += 1) {
    const r = 0.4 + random() ** 3 * maxR;
    items.push(`<circle cx="${(random() * w).toFixed(1)}" cy="${(random() * h).toFixed(1)}" r="${r.toFixed(2)}" opacity="${(0.25 + random() * 0.75).toFixed(2)}"/>`);
  }
  return `<g fill="${ivory}" opacity="${opacity}">${items.join("")}</g>`;
}

// Backdrops.
{
  const w = 1920;
  const h = 1080;
  const noise = `<filter id="noise" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="5"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0.8  0 0 0 0 0.75  0 0 0 0 0.6  0.5 0 0 0 -0.18"/></filter>
    <filter id="haze"><feTurbulence type="fractalNoise" baseFrequency="0.0025 0.006" numOctaves="4" seed="8"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0.35  0 0 0 0 0.42  0 0 0 0 0.62  0.9 0 0 0 -0.32"/></filter>`;
  const sky = `<radialGradient id="sky" cx="0.5" cy="0.38" r="0.85"><stop offset="0" stop-color="#1E2A52"/><stop offset="0.55" stop-color="#111833"/><stop offset="1" stop-color="#05070F"/></radialGradient>`;
  add("paper.jpg", w, h, `<rect width="${w}" height="${h}" fill="url(#sky)"/><rect width="${w}" height="${h}" filter="url(#haze)" opacity="0.28"/>
    ${stars(w, h, 260, 3, 1.2, 0.5)}<rect width="${w}" height="${h}" filter="url(#noise)"/>`, {scale: 1, jpg: true, defs: sky + noise});
  add("title.jpg", w, h, `<rect width="${w}" height="${h}" fill="url(#sky)"/>
    <circle cx="1440" cy="300" r="420" fill="url(#halo)"/>
    <rect width="${w}" height="${h}" filter="url(#haze)" opacity="0.8"/>
    ${stars(w, h, 520, 9, 1.8, 0.85)}
    <circle cx="1440" cy="300" r="118" fill="url(#moon)"/>
    <circle cx="1440" cy="300" r="118" fill="url(#moonShade)"/>
    <rect y="${h - 380}" width="${w}" height="380" fill="url(#floor)"/>
    <rect width="${w}" height="${h}" filter="url(#noise)"/>`, {scale: 1, jpg: true, defs: sky + noise + `
    <radialGradient id="halo"><stop offset="0" stop-color="#C9D6F2" stop-opacity="0.32"/><stop offset="0.4" stop-color="#7F92C4" stop-opacity="0.12"/><stop offset="1" stop-color="#7F92C4" stop-opacity="0"/></radialGradient>
    <radialGradient id="moon" cx="0.42" cy="0.4" r="0.65"><stop offset="0" stop-color="#FBF6E6"/><stop offset="0.7" stop-color="#E4DCC4"/><stop offset="1" stop-color="#C8BEA4"/></radialGradient>
    <radialGradient id="moonShade" cx="0.62" cy="0.58" r="0.5"><stop offset="0" stop-color="#9C9580" stop-opacity="0.22"/><stop offset="1" stop-color="#9C9580" stop-opacity="0"/></radialGradient>
    <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#05070F" stop-opacity="0"/><stop offset="1" stop-color="#05070F" stop-opacity="0.9"/></linearGradient>`});
}

{
  const f = framed("win", 1560, 276, {opacity: 0.86, flourishSize: 110});
  add("window.png", 1560, 276, f.body, {defs: f.defs});
  const p = framed("panel", 760, 400, {opacity: 0.95, flourishSize: 100});
  add("panel.png", 760, 400, p.body, {defs: p.defs});
  const s = framed("sheet", 1480, 940, {opacity: 0.9, flourishSize: 150});
  add("sheet.png", 1480, 940, s.body, {scale: 1, defs: s.defs});
}

// Name plate: a pointed plaque.
add("plate.png", 320, 64, `<path d="M8 32 L34 8 H286 L312 32 L286 56 H34 Z" fill="${night}" fill-opacity="0.94" stroke="${gold}" stroke-width="1.6"/>
  <path d="M18 32 L37 14 H283 L302 32 L283 50 H37 Z" fill="none" stroke="${goldDim}" stroke-width="0.8"/>
  <path d="M2 32 l5 -5 l5 5 l-5 5 z M308 32 l5 -5 l5 5 l-5 5 z" fill="${gold}"/>`);

// Dividers and crest.
const divider = (w, color) => `<g fill="none" stroke="${color}" stroke-linecap="round">
  <path d="M${w / 2 - 22} 18 H20" stroke-width="1.2"/><path d="M${w / 2 + 22} 18 H${w - 20}" stroke-width="1.2"/>
  <path d="M${w / 2 - 22} 18 C ${w / 2 - 40} 6, ${w / 2 - 64} 8, ${w / 2 - 62} 18 C ${w / 2 - 60} 26, ${w / 2 - 50} 24, ${w / 2 - 52} 18" stroke-width="1.4"/>
  <path d="M${w / 2 + 22} 18 C ${w / 2 + 40} 6, ${w / 2 + 64} 8, ${w / 2 + 62} 18 C ${w / 2 + 60} 26, ${w / 2 + 50} 24, ${w / 2 + 52} 18" stroke-width="1.4"/>
  <circle cx="16" cy="18" r="2" fill="${color}" stroke="none"/><circle cx="${w - 16}" cy="18" r="2" fill="${color}" stroke="none"/></g>
  <path d="M${w / 2} 6 L${w / 2 + 12} 18 L${w / 2} 30 L${w / 2 - 12} 18 Z" fill="${color}"/>
  <path d="M${w / 2} 11 L${w / 2 + 7} 18 L${w / 2} 25 L${w / 2 - 7} 18 Z" fill="${night}"/>`;
add("divider.png", 560, 36, divider(560, gold));
add("crest.png", 440, 150, `<g transform="translate(220 0)">
  <g transform="translate(-8 40) scale(-1 1)">${flourish(150, gold, 1.6)}</g>
  <g transform="translate(8 40)">${flourish(150, gold, 1.6)}</g>
  <path d="M0 42 L22 75 L0 108 L-22 75 Z" fill="none" stroke="${gold}" stroke-width="2"/>
  <path d="M0 56 L12 75 L0 94 L-12 75 Z" fill="${gold}"/>
  ${filled("sparkle", -10, 6, 20, goldLight)}</g>`);
for (const [name, sx, sy] of [["tl", 1, 1], ["tr", -1, 1], ["bl", 1, -1], ["br", -1, -1]]) {
  add(`corner-${name}.png`, 200, 200, corner(190, gold, 1.5, sx > 0 ? 5 : 195, sy > 0 ? 5 : 195, sx, sy));
}

// Choices: a dark bar with pointed ends; hover lights the gold.
{
  const w = 1000;
  const h = 80;
  const bar = (fill, stroke, inner, marks) => `<path d="M34 6 H${w - 34} L${w - 6} ${h / 2} L${w - 34} ${h - 6} H34 L6 ${h / 2} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
    <path d="M40 12 H${w - 40} L${w - 18} ${h / 2} L${w - 40} ${h - 12} H40 L18 ${h / 2} Z" fill="none" stroke="${inner}" stroke-width="0.8"/>${marks}`;
  add("choice-normal.png", w, h, bar(night, goldDim, "#3A3320", ""), {defs: ""});
  add("choice-hover.png", w, h, `<g filter="url(#choice-glow)">${bar("#1E2648", gold, goldDim,
    `<path d="M50 ${h / 2} l8 -8 l8 8 l-8 8 z M${w - 50} ${h / 2} l-8 -8 l-8 8 l8 8 z" fill="${goldLight}"/>`)}</g>`, {defs: glow("choice-glow", gold, 6, 0.45)});
}

// Title menu hover: a gold glow line with diamonds at its ends.
add("menu-hover.png", 440, 68, `<ellipse cx="220" cy="34" rx="200" ry="26" fill="url(#mglow)"/>
  <path d="M60 56 H380" stroke="${gold}" stroke-width="1.2"/><path d="M40 56 l6 -6 l6 6 l-6 6 z M388 56 l6 -6 l6 6 l-6 6 z" fill="${goldLight}"/>
  <path d="M28 34 l7 -7 l7 7 l-7 7 z M398 34 l7 -7 l7 7 l-7 7 z" fill="${gold}"/>`,
{defs: `<radialGradient id="mglow"><stop offset="0" stop-color="${gold}" stop-opacity="0.32"/><stop offset="1" stop-color="${gold}" stop-opacity="0"/></radialGradient>`});
add("blank.png", 2, 2, "", {scale: 1});

// Buttons: chamfered plates.
{
  const w = 220;
  const h = 64;
  const plateShape = (inset) => `M${12 + inset} ${inset} H${w - 12 - inset} L${w - inset} ${12 + inset} V${h - 12 - inset} L${w - 12 - inset} ${h - inset} H${12 + inset} L${inset} ${h - 12 - inset} V${12 + inset} Z`;
  const button = (fill, stroke, inner) => `<path d="${plateShape(3)}" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/><path d="${plateShape(8)}" fill="none" stroke="${inner}" stroke-width="0.8"/>`;
  add("button-normal.png", w, h, button(night, goldDim, "#3A3320"));
  add("button-hover.png", w, h, button("#262E52", gold, goldDim));
  add("button-primary-normal.png", w, h, button("#3A3018", gold, goldDim));
  add("button-primary-hover.png", w, h, button("#6B5426", goldLight, gold));
}

// Page tabs: diamonds.
const diamond = (fill, stroke) => `<path d="M30 4 L56 30 L30 56 L4 30 Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/><path d="M30 11 L49 30 L30 49 L11 30 Z" fill="none" stroke="${stroke}" stroke-width="0.7" opacity="0.6"/>`;
add("tab-normal.png", 60, 60, diamond(night, goldDim));
add("tab-hover.png", 60, 60, diamond("#262E52", gold));
add("tab-on.png", 60, 60, diamond(gold, goldLight));

// Save slots: a dark cartouche with clipped corners.
{
  const w = 820;
  const h = 196;
  const shape = (i) => `M${16 + i} ${i} H${w - 16 - i} L${w - i} ${16 + i} V${h - 16 - i} L${w - 16 - i} ${h - i} H${16 + i} L${i} ${h - 16 - i} V${16 + i} Z`;
  const slot = (fill, stroke, inner) => `<path d="${shape(4)}" fill="${fill}" fill-opacity="0.9" stroke="${stroke}" stroke-width="1.5"/><path d="${shape(10)}" fill="none" stroke="${inner}" stroke-width="0.8"/>
    <path d="M${w / 2 - 6} 4 l6 -0 l0 0" />`;
  add("slot-normal.png", w, h, slot(night, goldDim, "#2E2A1E"));
  add("slot-hover.png", w, h, `<g filter="url(#slot-glow)">${slot("#1B2344", gold, goldDim)}</g>`, {defs: glow("slot-glow", gold, 5, 0.35)});
}

add("frame.png", 120, 120, `<rect x="3" y="3" width="114" height="114" fill="none" stroke="${gold}" stroke-width="1.6"/>
  <rect x="8" y="8" width="104" height="104" fill="none" stroke="${goldDim}" stroke-width="0.8"/>
  <path d="M0 0h10v10h-10zM110 0h10v10h-10zM0 110h10v10h-10zM110 110h10v10h-10z" fill="${gold}"/>`);
add("frame-hover.png", 120, 120, `<rect x="3" y="3" width="114" height="114" fill="none" stroke="${goldLight}" stroke-width="2.4"/>
  <rect x="8" y="8" width="104" height="104" fill="none" stroke="${gold}" stroke-width="1"/>
  <path d="M0 0h10v10h-10zM110 0h10v10h-10zM0 110h10v10h-10zM110 110h10v10h-10z" fill="${goldLight}"/>`);

// Slider: a fine gold line, a brighter line for the value, a diamond knob.
{
  const w = 560;
  const h = 28;
  add("slider-rail.png", w, h, `<path d="M10 14 H${w - 10}" stroke="${goldDim}" stroke-width="1.6"/><path d="M2 14 l5 -5 l5 5 l-5 5 z M${w - 12} 14 l5 -5 l5 5 l-5 5 z" fill="${goldDim}"/>`);
  add("slider-fill.png", w, h, `<path d="M10 14 H${w - 10}" stroke="${gold}" stroke-width="3.2"/><path d="M2 14 l5 -5 l5 5 l-5 5 z" fill="${gold}"/>`);
  add("slider-knob.png", 40, 40, `<g filter="url(#knob-glow)"><path d="M20 4 L36 20 L20 36 L4 20 Z" fill="${night}" stroke="${goldLight}" stroke-width="2"/><path d="M20 12 L28 20 L20 28 L12 20 Z" fill="${gold}"/></g>`,
    {defs: glow("knob-glow", gold, 3, 0.5)});
}

add("radio-off.png", 40, 40, `<path d="M20 6 L34 20 L20 34 L6 20 Z" fill="none" stroke="${goldDim}" stroke-width="1.8"/>`);
add("radio-on.png", 40, 40, `<path d="M20 6 L34 20 L20 34 L6 20 Z" fill="none" stroke="${gold}" stroke-width="1.8"/><path d="M20 12 L28 20 L20 28 L12 20 Z" fill="${goldLight}"/>`);

for (const name of ["voice", "jump", "keyhole", "back", "title"]) {
  add(`icon-${name}-normal.png`, 48, 48, icon(name, 6, 6, 36, gold, 1.7));
  add(`icon-${name}-hover.png`, 48, 48, `<g filter="url(#icon-glow)">${icon(name, 6, 6, 36, goldLight, 1.9)}</g>`, {defs: glow("icon-glow", gold, 2, 0.6)});
}

add("wait.png", 32, 32, `<g filter="url(#wait-glow)">${filled("sparkle", 4, 4, 24, goldLight)}</g>`, {defs: glow("wait-glow", gold, 2, 0.7)});
add("star.png", 32, 32, filled("sparkle", 4, 4, 24, gold));

export default out;
