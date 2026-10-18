// 和箋 Washi: Japanese stationery. Washi paper with deckled edges, sumi ink
// brushwork, a vermilion seal, seigaiha waves and an ensō.

import {brushFilter, icon, paperFilter, roughFilter, svg} from "./common.mjs";

const paper = "#F3ECDC";
const paperDeep = "#E7DCC4";
const ink = "#27221E";
const inkSoft = "#5C5147";
const shu = "#BC3B26";
const shuDeep = "#93301F";
// Mid-grey ink for the mist: strong enough that its fading alpha does not band.
const mist = "#857B70";

const out = [];
/** `scale`: asset pixels per design pixel. */
const add = (file, w, h, body, {scale = 2, defs = "", jpg = false} = {}) =>
  out.push({file, width: Math.round(w * scale), height: Math.round(h * scale), svg: svg(Math.round(w * scale), Math.round(h * scale), body, {scale, defs}), jpg});

// A washi sheet with deckled edges and an optional inner double rule.
function sheet(id, w, h, {inset = 10, opacity = 0.95, rule = true, seed = 3, fill = paper, ruleColor = inkSoft} = {}) {
  const defs = paperFilter(`${id}-paper`, {seed, strength: 0.75}) + roughFilter(`${id}-deckle`, {seed: seed + 1, frequency: 0.06, amount: 7, octaves: 4});
  const body = `<g opacity="${opacity}" filter="url(#${id}-paper)"><rect x="${inset}" y="${inset}" width="${w - inset * 2}" height="${h - inset * 2}" fill="${fill}" filter="url(#${id}-deckle)"/></g>` +
    (rule ? `<g fill="none" stroke="${ruleColor}" opacity="0.55">
      <rect x="${inset + 14}" y="${inset + 14}" width="${w - inset * 2 - 28}" height="${h - inset * 2 - 28}" stroke-width="1.6"/>
      <rect x="${inset + 20}" y="${inset + 20}" width="${w - inset * 2 - 40}" height="${h - inset * 2 - 40}" stroke-width="0.8"/>
    </g>` : "");
  return {defs, body};
}

// Asanoha (hemp leaf) crest, a faint watermark.
function crest(cx, cy, r, color, opacity) {
  const spokes = [];
  for (let index = 0; index < 6; index += 1) {
    const a = (Math.PI / 3) * index - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    const a1 = a - Math.PI / 6;
    const a2 = a + Math.PI / 6;
    const m = r * 0.58;
    spokes.push(`<path d="M${cx} ${cy} L${x} ${y} M${cx} ${cy} L${cx + Math.cos(a1) * m} ${cy + Math.sin(a1) * m} L${x} ${y} L${cx + Math.cos(a2) * m} ${cy + Math.sin(a2) * m} Z"/>`);
  }
  return `<g fill="none" stroke="${color}" stroke-width="2" opacity="${opacity}" stroke-linejoin="round">
    <circle cx="${cx}" cy="${cy}" r="${r + 14}"/><circle cx="${cx}" cy="${cy}" r="${r + 22}" stroke-width="1"/>${spokes.join("")}</g>`;
}

// Seigaiha waves: rows of concentric arcs.
function waves(w, h, r, color, opacity) {
  const rings = [];
  for (let row = 0, y = h + r; y > -r; row += 1, y -= r * 0.5) {
    for (let x = (row % 2) * r - r; x < w + r * 2; x += r * 2) {
      for (let k = 1; k >= 0.25; k -= 0.25) rings.push(`<circle cx="${x}" cy="${y}" r="${r * k}"/>`);
    }
  }
  return `<g fill="${paper}" stroke="${color}" stroke-width="1.6" opacity="${opacity}">${rings.join("")}</g>`;
}

// Misty ink mountains for the title backdrop: ridges from a seeded random
// walk, each range paler and softer the farther it is.
function mountains(w, h) {
  const layers = [
    {base: 0.62, rise: 0.20, alpha: 0.13, seed: 3, blur: 4, step: 34},
    {base: 0.72, rise: 0.15, alpha: 0.2, seed: 7, blur: 2.2, step: 28},
    {base: 0.83, rise: 0.11, alpha: 0.3, seed: 12, blur: 1, step: 22},
  ];
  let defs = "";
  let body = "";
  layers.forEach((layer, index) => {
    let rand = layer.seed * 7919;
    const random = () => ((rand = (rand * 16807) % 2147483647) / 2147483647);
    // A few peaks shape the range; the walk adds the rock.
    const peaks = Array.from({length: 4}, () => ({x: random() * w, height: 0.45 + random() * 0.55, width: 160 + random() * 260}));
    let rough = 0;
    let d = `M0 ${h}`;
    for (let x = 0; x <= w + layer.step; x += layer.step) {
      rough = rough * 0.7 + (random() - 0.5) * 18;
      let lift = 0;
      for (const peak of peaks) lift = Math.max(lift, peak.height * Math.max(0, 1 - Math.abs(x - peak.x) / peak.width));
      const y = h * (layer.base - layer.rise * lift) + rough;
      d += ` L${Math.min(x, w)} ${y.toFixed(1)}`;
    }
    d += ` L${w} ${h} Z`;
    defs += `<linearGradient id="mist${index}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${h}">
      <stop offset="${layer.base - layer.rise}" stop-color="${mist}" stop-opacity="${Math.min(1, layer.alpha * 2.6)}"/>
      <stop offset="${layer.base + 0.06}" stop-color="${mist}" stop-opacity="${Math.min(1, layer.alpha * 1.3)}"/>
      <stop offset="1" stop-color="${mist}" stop-opacity="0"/></linearGradient>
      <filter id="soft${index}"><feGaussianBlur stdDeviation="${layer.blur}"/></filter>`;
    body += `<path d="${d}" fill="url(#mist${index})" filter="url(#soft${index})"/>`;
  });
  return {defs, body};
}

function backdrop(w, h, {scenery}) {
  const defs = paperFilter("bg-paper", {seed: 11, strength: 0.7}) +
    `<radialGradient id="vignette" cx="0.5" cy="0.45" r="0.75"><stop offset="0.55" stop-color="${ink}" stop-opacity="0"/><stop offset="1" stop-color="#5A3D20" stop-opacity="0.22"/></radialGradient>`;
  let body = `<rect width="${w}" height="${h}" fill="${paper}" filter="url(#bg-paper)"/>`;
  let extra = "";
  if (scenery) {
    const m = mountains(w, h);
    extra = m.defs + brushFilter("sun-brush", {seed: 21, streaks: "0.02 0.02", bite: 0.12, edge: 6}) +
      `<radialGradient id="sun" cx="0.45" cy="0.4" r="0.6"><stop offset="0" stop-color="#D4553A"/><stop offset="1" stop-color="${shu}"/></radialGradient>`;
    body += `<circle cx="${w * 0.72}" cy="${h * 0.3}" r="${h * 0.13}" fill="url(#sun)" opacity="0.86" filter="url(#sun-brush)"/>`;
    body += m.body;
    body += `<g transform="translate(0 ${h - 120})">${waves(w, 150, 40, inkSoft, 0.16)}</g>`;
  }
  body += `<rect width="${w}" height="${h}" fill="url(#vignette)"/><rect width="${w}" height="${h}" filter="url(#dither)"/>`;
  const dither = `<filter id="dither" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="1" seed="2"/>
    <feColorMatrix type="matrix" values="0 0 0 0 0.35  0 0 0 0 0.3  0 0 0 0 0.24  0.3 0 0 0 -0.08"/></filter>`;
  return {defs: defs + extra + dither, body};
}

{
  const b = backdrop(1920, 1080, {scenery: false});
  add("paper.jpg", 1920, 1080, b.body, {scale: 1, defs: b.defs, jpg: true});
  const t = backdrop(1920, 1080, {scenery: true});
  add("title.jpg", 1920, 1080, t.body, {scale: 1, defs: t.defs, jpg: true});
}

// Message window: a washi sheet, double ruled, an asanoha watermark at the right.
{
  const w = 1640;
  const h = 276;
  const s = sheet("win", w, h, {opacity: 0.94, seed: 5});
  add("window.png", w, h, s.body + crest(w - 150, h - 70, 108, ink, 0.07), {scale: 1, defs: s.defs});
}

// Dialog panel.
{
  const s = sheet("panel", 760, 400, {opacity: 0.98, seed: 8});
  add("panel.png", 760, 400, s.body + crest(760 - 92, 400 - 80, 60, ink, 0.06), {scale: 1, defs: s.defs});
}

// NVL sheet: a large letter, ruled.
{
  const s = sheet("nvl", 1480, 960, {opacity: 0.96, seed: 13});
  add("sheet.png", 1480, 960, s.body + crest(1480 - 170, 960 - 150, 120, ink, 0.05), {scale: 1, defs: s.defs});
}

// Name plate: a sumi brush swash.
const swash = "M10 52 C 22 30, 56 16, 112 14 L 300 12 C 342 11, 368 17, 374 27 C 366 40, 354 58, 330 68 C 262 74, 160 76, 90 72 C 48 70, 20 64, 10 52 Z";
add("plate.png", 384, 84, `<path d="${swash}" fill="${ink}" filter="url(#plate-brush)"/>`,
  {defs: brushFilter("plate-brush", {seed: 7, bite: 0.24, edge: 5})});
// Title menu hover: a lighter swash behind the word.
add("menu-hover.png", 384, 84, `<path d="${swash}" fill="${ink}" opacity="0.92" filter="url(#menu-brush)"/>`,
  {defs: brushFilter("menu-brush", {seed: 17, bite: 0.3, edge: 6})});
add("menu-pressed.png", 384, 84, `<path d="${swash}" fill="${shuDeep}" opacity="0.95" filter="url(#menu-brush)"/>`,
  {defs: brushFilter("menu-brush", {seed: 17, bite: 0.3, edge: 6})});
add("blank.png", 2, 2, "", {scale: 1});

// Seals: square (headings, title) and round (bullets, the wait mark, the slider knob).
const stamp = (id, seed) => `<filter id="${id}" x="-10%" y="-10%" width="120%" height="120%">
  <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves="3" seed="${seed}" result="n"/>
  <feDisplacementMap in="SourceGraphic" in2="n" scale="4" xChannelSelector="R" yChannelSelector="G" result="edge"/>
  <feTurbulence type="fractalNoise" baseFrequency="0.5" numOctaves="2" seed="${seed + 5}" result="speck"/>
  <feColorMatrix in="speck" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -9 0 0 0 2.6" result="holes"/>
  <feComposite in="edge" in2="holes" operator="out"/></filter>`;
add("seal.png", 96, 96, `<g filter="url(#seal-stamp)"><rect x="6" y="6" width="84" height="84" rx="9" fill="${shu}"/>
  <rect x="12" y="12" width="72" height="72" rx="5" fill="none" stroke="${paper}" stroke-width="2.4"/></g>`, {defs: stamp("seal-stamp", 3)});
add("seal-round.png", 40, 40, `<g filter="url(#dot-stamp)"><circle cx="20" cy="20" r="15" fill="${shu}"/><circle cx="20" cy="20" r="10.5" fill="none" stroke="${paper}" stroke-width="1.6"/></g>`,
  {defs: stamp("dot-stamp", 8)});
add("wait.png", 32, 32, `<g filter="url(#wait-stamp)"><path d="M16 3 L29 16 L16 29 L3 16 Z" fill="${shu}"/><path d="M16 9 L23 16 L16 23 L9 16 Z" fill="none" stroke="${paper}" stroke-width="1.4"/></g>`,
  {defs: stamp("wait-stamp", 12)});

// Ensō, for the title and the chapter card.
add("enso.png", 640, 640, `<path d="M 470 128 A 236 236 0 1 0 538 300" fill="none" stroke="${ink}" stroke-width="34" stroke-linecap="round" filter="url(#enso-brush)"/>
  <path d="M 452 116 A 240 240 0 0 1 512 170" fill="none" stroke="${ink}" stroke-width="14" stroke-linecap="round" opacity="0.7" filter="url(#enso-brush)"/>`,
{scale: 1, defs: brushFilter("enso-brush", {seed: 9, streaks: "0.03 0.03", bite: 0.5, edge: 10})});

// A tapered brush rule under headings.
add("rule.png", 720, 20, `<path d="M4 11 C 120 6, 400 5, 716 9 C 560 13, 200 15, 4 11 Z" fill="${ink}" filter="url(#rule-brush)"/>`,
  {defs: brushFilter("rule-brush", {seed: 4, bite: 0.3, edge: 2})});
// Waves band for the foot of menus, fading out upwards.
add("waves.png", 1920, 150, `<g mask="url(#fadeup)">${waves(1920, 150, 40, inkSoft, 0.22)}</g>`, {scale: 1, defs: `<linearGradient id="fadeupGradient" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.75" stop-color="#fff" stop-opacity="1"/></linearGradient>
  <mask id="fadeup" maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="150"><rect width="1920" height="150" fill="url(#fadeupGradient)"/></mask>`});

// Choice: a tanzaku strip with a seal-red lozenge; hover deepens and underlines in red.
{
  const w = 1000;
  const h = 88;
  const base = (fill, line, mark, under) => `<g filter="url(#strip-paper)"><rect x="4" y="6" width="${w - 8}" height="${h - 12}" fill="${fill}" filter="url(#strip-deckle)"/></g>
    <path d="M18 12 H${w - 18} M18 ${h - 12} H${w - 18}" stroke="${line}" stroke-width="1.5" opacity="0.7"/>
    <path d="M44 ${h / 2} l10 -10 l10 10 l-10 10 z" fill="${mark}"/>${under}`;
  const defs = paperFilter("strip-paper", {seed: 31, strength: 0.6}) + roughFilter("strip-deckle", {seed: 5, frequency: 0.08, amount: 4});
  add("choice-normal.png", w, h, `<g opacity="0.93">${base(paper, inkSoft, shu, "")}</g>`, {defs});
  add("choice-hover.png", w, h, base("#FBF5E8", ink, shu,
    `<path d="M80 ${h - 20} C 300 ${h - 24}, 700 ${h - 23}, ${w - 80} ${h - 21}" stroke="${shu}" stroke-width="4" fill="none" stroke-linecap="round" filter="url(#under-brush)"/>`),
  {defs: defs + brushFilter("under-brush", {seed: 2, bite: 0.25, edge: 2})});
}

// Buttons: a paper chip ruled in ink; hover inks it in. Primary: seal red.
{
  const w = 240;
  const h = 68;
  const chip = (fill, stroke, opacity = 1) => `<g opacity="${opacity}" filter="url(#chip-paper)"><rect x="3" y="3" width="${w - 6}" height="${h - 6}" fill="${fill}" filter="url(#chip-deckle)"/></g>
    <rect x="9" y="9" width="${w - 18}" height="${h - 18}" fill="none" stroke="${stroke}" stroke-width="1.4" opacity="0.8"/>`;
  const defs = paperFilter("chip-paper", {seed: 41, strength: 0.55}) + roughFilter("chip-deckle", {seed: 6, frequency: 0.1, amount: 3});
  add("button-normal.png", w, h, chip(paper, inkSoft, 0.96), {defs});
  add("button-hover.png", w, h, chip(ink, paper), {defs});
  add("button-primary-normal.png", w, h, chip(shu, "#F3D9C9"), {defs});
  add("button-primary-hover.png", w, h, chip(shuDeep, "#F3D9C9"), {defs});
}

// Page tabs: bookmark slips down the right edge of the save screen.
{
  const w = 64;
  const h = 120;
  const slip = (fill, stroke, opacity) => `<g opacity="${opacity}" filter="url(#tab-paper)"><path d="M4 4 H${w - 4} V${h - 18} L${w / 2} ${h - 4} L4 ${h - 18} Z" fill="${fill}" filter="url(#tab-deckle)"/></g>
    <path d="M10 10 H${w - 10} V${h - 22} L${w / 2} ${h - 11} L10 ${h - 22} Z" fill="none" stroke="${stroke}" stroke-width="1.2" opacity="0.7"/>`;
  const defs = paperFilter("tab-paper", {seed: 51, strength: 0.6}) + roughFilter("tab-deckle", {seed: 3, frequency: 0.1, amount: 3});
  add("tab-normal.png", w, h, slip(paperDeep, inkSoft, 0.95), {defs});
  add("tab-hover.png", w, h, slip(paper, ink, 1), {defs});
  add("tab-on.png", w, h, slip(shu, "#F3D9C9", 1), {defs});
}

// Save slot: a card of paper with a hairline frame; hover rules it in red.
{
  const w = 820;
  const h = 196;
  const card = (stroke, width, fill) => `<g opacity="0.95" filter="url(#slot-paper)"><rect x="4" y="4" width="${w - 8}" height="${h - 8}" fill="${fill}" filter="url(#slot-deckle)"/></g>
    <rect x="12" y="12" width="${w - 24}" height="${h - 24}" fill="none" stroke="${stroke}" stroke-width="${width}" opacity="0.75"/>`;
  const defs = paperFilter("slot-paper", {seed: 61, strength: 0.6}) + roughFilter("slot-deckle", {seed: 9, frequency: 0.07, amount: 4});
  add("slot-normal.png", w, h, card(inkSoft, 1.2, paper), {defs});
  add("slot-hover.png", w, h, card(shu, 2.4, "#FBF6EA"), {defs});
}

// Thumbnail and gallery frames: an ink border (the middle stays empty).
add("frame.png", 120, 120, `<rect x="2" y="2" width="116" height="116" fill="none" stroke="${ink}" stroke-width="2.4"/>
  <rect x="7" y="7" width="106" height="106" fill="none" stroke="${ink}" stroke-width="0.8" opacity="0.6"/>`);
add("frame-hover.png", 120, 120, `<rect x="2" y="2" width="116" height="116" fill="none" stroke="${shu}" stroke-width="3.2"/>
  <rect x="7" y="7" width="106" height="106" fill="none" stroke="${shu}" stroke-width="1" opacity="0.7"/>`);

// Slider: a faint ink line, a red brush line for the value, a seal knob.
{
  const w = 560;
  const h = 28;
  const line = (color, width, seed) => `<path d="M6 ${h / 2} C 140 ${h / 2 - 1.5}, 420 ${h / 2 + 1.5}, ${w - 6} ${h / 2}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" fill="none" filter="url(#rail-brush${seed})"/>`;
  add("slider-rail.png", w, h, line(inkSoft, 3, 1), {defs: brushFilter("rail-brush1", {seed: 1, bite: 0.2, edge: 1.5})});
  add("slider-fill.png", w, h, line(shu, 6, 2), {defs: brushFilter("rail-brush2", {seed: 2, bite: 0.25, edge: 1.5})});
  add("slider-knob.png", 44, 44, `<g filter="url(#knob-stamp)"><circle cx="22" cy="22" r="16" fill="${shu}"/><circle cx="22" cy="22" r="11" fill="none" stroke="${paper}" stroke-width="2"/><circle cx="22" cy="22" r="3.4" fill="${paper}"/></g>`,
    {defs: stamp("knob-stamp", 14)});
}

// Radio: a brush ring; chosen, a red seal sits in it.
add("radio-off.png", 40, 40, `<circle cx="20" cy="20" r="13" fill="none" stroke="${ink}" stroke-width="2.4" filter="url(#ring-brush)"/>`,
  {defs: brushFilter("ring-brush", {seed: 4, streaks: "0.05 0.05", bite: 0.2, edge: 2})});
add("radio-on.png", 40, 40, `<circle cx="20" cy="20" r="13" fill="none" stroke="${ink}" stroke-width="2.4" filter="url(#ring-brush)"/><circle cx="20" cy="20" r="7.5" fill="${shu}"/>`,
  {defs: brushFilter("ring-brush", {seed: 4, streaks: "0.05 0.05", bite: 0.2, edge: 2})});

// Icons in ink, red on hover.
for (const name of ["voice", "jump", "lock", "back", "title"]) {
  add(`icon-${name}-normal.png`, 48, 48, icon(name, 6, 6, 36, ink, 2));
  add(`icon-${name}-hover.png`, 48, 48, icon(name, 6, 6, 36, shu, 2.2));
}

// Cloud scroll (瑞雲) ornament beside headings.
add("cloud.png", 220, 72, `<g fill="none" stroke="${shu}" stroke-width="2.6" stroke-linecap="round" opacity="0.9">
  <path d="M10 52 H200"/>
  <path d="M40 52 C 30 36, 48 22, 64 30 C 66 14, 92 12, 98 28 C 108 16, 132 20, 128 38 C 142 34, 154 44, 146 52"/>
  <path d="M70 52 C 66 44, 74 38, 82 42"/><path d="M112 40 C 116 34, 124 36, 122 44"/>
  <path d="M160 40 C 168 30, 186 34, 184 46"/></g>`);

export default out;
