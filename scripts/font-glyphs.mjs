// Which characters the library's preview font keeps (scripts/subset-fonts.mjs).

/** Printable ASCII, CJK and full-width punctuation, then everything non-ASCII the library's sources spell. */
export function previewText(sourceTexts) {
  const glyphs = new Set();
  for (let code = 0x20; code < 0x7f; code += 1) glyphs.add(String.fromCharCode(code));
  for (const mark of "「」『』（）〈〉《》【】、。，．！？：；…—～・‧·“”‘’＋－＝／＊％＃＠") glyphs.add(mark);
  for (const text of sourceTexts) for (const glyph of text) if (glyph.codePointAt(0) > 0x7f && glyph.trim() !== "") glyphs.add(glyph);
  return [...glyphs].sort().join("");
}
