import {useProject} from "@/lib/project/store";
import {useNav} from "@/lib/nav";
import {useStoryCursor} from "./cursor";
import {parseStoryText, serializeStory} from "./parse";
import {blockId} from "./model";

// Other workspaces generate Story lines ([motion ...], [act ...], [transition ...]).
// This puts them after the line the author last selected in the Story editor,
// then shows them there.

export function storyCursorTarget(): {path: string; sceneId: string; line: number} | null {
  const {sceneId, line} = useStoryCursor.getState();
  if (!sceneId) return null;
  const scene = useProject.getState().scenes.find((item) => item.id === sceneId);
  if (!scene?.path) return null;
  return {path: scene.path, sceneId, line: line ?? 0};
}

/** Inserts `lines` after the block at the Story cursor. Returns the new first line number, or null. */
export async function insertAtStoryCursor(lines: string[], options: {reveal?: boolean} = {}): Promise<number | null> {
  const target = storyCursorTarget();
  if (!target || lines.length === 0) return null;
  const store = useProject.getState();
  const text = await store.loadText(target.path);
  const model = parseStoryText(text);
  let lineNumber = 1;
  let insertAt = model.blocks.length;
  for (let index = 0; index < model.blocks.length; index += 1) {
    const block = model.blocks[index]!;
    const end = lineNumber + block.lines.length - 1;
    if (target.line >= lineNumber && target.line <= end) {
      insertAt = index + 1;
      lineNumber = end + 1;
      break;
    }
    lineNumber = end + 1;
  }
  if (insertAt === model.blocks.length) lineNumber = model.blocks.reduce((sum, block) => sum + block.lines.length, 0) + 1;
  const added = parseStoryText(`${lines.join("\n")}\n`).blocks.map((block) => ({...block, id: blockId()}));
  model.blocks.splice(insertAt, 0, ...added);
  if (!model.finalNewline && insertAt === model.blocks.length - added.length) model.finalNewline = true;
  store.setText(target.path, serializeStory(model));
  useStoryCursor.getState().set(target.sceneId, lineNumber);
  if (options.reveal !== false) useNav.getState().show({workspace: "story", path: target.path, line: lineNumber});
  return lineNumber;
}
