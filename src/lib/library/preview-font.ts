// Previews in the Library never fetch a whole font: a bundled font file has a
// small subset beside it (scripts/subset-fonts.mjs) with the glyphs the
// presets draw. Applying a preset copies the original.

/** The library key of the preview subset of a bundled font; other keys are returned as they are. */
export function previewKey(key: string): string {
  return /^fonts\/[^/]+\.ttf$/u.test(key) ? key.replace(/\.ttf$/u, ".preview.woff2") : key;
}
