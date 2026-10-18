// 放課後 After School: a light, friendly slice-of-life look. White rounded
// cards with a stitched edge, sakura pink and sky blue, polka dots, hearts
// and round icon buttons.

import {filled, icon, svg} from "./common.mjs";

const cream = "#FFF8F1";
const white = "#FFFFFF";
const pink = "#F38FAA";
const pinkDeep = "#E0688A";
const pinkPale = "#FDE4EB";
const sky = "#8DCDF0";
const skyDeep = "#4E9FD3";
const skyPale = "#E3F3FC";
const lemon = "#FFD66E";
const plum = "#4E3A52";
const plumSoft = "#9A86A0";

const out = [];
const add = (file, w, h, body, {scale = 2, defs = "", jpg = false} = {}) =>
  out.push({file, width: Math.round(w * scale), height: Math.round(h * scale), svg: svg(Math.round(w * scale), Math.round(h * scale), body, {scale, defs}), jpg});

const shadow = (id, color = "#C9839A", opacity = 0.28, blur = 6, dy = 4) =>
  `<filter id="${id}" x="-20%" y="-30%" width="140%" height="170%"><feDropShadow dx="0" dy="${dy}" stdDeviation="${blur}" flood-color="${color}" flood-opacity="${opacity}"/></filter>`;

// Skins that carry a caption (menu cards, choices, buttons, page bubbles, the
// name plate) and the slot cards keep their shape in the middle of the image,
// with equal room above and below, so a caption centred on the control is
// centred on the card. Their drop shadows are short enough to fade out
// inside that room instead of being cut off at the image's edge.

function dots(w, h, step, r, color, opacity) {
  const items = [];
  for (let row = 0, y = step / 2; y < h + step; row += 1, y += step * 0.866) {
    for (let x = (row % 2) * step / 2; x < w + step; x += step) items.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}"/>`);
  }
  return `<g fill="${color}" opacity="${opacity}">${items.join("")}</g>`;
}

function cloud(x, y, k, opacity = 1) {
  return `<g transform="translate(${x} ${y}) scale(${k})" fill="${white}" opacity="${opacity}">
    <circle cx="60" cy="60" r="40"/><circle cx="115" cy="42" r="52"/><circle cx="175" cy="62" r="38"/><circle cx="215" cy="78" r="26"/>
    <rect x="30" y="66" width="200" height="38" rx="19"/></g>`;
}

// Backdrops: a dotted cream page for menus, a bright sky for the title.
{
  const w = 1920;
  const h = 1080;
  add("paper.png", w, h, `<rect width="${w}" height="${h}" fill="url(#page)"/>${dots(w, h, 46, 4.5, pink, 0.16)}
    <rect width="${w}" height="${h}" fill="url(#glow)"/>`, {scale: 1, defs: `
    <linearGradient id="page" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${skyPale}"/><stop offset="0.55" stop-color="${cream}"/><stop offset="1" stop-color="${pinkPale}"/></linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.45" r="0.7"><stop offset="0.4" stop-color="${white}" stop-opacity="0.55"/><stop offset="1" stop-color="${white}" stop-opacity="0"/></radialGradient>`});
  const sparkles = [[300, 180, 34], [1600, 140, 26], [1480, 420, 18], [220, 520, 20], [1760, 640, 30], [880, 120, 16]]
    .map(([x, y, s]) => filled("sparkle", x - s / 2, y - s / 2, s, white)).join("");
  add("title.png", w, h, `<rect width="${w}" height="${h}" fill="url(#sky)"/>
    <circle cx="1500" cy="250" r="380" fill="url(#sun)"/>
    ${cloud(-60, 640, 2.2, 0.95)}${cloud(1260, 720, 2.6, 0.95)}${cloud(620, 860, 2.4, 1)}${cloud(1380, 120, 1.1, 0.7)}${cloud(120, 160, 0.9, 0.6)}
    <rect y="${h - 260}" width="${w}" height="260" fill="url(#ground)"/>
    ${dots(w, h, 70, 3, white, 0.35)}${sparkles}`, {scale: 1, defs: `
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7EC4EE"/><stop offset="0.6" stop-color="#BFE4F7"/><stop offset="1" stop-color="#FDE8EF"/></linearGradient>
    <radialGradient id="sun"><stop offset="0" stop-color="#FFF6D8" stop-opacity="0.95"/><stop offset="0.35" stop-color="#FFF1C6" stop-opacity="0.5"/><stop offset="1" stop-color="#FFF1C6" stop-opacity="0"/></radialGradient>
    <linearGradient id="ground" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${white}" stop-opacity="0"/><stop offset="1" stop-color="${white}" stop-opacity="0.85"/></linearGradient>`});
}

// A white card with a stitched pink line inside its edge.
function card(id, w, h, {radius = 36, stitch = pink, fill = white, opacity = 0.96, deco = "", inset = 12} = {}) {
  const pad = 14;
  return {
    defs: shadow(`${id}-shadow`),
    body: `<rect x="${pad}" y="${pad - 4}" width="${w - pad * 2}" height="${h - pad * 2}" rx="${radius}" fill="${fill}" opacity="${opacity}" filter="url(#${id}-shadow)"/>
      <rect x="${pad + inset}" y="${pad - 4 + inset}" width="${w - (pad + inset) * 2}" height="${h - (pad + inset) * 2}" rx="${radius - inset}" fill="none" stroke="${stitch}" stroke-width="2.2" stroke-dasharray="7 6" stroke-linecap="round"/>${deco}`,
  };
}

// Message window: corners carry a heart and a sparkle so slicing keeps them.
{
  const w = 1560;
  const h = 268;
  const c = card("win", w, h, {deco: filled("sparkle", 30, 18, 26, lemon)});
  add("window.png", w, h, c.body, {defs: c.defs});
  const p = card("panel", 720, 380, {stitch: sky, deco: `<g transform="rotate(-8 90 30)"><rect x="40" y="10" width="110" height="34" fill="${skyPale}" opacity="0.92"/>
    <path d="M52 10v34M66 10v34M80 10v34M94 10v34M108 10v34M122 10v34M136 10v34" stroke="${sky}" stroke-width="4" opacity="0.6"/></g>` + filled("heart", 720 - 70, 380 - 72, 26, pink)});
  add("panel.png", 720, 380, p.body, {defs: p.defs});
  const s = card("sheet", 1480, 940, {radius: 40, stitch: sky, opacity: 0.97, deco: filled("sparkle", 1480 - 70, 26, 30, lemon) + filled("heart", 30, 940 - 74, 26, pink)});
  add("sheet.png", 1480, 940, s.body, {scale: 1, defs: s.defs});
}

// Name plate: a pink capsule with a white stitch and a heart.
add("plate.png", 300, 68, `<rect x="6" y="8" width="288" height="52" rx="26" fill="${pink}" filter="url(#plate-shadow)"/>
  <rect x="12" y="14" width="276" height="40" rx="20" fill="none" stroke="${white}" stroke-width="1.8" stroke-dasharray="5 5" opacity="0.85"/>
  ${filled("heart", 22, 23, 22, white)}`, {defs: shadow("plate-shadow", pinkDeep, 0.35, 3, 3)});

// Round icon buttons for the quick menu.
for (const name of ["play", "skip", "log", "save", "load", "config", "hide"]) {
  add(`q-${name}-normal.png`, 60, 60, `<circle cx="30" cy="30" r="25" fill="${white}" stroke="${pinkPale}" stroke-width="2.5" filter="url(#q-shadow)"/>${icon(name, 17, 17, 26, pinkDeep, 2.2)}`,
    {defs: shadow("q-shadow", "#C9839A", 0.3, 1.8, 1.2)});
  add(`q-${name}-hover.png`, 60, 60, `<circle cx="30" cy="30" r="25" fill="${pink}" stroke="${white}" stroke-width="2.5" filter="url(#q-shadow)"/>${icon(name, 17, 17, 26, white, 2.4)}`,
    {defs: shadow("q-shadow", pinkDeep, 0.4, 1.8, 1.2)});
}

// Choices: white capsules with a heart; hover fills them pink.
{
  const w = 960;
  const h = 84;
  const capsule = (fill, stroke, heart) => `<rect x="8" y="8" width="${w - 16}" height="${h - 16}" rx="${(h - 16) / 2}" fill="${fill}" stroke="${stroke}" stroke-width="3" filter="url(#choice-shadow)"/>
    ${filled("heart", 40, h / 2 - 14, 28, heart)}`;
  add("choice-normal.png", w, h, capsule(white, pinkPale, pink), {defs: shadow("choice-shadow", "#C9839A", 0.28, 3.5, 2.5)});
  add("choice-hover.png", w, h, capsule(pink, white, white), {defs: shadow("choice-shadow", pinkDeep, 0.4, 3.5, 2.5)});
}

// Buttons: outlined and filled capsules.
{
  const w = 220;
  const h = 64;
  const pill = (fill, stroke) => `<rect x="5" y="6" width="${w - 10}" height="${h - 12}" rx="${(h - 12) / 2}" fill="${fill}" stroke="${stroke}" stroke-width="2.6" filter="url(#pill-shadow)"/>`;
  const defs = shadow("pill-shadow", "#C9839A", 0.25, 2.2, 1.5);
  add("button-normal.png", w, h, pill(white, pink), {defs});
  add("button-hover.png", w, h, pill(pinkPale, pinkDeep), {defs});
  add("button-primary-normal.png", w, h, pill(pink, pink), {defs});
  add("button-primary-hover.png", w, h, pill(pinkDeep, pinkDeep), {defs});
}

// Title menu: a ribboned card button.
{
  const w = 420;
  const h = 76;
  const item = (fill, stroke, mark) => `<rect x="8" y="8" width="${w - 16}" height="${h - 16}" rx="${(h - 16) / 2}" fill="${fill}" stroke="${stroke}" stroke-width="3" filter="url(#menu-shadow)"/>
    <circle cx="44" cy="${h / 2}" r="14" fill="${mark}"/>${filled("sparkle", 33, h / 2 - 11, 22, fill)}`;
  add("menu-normal.png", w, h, item(white, white, sky), {defs: shadow("menu-shadow", "#7AA9C9", 0.3, 3.5, 2.5)});
  add("menu-hover.png", w, h, item(pink, white, white), {defs: shadow("menu-shadow", pinkDeep, 0.4, 3.5, 2.5)});
}

// Page tabs: numbered bubbles.
add("tab-normal.png", 60, 60, `<circle cx="30" cy="30" r="24" fill="${white}" stroke="${pinkPale}" stroke-width="3" filter="url(#tab-shadow)"/>`, {defs: shadow("tab-shadow", "#C9839A", 0.25, 2, 1.5)});
add("tab-hover.png", 60, 60, `<circle cx="30" cy="30" r="24" fill="${pinkPale}" stroke="${pink}" stroke-width="3" filter="url(#tab-shadow)"/>`, {defs: shadow("tab-shadow", "#C9839A", 0.3, 2, 1.5)});
add("tab-on.png", 60, 60, `<circle cx="30" cy="30" r="24" fill="${pink}" stroke="${white}" stroke-width="3" filter="url(#tab-shadow)"/>`, {defs: shadow("tab-shadow", pinkDeep, 0.4, 2.5, 1.5)});

// Save slots: white cards stitched in sky blue; hover rings them pink.
{
  const w = 820;
  const h = 196;
  const slot = (stroke, ring) => `<rect x="8" y="8" width="${w - 16}" height="${h - 16}" rx="26" fill="${white}" stroke="${ring}" stroke-width="${ring === white ? 0 : 4}" filter="url(#slot-shadow)"/>
    <rect x="18" y="18" width="${w - 36}" height="${h - 36}" rx="18" fill="none" stroke="${stroke}" stroke-width="2" stroke-dasharray="6 6" stroke-linecap="round"/>`;
  add("slot-normal.png", w, h, slot(sky, white), {defs: shadow("slot-shadow", "#8FB4CC", 0.28, 3.5, 2.5)});
  add("slot-hover.png", w, h, slot(pink, pink), {defs: shadow("slot-shadow", pinkDeep, 0.35, 3.5, 2.5)});
}

// Photo frame: a white border with a shadow (the middle stays empty).
add("frame.png", 120, 120, `<rect x="6" y="6" width="108" height="108" rx="10" fill="none" stroke="${white}" stroke-width="7" filter="url(#frame-shadow)"/>`, {defs: shadow("frame-shadow", "#8FA6B8", 0.35, 1.2, 0.8)});
add("frame-hover.png", 120, 120, `<rect x="6" y="6" width="108" height="108" rx="10" fill="none" stroke="${pink}" stroke-width="7" filter="url(#frame-shadow)"/>`, {defs: shadow("frame-shadow", pinkDeep, 0.4, 1.2, 0.8)});

// Slider: a pale pink track, a pink-to-sky fill, a white knob with a heart.
{
  const w = 560;
  const h = 28;
  add("slider-rail.png", w, h, `<rect x="4" y="8" width="${w - 8}" height="12" rx="6" fill="${pinkPale}" stroke="#F6CBD7" stroke-width="1.5"/>`);
  add("slider-fill.png", w, h, `<rect x="4" y="8" width="${w - 8}" height="12" rx="6" fill="url(#fill)"/>`,
    {defs: `<linearGradient id="fill" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${pink}"/><stop offset="1" stop-color="${sky}"/></linearGradient>`});
  add("slider-knob.png", 44, 44, `<circle cx="22" cy="22" r="16" fill="${white}" stroke="${pink}" stroke-width="3" filter="url(#knob-shadow)"/>${filled("heart", 13.5, 14, 17, pink)}`,
    {defs: shadow("knob-shadow", pinkDeep, 0.35, 1.8, 1.5)});
}

add("radio-off.png", 40, 40, `<circle cx="20" cy="20" r="13" fill="${white}" stroke="${plumSoft}" stroke-width="2.4"/>`);
add("radio-on.png", 40, 40, `<circle cx="20" cy="20" r="14" fill="${pink}"/><path d="M13.5 20.5l4.2 4 8.6-9" fill="none" stroke="${white}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`);

for (const name of ["voice", "jump", "lock", "back", "title", "sound", "text", "display"]) {
  add(`icon-${name}-normal.png`, 48, 48, icon(name, 6, 6, 36, name === "lock" ? plumSoft : pinkDeep, 2.2));
  add(`icon-${name}-hover.png`, 48, 48, icon(name, 6, 6, 36, skyDeep, 2.4));
}

// Heading ribbon: a pink banner with notched tails.
add("ribbon.png", 360, 84, `<path d="M4 18 H50 V70 H4 L20 44 Z" fill="${pinkDeep}"/><path d="M356 18 H310 V70 H356 L340 44 Z" fill="${pinkDeep}"/>
  <rect x="28" y="8" width="304" height="56" rx="10" fill="${pink}" filter="url(#ribbon-shadow)"/>
  <rect x="36" y="15" width="288" height="42" rx="7" fill="none" stroke="${white}" stroke-width="1.8" stroke-dasharray="5 5" opacity="0.8"/>`,
{defs: shadow("ribbon-shadow", pinkDeep, 0.35, 3, 3)});

add("wait.png", 32, 32, filled("heart", 3, 3, 26, pink));
add("heart.png", 32, 32, filled("heart", 3, 3, 26, pink));
add("sparkle.png", 40, 40, filled("sparkle", 2, 2, 36, lemon));
add("sparkle-white.png", 40, 40, filled("sparkle", 2, 2, 36, white));
add("blank.png", 2, 2, "", {scale: 1});

export default out;
