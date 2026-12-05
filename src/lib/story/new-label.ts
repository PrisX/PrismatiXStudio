// "+ New label 'umbrella'" in a choice option's target: the branch the
// option goes to, made in one step. The new label goes after the choice
// (after the branches it already has), holds one placeholder line to write
// over, and jumps back to where the story continues after the choice: the
// label the other branches jump back to, the label right after the choice,
// or a new one placed before the first line after the choice.
//
// The story's flow never changes: content that used to run on (fall through)
// into the place the new label goes gets an explicit `[jump]` to where it ran
// before, in the same undo step; that includes the options of the same
// choice whose own lines go on after `[endchoice]`. A label is never put
// inside an `[if]` or inside an option's lines (no line may jump into
// either): a choice inside one gets its branch after it, and when the story
// would continue inside it and no other branch shows where it rejoins, there
// is no "+ New label" for it (`newLabelUnavailable`).
//
// Names may be written in any script (storySyntaxRevision 4): a label typed
// as 撐傘 is `*撐傘`. Older scenes may still carry a `; @title 撐傘` comment
// above an ASCII label (written by earlier Studios); it is still read and
// shown in place of the ASCII name, and never written for new labels. No
// React: node tests run it.

import {isStoryName, normalizeStoryName} from "./sdk/story-syntax.js";
import {blockId} from "./model.ts";
import type {StoryBlock, StoryDocumentModel} from "./model.ts";
import {choiceStructure, optionRowsOf} from "./flat.ts";
import {optionLine, serializeStory} from "./parse.ts";

/** What older engines accepted as a label name (ASCII), still the form of names a Studio before revision 4 generated. */
export const labelPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

/** The engine accepts names in any script (storySyntaxRevision 4). */
export const unicodeLabels = true;

const titlePrefix = "@title ";

/** The title a `; @title …` comment gives the label below it, or null (written by Studios before names in any script). */
export function labelTitleOf(block: StoryBlock | undefined): string | null {
  return block?.kind === "comment" && block.text.startsWith(titlePrefix) ? block.text.slice(titlePrefix.length).trim() || null : null;
}

/**
 * A label (or other Story name) for what the author typed that is not taken
 * (compared without case): the typed name itself in any script, spaces
 * joined with `_` and punctuation dropped; `name-2` when it is taken.
 */
export function labelIdFor(typed: string, taken: ReadonlySet<string>): string {
  const lower = new Set([...taken].map((name) => normalizeStoryName(name).toLowerCase()));
  const free = (candidate: string) => !lower.has(candidate.toLowerCase());
  const suffixed = (base: string) => {
    if (free(base)) return base;
    for (let number = 2; ; number += 1) if (free(`${base}-${number}`)) return `${base}-${number}`;
  };
  const joined = normalizeStoryName(typed.trim()).replace(/[\s　]+/gu, "_");
  if (unicodeLabels) {
    if (joined && isStoryName(joined)) return suffixed(joined);
    // Signs that are text, not name characters (、。「」・…), are left out.
    const cleaned = [...joined].filter((character) => /[\p{ID_Continue}.-]/u.test(character)).join("")
      .replace(/^[.-]+|[.-]+$/gu, "").replace(/_{2,}/gu, "_");
    if (cleaned && isStoryName(cleaned)) return suffixed(cleaned);
  } else if (labelPattern.test(joined)) return suffixed(joined);
  for (let number = 1; ; number += 1) if (free(`branch${number}`)) return `branch${number}`;
}

/** The label part of a choice target ("umbrella", "umbrella scene=day2" → "umbrella"; another scene's → null). */
function localLabel(target: string): string | null {
  const parts = target.trim().split(/\s+/u).filter(Boolean);
  if (parts.length === 0 || parts.some((part) => part.startsWith("scene="))) return null;
  return parts[0]!.replace(/^\*/u, "");
}

function raw(lines: string[]): StoryBlock {
  return {id: blockId(), kind: "narration", lines, text: ""};
}

export interface NewLabelPlan {
  /** The scene's new text. */
  text: string;
  /** The label made for the option. */
  id: string;
  /** 1-based line of the placeholder line to write over. */
  focusLine: number;
  /** Where the branch jumps back to (null: the scene ends after the choice). */
  rejoin: string | null;
}

// Flow -----------------------------------------------------------------------------------

function isCommand(block: StoryBlock | undefined, ...names: string[]): boolean {
  return block?.kind === "command" && names.includes(block.name);
}

/** How many `[if]`s enclose each block (an `[if]`, `[elseif]`, `[else]` or `[endif]` line counts as outside its own). */
export function conditionDepths(blocks: readonly StoryBlock[]): number[] {
  const depths: number[] = [];
  let depth = 0;
  for (const block of blocks) {
    if (isCommand(block, "endif")) depth = Math.max(0, depth - 1);
    depths.push(isCommand(block, "else", "elseif") ? Math.max(0, depth - 1) : depth);
    if (isCommand(block, "if")) depth += 1;
  }
  return depths;
}

/** The label a `[jump …]` goes to in this scene (`[jump x]`, `[jump target=x]`), or null. */
function jumpTarget(block: StoryBlock): string | null {
  if (block.kind !== "command" || block.name !== "jump") return null;
  if (block.args.some((arg) => arg.name === "scene")) return null;
  const arg = block.args.find((item) => item.name === "target") ?? block.args.find((item) => !item.name);
  return arg?.raw ? arg.raw.replace(/^["*]+|"$/gu, "") : null;
}

/** The last line of rows `[from, to)` that is not blank or a comment leaves (a jump, `[end]`, `[return]`). */
function branchLeaves(blocks: readonly StoryBlock[], from: number, to: number): boolean {
  for (let at = to - 1; at >= from; at -= 1) {
    const block = blocks[at]!;
    if (block.kind === "blank" || block.kind === "comment") continue;
    return isCommand(block, "jump", "end", "return");
  }
  return false;
}

/**
 * Whether the story never runs on from `blocks[at]` into the next line: a
 * jump, `[end]`, `[return]`, or the `[endchoice]` of a choice whose every
 * option leads away (option `going` counts as leading away: it is about to).
 */
function endsFlow(blocks: readonly StoryBlock[], at: number, going = -1): boolean {
  const block = blocks[at]!;
  if (block.kind === "choiceEnd") {
    const structure = choiceStructure(blocks);
    const head = structure.head[at] ?? -1;
    return optionRowsOf(blocks, head).every((row) => {
      const option = blocks[row];
      if (row === going || (option?.kind === "option" && option.option?.target.trim())) return true;
      return branchLeaves(blocks, row + 1, structure.bodyEnd.get(row) ?? row + 1);
    });
  }
  return isCommand(block, "jump", "end", "return");
}

/** Whether a label starts at `at` (the label line, or the `; @title` line right above it); its name. */
function labelAt(blocks: readonly StoryBlock[], at: number): string | null {
  const block = blocks[at];
  const label = labelTitleOf(block) ? blocks[at + 1] : block;
  return label?.kind === "label" ? label.name : null;
}

interface Placement {
  /** Where the story continues after the choice: an existing label, a new one at `insertAt`, or null (the scene ends). */
  rejoin: string | null;
  rejoinIsNew: boolean;
  /** Where the new section goes (always outside every `[if]` and every option's lines). */
  insertAt: number;
}

/** Rows a label may not go before: inside an `[if]`, or inside a choice (its options, their lines, its `[endchoice]`). */
function enclosedRows(blocks: readonly StoryBlock[]): boolean[] {
  const depths = conditionDepths(blocks);
  const structure = choiceStructure(blocks);
  return blocks.map((block, at) => depths[at]! > 0 || isCommand(block, "endif", "else", "elseif") ||
    (structure.depth[at] ?? 0) > 0 || block.kind === "option" || block.kind === "choiceEnd");
}

/**
 * Where a new branch of option row `optionRow` goes and where it jumps back
 * to; null when the story continues inside an `[if]` or an option's lines
 * (where no label may go) and no other branch shows a label to rejoin at.
 */
function placeBranch(blocks: readonly StoryBlock[], optionRow: number, labelIndex: ReadonlyMap<string, number>): Placement | null {
  const structure = choiceStructure(blocks);
  const head = structure.head[optionRow] ?? -1;
  const choiceEnd = structure.end.get(head) ?? optionRow;
  const enclosed = enclosedRows(blocks);
  const siblings = optionRowsOf(blocks, head)
    .map((row) => {
      const block = blocks[row];
      return row !== optionRow && block?.kind === "option" && block.option ? localLabel(block.option.target) : null;
    })
    .filter((name): name is string => name !== null && labelIndex.has(name) && labelIndex.get(name)! > choiceEnd);

  // What the other branches jump back to (a label after the choice).
  let known: string | null = null;
  for (const name of siblings) {
    for (let at = labelIndex.get(name)! + 1; at < blocks.length && blocks[at]!.kind !== "label"; at += 1) {
      const target = jumpTarget(blocks[at]!);
      if (target && labelIndex.has(target) && labelIndex.get(target)! > choiceEnd) known = target;
    }
    if (known) break;
  }

  // The first line the story runs after the choice: past blank lines and comments, past
  // `[endif]` (and from `[else]`/`[elseif]` to its `[endif]`), past this choice's own branches.
  // (An option may go straight to the label the others rejoin at: that one is not a branch to skip.)
  const branchNames = new Set(siblings.filter((name) => name !== known));
  let next = choiceEnd + 1;
  let first = true;
  while (next < blocks.length) {
    const block = blocks[next]!;
    if (block.kind === "blank" || (block.kind === "comment" && !labelAt(blocks, next))) next += 1;
    else if (first && !enclosed[next] && jumpTarget(block) && labelIndex.has(jumpTarget(block)!) && labelIndex.get(jumpTarget(block)!)! > choiceEnd) {
      // `[jump x]` right after the choice (the options that go on go there): x is where branches rejoin.
      known ??= jumpTarget(block);
      branchNames.delete(known!);
      first = false;
      next += 1;
    }
    else if (isCommand(block, "endif")) next += 1;
    else if (isCommand(block, "else", "elseif")) {
      let open = 0;
      for (next += 1; next < blocks.length; next += 1) {
        if (isCommand(blocks[next], "if")) open += 1;
        else if (isCommand(blocks[next], "endif")) {
          if (open === 0) break;
          open -= 1;
        }
      }
      next += 1;
    } else {
      first = false;
      const name = labelAt(blocks, next);
      if (name && branchNames.has(name) && !enclosed[next]) {
        next += labelTitleOf(block) ? 2 : 1;
        while (next < blocks.length && blocks[next]!.kind !== "label" && !labelTitleOf(blocks[next])) next += 1;
        continue;
      }
      break;
    }
  }
  next = Math.min(next, blocks.length);
  const outside = next >= blocks.length || !enclosed[next];

  if (outside) {
    const there = next < blocks.length ? labelAt(blocks, next) : null;
    if (known) return {rejoin: known, rejoinIsNew: false, insertAt: next};
    if (there) return {rejoin: there, rejoinIsNew: false, insertAt: next};
    if (next >= blocks.length) return {rejoin: null, rejoinIsNew: false, insertAt: next};
    return {rejoin: null, rejoinIsNew: true, insertAt: next};
  }
  // The story continues inside: only a label the other branches already rejoin at can be jumped back to.
  if (!known) return null;
  // The new branch goes right after the outermost [if] … [endif] or choice around this one.
  let at = head + 1;
  while (at < blocks.length && enclosed[at]) at += 1;
  return {rejoin: known, rejoinIsNew: false, insertAt: at};
}

function labelNames(blocks: readonly StoryBlock[]): Map<string, number> {
  const labelIndex = new Map<string, number>();
  blocks.forEach((block, at) => {
    if (block.kind === "label") labelIndex.set(block.name, at);
  });
  return labelIndex;
}

/**
 * Why option row `optionRow` gets no "+ New label" ("inside-if": the story
 * continues inside an `[if]` or an option's lines, where a label cannot go),
 * or null when it does.
 */
export function newLabelUnavailable(model: StoryDocumentModel, optionRow: number): "inside-if" | null {
  if (model.blocks[optionRow]?.kind !== "option") return null;
  return placeBranch(model.blocks, optionRow, labelNames(model.blocks)) ? null : "inside-if";
}

/**
 * The scene with a new label for option row `optionRow`: the option points
 * at it, the label sits after the choice's other branches (outside every
 * `[if]` and every option's lines), and ends with a jump back to where the
 * story continues. Whatever ran on into that place before gets a jump to
 * where it ran, so no existing path changes. `lines` (default: one
 * placeholder line) are the section's lines; null when the row is no option
 * or `newLabelUnavailable` says why not.
 */
export function planNewLabel(model: StoryDocumentModel, optionRow: number, typed: string, placeholder: string | string[], options: {
  /** Rows to take out of the scene in the same step (an option's lines moving into the new section). */
  remove?: readonly [number, number];
  /** Names for labels the plan may add, in the author's language (default: after_choice, continue, scene_end). */
  names?: {rejoin?: string; continue?: string; end?: string};
} = {}): NewLabelPlan | null {
  const blocks = model.blocks;
  const row = blocks[optionRow];
  if (row?.kind !== "option" || !row.option) return null;
  const labelIndex = labelNames(blocks);
  const id = labelIdFor(typed, new Set(labelIndex.keys()));
  const place = placeBranch(blocks, optionRow, labelIndex);
  if (!place) return null;
  const {insertAt} = place;
  const taken = new Set([...labelIndex.keys(), id]);
  const structure = choiceStructure(blocks);
  const choiceEnd = structure.end.get(structure.head[optionRow] ?? -1) ?? optionRow;

  // The label right after the new section: one already there, the new rejoin label, or (when the
  // content before would run on into the new branch) a new one, at the scene's end when nothing follows.
  let before = insertAt - 1;
  while (before > choiceEnd && (blocks[before]!.kind === "blank" || blocks[before]!.kind === "comment")) before -= 1;
  const runsOn = before >= 0 && !endsFlow(blocks, before, optionRow);
  let follow = insertAt < blocks.length ? labelAt(blocks, insertAt) : null;
  let rejoin = place.rejoin;
  let followIsNew = false;
  if (place.rejoinIsNew) {
    rejoin = labelIdFor(options.names?.rejoin ?? "after_choice", taken);
    follow = rejoin;
    followIsNew = true;
  } else if (runsOn && !follow) {
    follow = labelIdFor(insertAt >= blocks.length ? options.names?.end ?? "scene_end" : options.names?.continue ?? "continue", taken);
    followIsNew = true;
  }

  const option = {...row.option, target: id};
  const body = Array.isArray(placeholder) ? placeholder : [placeholder];
  const leaves = body.length > 0 && /^\s*\[(?:jump|end|return)\b/u.test(body.filter((line) => line.trim() && !line.trim().startsWith(";")).at(-1) ?? "");
  const section = [
    `*${id}`,
    ...body,
    ...(rejoin && !leaves ? [`[jump ${rejoin}]`] : []),
    "",
    ...(followIsNew ? [`*${follow}`] : []),
  ];
  const sectionBlock = raw(section);
  const next: StoryBlock[] = [...blocks];
  next[optionRow] = {...row, option, lines: [optionLine(row, option)]};
  next.splice(insertAt, 0, sectionBlock);
  // What ran on into this place keeps going where it went: an explicit jump right after it.
  if (runsOn && follow) next.splice(before + 1, 0, raw(before + 1 === insertAt ? [`[jump ${follow}]`, ""] : [`[jump ${follow}]`]));
  // Rows moving into the section leave their old place (they are all before it).
  if (options.remove) {
    const [from, to] = options.remove;
    const start = next.indexOf(blocks[from]!);
    if (start >= 0) next.splice(start, to - from);
  }
  // Count lines up to the section.
  let line = 0;
  for (let at = 0; at < next.indexOf(sectionBlock); at += 1) line += next[at]!.lines.length;
  return {text: serializeStory({...model, blocks: next}), id, focusLine: line + 2, rejoin};
}

/** Each titled label's title in a scene (name → title; written by Studios before names in any script). */
export function labelTitles(blocks: readonly StoryBlock[]): Map<string, string> {
  const titles = new Map<string, string>();
  blocks.forEach((block, at) => {
    if (block.kind !== "label") return;
    const title = labelTitleOf(blocks[at - 1]);
    if (title) titles.set(block.name, title);
  });
  return titles;
}
