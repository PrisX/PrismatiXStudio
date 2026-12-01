// "+ New label 'umbrella'" in a choice option's target: the branch the
// option goes to, made in one step. The new label goes after the choice
// (after the branches it already has), holds one placeholder line to write
// over, and jumps back to where the story continues after the choice: the
// label the other branches jump back to, the label right after the choice,
// or a new one placed before the first line after the choice.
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

/**
 * The scene with a new label for option `sub` of the choice at `choiceIndex`:
 * the option points at it, the label sits after the choice's other branches,
 * and ends with a jump back to where the story continues.
 */
export function planNewLabel(model: StoryDocumentModel, choiceIndex: number, sub: number, typed: string, placeholder: string): NewLabelPlan | null {
  const blocks = model.blocks;
  const choice = blocks[choiceIndex];
  if (choice?.kind !== "choice" || !choice.items[sub]?.option) return null;
  const labelIndex = new Map<string, number>();
  blocks.forEach((block, at) => {
    if (block.kind === "label") labelIndex.set(block.name, at);
  });
  const id = labelIdFor(typed, new Set(labelIndex.keys()));

  // Where the story continues after the choice: what the other branches jump back to…
  const siblings = choice.items
    .map((item, at) => (at !== sub && item.option ? localLabel(item.option.target) : null))
    .filter((name): name is string => name !== null && labelIndex.has(name) && labelIndex.get(name)! > choiceIndex);
  let rejoin: string | null = null;
  for (const name of siblings) {
    const start = labelIndex.get(name)!;
    for (let at = start + 1; at < blocks.length && blocks[at]!.kind !== "label"; at += 1) {
      const block = blocks[at]!;
      if (block.kind === "command" && block.name === "jump" && block.args[0]?.raw) rejoin = block.args[0].raw.replace(/^\*/u, "");
    }
    if (rejoin) break;
  }

  let insertAt: number;
  let rejoinLabel: string | null = null;
  if (rejoin && labelIndex.has(rejoin) && labelIndex.get(rejoin)! > choiceIndex) {
    insertAt = labelIndex.get(rejoin)!;
    // Its title comment stays with it.
    if (labelTitleOf(blocks[insertAt - 1])) insertAt -= 1;
  } else {
    // …else the first line after the choice (and its own branches).
    let next = choiceIndex + 1;
    while (next < blocks.length && blocks[next]!.kind === "blank") next += 1;
    const branchNames = new Set(siblings);
    while (next < blocks.length) {
      const block = blocks[next]!;
      const title = labelTitleOf(block);
      const label = title ? blocks[next + 1] : block;
      if (label?.kind === "label" && branchNames.has(label.name)) {
        next += title ? 2 : 1;
        while (next < blocks.length && blocks[next]!.kind !== "label" && !labelTitleOf(blocks[next])) next += 1;
        continue;
      }
      break;
    }
    insertAt = next;
    const after = blocks[insertAt];
    const afterLabel = labelTitleOf(after) ? blocks[insertAt + 1] : after;
    if (afterLabel?.kind === "label") rejoin = afterLabel.name;
    else if (after) {
      rejoin = labelIdFor("after_choice", new Set([...labelIndex.keys(), id]));
      rejoinLabel = rejoin;
    } else rejoin = null;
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
    ...(rejoinLabel ? [`*${rejoinLabel}`] : []),
  ];
  const next: StoryBlock[] = [...blocks.slice(0, insertAt), raw(section), ...blocks.slice(insertAt)];
  next[choiceIndex] = updated;
  // The choice may have grown or shrunk by a line; count lines up to the insert.
  let line = 0;
  for (let at = 0; at < insertAt; at += 1) line += next[at]!.lines.length;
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
