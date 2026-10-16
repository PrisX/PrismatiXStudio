// The Studio's view of a `.pxstory` file: an ordered list of blocks, each
// owning one or more source lines. Serialising the blocks returns the file
// byte for byte; editing one block rewrites only that block's lines.

export interface StoryArg {
  /** `name=value` arguments have a name; positional ones do not. */
  name?: string;
  /** The value as written, quotes included. */
  raw: string;
}

interface BlockBase {
  id: string;
  /** The source lines of this block, without line endings. */
  lines: string[];
}

export interface BlankBlock extends BlockBase {
  kind: "blank";
}

export interface CommentBlock extends BlockBase {
  kind: "comment";
  text: string;
}

export interface LabelBlock extends BlockBase {
  kind: "label";
  name: string;
}

/** `@alias` on its own line followed by prose lines, until an empty line. */
export interface SpeakerBlock extends BlockBase {
  kind: "speaker";
  speaker: string;
  /** One entry per displayed line (a `\` continuation keeps its newline). */
  texts: string[];
}

/** `@alias[options] text`: one line spoken by one character. */
export interface DialogueBlock extends BlockBase {
  kind: "dialogue";
  speaker: string;
  options: StoryArg[] | null;
  text: string;
  /** The separator between the speaker part and the text (" " or ""). */
  gap: string;
}

export interface NarrationBlock extends BlockBase {
  kind: "narration";
  text: string;
}

export interface CommandBlock extends BlockBase {
  kind: "command";
  name: string;
  args: StoryArg[];
}

export interface ChoiceOption {
  text: string;
  /** Label, or the flow arguments after `->` (`scene=day2`, `label scene=x`). */
  target: string;
  condition: string | null;
}

export interface ChoiceItem {
  /** A raw line inside the block that is not an option (comment or blank). */
  raw?: string;
  option?: ChoiceOption;
}

export interface ChoiceBlock extends BlockBase {
  kind: "choice";
  items: ChoiceItem[];
}

/** `[macro ...]` / `[credits ...]`: a header, a body of raw lines and a closer. */
export interface BodyBlock extends BlockBase {
  kind: "macro" | "credits";
  args: StoryArg[];
  body: string[];
  closed: boolean;
}

export type StoryBlock =
  | BlankBlock
  | CommentBlock
  | LabelBlock
  | SpeakerBlock
  | DialogueBlock
  | NarrationBlock
  | CommandBlock
  | ChoiceBlock
  | BodyBlock;

export type StoryBlockKind = StoryBlock["kind"];

export interface StoryDocumentModel {
  blocks: StoryBlock[];
  eol: "\n" | "\r\n";
  bom: boolean;
  /** The file ended with a line break. */
  finalNewline: boolean;
}

let counter = 0;
export function blockId(): string {
  counter += 1;
  return `b${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
