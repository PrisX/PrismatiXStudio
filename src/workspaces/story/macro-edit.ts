import {toast} from "sonner";
import {t as translate} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {historyStep} from "@/lib/project/history";
import {useProject} from "@/lib/project/store";
import type {ProjectStory} from "@/lib/extensions/stories";
import {isMacroEndRow, macroStructure} from "@/lib/story/flat";
import {renameMacroIn, renameParams} from "@/lib/story/macros";
import {macroDocRows, macroHeaderLine, macroShapeAt, patchMacroDoc, renameCallArgument, type MacroShape} from "@/lib/story/macro-rows";
import {doc, storySceneHistory, writeText} from "./controller";

// Changing a custom command's definition from the inspector: its `[macro]`
// line, the comment lines above it (its words), the `%field` references in its
// body, and, when it or a field is renamed, every use the project makes of it
// (a shared command's in every Story, a scene's own in that file). One change
// is one undo step.

/** The lines of the open Story for rows `[first, last]`. */
function rowLines(first: number, last: number): string[] {
  if (!doc) return [];
  return doc.model.blocks.slice(first, last + 1).flatMap((block) => block.lines);
}

/** Whether the open Story is one of the project's shared commands files. */
export function openFileIsShared(): boolean {
  const manifest = useProject.getState().manifest;
  const root = useProject.getState().root;
  if (!doc || !root) return false;
  const rel = doc.path.slice(root.length + 1).replaceAll("\\", "/");
  return !!manifest?.storyMacros?.some((item) => item.replaceAll("\\", "/").toLowerCase() === rel.toLowerCase());
}

/**
 * Writes the definition at `[macro]` row `head` as `next`: `renames` maps a
 * field's old name to its new one (its references in the body, its comment
 * lines and the uses that pass it by name follow). Returns false when nothing
 * was written.
 */
export function rewriteDefinition(head: number, next: MacroShape, renames: ReadonlyMap<string, string> = new Map(), stories: readonly ProjectStory[] = []): boolean {
  if (!doc) return false;
  const blocks = doc.model.blocks;
  const previous = macroShapeAt(blocks, head);
  if (!previous) return false;
  const docRows = macroDocRows(blocks, head);
  const end = macroStructure(blocks).end.get(head) ?? head;
  const closed = isMacroEndRow(blocks[end]) && end > head;
  const first = docRows[0] ?? head;
  const comments = docRows.map((row) => blocks[row]!.lines[0] ?? "");
  const body = closed ? rowLines(head + 1, end - 1) : rowLines(head + 1, end);
  const region = [
    ...patchMacroDoc(comments, previous, next, renames),
    macroHeaderLine(next, blocks[head]!.lines[0]),
    ...(renames.size > 0 ? renameParams(body, renames) : body),
    ...(closed ? blocks[end]!.lines : []),
  ];
  const eol = doc.text.includes("\r\n") ? "\r\n" : "\n";
  const lines = doc.text.split(/\r?\n/u);
  const from = doc.starts[first] ?? 0;
  const to = (doc.starts[end] ?? 0) + (blocks[end]?.lines.length ?? 1);
  let text = [...lines.slice(0, from), ...region, ...lines.slice(to)].join(eol);
  // Uses: a renamed command, and fields passed by name under their old names.
  const changeUses = (source: string) => {
    let out = source;
    if (next.name !== previous.name) out = renameMacroIn(out, previous.name, next.name, false);
    for (const [old, renamed] of renames) if (old !== renamed) out = renameCallArgument(out, next.name, old, renamed);
    return out;
  };
  text = changeUses(text);
  const path = doc.path;
  const elsewhere = new Map<string, string>();
  if ((next.name !== previous.name || renames.size > 0) && openFileIsShared()) {
    for (const item of stories) {
      if (item.text === null || item.path.toLowerCase() === path.toLowerCase()) continue;
      const changed = changeUses(item.text);
      if (changed !== item.text) elsewhere.set(item.path, changed);
    }
  }
  if (text === doc.text && elsewhere.size === 0) return false;
  if (elsewhere.size === 0) return writeText(text, `macro:${head}`);
  // Several files: one step of the Story workspace's history.
  void historyStep(storySceneHistory, translate(story, "macro.renamedStep", {name: next.name}), () => {
    useProject.getState().setText(path, text, {immediate: true});
    for (const [other, changed] of elsewhere) useProject.getState().setText(other, changed, {immediate: true});
  });
  toast.success(translate(story, "macro.renamedUses", {count: elsewhere.size}));
  return true;
}

/** Replaces the whole definition with `text` as typed (原始文字). */
export function writeDefinitionText(head: number, text: string): boolean {
  if (!doc) return false;
  const blocks = doc.model.blocks;
  const end = macroStructure(blocks).end.get(head) ?? head;
  const first = macroDocRows(blocks, head)[0] ?? head;
  const eol = doc.text.includes("\r\n") ? "\r\n" : "\n";
  const lines = doc.text.split(/\r?\n/u);
  const from = doc.starts[first] ?? 0;
  const to = (doc.starts[end] ?? 0) + (blocks[end]?.lines.length ?? 1);
  const next = [...lines.slice(0, from), ...text.replace(/\r\n/gu, "\n").split("\n"), ...lines.slice(to)].join(eol);
  return next === doc.text ? false : writeText(next, `macro-raw:${head}`);
}
