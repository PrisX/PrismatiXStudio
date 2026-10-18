// Shared SVG pieces for the ornament drawings: the document wrapper, simple
// line icons on a 24-unit grid, and a few noise filters.

/** An SVG document `width` x `height` pixels whose user units are design pixels times `scale`. */
export function svg(width, height, body, {scale = 1, defs = ""} = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width / scale} ${height / scale}">` +
    `<defs>${defs}</defs>${body}</svg>`;
}

/** Line icons, 24 units square, drawn with a round stroke. */
export const iconPaths = {
  voice: '<path d="M3.5 9.2h3.6L12 5v14l-4.9-4.2H3.5z"/><path d="M15.4 9.1a4.2 4.2 0 0 1 0 5.8"/><path d="M18.1 6.4a8 8 0 0 1 0 11.2"/>',
  jump: '<path d="M9 13.5 4.5 9 9 4.5"/><path d="M4.8 9H14a5.6 5.6 0 0 1 0 11.2h-3.6"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8.2 10.5V7.4a3.8 3.8 0 0 1 7.6 0v3.1"/><path d="M12 14.6v2.4"/>',
  keyhole: '<circle cx="12" cy="9.5" r="3.4"/><path d="M10.6 12.4 9.6 19h4.8l-1-6.6"/>',
  back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  title: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.6V20h12V9.6"/><path d="M10 20v-5.5h4V20"/>',
  play: '<path d="M8 5.2v13.6L19 12z"/>',
  skip: '<path d="M4.5 6v12l7.2-6z"/><path d="M12.3 6v12l7.2-6z"/>',
  log: '<path d="M4 4.8h16v11.4H9.4L5 19.8V16.2H4z"/><path d="M8 9h8"/><path d="M8 12.4h5"/>',
  save: '<path d="M5 4h11.2L19 6.8V20H5z"/><path d="M8.2 4v4.6h6.4V4"/><path d="M8 20v-5.6h8V20"/>',
  load: '<path d="M3.5 7.2V19h17V9.4H11.3L9.2 7.2z"/><path d="M12 16.6v-5"/><path d="m9.8 13.6 2.2-2.2 2.2 2.2"/>',
  config: '<circle cx="12" cy="12" r="3.1"/><path d="M12 3.2v2.6M12 18.2v2.6M3.2 12h2.6M18.2 12h2.6M5.8 5.8l1.8 1.8M16.4 16.4l1.8 1.8M5.8 18.2l1.8-1.8M16.4 7.6l1.8-1.8"/>',
  hide: '<path d="M3 12s3.4-5.8 9-5.8 9 5.8 9 5.8-3.4 5.8-9 5.8S3 12 3 12z"/><circle cx="12" cy="12" r="2.6"/><path d="M4.5 4.5l15 15"/>',
  sound: '<path d="M3.5 9.2h3.6L12 5v14l-4.9-4.2H3.5z"/><path d="M15.4 9.1a4.2 4.2 0 0 1 0 5.8"/>',
  text: '<path d="M4.5 18 9 5.5 13.5 18"/><path d="M6.2 13.6h5.6"/><path d="M15 11.6a2.6 2.6 0 0 1 4.6 1.6V18"/><path d="M19.6 14.6c-3.4 0-4.8.8-4.8 2s1.2 1.6 2.2 1.4c1.4-.2 2.6-1.2 2.6-3.4"/>',
  display: '<rect x="3.5" y="4.6" width="17" height="11.6" rx="1.6"/><path d="M9 20h6M12 16.2V20"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};

export const filledIcons = {
  heart: '<path d="M12 20.2s-7.6-4.6-7.6-10.4A4.2 4.2 0 0 1 12 7.4a4.2 4.2 0 0 1 7.6 2.4c0 5.8-7.6 10.4-7.6 10.4z"/>',
  sparkle: '<path d="M12 1.5c.7 5.6 3 8 8.5 8.5-5.5.6-7.8 2.9-8.5 8.5-.7-5.6-3-7.9-8.5-8.5 5.5-.5 7.8-2.9 8.5-8.5z"/>',
  diamond: '<path d="M12 3 21 12 12 21 3 12z"/>',
};

/** A line icon centred in a `size` box, in `color`, stroke `weight` (24-unit grid). */
export function icon(name, x, y, size, color, weight = 1.8) {
  const k = size / 24;
  return `<g transform="translate(${x} ${y}) scale(${k})" fill="none" stroke="${color}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round">${iconPaths[name]}</g>`;
}

export function filled(name, x, y, size, color) {
  const k = size / 24;
  return `<g transform="translate(${x} ${y}) scale(${k})" fill="${color}">${filledIcons[name]}</g>`;
}

/**
 * Paper grain: soft mottling and pale fibres over whatever the filter is
 * applied to. `seed` varies the pattern; `strength` the contrast.
 */
export function paperFilter(id, {seed = 4, tint = [0.42, 0.33, 0.2], strength = 1} = {}) {
  const [r, g, b] = tint;
  return `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="0.0035" numOctaves="3" seed="${seed}" result="mottleNoise"/>
    <feColorMatrix in="mottleNoise" type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${0.32 * strength} 0 0 0 ${-0.11 * strength}" result="mottle"/>
    <feTurbulence type="turbulence" baseFrequency="0.022" numOctaves="2" seed="${seed + 7}" result="fibreNoise"/>
    <feComponentTransfer in="fibreNoise" result="fibreLines">
      <feFuncR type="table" tableValues="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    </feComponentTransfer>
    <feColorMatrix in="fibreLines" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 0.97  ${0.18 * strength} 0 0 0 0" result="fibres"/>
    <feTurbulence type="turbulence" baseFrequency="0.05" numOctaves="1" seed="${seed + 13}" result="darkNoise"/>
    <feComponentTransfer in="darkNoise" result="darkLines">
      <feFuncR type="table" tableValues="1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    </feComponentTransfer>
    <feColorMatrix in="darkLines" type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${0.05 * strength} 0 0 0 0" result="darkFibres"/>
    <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="1" seed="${seed + 3}" result="grainNoise"/>
    <feColorMatrix in="grainNoise" type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  ${0.12 * strength} 0 0 0 ${-0.04 * strength}" result="grain"/>
    <feMerge result="texture"><feMergeNode in="mottle"/><feMergeNode in="grain"/><feMergeNode in="darkFibres"/><feMergeNode in="fibres"/></feMerge>
    <feComposite in="texture" in2="SourceAlpha" operator="in" result="clipped"/>
    <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="clipped"/></feMerge>
  </filter>`;
}

/** Roughens a shape's edge (deckled paper, a stamp's bite) by `amount` units. */
export function roughFilter(id, {seed = 2, frequency = 0.045, amount = 6, octaves = 3} = {}) {
  return `<filter id="${id}" x="-5%" y="-5%" width="110%" height="110%">
    <feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="${octaves}" seed="${seed}" result="noise"/>
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="${amount}" xChannelSelector="R" yChannelSelector="G"/>
  </filter>`;
}

/**
 * Dry brush: streaks along the stroke (anisotropic noise) bite into the
 * shape where the ink runs thin, and the edge roughens.
 */
export function brushFilter(id, {seed = 5, streaks = "0.006 0.3", bite = 0.3, edge = 5, vertical = false} = {}) {
  const frequency = vertical ? streaks.split(" ").reverse().join(" ") : streaks;
  return `<filter id="${id}" x="-5%" y="-20%" width="110%" height="140%" color-interpolation-filters="sRGB">
    <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="3" seed="${seed}" result="edgeNoise"/>
    <feDisplacementMap in="SourceGraphic" in2="edgeNoise" scale="${edge}" xChannelSelector="R" yChannelSelector="G" result="rough"/>
    <feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="2" seed="${seed + 11}" result="streakNoise"/>
    <feColorMatrix in="streakNoise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  6 0 0 0 ${-6 * (1 - bite)}" result="streakMask"/>
    <feComposite in="rough" in2="streakMask" operator="out" result="dry"/>
    <feComposite in="rough" in2="dry" operator="arithmetic" k1="0" k2="0.18" k3="0.82" k4="0"/>
  </filter>`;
}
