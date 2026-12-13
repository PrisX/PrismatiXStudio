import {AlignLeft, ArrowDown, Braces, ArrowDownToLine, ArrowUp, ArrowUpToLine, Asterisk, ClipboardPaste, Code, Copy, CopyPlus, CornerDownLeft, FileCode2, Keyboard, Merge, MessageSquareQuote, PanelLeft, PanelRight, Pencil, Play, Plus, Redo2, Replace, Rows3, Scissors, Search, Smile, SquareSlash, TextSelect, Trash2, UnfoldHorizontal, Undo2, UserRound, Wrench} from "lucide-react";
import {useRegisterCommands, type Command} from "@/lib/commands";
import {useHelp} from "@/lib/help";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {storyEditing} from "@/lib/i18n/messages/story-editing";
import {usePlay} from "@/lib/play";
import {useStoryCursor} from "@/lib/story/cursor";
import {triggerShortcuts} from "@/lib/story/line-triggers";
import {
  backspaceOnBlocks, insertEntry, canRedoStory, canUndoStory, copySelection, formatScene, defaultTarget, deleteSelection, doc, duplicateSelection, moveFocus, moveSelection, newDraftAt,
  newLineBelow, openLineExtras, pasteFromClipboard, redo, select, selectAll, setMode, settle, speakerByNumber,
  startEdit, surfaceFocused, tidyLineOptions, toggleCommentSelection, toggleNavigator, toggleRightColumn, undo, useEditor,
} from "./controller";
import {extraKinds, extrasPanelFocused} from "./LineExtras";
import {openSaveCommand} from "./SaveMacroDialog";
import {openFind} from "./find-state";
import {runQuickFix} from "./problems";
import {densityOrder, presetWidth, stepWidth, widthPresetOrder} from "@/lib/story/editor-view";
import {useEditorView} from "./view-settings";

/** Keyboard focus is on the block list, in a line being written or edited, or in an extras picker. */
function extrasKeysApply(): boolean {
  if (useEditor.getState().mode !== "blocks" || doc === null) return false;
  return surfaceFocused() || document.activeElement?.hasAttribute("data-line-editor") === true || extrasPanelFocused();
}

/** Enter on a selected (not edited) line: a new line below it (the ids marker and an empty scene too). */
export function enterOnSelected() {
  const blocks = doc?.model.blocks ?? [];
  if (blocks.length === 0) {
    newDraftAt(0);
    return;
  }
  newLineBelow();
}

/** F2 (or a double click) on the focused block: edit what it holds, or start a line below it. */
export function editFocused() {
  const blocks = doc?.model.blocks ?? [];
  const {focus} = useEditor.getState();
  const block = blocks[focus];
  if (!block) {
    newDraftAt(blocks.length);
    return;
  }
  // The ids marker is not something to write in: start the scene's next line instead.
  if (block.kind === "comment" && block.text.startsWith("@prismatix-ids")) {
    newLineBelow();
    return;
  }
  const target = defaultTarget(block);
  if (target === null) {
    if (block.kind === "blank") startEdit(focus);
    else newLineBelow();
    return;
  }
  startEdit(focus, target);
}

/** The Studio-wide keyboard cheatsheet (it lists this editor's keymap.ts). */
export function openCheatsheet() {
  useHelp.getState().setCheatsheetOpen(true);
}

export function togglePanel(panel: "navOpen" | "inspectorOpen") {
  if (panel === "navOpen") toggleNavigator();
  else toggleRightColumn();
}

/** Registers every Story editor command (palette + keys) while the workspace is open. */
export function useStoryCommands(active: boolean) {
  const t = useT(story);
  const te = useT(storyEditing);
  useRegisterCommands(() => {
    if (!active) return [];
    const group = t("cmd.group");
    const onBlocks = () => surfaceFocused();
    const inBlocks = () => useEditor.getState().mode === "blocks" && doc !== null;
    const base = (command: Omit<Command, "group">): Command => ({group, ...command});
    const list: Command[] = [
      base({id: "story.prev", title: t("action.prevBlock"), icon: ArrowUp, shortcut: "arrowup", enabled: onBlocks, run: () => moveFocus(-1)}),
      base({id: "story.next", title: t("action.nextBlock"), icon: ArrowDown, shortcut: "arrowdown", enabled: onBlocks, run: () => moveFocus(1)}),
      base({id: "story.extendUp", title: t("action.extendUp"), shortcut: "shift+arrowup", enabled: onBlocks, run: () => moveFocus(-1, true)}),
      base({id: "story.extendDown", title: t("action.extendDown"), shortcut: "shift+arrowdown", enabled: onBlocks, run: () => moveFocus(1, true)}),
      base({id: "story.pageUp", title: t("action.prevBlock"), shortcut: "pageup", hidden: true, enabled: onBlocks, run: () => moveFocus(-12)}),
      base({id: "story.pageDown", title: t("action.nextBlock"), shortcut: "pagedown", hidden: true, enabled: onBlocks, run: () => moveFocus(12)}),
      base({id: "story.first", title: t("action.firstBlock"), icon: ArrowUpToLine, shortcut: "mod+home", enabled: onBlocks, run: () => select(0)}),
      base({id: "story.last", title: t("action.lastBlock"), icon: ArrowDownToLine, shortcut: "mod+end", enabled: onBlocks, run: () => select((doc?.model.blocks.length ?? 1) - 1)}),
      // Enter on a selected line writes the next one below it; editing the line is F2, a double click, or typing.
      base({id: "story.enterBelow", title: t("action.newBelow"), icon: CornerDownLeft, shortcut: "enter", enabled: onBlocks, run: enterOnSelected}),
      base({id: "story.edit", title: t("action.edit"), icon: Pencil, shortcut: "f2", enabled: onBlocks, run: editFocused}),
      base({id: "story.editRaw", title: t("action.editRaw"), icon: Code, shortcut: "shift+f2", enabled: onBlocks, run: () => startEdit(useEditor.getState().focus, {kind: "raw"}, "end")}),
      base({id: "story.collapse", title: t("action.exitEdit"), shortcut: "escape", hidden: true, enabled: onBlocks, run: () => useEditor.setState((state) => ({anchor: state.focus}))}),
      base({id: "story.newBelow", title: t("action.newBelow"), icon: CornerDownLeft, shortcut: "mod+enter", allowInInput: true, enabled: inBlocks, run: () => newLineBelow()}),
      base({id: "story.newAbove", title: t("action.newAbove"), shortcut: "mod+shift+enter", allowInInput: true, enabled: inBlocks, run: () => newLineBelow({above: true})}),
      base({id: "story.insert", title: t("action.insertMenu"), icon: SquareSlash, shortcut: "mod+space", enabled: inBlocks, run: () => newLineBelow({text: "/"})}),
      // Keys that work whatever an input method types for "/" and "@" (Bopomofo's "/" is ㄥ, a Japanese IME's is ・).
      base({id: "story.insertAlt", title: t("action.insertMenu"), shortcut: triggerShortcuts["/"], hidden: true, enabled: inBlocks, run: () => newLineBelow({text: "/"})}),
      base({id: "story.speaker", title: t("action.pickSpeaker"), icon: UserRound, shortcut: triggerShortcuts["@"], enabled: inBlocks, run: () => newLineBelow({text: "@"})}),
      // 換表情: a line below that asks for the character, then the expression (lib/story/expression-change.ts).
      base({id: "story.changeExpression", title: te("expression.title"), icon: Smile, enabled: inBlocks, run: () => {
        settle();
        insertEntry({type: "expression"});
      }}),
      base({id: "story.moveUp", title: t("action.moveUp"), icon: ArrowUp, shortcut: "alt+arrowup", allowInInput: true, enabled: inBlocks, run: () => moveSelection(-1)}),
      base({id: "story.moveDown", title: t("action.moveDown"), icon: ArrowDown, shortcut: "alt+arrowdown", allowInInput: true, enabled: inBlocks, run: () => moveSelection(1)}),
      base({id: "story.duplicate", title: t("action.duplicate"), icon: CopyPlus, shortcut: "mod+d", allowInInput: true, enabled: inBlocks, run: duplicateSelection}),
      base({id: "story.delete", title: t("action.delete"), icon: Trash2, shortcut: "mod+shift+k", allowInInput: true, enabled: inBlocks, run: deleteSelection}),
      base({id: "story.deleteKey", title: t("action.delete"), shortcut: "delete", hidden: true, enabled: onBlocks, run: deleteSelection}),
      base({id: "story.backspaceKey", title: t("action.delete"), shortcut: "backspace", hidden: true, enabled: onBlocks, run: backspaceOnBlocks}),
      base({id: "story.selectAll", title: t("action.selectAll"), icon: TextSelect, shortcut: "mod+a", enabled: onBlocks, run: selectAll}),
      base({id: "story.copy", title: t("action.copy"), icon: Copy, shortcut: "mod+c", enabled: onBlocks, run: () => copySelection()}),
      base({id: "story.cut", title: t("action.cut"), icon: Scissors, shortcut: "mod+x", enabled: onBlocks, run: () => copySelection(true)}),
      base({id: "story.paste", title: t("action.paste"), icon: ClipboardPaste, shortcut: "mod+v", enabled: onBlocks, run: () => void pasteFromClipboard()}),
      base({id: "story.undo", title: t("action.undo"), icon: Undo2, shortcut: "mod+z", enabled: () => useEditor.getState().mode === "blocks" && canUndoStory(), run: undo}),
      base({id: "story.redo", title: t("action.redo"), icon: Redo2, shortcut: "mod+shift+z", enabled: () => useEditor.getState().mode === "blocks" && canRedoStory(), run: redo}),
      base({id: "story.redoAlt", title: t("action.redo"), shortcut: "mod+y", hidden: true, enabled: () => useEditor.getState().mode === "blocks" && canRedoStory(), run: redo}),
      base({id: "story.format", title: t("action.format"), icon: AlignLeft, shortcut: "shift+alt+f", allowInInput: true, enabled: () => doc !== null, run: formatScene}),
      base({id: "story.comment", title: t("action.toggleComment"), icon: MessageSquareQuote, shortcut: "mod+/", allowInInput: true, enabled: inBlocks, run: toggleCommentSelection}),
      base({id: "story.find", title: t("action.find"), icon: Search, shortcut: "mod+f", allowInInput: true, enabled: () => doc !== null, run: () => openFind({scope: "scene"})}),
      base({id: "story.replace", title: t("find.replace"), icon: Replace, shortcut: "mod+h", allowInInput: true, enabled: () => doc !== null, run: () => openFind({scope: "scene", replace: true})}),
      base({id: "story.findAll", title: t("action.findAll"), icon: Search, shortcut: "mod+shift+f", allowInInput: true, run: () => openFind({scope: "all"})}),
      base({id: "story.source", title: t("action.toggleSource"), icon: FileCode2, shortcut: "mod+e", allowInInput: true, enabled: () => doc !== null, run: () => setMode(useEditor.getState().mode === "blocks" ? "source" : "blocks")}),
      base({id: "story.jump", title: t("action.jumpLabel"), icon: Asterisk, shortcut: "mod+l", allowInInput: true, enabled: () => doc !== null, run: () => {
        settle();
        useEditor.setState({jumpOpen: true});
      }}),
      base({id: "story.quickFix", title: t("action.quickFix"), icon: Wrench, shortcut: "mod+.", enabled: onBlocks, run: runQuickFix}),
      base({id: "story.cheatsheet", title: t("action.cheatsheet"), icon: Keyboard, shortcut: "mod+shift+?", allowInInput: true, run: openCheatsheet}),
      base({id: "story.cheatsheetF1", title: t("action.cheatsheet"), shortcut: "f1", hidden: true, allowInInput: true, run: openCheatsheet}),
      base({id: "story.toggleNav", title: t("action.toggleNavigator"), icon: PanelLeft, shortcut: "mod+b", run: () => togglePanel("navOpen")}),
      base({id: "story.toggleInspector", title: t("action.toggleInspector"), icon: PanelRight, shortcut: "mod+alt+b", allowInInput: true, run: () => togglePanel("inspectorOpen")}),
      base({id: "story.speakerNone", title: t("action.speakerNone"), shortcut: "alt+0", enabled: inBlocks, run: () => speakerByNumber(0)}),
      base({id: "story.newLine", title: t("toolbar.insert"), icon: Plus, hidden: true, enabled: inBlocks, run: () => newLineBelow()}),
      base({id: "story.playHere", title: t("action.playHere"), icon: Play, enabled: () => useStoryCursor.getState().at !== null, run: () => {
        void usePlay.getState().start({at: useStoryCursor.getState().at ?? undefined});
      }}),
    ];
    list.push(base({id: "story.tidyOptions", title: t("merge.tidy"), icon: Merge, enabled: inBlocks, run: tidyLineOptions}));
    // The selected lines, in either view, as a command of the project's own.
    list.push(base({id: "story.saveCommand", title: t("macro.save"), icon: Braces, keywords: "macro command custom 指令 巨集", enabled: () => doc !== null, run: () => void openSaveCommand()}));
    // The writing column's width and density (also in the toolbar's View menu).
    const view = useEditorView.getState;
    for (const preset of widthPresetOrder) {
      list.push(base({
        id: `story.view.width.${preset}`, title: t("view.widthCommand", {size: t(`view.width.${preset}`)}), icon: UnfoldHorizontal,
        keywords: "width column view 寬度 欄", enabled: inBlocks, run: () => view().setWidth(presetWidth(preset)),
      }));
    }
    for (const density of densityOrder) {
      list.push(base({
        id: `story.view.density.${density}`, title: t("view.densityCommand", {density: t(`view.density.${density}`)}), icon: Rows3,
        keywords: "density row height compact spacious 行距 密度", enabled: inBlocks, run: () => view().setDensity(density),
      }));
    }
    const step = (direction: 1 | -1) => {
      const next = stepWidth(view().width, direction);
      if (next !== undefined) view().setWidth(next);
    };
    list.push(base({id: "story.view.wider", title: t("view.wider"), shortcut: "mod+alt+=", allowInInput: true, enabled: inBlocks, run: () => step(1)}));
    list.push(base({id: "story.view.narrower", title: t("view.narrower"), shortcut: "mod+alt+-", allowInInput: true, enabled: inBlocks, run: () => step(-1)}));
    // Alt+E / Alt+A / Alt+P / Alt+V: the line's expression, action, position and voice (keymap.ts lists them).
    for (const extra of extraKinds) {
      list.push(base({
        id: `story.extra.${extra.kind}`, title: t("extras.add", {what: t(extra.label)}), icon: extra.icon, shortcut: extra.shortcut,
        hidden: true, allowInInput: true, enabled: extrasKeysApply, run: () => openLineExtras(extra.kind),
      }));
    }
    for (let number = 1; number <= 9; number += 1) {
      list.push(base({
        id: `story.speaker${number}`, title: t("action.speaker", {index: number}), shortcut: `alt+${number}`, hidden: number > 1,
        enabled: inBlocks, run: () => speakerByNumber(number),
      }));
    }
    return list;
  }, [t, te, active]);
}
