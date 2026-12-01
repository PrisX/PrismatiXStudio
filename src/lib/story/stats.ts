import type {StoryBlock} from "./model.ts";

// Writing counts for a scene: what the player reads (dialogue and narration),
// not commands, labels or comments. Chinese, Japanese and Korean are counted by
// character, the way their writers count; other scripts by word.

export interface WritingStats {
  /** Characters that are not whitespace. */
  characters: number;
  /** CJK characters (each one counts as written text on its own). */
  cjk: number;
  /** Words outside CJK text. */
  words: number;
  /** Lines of dialogue and narration. */
  lines: number;
}

const cjkPattern = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const wordPattern = /[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu;
const spacePattern = /\s/gu;

export function countText(text: string): Omit<WritingStats, "lines"> {
  const cjk = text.match(cjkPattern)?.length ?? 0;
  const words = text.replace(cjkPattern, " ").match(wordPattern)?.length ?? 0;
  const characters = [...text.replace(spacePattern, "")].length;
  return {characters, cjk, words};
}

export function writingStats(blocks: readonly StoryBlock[]): WritingStats {
  const texts: string[] = [];
  for (const block of blocks) {
    if (block.kind === "narration" || block.kind === "dialogue") texts.push(block.text);
    else if (block.kind === "speaker") texts.push(...block.texts);
  }
  const lines = texts.filter((text) => text.trim() !== "").length;
  return {...countText(texts.join("\n")), lines};
}

/** Whether the text is mostly CJK, so a character count says more than a word count. */
export function countsByCharacter(stats: WritingStats): boolean {
  return stats.cjk > 0 && stats.cjk >= stats.words;
}
