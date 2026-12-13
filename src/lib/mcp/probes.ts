// What only the Story editor knows, asked by the assistant's tools without
// importing the editor: whether the author is typing in a scene (an open
// line or the text editor focused there; the 1-based line, or 0 when not
// known), and which lines are selected. The editor registers these
// (workspaces/story/controller.ts); with no editor open both answer null.

export interface StorySelection {
  /** Absolute path of the scene open in the Story editor. */
  path: string;
  /** 1-based first and last line of the selection (or of the line in focus). */
  firstLine: number;
  lastLine: number;
}

export const editorProbes: {
  typing: ((path: string) => number | null) | null;
  selection: (() => StorySelection | null) | null;
} = {typing: null, selection: null};
