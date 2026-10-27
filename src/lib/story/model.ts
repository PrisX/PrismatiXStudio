// The Studio's view of a `.pxstory` file: an ordered list of blocks, each
// owning one or more source lines. Serialising the blocks returns the file
// byte for byte; editing one block rewrites only that block's lines.
//
// The blocks are the Authoring SDK's Story syntax (src/lib/story/sdk/, copied
// by `pnpm sync:sdk`), the same ones the SDK's parseStory reads, so the Studio
// and the compiler share one grammar. These are the Studio's names for them.

import {newStoryBlockId} from "./sdk/story-syntax.js";

export type {
  StoryArg,
  StoryBlankBlock as BlankBlock,
  StoryBodyBlock as BodyBlock,
  StoryChoiceBlock as ChoiceBlock,
  StoryChoiceItem as ChoiceItem,
  StoryChoiceOption as ChoiceOption,
  StoryCommandBlock as CommandBlock,
  StoryCommentBlock as CommentBlock,
  StoryDialogueBlock as DialogueBlock,
  StoryLabelBlock as LabelBlock,
  StoryLineEnding,
  StoryNarrationBlock as NarrationBlock,
  StorySpeakerBlock as SpeakerBlock,
  StoryBlock,
  StoryBlockKind,
  StorySyntaxDocument as StoryDocumentModel,
} from "./sdk/story-syntax.js";

/** A new block identity, from the same counter as the parser's. */
export function blockId(): string {
  return newStoryBlockId();
}
