import {
  escapeStoryOptionText, formatStoryChoiceOption, formatStorySpeakerHead, isStoryIdentifier, isStoryOptionEscape, isStoryOptionLine, isStoryTextLine,
  parseStoryCst, printStoryCst,
  readStorySpeakerHead, renderStoryBlock, storyArgs, withStoryBlockChanges,
} from "./sdk/story-syntax.js";
import type {SdkStoryBlock, StoryArg, StoryBlock, StoryDocumentModel} from "./model.ts";
import type {ChoiceOption, OptionBlock} from "./model.ts";
import {flattenDocument} from "./flat.ts";
import type {StorySyntaxDocument} from "./sdk/story-syntax.js";

// Reading and writing a Story as blocks, with the Authoring SDK's Story
// syntax (src/lib/story/sdk/): every byte of the file comes back, and each
// line reads as the compiler reads it. Choices are laid out flat (flat.ts).

/** The blocks of a Story source (choices flat); serializeStory gives the source back byte for byte. */
export function parseStoryText(source: string): StoryDocumentModel {
  return flattenDocument(parseStoryCst(source));
}

/** Writes blocks back as text (each line with its own ending). */
export function serializeStory(model: StoryDocumentModel): string {
  // printStoryCst only reads each block's lines and endings, which flat rows have too.
  return printStoryCst(model as unknown as StorySyntaxDocument);
}

/** Rebuilds a block's source lines from its fields. */
export function renderBlock(block: StoryBlock): string[] {
  if (block.kind === "option") return block.option ? [optionLine(block, block.option)] : block.lines.slice();
  if (block.kind === "choiceHead" || block.kind === "choiceEnd") return block.lines.slice();
  return renderStoryBlock(block as SdkStoryBlock);
}

/** Returns a copy of `block` with `changes` applied and its lines re-rendered. */
export function withChanges<T extends StoryBlock>(block: T, changes: Partial<T>): T {
  if (block.kind === "option" || block.kind === "choiceHead" || block.kind === "choiceEnd") {
    const next = {...block, ...changes} as T;
    next.lines = renderBlock(next);
    return next;
  }
  return withStoryBlockChanges(block as unknown as SdkStoryBlock, changes as Partial<SdkStoryBlock>) as unknown as T;
}

export const formatChoiceOption = formatStoryChoiceOption;
export const formatSpeakerHead = formatStorySpeakerHead;

/** An option row's line for `option`, keeping the row's indentation. */
export function optionLine(row: Pick<OptionBlock, "lines">, option: ChoiceOption): string {
  const indent = /^[ \t　]*/u.exec(row.lines[0] ?? "")![0];
  return `${indent}${formatStoryChoiceOption(option)}`;
}

/** A trimmed line that is displayed text (not a comment, label, command or speaker line). */
export const isProse = isStoryTextLine;
export const isIdentifier = isStoryIdentifier;

/** Prose as a text line writes it, so it never reads as a choice option (`- a` → `-- a`, `->a` → `-->a`; each line of a text with line breaks). */
export const escapeOptionText = escapeStoryOptionText;

/** Whether a trimmed line would read as a choice option (`- a`, `->a`). */
export const readsAsOption = isStoryOptionLine;

/** The text a prose line shows: `-- a` shows `- a`, `-->a` shows `->a` (the escape for text starting with "- " or "->"). */
export function unescapeOptionText(text: string): string {
  return isStoryOptionEscape(text) ? text.slice(1) : text;
}

/**
 * A text block's text as the player sees it: `-- a` shows `- a`, `-->a`
 * shows `->a`. The Story syntax gives the first line as written and its `\`
 * continuation lines already as shown, so the first line is the one to read.
 */
export function shownStoryText(text: string): string {
  const at = text.indexOf("\n");
  return at < 0 ? unescapeOptionText(text) : unescapeOptionText(text.slice(0, at)) + text.slice(at);
}

/**
 * The speaker in effect at the start of each block (a speaker goes on to the
 * next blank line, past commands, comments and labels; a choice, its options
 * and its end close it): who says a narration block.
 */
export {speakerScopes as storySpeakerScopes} from "./flat.ts";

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
