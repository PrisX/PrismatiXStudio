import {analyzeStory} from "@/lib/story/analyze";
import {parseStoryText, serializeStory} from "@/lib/story/parse";
import type {StoryBlock} from "@/lib/story/model";
import {computeSections} from "./facts";
import {updateEdge, type TargetSpec} from "./story-edit";

// Splitting a Story at a label: the label and everything after it move into a
// new scene placed right after the source in reading order. Jumps are
// rewritten so every route still arrives where it did before.

export interface SplitResult {
  /** The source Story without the moved part. */
  source: string;
  /** The new scene's Story. */
  moved: string;
  /** Labels that now live in the new scene (for fixing other scenes' jumps). */
  movedLabels: string[];
}

export function splitStory(text: string, label: string, sourceScene: string, newScene: string, followingScene: string | undefined): SplitResult {
  const first = parseStoryText(text);
  const at = first.blocks.findIndex((block) => block.kind === "label" && block.name === label);
  if (at < 0) throw new Error(`label-missing:${label}`);
  const isMoved = (index: number) => index >= at;
  const movedLabels = new Set<string>();
  const keptLabels = new Set<string>();
  first.blocks.forEach((block, index) => {
    if (block.kind === "label") (isMoved(index) ? movedLabels : keptLabels).add(block.name);
  });

  // Rewrite targets in place; each rewrite keeps the block count, so ordinals hold.
  let current = text;
  const facts = analyzeStory(first);
  const endInstead: number[] = [];
  facts.edges.forEach((edge, ordinal) => {
    const blockIndex = first.blocks.findIndex((block) => block.id === edge.blockId);
    const moved = isMoved(blockIndex);
    let target: TargetSpec | null = null;
    if (edge.scene === undefined && edge.label !== undefined) {
      if (!moved && movedLabels.has(edge.label)) target = {scene: newScene, label: edge.label};
      if (moved && keptLabels.has(edge.label)) target = {scene: sourceScene, label: edge.label};
    } else if (edge.scene === sourceScene && edge.label !== undefined && movedLabels.has(edge.label)) {
      target = {scene: newScene, label: edge.label};
    } else if (edge.scene === "next" && !moved) {
      // The new scene now follows the source: keep pointing at the old next one.
      if (followingScene !== undefined) target = {scene: followingScene, label: edge.label ?? null};
      else if (edge.kind === "jump" && edge.label === undefined) endInstead.push(blockIndex);
    }
    if (target) current = updateEdge(current, ordinal, moved ? newScene : sourceScene, {target});
  });

  const model = parseStoryText(current);
  const blocks = [...model.blocks];
  for (const index of endInstead) {
    const block = blocks[index]!;
    const indent = /^[ \t]*/u.exec(block.lines[0] ?? "")![0];
    blocks[index] = parseStoryText(`${indent}[end]`).blocks[0]!;
  }
  const kept = blocks.slice(0, at);
  const movedBlocks = blocks.slice(at);

  // The part before the label used to run on into it: jump there instead.
  const keptModel = {...model, blocks: kept};
  const keptFacts = analyzeStory(keptModel);
  const sections = computeSections(keptModel, keptFacts);
  const last = sections.at(-1);
  if (last && last.fallsThrough && kept.some((block) => block.kind !== "blank" && block.kind !== "comment")) {
    let insertAt = kept.length;
    while (insertAt > 0 && (kept[insertAt - 1]!.kind === "blank")) insertAt -= 1;
    kept.splice(insertAt, 0, parseStoryText(`[jump scene=${newScene}]`).blocks[0]! as StoryBlock);
  }
  // Drop blank lines left dangling at the cut.
  while (kept.length > 1 && kept.at(-1)!.kind === "blank" && kept.at(-2)!.kind === "blank") kept.pop();

  return {
    source: serializeStory({...model, blocks: kept, finalNewline: true}),
    moved: serializeStory({...model, bom: false, blocks: movedBlocks, finalNewline: true}),
    movedLabels: [...movedLabels],
  };
}
