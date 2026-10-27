import {reparseStoryCst} from "./sdk/story-syntax.js";
import type {StoryDocumentModel} from "./model.ts";

// Re-parses a Story after an edit by parsing only the lines around the
// change (the Authoring SDK's reparseStoryCst). Blocks equal a full parse;
// every block before and after the change keeps its object (and id), so the
// editor's memoised rows see unchanged blocks as unchanged.

export interface ParsedText {
  text: string;
  model: StoryDocumentModel;
}

/** The model parseStoryText(text) would return, reusing `previous`'s blocks where the text did not change. */
export function reparseStory(previous: ParsedText | undefined, text: string): StoryDocumentModel {
  return reparseStoryCst(previous && {text: previous.text, document: previous.model}, text);
}
