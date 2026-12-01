// "+ New label 'umbrella'" in a choice option's target: the branch the
// option goes to, made in one step. The new label goes after the choice
// (after the branches it already has), holds one placeholder line to write
// over, and jumps back to where the story continues after the choice: the
// label the other branches jump back to, the label right after the choice,
// or a new one placed before the first line after the choice.
//
// The story's flow never changes: content that used to run on (fall through)
// into the place the new label goes gets an explicit `[jump]` to where it ran
// before, in the same undo step. A label is never put inside an `[if]` (the
// only nesting block a scene's flat lines have: `[macro]`/`[credits]` bodies
// hold no choice blocks): a choice inside one gets its branch after the
// `[if] … [endif]`, and when the story would continue inside the `[if]`
// (where no label may go) and no other branch shows where it rejoins, there
// is no "+ New label" for it (`newLabelUnavailable`).
//
// The engine this Studio runs against accepts ASCII label names only
// (letters, digits, . _ -). A name typed in Chinese or Japanese gets an
// ASCII name (`branch1`, `branch2`…) and keeps the typed name as the
// label's title: a `; @title 撐傘` comment line right above the label,
// which the block editor shows in place of the ASCII name. When the
// engine's next language revision accepts names in any script, `labelIdFor`
// returns the typed name and no title line is written. No React: node tests
// run it.

import {blockId} from "./model.ts";
import type {ChoiceBlock, StoryBlock, StoryDocumentModel} from "./model.ts";
import {serializeStory, withChanges} from "./parse.ts";

/** What the engine accepts as a label name today. */
export const labelPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/u;

/** Whether the engine accepts names in any script (its next language revision); false for the engine this Studio runs against now. */
export const unicodeLabels = false;

const titlePrefix = "@title ";

/** The title a `; @title …` comment gives the label below it, or null. */
export function labelTitleOf(block: StoryBlock | undefined): string | null {
  return block?.kind === "comment" && block.text.startsWith(titlePrefix) ? block.text.slice(titlePrefix.length).trim() || null : null;
}

/** A label name for what the author typed that is not taken (compared without case). */
export function labelIdFor(typed: string, taken: ReadonlySet<string>): string {
  const lower = new Set([...taken].map((name) => name.toLowerCase()));
  const name = typed.trim().replace(/\s+/gu, "_");
  const free = (candidate: string) => !lower.has(candidate.toLowerCase());
  const valid = unicodeLabels ? name !== "" && !/[[\]*;#@\s]/u.test(name) : labelPattern.test(name);
  if (valid) {
    if (free(name)) return name;
    for (let number = 2; ; number += 1) if (free(`${name}-${number}`)) return `${name}-${number}`;
  }
  // An ASCII form of the name when it has one ("Umbrella 傘" → "Umbrella"), else branch1, branch2…
  const ascii = name.normalize("NFKD").replace(/[^A-Za-z0-9._-]+/gu, "_").replace(/^[^A-Za-z0-9]+|[._-]+$/gu, "").replace(/_{2,}/gu, "_");
  if (/[A-Za-z]/u.test(ascii) && labelPattern.test(ascii)) {
    if (free(ascii)) return ascii;
    for (let number = 2; ; number += 1) if (free(`${ascii}-${number}`)) return `${ascii}-${number}`;
  }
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

/** A block the story never runs on from into the next line: a jump, `[end]`, `[return]` or a choice. */
function endsFlow(block: StoryBlock): boolean {
  return block.kind === "choice" || isCommand(block, "jump", "end", "return");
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
  /** Where the new section goes (always outside every `[if]`). */
  insertAt: number;
}

/**
 * Where a new branch of the choice at `choiceIndex` goes and where it jumps
 * back to; null when the story continues inside an `[if]` (where no label
 * may go) and no other branch shows a label to rejoin at.
 */
function placeBranch(blocks: readonly StoryBlock[], choiceIndex: number, sub: number, labelIndex: ReadonlyMap<string, number>): Placement | null {
  const choice = blocks[choiceIndex] as ChoiceBlock;
  const depths = conditionDepths(blocks);
  const siblings = choice.items
    .map((item, at) => (at !== sub && item.option ? localLabel(item.option.target) : null))
    .filter((name): name is string => name !== null && labelIndex.has(name) && labelIndex.get(name)! > choiceIndex);

  // What the other branches jump back to (a label after the choice).
  let known: string | null = null;
  for (const name of siblings) {
    for (let at = labelIndex.get(name)! + 1; at < blocks.length && blocks[at]!.kind !== "label"; at += 1) {
      const target = jumpTarget(blocks[at]!);
      if (target && labelIndex.has(target) && labelIndex.get(target)! > choiceIndex) known = target;
    }
    if (known) break;
  }

  // The first line the story runs after the choice: past blank lines and comments, past
  // `[endif]` (and from `[else]`/`[elseif]` to its `[endif]`), past this choice's own branches.
  // (An option may go straight to the label the others rejoin at: that one is not a branch to skip.)
  const branchNames = new Set(siblings.filter((name) => name !== known));
  let next = choiceIndex + 1;
  while (next < blocks.length) {
    const block = blocks[next]!;
    if (block.kind === "blank" || (block.kind === "comment" && !labelAt(blocks, next))) next += 1;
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
      const name = labelAt(blocks, next);
      if (name && branchNames.has(name) && depths[next] === 0) {
        next += labelTitleOf(block) ? 2 : 1;
        while (next < blocks.length && blocks[next]!.kind !== "label" && !labelTitleOf(blocks[next])) next += 1;
        continue;
      }
      break;
    }
  }
  next = Math.min(next, blocks.length);
  const outside = next >= blocks.length || depths[next] === 0;

  if (outside) {
    const there = next < blocks.length ? labelAt(blocks, next) : null;
    if (known) return {rejoin: known, rejoinIsNew: false, insertAt: next};
    if (there) return {rejoin: there, rejoinIsNew: false, insertAt: next};
    if (next >= blocks.length) return {rejoin: null, rejoinIsNew: false, insertAt: next};
    return {rejoin: null, rejoinIsNew: true, insertAt: next};
  }
  // The story continues inside an [if]: only a label the other branches already rejoin at can be jumped back to.
  if (!known) return null;
  // The new branch goes right after the outermost [if] … [endif] around the choice.
  let at = choiceIndex;
  while (at < blocks.length && (depths[at]! > 0 || isCommand(blocks[at], "endif", "else", "elseif"))) at += 1;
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
 * Why the choice at `choiceIndex` gets no "+ New label" for option `sub`
 * ("inside-if": the story continues inside an `[if]`, where a label cannot
 * go), or null when it does.
 */
export function newLabelUnavailable(model: StoryDocumentModel, choiceIndex: number, sub: number): "inside-if" | null {
  const choice = model.blocks[choiceIndex];
  if (choice?.kind !== "choice") return null;
  return placeBranch(model.blocks, choiceIndex, sub, labelNames(model.blocks)) ? null : "inside-if";
}

/**
 * The scene with a new label for option `sub` of the choice at `choiceIndex`:
 * the option points at it, the label sits after the choice's other branches
 * (outside every `[if]`), and ends with a jump back to where the story
 * continues. Whatever ran on into that place before gets a jump to where it
 * ran, so no existing path changes. Null when the choice has no such option
 * or `newLabelUnavailable` says why not.
 */
export function planNewLabel(model: StoryDocumentModel, choiceIndex: number, sub: number, typed: string, placeholder: string): NewLabelPlan | null {
  const blocks = model.blocks;
  const choice = blocks[choiceIndex];
  if (choice?.kind !== "choice" || !choice.items[sub]?.option) return null;
  const labelIndex = labelNames(blocks);
  const id = labelIdFor(typed, new Set(labelIndex.keys()));
  const place = placeBranch(blocks, choiceIndex, sub, labelIndex);
  if (!place) return null;
  const {insertAt} = place;
  const taken = new Set([...labelIndex.keys(), id]);

  // The label right after the new section: one already there, the new rejoin label, or (when the
  // content before would run on into the new branch) a new one, at the scene's end when nothing follows.
  let before = insertAt - 1;
  while (before > choiceIndex && (blocks[before]!.kind === "blank" || blocks[before]!.kind === "comment")) before -= 1;
  const runsOn = before >= 0 && !endsFlow(blocks[before]!);
  let follow = insertAt < blocks.length ? labelAt(blocks, insertAt) : null;
  let rejoin = place.rejoin;
  let followIsNew = false;
  if (place.rejoinIsNew) {
    rejoin = labelIdFor("after_choice", taken);
    follow = rejoin;
    followIsNew = true;
  } else if (runsOn && !follow) {
    follow = labelIdFor(insertAt >= blocks.length ? "scene_end" : "continue", taken);
    followIsNew = true;
  }

  const options = choice.items.map((item, at) => (at === sub && item.option ? {option: {...item.option, target: id}} : item));
  const updated = withChanges(choice as ChoiceBlock, {items: options});
  const titled = id !== typed.trim();
  const section = [
    ...(titled ? [`; ${titlePrefix}${typed.trim()}`] : []),
    `*${id}`,
    placeholder,
    ...(rejoin ? [`[jump ${rejoin}]`] : []),
    "",
    ...(followIsNew ? [`*${follow}`] : []),
  ];
  const sectionBlock = raw(section);
  const next: StoryBlock[] = [...blocks];
  next[choiceIndex] = updated;
  next.splice(insertAt, 0, sectionBlock);
  // What ran on into this place keeps going where it went: an explicit jump right after it.
  if (runsOn && follow) next.splice(before + 1, 0, raw(before + 1 === insertAt ? [`[jump ${follow}]`, ""] : [`[jump ${follow}]`]));
  // The choice may have grown or shrunk by a line; count lines up to the section.
  let line = 0;
  for (let at = 0; at < next.indexOf(sectionBlock); at += 1) line += next[at]!.lines.length;
  return {text: serializeStory({...model, blocks: next}), id, focusLine: line + (titled ? 1 : 0) + 2, rejoin};
}

/** Each titled label's title in a scene (name → title). */
export function labelTitles(blocks: readonly StoryBlock[]): Map<string, string> {
  const titles = new Map<string, string>();
  blocks.forEach((block, at) => {
    if (block.kind !== "label") return;
    const title = labelTitleOf(blocks[at - 1]);
    if (title) titles.set(block.name, title);
  });
  return titles;
}
