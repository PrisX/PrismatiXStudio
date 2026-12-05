// The Studio's view of a `.pxstory` file: an ordered list of blocks, each
// owning one or more source lines. Serialising the blocks returns the file
// byte for byte; editing one block rewrites only that block's lines.
//
// The blocks are the Authoring SDK's Story syntax (src/lib/story/sdk/, copied
// by `pnpm sync:sdk`), the same ones the SDK's parseStory reads, so the Studio
// and the compiler share one grammar. These are the Studio's names for them.
//
// One difference: the SDK keeps a `[choice] … [endchoice]` block as one
// block whose options carry their bodies (the lines after each option). The
// Studio lays a choice out flat (lib/story/flat.ts): a `choiceHead` row for
// the `[choice]` line, an `option` row for each option line, the body's
// blocks as ordinary rows after their option, and a `choiceEnd` row for
// `[endchoice]`. Indentation means nothing in a Story, so a flat list of
// lines is exactly what the file is; every line-level operation (insert,
// move, cut, paste) keeps the story valid as long as it keeps option lines
// and the `[choice]`/`[endchoice]` lines in order.

import {newStoryBlockId} from "./sdk/story-syntax.js";
import type {
  StoryArg, StoryBlock as SdkStoryBlock, StoryChoiceBlock, StoryChoiceOption, StoryLineEnding, StorySyntaxDocument,
} from "./sdk/story-syntax.js";

export type {
  StoryArg,
  StoryBlankBlock as BlankBlock,
  StoryBodyBlock as BodyBlock,
  StoryChoiceBlock as SdkChoiceBlock,
  StoryChoiceItem as ChoiceItem,
  StoryChoiceOption as ChoiceOption,
  StoryCommandBlock as CommandBlock,
  StoryCommentBlock as CommentBlock,
  StoryDialogueBlock as DialogueBlock,
  StoryLabelBlock as LabelBlock,
  StoryLineEnding,
  StoryNarrationBlock as NarrationBlock,
  StorySpeakerBlock as SpeakerBlock,
} from "./sdk/story-syntax.js";

interface FlatBase {
  id: string;
  /** One source line. */
  lines: string[];
  eols?: StoryLineEnding[];
}

/** The `[choice]` line of a choice block (`[choice duration=5s default=2]`). */
export interface ChoiceHeadBlock extends FlatBase {
  kind: "choiceHead";
  args?: StoryArg[];
  /** The block ends with its own `[endchoice]` line. */
  closed: boolean;
}

/** One option line (`- text -> label if x`); the rows after it, up to the next option or `[endchoice]`, are its body. */
export interface OptionBlock extends FlatBase {
  kind: "option";
  /** Undefined for a line that starts like an option but does not read as one (kept as `raw`, reported by the check). */
  option?: StoryChoiceOption;
  raw?: string;
}

/** The `[endchoice]` line. */
export interface ChoiceEndBlock extends FlatBase {
  kind: "choiceEnd";
}

export type FlatChoiceBlock = ChoiceHeadBlock | OptionBlock | ChoiceEndBlock;

/** A block of the Studio's flat model: every SDK block but a nested choice, and the choice's rows. */
export type StoryBlock = Exclude<SdkStoryBlock, StoryChoiceBlock> | FlatChoiceBlock;

export type StoryBlockKind = StoryBlock["kind"];

/** A Story as the Studio's flat rows. */
export interface StoryDocumentModel extends Omit<StorySyntaxDocument, "blocks"> {
  blocks: StoryBlock[];
}

/** An SDK block (nested choices included), for code that works on the SDK's own tree. */
export type {SdkStoryBlock};

/** A new block identity, from the same counter as the parser's. */
export function blockId(): string {
  return newStoryBlockId();
}

export function isChoiceRow(block: StoryBlock | undefined): block is FlatChoiceBlock {
  return block?.kind === "choiceHead" || block?.kind === "option" || block?.kind === "choiceEnd";
}
