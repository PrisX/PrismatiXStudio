import {
  formatStoryChoiceOption, formatStorySpeakerHead, isStoryIdentifier, isStoryTextLine, parseStoryCst, printStoryCst,
  readStorySpeakerHead, renderStoryBlock, storyArgs, withStoryBlockChanges,
} from "./sdk/story-syntax.js";
import type {StoryArg, StoryBlock, StoryDocumentModel} from "./model.ts";

// Reading and writing a Story as blocks, with the Authoring SDK's Story
// syntax (src/lib/story/sdk/): every byte of the file comes back, and each
// line reads as the compiler reads it.

/** The blocks of a Story source; serializeStory gives the source back byte for byte. */
export const parseStoryText: (source: string) => StoryDocumentModel = parseStoryCst;

/** Writes blocks back as text (each line with its own ending). */
export const serializeStory: (model: StoryDocumentModel) => string = printStoryCst;

/** Rebuilds a block's source lines from its fields. */
export const renderBlock: (block: StoryBlock) => string[] = renderStoryBlock;

/** Returns a copy of `block` with `changes` applied and its lines re-rendered. */
export const withChanges = withStoryBlockChanges;

export const formatChoiceOption = formatStoryChoiceOption;
export const formatSpeakerHead = formatStorySpeakerHead;

/** A trimmed line that is displayed text (not a comment, label, command or speaker line). */
export const isProse = isStoryTextLine;
export const isIdentifier = isStoryIdentifier;

/**
 * The speaker in effect at the start of each block (a speaker goes on to the
 * next blank line, past commands, comments and labels): who says a narration block.
 */
export {storySpeakerScopes} from "./sdk/story-syntax.js";

export interface SpeakerHead {
  speaker: string;
  options: StoryArg[] | null;
  rest: string;
  gap: string;
}

/** Splits `@name[options] text` into its parts, or undefined when it names no speaker. */
export function parseSpeakerLine(trimmed: string): SpeakerHead | undefined {
  const head = readStorySpeakerHead(trimmed);
  if (head.error !== undefined) return undefined;
  return {speaker: head.speaker, options: head.optionTokens ? storyArgs(head.optionTokens) : null, rest: head.rest, gap: head.gap};
}
