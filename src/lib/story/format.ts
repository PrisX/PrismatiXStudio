import {formatStory, isStoryFormatted, storyIndentationAfter} from "./sdk/story-syntax.js";

// The canonical layout of a Story (`prismatix format`): each option's lines
// two spaces under it. Indentation means nothing to the language, so the
// layout is only for reading; formatting changes leading whitespace and
// nothing else (no save identity, no compiled operation).
//
// Format on save (Preferences, default on) skips a Story while its text is
// being typed in the text editor, so lines do not move under the caret; it
// is formatted when the editor lets go of it.

export {formatStory, isStoryFormatted, storyIndentationAfter};

const typing = new Set<string>();

/** The text editor has the focus on `path` (true) or let go of it (false). */
export function setStoryTextFocused(path: string, focused: boolean) {
  if (focused) typing.add(path);
  else typing.delete(path);
}

export function storyTextFocused(path: string): boolean {
  return typing.has(path);
}

// Format on save lays out only the Stories the author edited in this session
// (in the block editor or as text): a file another tool or a refactor
// rewrote, or one only opened, keeps its layout.
const edited = new Set<string>();

/** The author changed `path` in the Story editor. */
export function noteStoryEdited(path: string) {
  edited.add(path);
}

export function storyEditedHere(path: string): boolean {
  return edited.has(path);
}

/** Forgets the session's edits (a project closed, a test starting). */
export function clearStoryEdits() {
  edited.clear();
}
