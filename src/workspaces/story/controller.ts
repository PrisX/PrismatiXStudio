import {bareTrigger, speakerQuery} from "@/lib/story/line-triggers";
import {expressionChangeStops} from "@/lib/story/expression-change";
import {newLabelUnavailable, planNewLabel} from "@/lib/story/new-label";
import {noticeCommand} from "@/lib/variables/runtime";
import {syncStoryData} from "@/lib/variables/store";
import {planSubroutine, planVariable, type NewVariableType} from "@/lib/story/create-in-picker";
import {bodyRange, choiceRange, choiceStructure, isMacroEndRow, isMacroHeadRow, macroStructure, optionRowsOf} from "@/lib/story/flat";
import {
  branchEnd, branchToLabel, branchToLabelBlock as branchToLabelCheck, deleteUnits, labelToBranchBlock as labelToBranchCheck, depthBefore, duplicateUnits, indentAtDepth, insertionPoint, labelToBranch, moveUnits, moveUnitsToOption, neighbourOption,
  newOptionRow, pasteRows, placeRow, widenToUnits, type RowsEdit,
} from "@/lib/story/choice-edit";
import {isUnwrittenOption} from "@/lib/story/option-exit";
import {closingLineAt, settleRowsEdit, storyShape, wholeBlockDelete, type EditKind, type RowsRefusal} from "@/lib/story/edit-guard";
import {
  blockOfLine, idsMarkerIndex, initialBlock, isPassiveRow, navPinned, panelsKey, placeAnchor, placeKey, readPanelChoice, readPlace, rightShown, selectableNear, withChoice,
  type PanelChoice, type SavedPlace, type SizeClass,
} from "@/lib/story/layout";
import {create} from "zustand";
import {toast} from "sonner";
import {t as translate} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {registerPendingEdits, useProject} from "@/lib/project/store";
import {mapOpenCommand} from "@/lib/story/map-choice";
import {loadTexts} from "@/lib/project/load-texts";
import {storyFacts, type StoryFacts} from "@/lib/story/analyze";
import {withMacroRows} from "@/lib/story/macro-rows";
import {commandSpec} from "@/lib/story/catalog";
import {readParam, writeParam} from "@/lib/story/edit";
import {withTracks} from "@/lib/story/staging";
import {firstStop, missingParams, onlyStops, paramStops, type ParamStop} from "@/lib/story/tab-stops";
import {
  blockAtLine, blockLines, dialogueLines, indentOfLine, lineStarts, proseToLines, recentSpeakers,
  replaceInnerLines, serializeBlocks, speakerTextRanges, spliceLines, staysProse, textToLines, toggleCommentLines,
} from "@/lib/story/editor-ops";
import {breakGroup, canRedo, redo as historyRedo, undo as historyUndo, writeWithHistory} from "@/lib/story/history";
import {canRedoEdit, canUndoEdit, redoEdit, textUndoAt, undoEdit, undoStepAt} from "@/lib/project/history";
import {suggestUndoElsewhere} from "@/lib/project/undo-hint";
import {
  applyMerges, checkMerge, mergeTargetOf, scanMerges, scopeContinues, splitOutLine, withOption, type CharacterResolver, type LineOptionKind,
} from "@/lib/story/line-options";
import type {CommandBlock, StoryArg, StoryBlock, StoryDocumentModel} from "@/lib/story/model";
import {formatArgs} from "@/lib/story/args";
import {formatChoiceOption, optionLine, shownStoryText, withChanges} from "@/lib/story/parse";
import {findCharacter} from "@/components/stage/StageView";
import {useActiveLine} from "./active-line";
import {formatStory, noteStoryEdited, storyTextFocused} from "@/lib/story/format";
import {editorProbes} from "@/lib/mcp/probes";
import {takeRevealOnOpen} from "@/lib/story/reveal-on-open";
import {noteCut, notePaste, noteRowsEdit} from "@/lib/story/identity-moves";
import {formulaValue} from "@/lib/story/value";
import type {StageEdit} from "@/lib/story/stage-edit";
import {labelHead} from "@/lib/story/scope";
import {formatOpenStory} from "./SourceEditor";

// The Story editor's state (selection, what is being edited, the line being
// written) and every action on the document. Actions read the latest document
// from `doc`, which the editor binds on every render and every write updates
// at once, so several actions in one key press see each other's results.

export type EditTarget =
  | {kind: "text"; sub?: number}
  | {kind: "raw"}
  | {kind: "param"; param: string}
  /** A command's last Tab stop: the advanced parameters not written yet, to add one. */
  | {kind: "more"}
  | {kind: "label"}
  | {kind: "comment"}
  /** An option row: its text, its target or its condition. */
  | {kind: "option"; field?: OptionField}
  | {kind: "body"};

/** The parts of a choice option Tab walks through. */
export type OptionField = "text" | "target" | "condition";

export interface Editing {
  index: number;
  target: EditTarget;
  caret?: "start" | "end" | "all" | number;
  /** Started right after inserting the block: finishing the last parameter opens the next line. */
  fresh?: boolean;
  /** Advanced parameters picked from the "more" stop while editing this command: stops even while empty. */
  added?: string[];
  /** Only these parameters are stops (換表情: the character, then the expression). */
  only?: readonly string[];
  nonce: number;
}

/** A line being written that is not in the file yet. */
export interface Draft {
  /** Inserted before this block index. */
  at: number;
  /** Inside a speaker block, after its displayed line `sub` (-1: after the `@name` line). */
  within?: {index: number; sub: number};
  speaker: string | null;
  /** The `@name[...]` options picked before any text is written (Tab from the speaker: the expression). */
  options?: StoryArg[] | null;
  text: string;
  /** Write an empty line first (ends the speaker block above). */
  blankBefore: boolean;
  /** A new option of the choice it is in (written as `- text`), not a line. */
  option?: boolean;
  /** Opened with its "/" or "@" already typed (the + button, Ctrl+Space): Backspace on it takes the whole line. */
  pretyped?: boolean;
  caret?: number;
  nonce: number;
}

export type PickerPurpose = "draft" | "block" | "speakerBlock";

/** The line extras a dialogue row offers as chips (Alt+E / Alt+A / Alt+P / Alt+V). */
export type ExtraKind = Extract<LineOptionKind, "expression" | "act" | "position" | "voice">;

interface EditorState {
  path: string | null;
  anchor: number;
  focus: number;
  editing: Editing | null;
  draft: Draft | null;
  menuOpen: boolean;
  menuActive: number;
  /** The "@" list under the line being written (its query is the text after "@"). */
  speakerMenu: "draft" | "speakerBlock" | null;
  speakerActive: number;
  picker: {purpose: PickerPurpose; index?: number; nonce: number} | null;
  /** The open line-extras picker: which line (block, and line of a speaker block) and which option. */
  extras: {index: number; sub?: number; kind: ExtraKind; nonce: number} | null;
  mode: "blocks" | "source";
  find: {open: boolean; replace: boolean; scope: "scene" | "all"; nonce: number};
  jumpOpen: boolean;
  /** The workspace's size class (set by the workspace as it resizes). */
  size: SizeClass;
  /** What the author chose for the side panels, per size class. */
  panels: PanelChoice;
  /** The scene list open as an overlay over the rail. */
  navOverlay: boolean;
  /** Compact: the Details sheet is open. */
  sheet: boolean;
  scroll: {index: number; nonce: number; align: "auto" | "center" | "start"} | null;
  /** Source mode: a line to reveal (1-based). */
  sourceReveal: {line: number; nonce: number} | null;
  /** Options whose lines are folded away, by scene path and option key (optionKey). */
  collapsed: Record<string, true>;
}

function readPanels(): PanelChoice {
  try {
    return readPanelChoice(localStorage.getItem(panelsKey));
  } catch {
    return readPanelChoice(null);
  }
}

export const useEditor = create<EditorState>(() => ({
  path: null,
  anchor: 0,
  focus: 0,
  editing: null,
  draft: null,
  menuOpen: false,
  menuActive: 0,
  speakerMenu: null,
  speakerActive: 0,
  picker: null,
  extras: null,
  mode: "blocks",
  find: {open: false, replace: false, scope: "scene", nonce: 0},
  jumpOpen: false,
  size: "regular",
  panels: readPanels(),
  navOverlay: false,
  sheet: false,
  scroll: null,
  sourceReveal: null,
  collapsed: {},
}));

useEditor.subscribe((state, previous) => {
  if (state.panels === previous.panels) return;
  try {
    localStorage.setItem(panelsKey, JSON.stringify(state.panels));
  } catch {
    // Not persisted; the panels still toggle for this session.
  }
});

/** The scene list is pinned as a panel at this size (else a rail opening an overlay). */
export function navIsPinned(state: Pick<EditorState, "panels" | "size"> = useEditor.getState()): boolean {
  return navPinned(state.panels, state.size);
}

/** The right column (compact: the floating stage) shows at this size. */
export function rightIsShown(state: Pick<EditorState, "panels" | "size"> = useEditor.getState()): boolean {
  return rightShown(state.panels, state.size);
}

/** Ctrl+B: unpin a pinned scene list, else open or close it as an overlay. */
export function toggleNavigator() {
  const state = useEditor.getState();
  if (navIsPinned(state)) useEditor.setState({panels: withChoice(state.panels, "nav", state.size, false), navOverlay: false});
  else useEditor.setState({navOverlay: !state.navOverlay});
}

export function setNavPinned(pinned: boolean) {
  const state = useEditor.getState();
  if (state.size === "compact") return;
  useEditor.setState({panels: withChoice(state.panels, "nav", state.size, pinned), navOverlay: false});
}

/** Shows or hides the right column (compact: the floating stage), remembered for this size class. */
export function toggleRightColumn() {
  const state = useEditor.getState();
  useEditor.setState({panels: withChoice(state.panels, "right", state.size, !rightIsShown(state))});
}

let nonce = 0;
const next = () => (nonce += 1);

// The document ---------------------------------------------------------------------

export interface BoundDoc {
  path: string;
  text: string;
  model: StoryDocumentModel;
  facts: StoryFacts;
  starts: number[];
}

export let doc: BoundDoc | null = null;

export function bindDoc(path: string | null, text: string | null) {
  if (!path || text === null) {
    doc = null;
    return;
  }
  if (doc && doc.path === path && doc.text === text) return;
  const parsed = storyFacts(path, text);
  // Custom command definitions are rows here, their body edited like a scene's lines (lib/story/macro-rows.ts).
  const model = withMacroRows(parsed.model);
  doc = {path, text, model, facts: parsed.facts, starts: lineStarts(model.blocks)};
}

export function blocks(): StoryBlock[] {
  return doc?.model.blocks ?? [];
}

function selectionState() {
  const {anchor, focus} = useEditor.getState();
  return {anchor, focus};
}

/** While set (asOneStep), every write joins this undo group. */
let joinGroup: string | null = null;

/**
 * Runs `make` so every write it makes is one undo step: an action the author
 * was doing and what it needed created first ("新增變數" in a picker).
 */
export function asOneStep<T>(make: () => T): T {
  const outer = joinGroup;
  joinGroup ??= `create:${Date.now()}:${Math.random()}`;
  try {
    return make();
  } finally {
    joinGroup = outer;
  }
}

/** Writes new blocks to the document (with undo) and rebinds at once. */
function write(nextBlocks: readonly StoryBlock[], group?: string): boolean {
  if (!doc) return false;
  const text = serializeBlocks(doc.model, nextBlocks);
  const path = doc.path;
  if (!writeWithHistory(path, text, {group: joinGroup ?? group, state: selectionState()})) return false;
  noteStoryEdited(path);
  bindDoc(path, text);
  return true;
}

/** Writes and returns the 0-based line where `index`'s block started before the write. */
function lineOfBlock(index: number): number {
  return doc?.starts[Math.max(0, Math.min(index, doc.starts.length - 1))] ?? 0;
}

function blockIndexAtLine(line: number): number {
  return doc ? blockAtLine(doc.starts, line) : -1;
}

// Pending in-place edits flush before any other action. --------------------------

const flushers = new Set<() => void>();

export function registerFlush(flush: () => void): () => void {
  flushers.add(flush);
  return () => {
    flushers.delete(flush);
  };
}

export function flushEdits() {
  for (const flush of [...flushers]) flush();
}

// Saving everything and judging a change on disk see the typing too (store.ts).
registerPendingEdits(flushEdits);

// An AI assistant's edit waits while the author types in the scene (lib/mcp/story-tools.ts):
// the line open for typing is written back by its row, which an edit above it would move.
editorProbes.typing = (path) => {
  const {path: open, editing, draft} = useEditor.getState();
  if (storyTextFocused(path) && !editing && !draft) return 0;
  if (open !== path || !doc || doc.path !== path) return null;
  const row = editing?.index ?? draft?.at;
  if (row === undefined) return null;
  return (doc.starts[Math.max(0, Math.min(row, doc.starts.length - 1))] ?? 0) + 1;
};
editorProbes.selection = () => {
  const open = useEditor.getState().path;
  if (!open || !doc || doc.path !== open || blocks().length === 0) return null;
  const [first, last] = selectionRange();
  return {path: open, firstLine: (doc.starts[first] ?? 0) + 1, lastLine: (doc.starts[last] ?? 0) + (doc.model.blocks[last]?.lines.length ?? 1)};
};

// Focus --------------------------------------------------------------------------

let surface: HTMLElement | null = null;

export function setSurface(element: HTMLElement | null) {
  surface = element;
}

export function focusSurface() {
  requestAnimationFrame(() => surface?.focus({preventScroll: true}));
}

/** Keyboard focus is on the block list (or nowhere in particular). */
export function surfaceFocused(): boolean {
  if (useEditor.getState().mode !== "blocks" || !doc) return false;
  const active = document.activeElement;
  return !active || active === document.body || (surface !== null && surface.contains(active) &&
    !(active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || (active as HTMLElement).isContentEditable));
}

// Kinds ---------------------------------------------------------------------------

export function isMalformed(block: StoryBlock): boolean {
  return block.kind === "narration" && block.lines[0]!.trim().startsWith("@");
}

export function isTextBlock(block: StoryBlock | undefined): boolean {
  return !!block && (block.kind === "dialogue" || block.kind === "speaker" || (block.kind === "narration" && !isMalformed(block)));
}

/** The Tab stops of a command as it is written now (see tab-stops.ts). */
export function commandStops(block: CommandBlock, added: readonly string[] = [], only?: readonly string[]): ParamStop[] {
  const spec = commandSpec(block.name);
  if (!spec) return [];
  return onlyStops(paramStops(spec, (name) => readParam(block, name) !== undefined, added), only);
}

function stopTarget(stop: ParamStop | null): EditTarget | null {
  return stop === null ? null : stop.kind === "more" ? {kind: "more"} : {kind: "param", param: stop.name};
}

export function defaultTarget(block: StoryBlock): EditTarget | null {
  switch (block.kind) {
    case "narration":
      return isMalformed(block) ? {kind: "raw"} : {kind: "text"};
    case "dialogue":
      return {kind: "text"};
    case "speaker":
      return {kind: "text", sub: 0};
    case "label":
      return {kind: "label"};
    case "comment":
      return {kind: "comment"};
    case "option":
      return block.option ? {kind: "option", field: "text"} : {kind: "raw"};
    case "choiceHead":
    case "choiceEnd":
      return null;
    case "macro":
    case "credits":
      return {kind: "body"};
    case "command": {
      // A custom command's `[macro]` and `[endmacro]` rows: the inspector edits the definition.
      if (isMacroHeadRow(block) || isMacroEndRow(block)) return null;
      if (!commandSpec(block.name)) return {kind: "raw"};
      // Variables change in words in the Inspector: F2 and a double click take the focus there (VariableFields.tsx).
      if (variableCommands.has(block.name)) {
        requestAnimationFrame(() => (document.querySelector("[data-variable-fields] button, [data-variable-fields] input") as HTMLElement | null)?.focus());
        return null;
      }
      return stopTarget(firstStop(commandStops(block)));
    }
    case "blank":
      return null;
  }
}

// Selection -------------------------------------------------------------------------

export function selectionRange(): [number, number] {
  const {anchor, focus} = useEditor.getState();
  const count = blocks().length;
  if (count === 0) return [0, -1];
  const a = Math.max(0, Math.min(anchor, count - 1));
  const f = Math.max(0, Math.min(focus, count - 1));
  return a <= f ? [a, f] : [f, a];
}

function requestScroll(index: number, align: "auto" | "center" | "start" = "auto") {
  useEditor.setState({scroll: {index, nonce: next(), align}});
}

export function select(index: number, options: {extend?: boolean; scroll?: boolean; align?: "auto" | "center" | "start"} = {}) {
  const count = blocks().length;
  if (count === 0) return;
  flushEdits();
  const settled = settle(index) ?? index;
  const before = useEditor.getState().focus;
  const near = Math.max(0, Math.min(settled, blocks().length - 1));
  // The ids marker and template comments are drawn, never selected.
  const clamped = Math.max(0, selectableNear(blocks(), near, near < before ? -1 : 1));
  expandToShow(clamped);
  useEditor.setState((state) => ({
    focus: clamped,
    anchor: options.extend ? state.anchor : clamped,
    editing: null,
    picker: null,
    extras: null,
  }));
  if (options.scroll !== false) requestScroll(clamped, options.align);
}

export function selectAll() {
  settle();
  const count = blocks().length;
  if (count === 0) return;
  useEditor.setState({anchor: 0, focus: count - 1, editing: null});
}

/** Moves the focus, skipping empty lines unless extending a selection. */
export function moveFocus(delta: number, extend = false) {
  const list = blocks();
  if (list.length === 0) return;
  const {focus, editing, draft} = useEditor.getState();
  let index = draft && !editing ? Math.min(list.length - 1, delta < 0 ? draft.at - 1 : draft.at) : focus;
  if (draft && !editing) {
    if (draft.within) index = draft.within.index;
    select(Math.max(0, index), {extend});
    return;
  }
  const step = delta < 0 ? -1 : 1;
  let remaining = Math.abs(delta);
  const hidden = hiddenRows();
  while (remaining > 0) {
    let target = index + step;
    if (!extend) while (target >= 0 && target < list.length && (list[target]!.kind === "blank" || isPassiveRow(list[target], list) || hidden.has(target))) target += step;
    else while (target >= 0 && target < list.length && (isPassiveRow(list[target], list) || hidden.has(target))) target += step;
    if (target < 0 || target >= list.length) break;
    index = target;
    remaining -= 1;
  }
  select(index, {extend});
}

/** Selects the blocks covering 0-based lines `from..to` after a write. */
function selectLines(from: number, to: number) {
  const first = blockIndexAtLine(from);
  const last = blockIndexAtLine(Math.max(from, to));
  if (first < 0) return;
  useEditor.setState({anchor: first, focus: last, editing: null});
  requestScroll(last);
}

// Editing ---------------------------------------------------------------------------

export function startEdit(at: number, target?: EditTarget | null, caret?: Editing["caret"], fresh = false, added?: string[], only?: readonly string[]) {
  flushEdits();
  const index = settle(at) ?? at;
  const block = blocks()[index];
  if (!block) return;
  const resolved = target === undefined ? defaultTarget(block) : target;
  if (resolved === null) {
    if (block.kind === "blank") newDraftAt(index + 1, {speaker: null});
    else if (block.kind === "choiceHead") {
      // The [choice] line: its first option.
      const first = optionRowsOf(blocks(), index)[0];
      if (first !== undefined) startEdit(first, undefined, caret);
      else useEditor.setState({anchor: index, focus: index, editing: null});
    } else if (block.kind === "choiceEnd") newDraftAt(index + 1, {speaker: null});
    // A custom command's end: a new line at the end of its body.
    else if (isMacroEndRow(block)) newDraftAt(index, {speaker: null});
    else useEditor.setState({anchor: index, focus: index, editing: null});
    return;
  }
  expandToShow(index);
  if (block.kind === "speaker" && resolved.kind === "text" && block.texts.length === 0) {
    useEditor.setState({anchor: index, focus: index, editing: null});
    newDraftWithin(index, -1);
    return;
  }
  useEditor.setState({anchor: index, focus: index, editing: {index, target: resolved, caret: caret ?? "end", fresh, added, ...(only ? {only} : {}), nonce: next()}, picker: null, extras: null});
  requestScroll(index);
}

export function stopEdit(options: {focus?: boolean} = {}) {
  flushEdits();
  if (doc) breakGroup(doc.path);
  useEditor.setState({editing: null, picker: null, extras: null});
  if (options.focus !== false) focusSurface();
}

/** Moves editing to the previous/next text unit, or selects the block there. */
export function editAdjacent(delta: -1 | 1, from: {index: number; sub?: number}, caret: "start" | "end" = delta < 0 ? "end" : "start") {
  const list = blocks();
  const block = list[from.index];
  if (block?.kind === "speaker" && from.sub !== undefined) {
    const sub = from.sub + delta;
    if (sub >= 0 && sub < block.texts.length) {
      startEdit(from.index, {kind: "text", sub}, caret);
      return;
    }
  }
  let index = from.index + delta;
  const hidden = hiddenRows();
  while (index >= 0 && index < list.length && (list[index]!.kind === "blank" || hidden.has(index))) index += delta;
  if (index < 0 || index >= list.length) {
    stopEdit();
    return;
  }
  const target = list[index]!;
  if (isTextBlock(target)) {
    startEdit(index, target.kind === "speaker" ? {kind: "text", sub: delta < 0 ? Math.max(0, target.texts.length - 1) : 0} : {kind: "text"}, caret);
  } else if (target.kind === "option" && target.option) {
    startEdit(index, {kind: "option", field: "text"}, caret);
  } else {
    select(index);
    focusSurface();
  }
}

/** Current text of an editable unit. */
export function unitText(block: StoryBlock, sub?: number): string {
  if (block.kind === "dialogue") return block.text;
  if (block.kind === "narration") return shownProse(block.text);
  if (block.kind === "speaker") return shownProse(block.texts[sub ?? 0] ?? "");
  return "";
}

/** Prose as the player sees it: `-- a` shows `- a`, `-->a` shows `->a` (lib/story/parse.ts shownStoryText). */
export const shownProse = shownStoryText;

/**
 * Writes the text of a line being edited in place. Non-final commits (while
 * typing) are skipped when they would change what the line is; the final
 * commit writes whatever was typed, and an emptied line is removed.
 */
export function commitText(index: number, sub: number | undefined, value: string, final: boolean, undoGroup?: string): boolean {
  const list = blocks();
  const block = list[index];
  if (!block || !doc) return false;
  const group = undoGroup ?? `text:${index}:${sub ?? 0}`;
  if (unitText(block, sub) === value) return false;
  const empty = value.trim().length === 0;
  if (empty && !final) return false;
  if (block.kind === "narration") {
    if (empty) return write(spliceLines(list, index, 1, null), group);
    if (!final && !staysProse(value)) return false;
    return write(spliceLines(list, index, 1, proseToLines(value, indentOfLine(block.lines[0]))), group);
  }
  if (block.kind === "dialogue") {
    if (empty) return write(spliceLines(list, index, 1, null), group);
    const changed = withChanges(block, {text: value.replace(/^\s+/u, "")});
    return write(spliceLines(list, index, 1, changed.lines), group);
  }
  if (block.kind === "speaker") {
    const range = speakerTextRanges(block)[sub ?? 0];
    if (!range) return false;
    if (!final && !staysProse(value)) return false;
    if (empty) {
      const lines = block.lines.slice();
      lines.splice(range.start, range.end - range.start + 1);
      return write(spliceLines(list, index, 1, lines), group);
    }
    return write(replaceInnerLines(list, index, range.start, range.end, proseToLines(value, indentOfLine(block.lines[range.start]))), group);
  }
  return false;
}

/** Replaces one block's source lines (raw edit, label, comment, body...). */
export function commitLines(index: number, lines: string[], group?: string): boolean {
  const list = blocks();
  if (!list[index]) return false;
  const same = list[index]!.lines.length === lines.length && list[index]!.lines.every((line, at) => line === lines[at]);
  if (same) return false;
  return write(spliceLines(list, index, 1, lines.length === 0 ? null : lines), group);
}

export function commitBlock(index: number, block: StoryBlock, group?: string): boolean {
  return commitLines(index, block.lines, group);
}

/** Sets one parameter of the command at `index` (a calculation field's text is quoted for the author: lib/story/value.ts). */
export function setParam(index: number, param: string, value: string | undefined, group?: string): boolean {
  const block = blocks()[index];
  if (!block || block.kind !== "command") return false;
  const kind = commandSpec(block.name)?.params.find((item) => item.name === param)?.kind;
  if (kind?.type === "formula" && value !== undefined && value.trim() !== "") {
    const variables = new Set<string>(doc?.facts.variables.map((variable) => variable.name) ?? []);
    for (const item of blocks()) if (item.kind === "command" && (item.name === "local" || item.name === "var")) for (const arg of item.args) if (arg.name) variables.add(arg.name);
    // A subroutine's parameters and a loop's item are names too ([return price * 2]).
    for (const item of blocks()) {
      if (item.kind === "label") for (const param of labelHead(item.name).params) variables.add(param.name);
      if (item.kind === "command" && item.name === "for") {
        const word = item.args.find((arg) => !arg.name)?.raw;
        if (word) variables.add(word);
      }
    }
    value = formulaValue(value, variables);
  }
  let next = withChanges(block, {args: writeParam(block, param, value)}) as CommandBlock;
  // A value that cannot stand with another ([tone]'s look and color=): the other goes in the same step.
  const conflicts = value === undefined ? [] : commandSpec(block.name)?.params.find((item) => item.name === param)?.conflicts ?? [];
  for (const other of conflicts) if (readParam(next, other) !== undefined) next = withChanges(next, {args: writeParam(next, other, undefined)}) as CommandBlock;
  const args = next.args;
  // The same arguments: the line stays as written (its spacing, its quotes).
  if (JSON.stringify(args) === JSON.stringify(block.args)) return true;
  return commitBlock(index, withChanges(block, {args}), group ?? `param:${index}:${param}`);
}

/** `[bgm a then b]`: the music's tracks, each played once and the last looped (one undo step). */
export function setTracks(index: number, tracks: readonly string[]): boolean {
  const block = blocks()[index];
  if (!block || block.kind !== "command") return false;
  const next = withChanges(block, {args: withTracks(block.args, tracks.filter((track) => track.trim() !== ""))}) as CommandBlock;
  if (JSON.stringify(next.args) === JSON.stringify(block.args)) return true;
  return commitBlock(index, next, `tracks:${index}`);
}

/** Sets several parameters of one command at once: one undo step (a transition's style with what it takes). */
export function setParams(index: number, changes: Record<string, string | undefined>, group?: string): boolean {
  const block = blocks()[index];
  if (!block || block.kind !== "command") return false;
  let next: CommandBlock = block;
  for (const [param, value] of Object.entries(changes)) next = withChanges(next, {args: writeParam(next, param, value)}) as CommandBlock;
  if (JSON.stringify(next.args) === JSON.stringify(block.args)) return true;
  return commitBlock(index, next, group ?? `params:${index}:${Object.keys(changes).join(",")}`);
}

export function currentCommand(index: number): CommandBlock | undefined {
  const block = blocks()[index];
  return block?.kind === "command" ? block : undefined;
}

// Drafts ------------------------------------------------------------------------------

/**
 * Writes a pending draft before another action (or drops it when empty) and
 * keeps the selection on the same blocks. Returns where block `index` is now.
 */
export function settle(index?: number): number | undefined {
  flushEdits();
  const state = useEditor.getState();
  const draft = state.draft;
  if (!draft) return index;
  useEditor.setState({draft: null, menuOpen: false, picker: null});
  if (draft.text.trim().length === 0 || draft.text.startsWith("/")) return index;
  const anchorLine = lineOfBlock(state.anchor);
  const focusLine = lineOfBlock(state.focus);
  const indexLine = index === undefined ? 0 : lineOfBlock(index);
  const {lines} = draftLines(draft, draft.text);
  const first = insertAtDraft(draft, lines);
  if (first === null) return index;
  const map = (line: number) => blockIndexAtLine(line >= first ? line + lines.length : line);
  useEditor.setState({anchor: map(anchorLine), focus: map(focusLine)});
  return index === undefined ? undefined : map(indexLine);
}

export function closeDraft() {
  if (useEditor.getState().draft) useEditor.setState({draft: null, menuOpen: false, picker: null});
}

export function newDraftAt(at: number, options: {speaker?: string | null; text?: string; blankBefore?: boolean; caret?: number; option?: boolean} = {}) {
  flushEdits();
  const list = blocks();
  // Never between a [choice] and its first option: there, the first option's lines start.
  const clamped = options.option ? Math.max(0, Math.min(at, list.length)) : insertionPoint(list, at);
  const text = options.text ?? "";
  useEditor.setState({
    editing: null,
    draft: {
      // A line opened as a command ("/") is no one's line: no speaker beside the list.
      at: clamped, speaker: options.option || text.startsWith("/") ? null : options.speaker ?? null, text, blankBefore: options.blankBefore ?? false,
      caret: options.caret, nonce: next(), ...(options.option ? {option: true} : {}), ...(bareTrigger(text) ? {pretyped: true} : {}),
    },
    menuOpen: text.startsWith("/"),
    menuActive: 0,
    speakerMenu: text === "@" ? "draft" : null,
    speakerActive: 0,
    anchor: Math.max(0, Math.min(clamped - 1, list.length - 1)),
    focus: Math.max(0, Math.min(clamped - 1, list.length - 1)),
    picker: null,
  });
  requestScroll(clamped);
}

export function newDraftWithin(index: number, sub: number, options: {text?: string; caret?: number} = {}) {
  flushEdits();
  const text = options.text ?? "";
  useEditor.setState({
    editing: null,
    draft: {at: index + 1, within: {index, sub}, speaker: null, text, blankBefore: false, caret: options.caret, nonce: next(), ...(bareTrigger(text) ? {pretyped: true} : {})},
    menuOpen: text.startsWith("/"),
    menuActive: 0,
    speakerMenu: text === "@" ? "draft" : null,
    speakerActive: 0,
    anchor: index,
    focus: index,
    picker: null,
  });
  requestScroll(index);
}

/** A new line after the focused block: continues a speaker block, keeps a dialogue's speaker. */
export function newLineBelow(options: {text?: string; above?: boolean} = {}) {
  settle();
  const list = blocks();
  const {focus, editing} = useEditor.getState();
  if (list.length === 0) {
    newDraftAt(0, {text: options.text});
    return;
  }
  const index = Math.min(focus, list.length - 1);
  const block = list[index]!;
  if (options.above) {
    newDraftAt(index, {text: options.text, speaker: block.kind === "dialogue" ? block.speaker : null});
    return;
  }
  if (block.kind === "speaker") {
    const sub = editing?.index === index && editing.target.kind === "text" ? editing.target.sub ?? block.texts.length - 1 : block.texts.length - 1;
    newDraftWithin(index, sub, {text: options.text});
    return;
  }
  newDraftAt(index + 1, {text: options.text, speaker: block.kind === "dialogue" ? block.speaker : null});
}

export function updateDraft(changes: Partial<Draft>) {
  const draft = useEditor.getState().draft;
  if (!draft) return;
  const text = changes.text ?? draft.text;
  const wasMenu = !draft.option && draft.text.startsWith("/");
  const isMenu = !draft.option && text.startsWith("/");
  const typed = changes.text !== undefined && changes.text !== draft.text;
  useEditor.setState((state) => ({
    draft: {...draft, ...changes},
    menuOpen: isMenu ? (wasMenu ? state.menuOpen : true) : false,
    menuActive: typed ? 0 : state.menuActive,
    // "@name" stays a speaker query until the "@" is deleted, or a space ends the name
    // ("@name text" is then plain Story syntax for a line of dialogue).
    speakerMenu: !draft.option && speakerQuery(text) !== null ? state.speakerMenu : null,
    speakerActive: typed ? 0 : state.speakerActive,
  }));
}

/** What follows "@" while a line is still a speaker query, or null. */
export {speakerQuery};

/** The speaker a narration line at `at` would be spoken by (an open speaker block above). */
export function scopeSpeakerAt(at: number): string | null {
  const list = blocks();
  for (let index = at - 1; index >= 0; index -= 1) {
    const block = list[index]!;
    if (block.kind === "blank" || block.kind === "dialogue" || block.kind === "choiceHead" || block.kind === "option" || block.kind === "choiceEnd" ||
      block.kind === "macro" || block.kind === "credits" || isMacroHeadRow(block) || isMacroEndRow(block)) return null;
    if (block.kind === "speaker") return block.speaker;
    if (block.kind === "narration") return doc?.facts.speakerOf.get(block.id) ?? null;
  }
  return null;
}

/**
 * The indentation of a line written before row `at`: inside a choice, the
 * depth `prismatix format` gives it; elsewhere the neighbour's (the author's
 * own layout).
 */
function indentBefore(list: readonly StoryBlock[], at: number): string {
  const depth = depthBefore(list, at);
  if (depth > 0 || list[at - 1]?.kind === "choiceEnd") return indentAtDepth(depth);
  const neighbour = list[at - 1] ?? list[at];
  return neighbour && neighbour.kind !== "blank" && !(neighbour.kind === "choiceHead" || neighbour.kind === "option") ? indentOfLine(neighbour.lines[0]) : "";
}

function draftLines(draft: Draft, text: string): {lines: string[]; line: number} {
  const list = blocks();
  if (draft.within) {
    const block = list[draft.within.index];
    if (block?.kind === "speaker") {
      const ranges = speakerTextRanges(block);
      const after = draft.within.sub < 0 ? 0 : ranges[draft.within.sub]?.end ?? block.lines.length - 1;
      const indent = indentOfLine(block.lines[Math.min(after + 1, block.lines.length - 1)] ?? block.lines[0]);
      return {lines: proseToLines(text, indent), line: lineOfBlock(draft.within.index) + after + 1};
    }
  }
  if (draft.option) {
    const {line} = newOptionRow(list, draft.at, text.trim());
    return {lines: [line], line: lineOfBlock(draft.at)};
  }
  const indent = indentBefore(list, draft.at);
  const options = draft.speaker && draft.options && draft.options.length > 0 ? `[${formatArgs(draft.options)}]` : "";
  const body = draft.speaker ? dialogueLines(draft.speaker, text.replace(/^\s+/u, ""), indent, options) : proseToLines(text, indent);
  return {lines: [...(draft.blankBefore ? [""] : []), ...body], line: lineOfBlock(draft.at)};
}

/** Inserts lines at the draft's place; returns the 0-based line of the first inserted line. */
function insertAtDraft(draft: Draft, lines: string[]): number | null {
  const list = blocks();
  if (draft.within) {
    const block = list[draft.within.index];
    if (block?.kind === "speaker") {
      const ranges = speakerTextRanges(block);
      const after = draft.within.sub < 0 ? 0 : ranges[draft.within.sub]?.end ?? block.lines.length - 1;
      const inner = block.lines.slice();
      inner.splice(after + 1, 0, ...lines);
      const line = lineOfBlock(draft.within.index) + after + 1;
      return write(spliceLines(list, draft.within.index, 1, inner)) ? line : null;
    }
  }
  const line = lineOfBlock(draft.at);
  const nextBlocks = list.slice();
  nextBlocks.splice(draft.at, 0, ...spliceLines([], 0, 0, lines));
  return write(nextBlocks) ? line : null;
}

/**
 * Writes the draft. `then`: "next" opens a new draft after it, "select"
 * selects what was written, "none" leaves the selection alone.
 */
export function commitDraft(then: "next" | "select" | "none" | "edit" = "next"): boolean {
  const {draft} = useEditor.getState();
  if (!draft || !doc) return false;
  const text = draft.text;
  if (text.trim().length === 0) return false;
  const {lines} = draftLines(draft, text);
  const first = insertAtDraft(draft, lines);
  useEditor.setState({draft: null, menuOpen: false, picker: null});
  if (first === null) return false;
  const lastLine = first + lines.length - 1;
  if (then === "none") return true;
  if (then === "edit") {
    // The line just written, edited at its start (Enter in the middle of a line).
    const at = blockIndexAtLine(first);
    const written = blocks()[at];
    if (written?.kind === "speaker") {
      const offset = first - lineOfBlock(at);
      const part = speakerTextRanges(written).findIndex((range) => offset >= range.start && offset <= range.end);
      startEdit(at, {kind: "text", sub: Math.max(0, part)}, 0);
    } else startEdit(at, {kind: "text"}, 0);
    return true;
  }
  const index = blockIndexAtLine(lastLine);
  if (draft.option && then === "next") {
    // A new option: on to its first line.
    newDraftAt(index + 1);
    return true;
  }
  if (then === "select") {
    useEditor.setState({anchor: index, focus: index, editing: null});
    requestScroll(index);
    focusSurface();
    return true;
  }
  continueAfterLine(lastLine);
  return true;
}

/** Opens the next draft after the line at `line` (0-based). */
function continueAfterLine(line: number) {
  const list = blocks();
  const index = blockIndexAtLine(line);
  const block = list[index];
  if (!block) return;
  if (block.kind === "speaker") {
    const offset = line - lineOfBlock(index);
    const ranges = speakerTextRanges(block);
    const sub = ranges.findIndex((range) => offset >= range.start && offset <= range.end);
    newDraftWithin(index, sub < 0 ? ranges.length - 1 : sub);
    return;
  }
  newDraftAt(index + 1, {speaker: block.kind === "dialogue" ? block.speaker : null});
}

/** Enter on an empty draft: step out of the speaker block, drop the speaker, then end the scope. */
export function emptyDraftEnter() {
  const {draft} = useEditor.getState();
  if (!draft) return;
  const list = blocks();
  if (draft.option) {
    // An empty new option: leave the choice, writing on after it.
    const structure = choiceStructure(list);
    const head = structure.head[draft.at] ?? structure.head[draft.at - 1] ?? -1;
    const end = head >= 0 ? structure.end.get(head) ?? draft.at : draft.at;
    useEditor.setState({draft: null});
    newDraftAt(end + 1);
    return;
  }
  // At the end of an option's lines: the next option of the same choice.
  const place = draft.within ? draft.within.index + 1 : draft.at;
  const lastOfSpeaker = !draft.within || draft.within.sub >= ((list[draft.within.index] as {texts?: string[]})?.texts?.length ?? 0) - 1;
  const following = list[place];
  const inBranch = list[place - 1]?.kind === "option" || (choiceStructure(list).owner[place - 1] ?? -1) >= 0;
  if (lastOfSpeaker && inBranch && (following?.kind === "option" || following?.kind === "choiceEnd")) {
    useEditor.setState({draft: {...draft, within: undefined, at: place, speaker: null, options: null, blankBefore: false, option: true, text: "", nonce: next()}});
    requestScroll(place);
    return;
  }
  if (draft.within) {
    const index = draft.within.index;
    useEditor.setState({draft: {...draft, within: undefined, at: index + 1, blankBefore: true, speaker: null, nonce: next()}});
    return;
  }
  if (draft.speaker) {
    updateDraft({speaker: null});
    return;
  }
  const previous = blocks()[draft.at - 1];
  if (!draft.blankBefore && previous && previous.kind !== "blank") {
    updateDraft({blankBefore: true});
    return;
  }
  // A second empty line: write it, keep writing below.
  const first = insertAtDraft(draft, draft.blankBefore ? ["", ""] : [""]);
  useEditor.setState({draft: null});
  if (first !== null) newDraftAt(blockIndexAtLine(first + (draft.blankBefore ? 1 : 0)) + 1);
}

/** Backspace on an empty draft. */
export function emptyDraftBackspace() {
  const {draft} = useEditor.getState();
  if (!draft) return;
  if (draft.option) {
    // Back to writing the option above's lines.
    useEditor.setState({draft: {...draft, option: undefined, nonce: next()}});
    return;
  }
  if (draft.speaker) {
    updateDraft({speaker: null});
    return;
  }
  if (draft.blankBefore) {
    updateDraft({blankBefore: false});
    return;
  }
  useEditor.setState({draft: null, menuOpen: false});
  const list = blocks();
  if (draft.within) {
    if (draft.within.sub >= 0) startEdit(draft.within.index, {kind: "text", sub: draft.within.sub}, "end");
    else select(draft.within.index);
    return;
  }
  const previous = draft.at - 1;
  if (previous >= 0 && isTextBlock(list[previous])) {
    const block = list[previous]!;
    startEdit(previous, block.kind === "speaker" ? {kind: "text", sub: Math.max(0, block.texts.length - 1)} : {kind: "text"}, "end");
  } else {
    if (previous >= 0) select(previous);
    focusSurface();
    // The next Backspace of the same run must not delete the line now selected.
    holdBackspace();
  }
}

/** Leaves the draft: writes it when it has text, otherwise drops it. */
/** `@`, `@kei` or `@ あ`: a speaker still being picked, with nothing said yet. */
export function unfinishedSpeaker(text: string): boolean {
  return /^@\s*\S*$/u.test(text);
}

export function leaveDraft(focus = true) {
  const {draft} = useEditor.getState();
  if (!draft) return;
  // An unfinished "/" command or "@" speaker pick (`@`, `@kei`, `@ あ` while an input method composes) is not a line to keep.
  const unfinished = draft.text.startsWith("/") || unfinishedSpeaker(draft.text);
  if (draft.text.trim().length > 0 && !unfinished) commitDraft(focus ? "select" : "none");
  else {
    useEditor.setState({draft: null, menuOpen: false, speakerMenu: null, picker: null});
    if (focus) focusSurface();
  }
}

/**
 * Backspace on a line opened with its "/" or "@" and nothing typed after it:
 * the whole line goes in one press, as Escape takes it, and the Backspaces
 * that follow do not delete the line selected above it.
 */
export function dropPretypedDraft() {
  leaveDraft(true);
  holdBackspace();
}

// After Backspace took a new empty line away, the same run of Backspaces
// (a held key, or a few more presses) must not go on to delete the block
// now selected above it. Any other key or a click ends the hold.
let backspaceHeld = false;
let holdListening = false;

export function holdBackspace() {
  backspaceHeld = true;
  if (holdListening || typeof window === "undefined") return;
  holdListening = true;
  const release = (event: Event) => {
    if (event instanceof KeyboardEvent && event.key === "Backspace") return;
    backspaceHeld = false;
    holdListening = false;
    window.removeEventListener("keydown", release, true);
    window.removeEventListener("pointerdown", release, true);
  };
  window.addEventListener("keydown", release, true);
  window.addEventListener("pointerdown", release, true);
}

/** Backspace on the block list: deletes the selection, unless it is still the run of Backspaces that took a new line away. */
export function backspaceOnBlocks() {
  if (backspaceHeld) return;
  deleteSelection();
}

/**
 * A line that was emptied while editing becomes a new line written in its
 * place, starting with `text` ("/" or "@" open their menus). The caller has
 * already committed the empty text, which removed the line.
 */
export function draftInPlaceOf(index: number, sub: number | undefined, text = "") {
  const block = blocks()[index];
  const caret = text.length;
  if (block?.kind === "speaker" && sub !== undefined) newDraftWithin(index, sub - 1, {text, caret});
  else newDraftAt(index, {text, caret});
}

function canJoin(above: StoryBlock | undefined, speaker: string | null): above is StoryBlock & {kind: "narration" | "dialogue"} {
  if (!above) return false;
  if (above.kind === "narration") return !isMalformed(above) && speaker === null;
  return above.kind === "dialogue" && above.speaker === speaker;
}

/**
 * Backspace at the start of a line: its text joins the end of the line above
 * when both are the same kind of line (narration, the same speaker, or lines
 * of one speaker block), and editing continues at the join. False when they
 * cannot join.
 */
export function joinWithPrevious(index: number, sub: number | undefined, text: string): boolean {
  const list = blocks();
  const block = list[index];
  if (!block) return false;
  if (block.kind === "speaker") {
    const at = sub ?? 0;
    const ranges = speakerTextRanges(block);
    const above = ranges[at - 1];
    const here = ranges[at];
    if (!above || !here) return false;
    const before = block.texts[at - 1] ?? "";
    if (!write(replaceInnerLines(list, index, above.start, here.end, proseToLines(before + text, indentOfLine(block.lines[above.start]))), `join:${index}`)) return false;
    startEdit(index, {kind: "text", sub: at - 1}, before.length);
    return true;
  }
  if (block.kind !== "narration" && block.kind !== "dialogue") return false;
  if (block.kind === "dialogue" && block.options && block.options.length > 0) return false;
  const above = list[index - 1];
  if (!canJoin(above, block.kind === "dialogue" ? block.speaker : null)) return false;
  const lines = above.kind === "dialogue"
    ? withChanges(above, {text: above.text + text}).lines
    : proseToLines(above.text + text, indentOfLine(above.lines[0]));
  const nextBlocks = spliceLines(list, index - 1, 2, lines);
  if (!write(nextBlocks, `join:${index - 1}`)) return false;
  startEdit(index - 1, {kind: "text"}, above.text.length);
  return true;
}

/** Backspace at the start of the line being written: joins it onto the line above (see joinWithPrevious). */
export function joinDraftWithPrevious(text: string): boolean {
  const {draft} = useEditor.getState();
  if (!draft || text.length === 0) return false;
  const list = blocks();
  if (draft.within) {
    const block = list[draft.within.index];
    const sub = draft.within.sub;
    if (block?.kind !== "speaker" || sub < 0) return false;
    const range = speakerTextRanges(block)[sub];
    if (!range) return false;
    const before = block.texts[sub] ?? "";
    useEditor.setState({draft: null, menuOpen: false, speakerMenu: null});
    write(replaceInnerLines(list, draft.within.index, range.start, range.end, proseToLines(before + text, indentOfLine(block.lines[range.start]))), `join:${draft.within.index}`);
    startEdit(draft.within.index, {kind: "text", sub}, before.length);
    return true;
  }
  const above = list[draft.at - 1];
  if (draft.blankBefore || !canJoin(above, draft.speaker)) return false;
  const lines = above.kind === "dialogue"
    ? withChanges(above, {text: above.text + text.replace(/^\s+/u, "")}).lines
    : proseToLines(above.text + text, indentOfLine(above.lines[0]));
  useEditor.setState({draft: null, menuOpen: false, speakerMenu: null});
  write(spliceLines(list, draft.at - 1, 1, lines), `join:${draft.at - 1}`);
  startEdit(draft.at - 1, {kind: "text"}, above.text.length);
  return true;
}

/**
 * Enter in the middle of a line: the rest moves to a new line below, which
 * is then edited at its start. Both lines are written as one undo step, so
 * one undo puts the line back whole.
 */
export function splitLine(index: number, sub: number | undefined, before: string, after: string) {
  const block = blocks()[index];
  if (!block) return;
  const openRest = () => {
    const current = blocks()[index];
    if (!current) return false;
    if (current.kind === "speaker") newDraftWithin(index, sub ?? 0, {text: after, caret: 0});
    else newDraftAt(index + 1, {speaker: current.kind === "dialogue" ? current.speaker : null, text: after, caret: 0});
    return true;
  };
  // Only spaces after the caret: nothing to write yet, the new line is a draft.
  if (after.trim().length === 0) {
    commitText(index, sub, before, true);
    openRest();
    return;
  }
  asOneStep(() => {
    commitText(index, sub, before, true);
    if (openRest()) commitDraft("edit");
  });
}

// Speakers -----------------------------------------------------------------------------

export function speakersNear(): string[] {
  const {draft, focus} = useEditor.getState();
  const at = draft ? Math.max(0, (draft.within?.index ?? draft.at) - (draft.within ? 0 : 1)) : focus;
  // A custom command's field (`@%誰`) speaks only inside its definition; a scene's line offers the characters.
  const list = blocks();
  const head = macroStructure(list).head[at] ?? -1;
  if (head >= 0) return recentSpeakers(list, at, 9);
  return recentSpeakers(list, at, 18).filter((speaker) => !speaker.startsWith("%")).slice(0, 9);
}

/** Sets who speaks the draft or the focused line (null: narration). */
export function applySpeaker(speaker: string | null, index?: number) {
  const {draft, editing, focus} = useEditor.getState();
  if (draft && index === undefined) {
    if (draft.within && speaker !== null) {
      // A different speaker inside a speaker block: write it as its own line below the block.
      const block = blocks()[draft.within.index];
      if (block?.kind === "speaker" && block.speaker === speaker) return;
      updateDraft({within: undefined, at: draft.within.index + 1, blankBefore: true, speaker});
      return;
    }
    // Options belong to who speaks: another speaker starts without them.
    updateDraft(speaker === draft.speaker ? {speaker} : {speaker, options: null});
    return;
  }
  flushEdits();
  const at = index ?? editing?.index ?? focus;
  const list = blocks();
  const block = list[at];
  if (!block) return;
  const group = `speaker:${at}`;
  if (block.kind === "dialogue") {
    if (speaker === null) {
      if (block.options && block.options.length > 0) return;
      if (!staysProse(block.text)) return;
      commitLines(at, proseToLines(block.text, indentOfLine(block.lines[0])), group);
    } else commitBlock(at, withChanges(block, {speaker}), group);
  } else if (block.kind === "speaker") {
    if (speaker !== null) commitBlock(at, withChanges(block, {speaker}), group);
  } else if (block.kind === "narration" && !isMalformed(block)) {
    if (speaker !== null) commitLines(at, dialogueLines(speaker, block.text, indentOfLine(block.lines[0])), group);
  }
}

export function speakerByNumber(number: number) {
  if (number === 0) {
    applySpeaker(null);
    return;
  }
  const speaker = speakersNear()[number - 1];
  if (speaker) applySpeaker(speaker);
}

export function openSpeakerPicker(purpose: PickerPurpose = "block", index?: number) {
  useEditor.setState({picker: {purpose, index, nonce: next()}});
}

/**
 * Writes the line being written as a speaker block: `@name` on its own line,
 * then `text` (if any) as its first line, and keeps writing inside the block.
 * Narration right below gets an empty line first, or the block would take it
 * in. Inside another speaker's block the new one starts after an empty line;
 * inside this speaker's own block nothing changes.
 */
export function insertSpeakerBlock(speaker: string, text = "") {
  const {draft} = useEditor.getState();
  if (!draft) return;
  const list = blocks();
  const host = draft.within ? list[draft.within.index] : undefined;
  if (host?.kind === "speaker" && host.speaker === speaker) {
    updateDraft({text});
    return;
  }
  const at = draft.within ? draft.within.index + 1 : draft.at;
  const blankBefore = draft.within ? true : draft.blankBefore;
  const neighbour = list[at - 1] ?? list[at];
  const indent = neighbour && neighbour.kind !== "blank" ? indentOfLine(neighbour.lines[0]) : "";
  const body = text.trim().length > 0 ? proseToLines(text.replace(/^\s+/u, ""), indent) : [];
  const lines = [...(blankBefore ? [""] : []), `${indent}@${speaker}`, ...body, ...(list[at]?.kind === "narration" ? [""] : [])];
  const first = insertAtDraft({...draft, within: undefined, at, blankBefore: false}, lines);
  useEditor.setState({draft: null, menuOpen: false, speakerMenu: null, picker: null});
  if (first === null) return;
  newDraftWithin(blockIndexAtLine(first + (blankBefore ? 1 : 0)), body.length > 0 ? 0 : -1);
}

/**
 * Shift+Enter at the end of a one-line `@name text` being edited: it becomes
 * a speaker block (`@name`, then the text under it) and writing continues on
 * the next line inside it. A block cannot carry `@name[options]` (they belong
 * to one line), so such a line stays as it is and the block starts below it.
 */
export function dialogueToSpeakerBlock(index: number, text: string): boolean {
  const list = blocks();
  const block = list[index];
  if (block?.kind !== "dialogue") return false;
  const indent = indentOfLine(block.lines[0]);
  const spoken = text.replace(/^\s+/u, "");
  const keepsLine = !!block.options && block.options.length > 0 && spoken.trim().length > 0;
  const body = !keepsLine && spoken.trim().length > 0 ? proseToLines(spoken, indent) : [];
  const lines = [
    ...(keepsLine ? withChanges(block, {text: spoken}).lines : []),
    `${indent}@${block.speaker}`, ...body,
    ...(list[index + 1]?.kind === "narration" ? [""] : []),
  ];
  if (!write(spliceLines(list, index, 1, lines), `speakerBlock:${index}`)) return false;
  newDraftWithin(keepsLine ? index + 1 : index, body.length > 0 ? 0 : -1);
  return true;
}

// Line extras: a dialogue line's expression, action, position and voice ------------------

/** Registered characters by any of their names, for comparing a speaker with a `[show]`/`[act]` alias. */
export function characterResolver(): CharacterResolver {
  const characters = useProject.getState().characters;
  return (name) => findCharacter(characters, name.replace(/^"(.*)"$/u, "$1"))?.alias;
}

export type LineForm = "dialogue" | "block" | "scoped";

/**
 * Who speaks line `index`/`sub` and how it is written: one-line dialogue
 * (options go on it), a line of a speaker block, or narration inside a
 * block's scope (both are split out as `@name[...] text` to take options).
 */
export function lineSpeaker(index: number, sub?: number): {speaker: string; form: LineForm} | null {
  const block = blocks()[index];
  if (!block) return null;
  if (block.kind === "dialogue") return {speaker: block.speaker, form: "dialogue"};
  if (block.kind === "speaker") return (sub ?? 0) < block.texts.length ? {speaker: block.speaker, form: "block"} : null;
  if (block.kind === "narration" && !isMalformed(block)) {
    const speaker = doc?.facts.speakerOf.get(block.id);
    return speaker ? {speaker, form: "scoped"} : null;
  }
  return null;
}

/** Whether `speaker` is a registered character (expression, position and action need one; voice does not). */
export function isCharacterSpeaker(speaker: string): boolean {
  return !speaker.startsWith("\"") && characterResolver()(speaker) !== undefined;
}

/**
 * Opens the picker for one extra of a line: the given one, else the line
 * being edited, else the focused block. A line still being written is
 * written first (options belong to a line in the file), then edited in place;
 * narration nobody speaks is left alone with a note.
 */
export function openLineExtras(kind: ExtraKind, at?: {index: number; sub?: number}): boolean {
  const state = useEditor.getState();
  let target = at;
  if (!target && state.draft) {
    const draft = state.draft;
    // A speaker picked and nothing written yet: the option waits on the draft and goes on the line it becomes.
    if (draft.speaker && !draft.within && draft.text.trim().length === 0 && isCharacterSpeaker(draft.speaker)) {
      useEditor.setState({extras: {index: -1, kind, nonce: next()}});
      return true;
    }
    if (draft.text.trim().length === 0 || draft.text.startsWith("/") || unfinishedSpeaker(draft.text)) return false;
    const spoken = draft.speaker !== null || draft.within !== undefined || draft.text.startsWith("@") ||
      (!draft.blankBefore && scopeSpeakerAt(draft.at) !== null);
    if (!spoken) {
      toast(translate(story, "extras.noSpeaker"));
      return false;
    }
    const active = useActiveLine.getState().line;
    const caret = active && active.index < 0 ? active.start : draft.text.length;
    const {lines} = draftLines(draft, draft.text);
    const first = insertAtDraft(draft, lines);
    useEditor.setState({draft: null, menuOpen: false, speakerMenu: null, picker: null});
    if (first === null) return false;
    const lastLine = first + lines.length - 1;
    const index = blockIndexAtLine(lastLine);
    const block = blocks()[index];
    let sub: number | undefined;
    if (block?.kind === "speaker") {
      const offset = lastLine - lineOfBlock(index);
      sub = Math.max(0, speakerTextRanges(block).findIndex((range) => offset >= range.start && offset <= range.end));
    }
    startEdit(index, {kind: "text", sub}, caret);
    target = {index, sub};
  }
  if (!target) {
    const {editing, focus} = useEditor.getState();
    target = editing?.target.kind === "text" ? {index: editing.index, sub: editing.target.sub} : {index: focus, sub: blocks()[focus]?.kind === "speaker" ? 0 : undefined};
  }
  const who = lineSpeaker(target.index, target.sub);
  if (!who) {
    toast(translate(story, "extras.noSpeaker"));
    return false;
  }
  flushEdits();
  if (useEditor.getState().editing?.index !== target.index) useEditor.setState({anchor: target.index, focus: target.index, editing: null});
  useEditor.setState({extras: {index: target.index, sub: target.sub, kind, nonce: next()}});
  requestScroll(target.index);
  return true;
}

/** Closes the extras picker and gives the keyboard back to the line or the block list. */
export function closeLineExtras(refocus = true) {
  if (useEditor.getState().extras) useEditor.setState({extras: null});
  if (refocus) refocusEditor();
}

/**
 * Sets one option of line `index`/`sub` (undefined removes it) as one undo
 * step. A line of a speaker block, or narration in a block's scope, cannot
 * carry options: it is written as its own `@name[option] text` line and the
 * block re-opens below it when more of it follows. Editing follows the line.
 */
export function setLineOption(index: number, sub: number | undefined, kind: LineOptionKind, value: string | undefined): boolean {
  if (index < 0) {
    // The line being written (an option picked before its text).
    const draft = useEditor.getState().draft;
    if (!draft?.speaker) return false;
    updateDraft({options: withOption(draft.options ?? null, kind, value)});
    return true;
  }
  flushEdits();
  const list = blocks();
  const block = list[index];
  if (!block || !doc) return false;
  breakGroup(doc.path);
  if (block.kind === "dialogue") {
    const nextBlock = withChanges(block, {options: withOption(block.options, kind, value)});
    const written = commitLines(index, nextBlock.lines);
    breakGroup(doc.path);
    return written;
  }
  if (value === undefined || value === "") return false;
  const who = lineSpeaker(index, sub);
  if (!who) return false;
  const {editing} = useEditor.getState();
  const wasEditing = editing?.index === index && editing.target.kind === "text" && (editing.target.sub ?? 0) === (sub ?? 0);
  const active = useActiveLine.getState().line;
  const caret = active && active.index === index && (active.sub ?? 0) === (sub ?? 0) ? active.start : undefined;
  const last = block.kind === "speaker" ? (sub ?? 0) >= block.texts.length - 1 : true;
  const reopen = last && scopeContinues(list, index, doc.facts.speakerOf, who.speaker);
  const split = splitOutLine(block, sub, who.speaker, withOption(null, kind, value), reopen);
  if (!split) return false;
  const line = lineOfBlock(index) + split.offset;
  if (!write(spliceLines(list, index, 1, split.lines))) return false;
  breakGroup(doc.path);
  const moved = blockIndexAtLine(line);
  if (wasEditing) {
    useEditor.setState({anchor: moved, focus: moved, editing: {index: moved, target: {kind: "text"}, caret: caret ?? "end", nonce: next()}, extras: null});
  } else useEditor.setState({anchor: moved, focus: moved, editing: null, extras: null});
  requestScroll(moved);
  return true;
}

/** Folds the `[show]`/`[act]` lines right above dialogue `index` into its options (when equivalent), as one undo step. */
export function mergeIntoLine(index: number): boolean {
  settle();
  const list = blocks();
  const check = checkMerge(list, index, characterResolver());
  if (!check?.ok || !doc) return false;
  breakGroup(doc.path);
  if (!write(applyMerges(list, [check.plan]))) return false;
  const moved = index - check.plan.sources.length;
  useEditor.setState({anchor: moved, focus: moved, editing: null, extras: null});
  requestScroll(moved);
  focusSurface();
  return true;
}

/** The same, started from the `[show]`/`[act]` line itself. */
export function mergeFrom(commandIndex: number): boolean {
  const check = mergeTargetOf(blocks(), commandIndex, characterResolver());
  return check?.ok ? mergeIntoLine(check.plan.index) : false;
}

/** Folds every equivalent `[show]`/`[act]` in the scene into the dialogue below it, as one undo step. */
export function tidyLineOptions() {
  settle();
  const list = blocks();
  if (!doc) return;
  const {plans, blocked} = scanMerges(list, characterResolver());
  if (plans.length === 0) {
    toast(translate(story, blocked.length > 0 ? "merge.tidyNoneBlocked" : "merge.tidyNone", {blocked: blocked.length}));
    return;
  }
  breakGroup(doc.path);
  if (!write(applyMerges(list, plans))) return;
  // The selection stays on the same line (a removed [show]/[act] hands it to its dialogue).
  const {focus} = useEditor.getState();
  const removed = plans.flatMap((plan) => plan.sources);
  const owner = plans.find((plan) => plan.sources.includes(focus))?.index ?? focus;
  const moved = Math.max(0, Math.min(owner - removed.filter((at) => at < owner).length, blocks().length - 1));
  useEditor.setState({anchor: moved, focus: moved, editing: null, extras: null});
  requestScroll(moved);
  const message = translate(story, "merge.tidyDone", {count: plans.length}) +
    (blocked.length > 0 ? translate(story, "merge.tidySkipped", {blocked: blocked.length}) : "");
  toast(message, {action: {label: translate(story, "action.undo"), onClick: () => undo()}});
}

// Inserting from the menu ---------------------------------------------------------------

export type InsertEntry =
  | {type: "narration"}
  | {type: "dialogue"}
  | {type: "speaker"}
  | {type: "label"; name: string}
  | {type: "comment"}
  | {type: "blank"}
  | {type: "if"}
  | {type: "choice"; option: string}
  | {type: "macro"}
  | {type: "credits"}
  | {type: "command"; name: string}
  /** A bare [wait]: the story waits for a click, what is on screen stays. */
  | {type: "waitClick"}
  /** 換表情: `[show 角色 表情]` for a character on stage, asking for the character and then the expression only. */
  | {type: "expression"}
  /** A new list or table variable (`[var 名稱=[]]`), named by the author next. */
  | {type: "collection"; kind: "list" | "table"; name: string}
  /** 顯示提示: a notice in the HUD (the story-data runtime's command, lib/variables/runtime.ts). */
  | {type: "notice"};

/** Commands whose line is written from the Inspector's pickers, not typed in the row. */
export const variableCommands: ReadonlySet<string> = new Set(["var", "set", "add", "list.add", "list.remove", "list.clear"]);

export function insertEntry(entry: InsertEntry) {
  const {draft} = useEditor.getState();
  const base: Draft = draft ?? {at: Math.min(useEditor.getState().focus + 1, blocks().length), speaker: null, text: "", blankBefore: false, nonce: next()};
  const keep = {...base, text: ""};
  if (entry.type === "narration") {
    useEditor.setState({draft: {...keep, speaker: null, nonce: next()}, menuOpen: false, speakerMenu: null});
    return;
  }
  if (entry.type === "dialogue" || entry.type === "speaker") {
    // The line starts with "@" and lists who can speak, as if "@" had been typed.
    useEditor.setState({
      draft: {...keep, ...(entry.type === "speaker" ? {within: undefined} : {}), speaker: null, text: "@", caret: 1, nonce: next()},
      menuOpen: false,
      speakerMenu: entry.type === "speaker" ? "speakerBlock" : "draft",
      speakerActive: 0,
    });
    return;
  }
  const target = {...keep, within: undefined, speaker: null};
  const insertWithin = draft?.within ? draft : null;
  let lines: string[];
  let edit: EditTarget | null = null;
  let caret: Editing["caret"] | undefined;
  let only: readonly string[] | undefined;
  switch (entry.type) {
    case "label":
      lines = [`*${entry.name}`];
      edit = {kind: "label"};
      caret = "all";
      break;
    case "comment":
      lines = [";"];
      edit = {kind: "comment"};
      break;
    case "blank":
      lines = [""];
      break;
    case "if":
      lines = ["[if]", "[endif]"];
      edit = {kind: "param", param: "condition"};
      break;
    case "choice": {
      // Inside an option's lines the new choice is nested: its lines take that depth.
      const depth = depthBefore(blocks(), insertWithin ? insertWithin.within!.index + 1 : insertionPoint(blocks(), target.at));
      const indent = indentAtDepth(depth);
      lines = [`${indent}[choice]`, `${indent}${formatChoiceOption({text: entry.option, target: "", condition: null})}`, `${indent}[endchoice]`];
      edit = {kind: "option", field: "text"};
      caret = "all";
      break;
    }
    case "macro": {
      // A new custom command, named in the interface language; the inspector renames it and adds its fields, and its first line is being written.
      const base = translate(story, "macro.newName");
      let name = base;
      for (let number = 2; commandSpec(name); number += 1) name = `${base}${number}`;
      lines = [`[macro ${name}]`, "[endmacro]"];
      edit = null;
      break;
    }
    case "credits":
      lines = ["[credits]", "# Staff", "[endcredits]"];
      edit = {kind: "body"};
      break;
    case "waitClick":
      lines = ["[wait]"];
      break;
    case "expression":
      lines = ["[show]"];
      edit = {kind: "param", param: "character"};
      only = expressionChangeStops;
      break;
    case "notice":
      // The runtime that shows it is written into the project now, so the command is known by the time the text is typed.
      syncStoryData(true);
      lines = [`[${noticeCommand} text=""]`];
      break;
    case "collection":
      lines = [`[var ${entry.name}=${entry.kind === "list" ? "[]" : "{}"}]`];
      edit = {kind: "param", param: "name"};
      break;
    case "command": {
      const spec = commandSpec(entry.name);
      const template = spec?.template?.trim();
      lines = [`[${template && !template.includes("=") ? template : entry.name}]`];
      // `[auto on]` comes with its mode written: editing starts after it.
      const filled = entry.name === "auto" ? ["mode"] : [];
      if (spec) edit = stopTarget(firstStop(paramStops(spec, (name) => filled.includes(name)), filled));
      // Variables are changed in words in the Inspector (VariableFields.tsx), never by typing name=value.
      if (variableCommands.has(entry.name)) edit = null;
      // Map select's [map.open] in a project with no map yet: the row stays, and its Inspector makes one from a picture.
      if (spec?.extension && entry.name === mapOpenCommand && !useProject.getState().files.some((file) => file.path.toLowerCase().endsWith(".map.json"))) edit = null;
      break;
    }
  }
  const first = insertWithin ? insertAtDraft(insertWithin, lines) : insertAtDraft({...target, at: insertionPoint(blocks(), target.at)}, [...(target.blankBefore ? [""] : []), ...lines]);
  useEditor.setState({draft: null, menuOpen: false});
  if (first === null) return;
  const line = first + (!insertWithin && target.blankBefore ? 1 : 0);
  const head = blockIndexAtLine(line);
  // A new choice: editing starts in its first option, and leaving it untouched takes the choice out again.
  const index = entry.type === "choice" ? head + 1 : head;
  // A command that cannot run without its parameters is taken back out if
  // the author leaves it untouched (see dropUnfinished).
  const name = entry.type === "command" ? entry.name : entry.type === "if" ? "if" : entry.type === "choice" ? "choice" : entry.type === "expression" ? "show" : null;
  unfinished = name !== null && edit !== null && (name === "choice" || needsParams(name)) ? {index: head, edit: index, lines} : null;
  if (edit) startEdit(index, edit, caret, true, undefined, only);
  else if (entry.type === "command" && variableCommands.has(entry.name)) {
    // A variable line is filled in the Inspector: the row stays selected and its first picker takes the focus.
    useEditor.setState({anchor: index, focus: index, editing: null});
    requestScroll(index);
    requestAnimationFrame(() => requestAnimationFrame(() => (document.querySelector("[data-variable-fields] button, [data-variable-fields] input") as HTMLElement | null)?.focus()));
  } else {
    useEditor.setState({anchor: index, focus: index, editing: null});
    requestScroll(index);
    newDraftAt(index + 1);
  }
}

/**
 * Inserts finished lines (a library snippet) after the focused line, or at
 * the open draft, as one undo step, and selects them. Returns the scene's
 * path, or null when no scene is open in the Story editor.
 */
export function insertSnippet(lines: string[]): string | null {
  if (!doc || lines.length === 0) return null;
  flushEdits();
  const {draft} = useEditor.getState();
  const base: Draft = draft && !draft.within ? draft : {at: Math.min(useEditor.getState().focus + 1, blocks().length), speaker: null, text: "", blankBefore: false, nonce: next()};
  const first = insertAtDraft({...base, within: undefined, speaker: null, text: ""}, lines);
  useEditor.setState({draft: null, menuOpen: false});
  if (first === null) return null;
  const start = blockIndexAtLine(first);
  const end = blockIndexAtLine(first + lines.length - 1);
  useEditor.setState({anchor: start, focus: end, editing: null});
  requestScroll(start);
  return doc.path;
}

/** The scene the Story editor has open (its path and text as the editor knows it), or null. */
export function boundStory(): {path: string; text: string} | null {
  return doc ? {path: doc.path, text: doc.text} : null;
}

// Unfinished inserts ------------------------------------------------------------------

/** The lines of a command just inserted from the menu, while it is still being filled in. */
let unfinished: {index: number; edit: number; lines: string[]} | null = null;

function needsParams(name: string): boolean {
  // A [call] or [jump] with nowhere to go is no line either (Escape on its picker leaves nothing behind).
  if (name === "var" || name === "set" || name === "if" || name === "call" || name === "jump") return true;
  return commandSpec(name)?.params.some((param) => param.required) ?? false;
}

/**
 * Leaving a command inserted from the "/" menu without writing anything into
 * it (`[var ]`, `[bg]`, `[if]`...[endif]) removes it again: an empty command
 * is not a line to keep, and it would only fail the build.
 */
function dropUnfinished() {
  const pending = unfinished;
  unfinished = null;
  if (!pending || !doc) return;
  const list = blocks();
  const start = pending.index;
  const lines = blockLines(list, start, Math.min(list.length - 1, start + pending.lines.length - 1));
  if (lines.length !== pending.lines.length || lines.some((line, at) => line !== pending.lines[at])) return;
  const count = blockIndexAtLine(lineOfBlock(start) + lines.length - 1) - start + 1;
  if (!write(spliceLines(list, start, count, null))) return;
  // Everything after the removed lines moves up.
  const shift = (index: number) => (index > start ? Math.max(start, index - count) : index);
  useEditor.setState((state) => ({
    anchor: Math.max(0, Math.min(shift(state.anchor), blocks().length - 1)),
    focus: Math.max(0, Math.min(shift(state.focus), blocks().length - 1)),
    editing: state.editing && state.editing.index > start ? {...state.editing, index: shift(state.editing.index), nonce: next()} : state.editing,
    draft: state.draft ? {
      ...state.draft,
      at: state.draft.at > start ? state.draft.at - count : state.draft.at,
      within: state.draft.within && state.draft.within.index > start ? {...state.draft.within, index: state.draft.within.index - count} : state.draft.within,
      nonce: next(),
    } : null,
  }));
}

/**
 * Escape on a command just inserted from the menu while it still lacks what
 * it needs (a [show] with no one to show, 換表情 with no expression yet): the
 * author gave up on it, so it is taken out again rather than left as a stub
 * (Ctrl+Z brings it back). A click elsewhere keeps it, to finish in the
 * Inspector. True when it was taken out.
 */
export function abandonUnfinished(index: number): boolean {
  const pending = unfinished;
  if (!pending || pending.edit !== index || pending.lines.length !== 1 || !doc) return false;
  flushEdits();
  const list = blocks();
  const block = list[pending.index];
  if (block?.kind !== "command") return false;
  const spec = commandSpec(block.name);
  if (!spec) return false;
  const only = useEditor.getState().editing?.only;
  if (missingParams(spec, (name) => readParam(block, name) !== undefined, only).length === 0) return false;
  unfinished = null;
  if (!write(spliceLines(list, pending.index, 1, null))) return false;
  const above = Math.max(0, Math.min(pending.index - 1, blocks().length - 1));
  useEditor.setState({anchor: above, focus: above, editing: null, picker: null});
  return true;
}

// Editing moved off the inserted command (Enter, Escape, a click elsewhere):
// drop it if nothing was written into it. Checked after the action finishes.
useEditor.subscribe((state, previous) => {
  if (!unfinished || state.editing === previous.editing) return;
  if (state.editing?.index === unfinished.edit && state.editing.fresh) return;
  queueMicrotask(dropUnfinished);
});

// A choice option the Studio added (Enter after the last option, "Add option") and the author
// left unwritten (no text of its own, no target, no condition) is removed once the author leaves
// that choice: another row is selected or edited. Focus in its details panel, a picker or another
// window keeps it (lib/story/option-exit.ts).
let addedOptionIn: {path: string; index: number} | null = null;

/** The placeholder text a new option starts with, in either language. */
export const optionPlaceholders = [story.zh["insert.newOption"], story.en["insert.newOption"]];

export function noteAddedOption(index: number) {
  if (doc) addedOptionIn = {path: doc.path, index};
}

function sweepAddedOptions() {
  const pending = addedOptionIn;
  if (!pending) return;
  if (!doc || doc.path !== pending.path) {
    addedOptionIn = null;
    return;
  }
  const {focus, editing} = useEditor.getState();
  if (editing ? editing.index === pending.index : focus === pending.index) return;
  addedOptionIn = null;
  const list = doc.model.blocks;
  const block = list[pending.index];
  if (block?.kind !== "option" || !block.option || !isUnwrittenOption(block.option, optionPlaceholders)) return;
  const [from, to] = bodyRange(list, pending.index);
  if (to > from || optionRowsOf(list, pending.index).length <= 1) return;
  commitLines(pending.index, []);
}

useEditor.subscribe((state, previous) => {
  if (!addedOptionIn || (state.focus === previous.focus && state.editing?.index === previous.editing?.index && state.path === previous.path)) return;
  queueMicrotask(sweepAddedOptions);
});

// Quick fixes ----------------------------------------------------------------------------

/**
 * Declares a variable for a line that uses it: after the scene's other
 * `[var]` lines above that line, else at the top of the scene (after its
 * opening comments), where declarations are easy to find.
 */
export function declareVariable(name: string, value: string, usedAt: number): boolean {
  settle();
  const list = blocks();
  let at = -1;
  for (let index = 0; index < Math.min(usedAt, list.length); index += 1) {
    const block = list[index]!;
    if (block.kind === "command" && block.name === "var" && (doc?.facts.depthOf.get(block.id) ?? 0) === 0) at = index + 1;
  }
  if (at < 0) {
    at = 0;
    while (at < list.length && (list[at]!.kind === "comment" || list[at]!.kind === "blank")) at += 1;
    // Keep the blank line that separates the opening comments from the story.
    while (at > 0 && list[at - 1]!.kind === "blank") at -= 1;
  }
  const nextBlocks = list.slice();
  nextBlocks.splice(at, 0, ...spliceLines([], 0, 0, [`[var ${name}=${value}]`]));
  if (!write(nextBlocks, `declare:${name}`)) return false;
  const {focus, anchor} = useEditor.getState();
  useEditor.setState({focus: focus >= at ? focus + 1 : focus, anchor: anchor >= at ? anchor + 1 : anchor, editing: null});
  return true;
}

/** Inserts `lines` before row `at`, keeping the selection on the same rows. */
function insertRows(at: number, lines: readonly string[]): boolean {
  const list = blocks();
  const added = spliceLines([], 0, 0, [...lines]);
  const nextBlocks = list.slice();
  nextBlocks.splice(at, 0, ...added);
  if (!write(nextBlocks)) return false;
  const {focus, anchor, editing, draft} = useEditor.getState();
  const shift = (row: number) => (row >= at ? row + added.length : row);
  useEditor.setState({
    focus: shift(focus), anchor: shift(anchor), editing: editing ? {...editing, index: shift(editing.index)} : null,
    // A line still being written (not in the document yet) stays where it is in the text.
    ...(draft ? {draft: {...draft, at: draft.at >= at ? draft.at + added.length : draft.at,
      ...(draft.within ? {within: {...draft.within, index: shift(draft.within.index)}} : {})}} : {}),
  });
  return true;
}

/**
 * Creates a variable for the row being edited ("新增變數" in a picker): a
 * `[local]` of the subroutine `row` is in when `local`, else a game variable
 * with the scene's other declarations (lib/story/create-in-picker.ts).
 * Call it inside asOneStep, after the action that uses the name.
 */
export function createVariable(row: number, variable: {name: string; type: NewVariableType; value?: string; local?: boolean; profile?: boolean}): boolean {
  const plan = planVariable(blocks(), row, variable);
  return insertRows(plan.at, [plan.line]);
}

/**
 * A text change and the declaration of the variable it uses, as one undo
 * step ("新增變數" in the line editor's value and condition pickers): typing
 * still waiting is written first as its own step, then `change` (which must
 * write the line now), then the declaration.
 */
export function withNewVariable(row: number, variable: {name: string; type: NewVariableType; value?: string; local?: boolean; profile?: boolean}, change: () => void): void {
  flushEdits();
  asOneStep(() => {
    change();
    createVariable(row, variable);
  });
}

/** Creates a subroutine at the end of the scene ("新增副程式" in the call picker); inside asOneStep, after the [call] names it. */
export function createSubroutine(subroutine: {name: string; params: {name: string; type: NewVariableType; value?: string}[]}): boolean {
  const plan = planSubroutine(blocks(), subroutine);
  return insertRows(plan.at, plan.lines);
}

/** Removes one block (a quick fix for a line that cannot be repaired). */
/**
 * Inserts whole lines before row `at` (at the end when `at` is the row count)
 * as one undo step, and selects the first of them; what a pack's editor
 * writes into the Story (a phone message, a reply choice, an unlock).
 */
export function insertLinesAt(at: number, lines: readonly string[], options: {select?: boolean} = {}): boolean {
  settle();
  const list = blocks();
  if (!doc || lines.length === 0 || at < 0 || at > list.length) return false;
  if (!write(spliceLines(list, at, 0, [...lines]))) return false;
  if (options.select !== false) {
    useEditor.setState({anchor: at, focus: at, editing: null});
    requestScroll(at);
  }
  return true;
}

export function removeBlock(index: number): boolean {
  settle();
  const list = blocks();
  if (!list[index]) return false;
  if (!write(spliceLines(list, index, 1, null))) return false;
  const count = blocks().length;
  useEditor.setState((state) => ({
    focus: Math.max(0, Math.min(state.focus > index ? state.focus - 1 : state.focus, count - 1)),
    anchor: Math.max(0, Math.min(state.anchor > index ? state.anchor - 1 : state.anchor, count - 1)),
    editing: null,
  }));
  return true;
}

// Block operations --------------------------------------------------------------------

/** The selection widened to whole units: a choice with its options, an option with its lines (lib/story/choice-edit.ts). */
export function unitRange(): [number, number] {
  const [first, last] = selectionRange();
  const units = widenToUnits(blocks(), first, last);
  return units ? [units.first, units.last] : [first, last];
}

/** Says in one line why a block-mode edit was not made. */
function refusalNote(reason: RowsRefusal) {
  if (reason === "nothing") return;
  if (reason === "unclosed") {
    const line = closingLineAt(blocks(), useEditor.getState().focus);
    toast(translate(story, "guard.unclosed"), line ? {action: {label: translate(story, "guard.closeHere", {line: line.trim()}), onClick: () => closeOpenBlockHere()}} : undefined);
    return;
  }
  toast(translate(story, `guard.${reason}`));
}

/** Closes the innermost choice, [if] or loop left open, right after the selected row. */
export function closeOpenBlockHere(): boolean {
  settle();
  const list = blocks();
  const row = Math.max(0, Math.min(useEditor.getState().focus, list.length - 1));
  const line = closingLineAt(list, row);
  if (!line) return false;
  if (!write(spliceLines(list, row + 1, 0, [line]), "closeBlock")) return false;
  useEditor.setState({anchor: row + 1, focus: row + 1, editing: null});
  requestScroll(row + 1);
  return true;
}

/** Ends a choice left open ("選項沒有結束"): its [endchoice] after the last option's lines (one undoable step). */
export function closeChoiceAt(headRow: number): boolean {
  const list = blocks();
  const options = optionRowsOf(list, headRow);
  const last = options.at(-1);
  const row = last === undefined ? headRow : Math.max(last, bodyRange(list, last)[1] - 1);
  useEditor.setState({anchor: row, focus: row});
  return closeOpenBlockHere();
}

/**
 * Writes a rows edit when it keeps the story (lib/story/edit-guard.ts: no
 * line changes speaker, branch, block or subroutine unless the edit moves
 * it there; no structural problem appears), as one undo step, and selects
 * the rows it wrote where they are now. A one-line note otherwise.
 */
function writeRows(edit: RowsEdit | null, kind: EditKind, group?: string, pastedSpeakers?: readonly (string | null | undefined)[], pastedText?: string): {first: number; last: number} | null {
  if (!edit || !doc) return null;
  const settled = settleRowsEdit(doc.model, edit, kind, pastedSpeakers ? {pastedSpeakers} : {});
  if ("refused" in settled) {
    refusalNote(settled.refused);
    return null;
  }
  const path = doc.path;
  if (!writeText(settled.text, group)) return null;
  if (settled.origins) noteRowsEdit(path, settled.origins, settled.moved);
  if (kind === "paste" && settled.origins && pastedText !== undefined) {
    // Lines cut from this scene and pasted back are the same lines (their save identities stay).
    notePaste(path, pastedText, settled.origins.flatMap((origin, line) => (origin < 0 ? [line] : [])));
  }
  const count = blocks().length;
  const first = settled.lines ? blockIndexAtLine(settled.lines[0]) : Math.max(0, Math.min(edit.first, count - 1));
  const last = settled.lines ? blockIndexAtLine(settled.lines[1]) : first;
  if (settled.joined) {
    toast(translate(story, "guard.joined", {speaker: settled.joined.speaker.replace(/^"|"$/gu, ""), count: settled.joined.count}), {
      action: {label: translate(story, "action.undo"), onClick: () => undo()},
    });
  }
  if (settled.clearedDefault) toast(translate(story, "guard.clearedDefault"));
  return {first: Math.max(0, first), last: Math.max(0, last)};
}

/**
 * Replaces rows `[first, last]` with one line (a custom command's call, "存成自訂指令…"):
 * one undo step, checked like a paste (lib/story/edit-guard.ts). The rows it
 * replaced keep their indentation's depth.
 */
export function replaceRowsWithLine(first: number, last: number, line: string): boolean {
  settle();
  const list = blocks();
  if (!doc || first < 0 || last < first || last >= list.length) return false;
  const indent = /^[ 	]*/u.exec(list[first]!.lines[0] ?? "")?.[0] ?? "";
  const [row] = spliceLines([], 0, 0, [`${indent}${line}`]);
  const next = [...list.slice(0, first), row!, ...list.slice(last + 1)];
  const done = writeRows({blocks: next, first, last: first}, "paste", `macro:${first}`);
  if (!done) return false;
  useEditor.setState({anchor: done.first, focus: done.first, editing: null});
  requestScroll(done.first);
  return true;
}

/** Rows `[first, last]` with blank rows at either end left out. */
function trimmedSelection(list: readonly StoryBlock[], first: number, last: number): [number, number] {
  let from = first;
  let to = last;
  while (from <= to && list[from]?.kind === "blank") from += 1;
  while (to >= from && list[to]?.kind === "blank") to -= 1;
  return [from, to];
}

/** Deletes the selection; a choice, [if] or loop goes whole only when asked for by name (deleteWholeUnit). */
export function deleteSelection() {
  settle();
  const [first, last] = selectionRange();
  if (last < first || !doc) return;
  const list = blocks();
  const [from, to] = trimmedSelection(list, first, last);
  const marker = idsMarkerIndex(list);
  if (marker >= first && marker <= last) {
    toast(translate(story, "guard.idsMarker"));
    return;
  }
  if (from > to) {
    // Only blank lines: they go as they are.
    deleteRows(first, last);
    return;
  }
  const units = widenToUnits(list, from, to);
  if (!units) return;
  // A [choice], [endchoice], [if], [else] or end line alone: the whole block would go. Only when asked for by name, with its count.
  const whole = wholeBlockDelete(list, first, last, units);
  if (whole) {
    toast(translate(story, "guard.wholeBlock", {count: whole.lines}), {
      action: {label: translate(story, "guard.deleteWhole", {count: whole.lines}), onClick: () => deleteWholeUnit(whole.first, whole.last)},
    });
    return;
  }
  deleteRows(first, last);
}

/** Deletes rows `[first, last]` (whole units), with Undo in the note. */
function deleteRows(first: number, last: number): boolean {
  const list = blocks();
  const edit = deleteUnits(list, first, last);
  const units = widenToUnits(list, first, last) ?? {first, last};
  if (!edit) return false;
  const lines = Math.max(1, blockLines(list, units.first, units.last).filter((line) => line.trim() !== "").length);
  const done = writeRows(edit, "delete");
  if (!done) return false;
  const remaining = blocks().length;
  const index = Math.max(0, Math.min(units.first, remaining - 1));
  useEditor.setState({anchor: index, focus: index, editing: null});
  requestScroll(index);
  focusSurface();
  toast(translate(story, "action.deleted", {count: lines}), {
    action: {label: translate(story, "action.undo"), onClick: () => undo()},
  });
  return true;
}

/** "Delete the whole choice" (or [if], loop): the unit at rows `[first, last]` with every line in it. */
export function deleteWholeUnit(first: number, last: number): boolean {
  settle();
  return deleteRows(first, last);
}

export function moveSelection(delta: -1 | 1) {
  settle();
  const [first, last] = selectionRange();
  const done = writeRows(moveUnits(blocks(), first, last, delta), "move", `move:${doc?.path}`);
  if (!done) return;
  // Select the rows moved by where their lines are now (they may have been rewritten or joined others).
  expandToShow(done.first);
  useEditor.setState({anchor: done.first, focus: done.last, editing: null});
  requestScroll(done.last);
}

/** Whether the selected lines can move to the previous (-1) or next (1) option of their choice. */
export function canMoveToOption(delta: -1 | 1): boolean {
  const [first, last] = selectionRange();
  return neighbourOption(blocks(), first, last, delta) !== null;
}

/** "Move to the previous / next option": the selected lines go to the end of the previous option's lines, or the start of the next one's. */
export function moveSelectionToOption(delta: -1 | 1) {
  settle();
  const [first, last] = selectionRange();
  const done = writeRows(moveUnitsToOption(blocks(), first, last, delta), "move", `moveToOption:${doc?.path}`);
  if (!done) return;
  expandToShow(done.first);
  useEditor.setState({anchor: done.first, focus: done.last, editing: null});
  requestScroll(done.last);
}

export function duplicateSelection() {
  settle();
  const [first, last] = selectionRange();
  if (last < first) return;
  const marker = idsMarkerIndex(blocks());
  if (marker >= first && marker <= last) {
    toast(translate(story, "guard.idsMarker"));
    return;
  }
  const done = writeRows(duplicateUnits(blocks(), first, last), "duplicate");
  if (!done) return;
  useEditor.setState({anchor: done.first, focus: done.last, editing: null});
  requestScroll(done.last);
}

export function toggleCommentSelection() {
  settle();
  const [first, last] = unitRange();
  if (last < first) return;
  const list = blocks();
  const lines = blockLines(list, first, last);
  const startLine = lineOfBlock(first);
  if (!write(spliceLines(list, first, last - first + 1, toggleCommentLines(lines)))) return;
  selectLines(startLine, startLine + lines.length - 1);
}

let internalClipboard = "";
/** Who says each line copied (lib/story/edit-guard.ts), so pasting them elsewhere keeps their speakers. */
let internalSpeakers: (string | null | undefined)[] | null = null;

export function selectionText(): string {
  const [first, last] = unitRange();
  if (last < first || !doc) return "";
  return blockLines(blocks(), first, last).join(doc.model.eol);
}

export function copySelection(cut = false) {
  flushEdits();
  const text = selectionText();
  if (!text) return;
  internalClipboard = text;
  const [first, last] = unitRange();
  const starts = lineStarts(blocks());
  internalSpeakers = storyShape(blocks()).lines.slice(starts[first] ?? 0, starts[last + 1] ?? 0).map((line) => line.speaker);
  void navigator.clipboard?.writeText(text).catch(() => undefined);
  if (cut && doc) {
    // A paste of these lines back into this scene keeps their save identities (lib/story/identity-moves.ts).
    const lines = textToLines(text);
    noteCut(doc.path, starts[first] ?? 0, (starts[first] ?? 0) + lines.length - 1, lines.join("\n"));
  }
  if (cut) deleteSelection();
  else toast(translate(story, "action.copied", {count: last - first + 1}));
}

/** Inserts pasted Story text after the selection (or at the draft); inside a choice it lands where lines may go. */
export function pasteText(text: string) {
  flushEdits();
  const lines = textToLines(text);
  if (lines.length === 0 || !doc) return;
  const {draft} = useEditor.getState();
  let at: number;
  if (draft && draft.text.trim().length === 0 && !draft.within) {
    at = draft.at;
    useEditor.setState({draft: null, menuOpen: false});
  } else {
    if (draft) commitDraft("none");
    const [, last] = unitRange();
    at = blocks().length === 0 ? 0 : last + 1;
  }
  const same = internalSpeakers && textToLines(internalClipboard).join("\n") === lines.join("\n") ? internalSpeakers : undefined;
  const edit = writeRows(pasteRows(blocks(), at, lines), "paste", undefined, same, lines.join("\n"));
  if (!edit) return;
  useEditor.setState({anchor: edit.first, focus: edit.last, editing: null});
  requestScroll(edit.last);
  focusSurface();
  toast(translate(story, "action.pasted", {count: lines.length}));
}

export async function pasteFromClipboard() {
  let text = "";
  try {
    text = (await navigator.clipboard?.readText()) ?? "";
  } catch {
    text = internalClipboard;
  }
  if (text) pasteText(text);
}

// Undo -------------------------------------------------------------------------------------

function restore(state: {anchor: number; focus: number} | undefined) {
  const path = doc?.path;
  const text = path ? useProject.getState().documents[path]?.text ?? null : null;
  bindDoc(path ?? null, text);
  const count = blocks().length;
  const focus = Math.max(0, Math.min(state?.focus ?? useEditor.getState().focus, count - 1));
  const anchor = Math.max(0, Math.min(state?.anchor ?? focus, count - 1));
  useEditor.setState({anchor, focus, editing: null, draft: null, menuOpen: false});
  requestScroll(focus);
}

/** Scene deletions from the navigator: their own history, undone by the same keys. */
export const storySceneHistory = "story";
let sceneUndoneAt = 0;
let lastTextUndo = 0;

export function undo() {
  flushEdits();
  closeDraft();
  // Whichever came last: an edit of this scene, or deleting a scene.
  if (canUndoEdit(storySceneHistory) && undoStepAt(storySceneHistory) > textUndoAt(doc?.path)) {
    sceneUndoneAt = Date.now();
    void undoEdit(storySceneHistory);
    return;
  }
  if (!doc) return;
  const entry = historyUndo<{anchor: number; focus: number}>(doc.path, doc.text, selectionState());
  lastTextUndo = Date.now();
  if (!entry) {
    // Another workspace may have made the last change.
    if (!suggestUndoElsewhere("story")) toast(translate(story, "action.nothingToUndo"));
    return;
  }
  restore(entry.state);
  focusSurface();
}

export function redo() {
  flushEdits();
  closeDraft();
  if (canRedoEdit(storySceneHistory) && (!doc || !canRedo(doc.path) || sceneUndoneAt > lastTextUndo)) {
    sceneUndoneAt = 0;
    void redoEdit(storySceneHistory);
    return;
  }
  if (!doc) return;
  const entry = historyRedo<{anchor: number; focus: number}>(doc.path, doc.text, selectionState());
  if (entry) restore(entry.state);
  focusSurface();
}

/** Undo and Redo apply: a scene is open, or a scene deletion can be undone without one. */
export function canUndoStory(): boolean {
  return doc !== null || canUndoEdit(storySceneHistory);
}

export function canRedoStory(): boolean {
  return doc !== null || canRedoEdit(storySceneHistory);
}

// Navigation helpers ------------------------------------------------------------------

/** Selects the block at a 1-based source line. */
export function revealLine(line: number, options: {edit?: boolean} = {}) {
  if (!doc) return;
  const index = blockIndexAtLine(line - 1);
  if (index < 0) return;
  if (useEditor.getState().mode === "source") {
    useEditor.setState({sourceReveal: {line, nonce: next()}, anchor: index, focus: index});
    return;
  }
  if (options.edit && blocks()[index]?.kind === "command") {
    select(index, {align: "center"});
    startEdit(index);
    return;
  }
  if (options.edit && isTextBlock(blocks()[index])) {
    const block = blocks()[index]!;
    if (block.kind === "speaker") {
      const offset = line - 1 - lineOfBlock(index);
      const sub = speakerTextRanges(block).findIndex((range) => offset >= range.start && offset <= range.end);
      startEdit(index, {kind: "text", sub: Math.max(0, sub)});
    } else startEdit(index);
    return;
  }
  select(index, {align: "center"});
  focusSurface();
}

export function revealLabel(name: string) {
  const label = doc?.facts.labels.find((item) => item.name === name);
  if (label) revealLine(label.line);
}

// Blocks or source: each project reopens in the mode it was left in.
const modeKey = (root: string) => `prismatix.story.mode:${root.replaceAll("\\", "/").toLowerCase()}`;

/** The mode `root` was last left in (blocks when never switched). */
export function storedMode(root: string | null): "blocks" | "source" {
  if (!root) return "blocks";
  try {
    return localStorage.getItem(modeKey(root)) === "source" ? "source" : "blocks";
  } catch {
    return "blocks";
  }
}

/** Opens the project in the mode it was left in (StoryWorkspace, once per project). */
export function restoreMode(root: string | null) {
  const mode = storedMode(root);
  if (useEditor.getState().mode !== mode) useEditor.setState({mode, editing: null});
}

export function setMode(mode: "blocks" | "source") {
  flushEdits();
  closeDraft();
  const state = useEditor.getState();
  if (state.mode === mode) return;
  const root = useProject.getState().root;
  if (root) {
    try {
      localStorage.setItem(modeKey(root), mode);
    } catch {
      // Only a convenience.
    }
  }
  if (mode === "source") {
    const focus = blocks()[state.focus];
    const line = focus ? (doc?.facts.lineOf.get(focus.id) ?? 1) : 1;
    useEditor.setState({mode, editing: null, sourceReveal: {line, nonce: next()}});
  } else {
    useEditor.setState({mode, editing: null});
    requestScroll(state.focus, "center");
    focusSurface();
  }
}

export function resetForPath(path: string | null) {
  const state = useEditor.getState();
  if (state.path === path) return;
  unfinished = null;
  placedPath = null;
  useEditor.setState({path, anchor: 0, focus: 0, editing: null, draft: null, menuOpen: false, picker: null, extras: null, scroll: null});
}

// Where a scene opens: the line last worked on (and the scroll), else the first dialogue line. ----

let placedPath: string | null = null;

/** A scene just created: when it opens, writing starts at once (before its closing jump to the next scene). */
let writeOnOpen: string | null = null;

export function writeWhenOpened(path: string) {
  writeOnOpen = path;
}

/** Where a new line of a scene goes when nothing is chosen: before the jump or [end] that closes it, else at the end. */
function writingPlace(list: readonly StoryBlock[]): number {
  let at = list.length;
  while (at > 0 && (list[at - 1]!.kind === "blank")) at -= 1;
  const last = list[at - 1];
  if (last?.kind === "command" && (last.name === "jump" || last.name === "end") && (choiceStructure(list).owner[at - 1] ?? -1) < 0) return at - 1;
  return list.length;
}

function readStoredPlace(path: string): SavedPlace | null {
  try {
    return readPlace(localStorage.getItem(placeKey(path)));
  } catch {
    return null;
  }
}

/** Once per opened scene, after its text is bound: selects the opening line and scrolls to where the author was. */
export function placeOpenedScene(path: string): {focus: number; top: number} | null {
  if (!doc || doc.path !== path) return null;
  if (useEditor.getState().path !== path) resetForPath(path);
  if (placedPath === path) return null;
  placedPath = path;
  // A line asked for before the scene opened (the import report's "Go there") wins over the remembered place.
  const asked = takeRevealOnOpen(path);
  if (asked !== null) {
    const index = Math.max(0, blockIndexAtLine(asked - 1));
    useEditor.setState({anchor: index, focus: index});
    return {focus: index, top: Math.max(0, index - 3)};
  }
  const saved = readStoredPlace(path);
  // Found again by its text when the file was edited elsewhere (lib/story/layout.ts resolvePlace).
  const focus = initialBlock(doc.model.blocks, doc.starts, saved);
  useEditor.setState({anchor: focus, focus});
  if (writeOnOpen === path) {
    writeOnOpen = null;
    const at = writingPlace(doc.model.blocks);
    requestAnimationFrame(() => newDraftAt(at));
    return {focus: Math.max(0, at - 1), top: 0};
  }
  // A scene opened for the first time starts at its top (the first dialogue line is near it); the view keeps
  // the same offset above the line, which may have moved.
  const moved = saved ? (doc.starts[focus] ?? 0) + 1 - saved.line : 0;
  const top = saved ? Math.min(blockOfLine(doc.starts, Math.max(1, saved.top + moved)), doc.model.blocks.length - 1) : 0;
  return {focus, top};
}

/** Source mode: remembers the cursor's line (Story reopens there, in either mode). */
export function rememberSourcePlace(path: string, line: number, top: number) {
  if (!doc || doc.path !== path) return;
  const index = blockIndexAtLine(line - 1);
  try {
    localStorage.setItem(placeKey(path), JSON.stringify({line, top: Math.max(1, top), ...(index >= 0 ? placeAnchor(doc.model.blocks, index) : {})} satisfies SavedPlace));
  } catch {
    // Only a convenience.
  }
}

/** The line Story last left `path` at (1-based), for source mode. */
export function storedLine(path: string): number | null {
  return readStoredPlace(path)?.line ?? null;
}

/** Remembers the focused line and the first line in view (Story reopens there). */
export function rememberPlace(path: string, focus: number, topBlock: number) {
  if (!doc || doc.path !== path || placedPath !== path) return;
  const line = (doc.starts[focus] ?? 0) + 1;
  const top = (doc.starts[Math.max(0, topBlock)] ?? 0) + 1;
  try {
    localStorage.setItem(placeKey(path), JSON.stringify({line, top, ...placeAnchor(doc.model.blocks, focus)} satisfies SavedPlace));
  } catch {
    // Only a convenience.
  }
}

/** Gives keyboard focus back to the line being written or edited. */
export function refocusEditor() {
  const {draft, editing} = useEditor.getState();
  if (draft) useEditor.setState({draft: {...draft, nonce: next()}});
  else if (editing) useEditor.setState({editing: {...editing, nonce: next()}});
  else focusSurface();
}

/**
 * "+ New label" in a choice option's target: the label after the choice with
 * a placeholder line and a jump back, the option pointing at it, all as one
 * undo step; then the placeholder line is selected for writing over
 * (lib/story/new-label.ts).
 */
export function newLabelForOption(row: number, typed: string, placeholder: string): boolean {
  if (!doc || !typed.trim()) return false;
  const plan = planNewLabel(doc.model, row, typed, placeholder, {names: generatedLabelNames()});
  if (!plan) return false;
  useEditor.setState({editing: null, picker: null, extras: null});
  if (!writeText(plan.text)) return false;
  requestAnimationFrame(() => {
    const index = blockIndexAtLine(plan.focusLine - 1);
    if (index < 0) return;
    useEditor.setState({anchor: index, focus: index});
    startEdit(index, {kind: "text"}, "all");
  });
  return true;
}

/**
 * "排版" (Format): the scene in `prismatix format`'s layout, each option's
 * lines two spaces under it, as one undo step. Only leading whitespace
 * changes; save identities and the compiled game do not.
 */
export function formatScene(): boolean {
  flushEdits();
  if (!doc) return false;
  if (useEditor.getState().mode === "source") {
    const changed = formatOpenStory();
    toast(translate(story, changed ? "action.formatted" : "action.alreadyFormatted"));
    return changed;
  }
  const formatted = formatStory(doc.text);
  if (formatted === doc.text) {
    toast(translate(story, "action.alreadyFormatted"));
    return false;
  }
  const done = writeText(formatted, "format");
  if (done) toast(translate(story, "action.formatted"));
  return done;
}

/** Replaces the whole text (find/replace, source edits) with undo. */
export function writeText(next: string, group?: string): boolean {
  if (!doc) return false;
  const path = doc.path;
  if (!writeWithHistory(path, next, {group, state: selectionState()})) return false;
  noteStoryEdited(path);
  bindDoc(path, next);
  return true;
}

/** Names for labels the Studio adds (where branches rejoin), in the interface language. */
function generatedLabelNames(): {rejoin: string; continue: string; end: string} {
  return {
    rejoin: translate(story, "choice.rejoinLabel"),
    continue: translate(story, "choice.continueLabel"),
    end: translate(story, "choice.endLabel"),
  };
}

// Choices and their branches ---------------------------------------------------------------------

/**
 * A key for option row `row` that survives edits elsewhere (row ids change
 * whenever the choice is read again): its text and which of the options with
 * that text it is.
 */
export function optionKey(list: readonly StoryBlock[], row: number): string {
  const block = list[row];
  const text = block?.kind === "option" ? block.option?.text ?? block.raw ?? "" : "";
  let nth = 0;
  for (let at = 0; at < row; at += 1) {
    const other = list[at];
    if (other?.kind === "option" && (other.option?.text ?? other.raw ?? "") === text) nth += 1;
  }
  return `${text}#${nth}`;
}

const hiddenCache = new WeakMap<readonly StoryBlock[], {collapsed: Record<string, true>; path: string; rows: Set<number>}>();

/** Rows inside folded options (not drawn, skipped by the arrow keys). */
export function hiddenRows(list: readonly StoryBlock[] = blocks()): Set<number> {
  const {collapsed} = useEditor.getState();
  const path = doc?.path ?? "";
  const cached = hiddenCache.get(list);
  if (cached && cached.collapsed === collapsed && cached.path === path) return cached.rows;
  const rows = new Set<number>();
  if (Object.keys(collapsed).length > 0) {
    list.forEach((block, row) => {
      if (block.kind !== "option" || !collapsed[`${path}|${optionKey(list, row)}`]) return;
      const [from, to] = bodyRange(list, row);
      for (let at = from; at < to; at += 1) rows.add(at);
    });
  }
  hiddenCache.set(list, {collapsed, path, rows});
  return rows;
}

export function isCollapsed(row: number): boolean {
  return !!doc && !!useEditor.getState().collapsed[`${doc.path}|${optionKey(blocks(), row)}`];
}

/** Folds or unfolds option `row`'s lines (all options of its choice with `all`). */
export function toggleCollapsed(row: number, options: {all?: boolean; value?: boolean} = {}) {
  if (!doc) return;
  const list = blocks();
  const value = options.value ?? !isCollapsed(row);
  const rows = options.all ? optionRowsOf(list, row) : [row];
  const collapsed = {...useEditor.getState().collapsed};
  for (const at of rows) {
    const key = `${doc.path}|${optionKey(list, at)}`;
    if (value) collapsed[key] = true;
    else delete collapsed[key];
  }
  // The selection never stays inside what was folded.
  const {focus} = useEditor.getState();
  const folds = value && rows.some((at) => focus > at && focus < bodyRange(list, at)[1]);
  useEditor.setState({collapsed, ...(folds ? {focus: row, anchor: row, editing: null} : {})});
}

/** Unfolds whatever hides row `row` (a find, a problem or Play from here went there). */
export function expandToShow(row: number) {
  if (!doc) return;
  const list = blocks();
  const {collapsed} = useEditor.getState();
  if (Object.keys(collapsed).length === 0) return;
  const owner = choiceStructure(list).owner;
  let next: Record<string, true> | null = null;
  for (let at = owner[row] ?? -1; at >= 0; at = owner[at] ?? -1) {
    const key = `${doc.path}|${optionKey(list, at)}`;
    if (collapsed[key]) {
      next ??= {...collapsed};
      delete next[key];
    }
  }
  if (next) useEditor.setState({collapsed: next});
}

/** "＋" under an option: a new line at the end of its lines (in a speaker block there, as its next line). */
export function addLineToBranch(row: number) {
  settle(row);
  const list = blocks();
  if (list[row]?.kind !== "option") return;
  toggleCollapsed(row, {value: false});
  const at = branchEnd(list, row);
  const last = list[at - 1];
  if (at - 1 > row && last?.kind === "speaker") {
    newDraftWithin(at - 1, last.texts.length - 1);
    return;
  }
  newDraftAt(at, {speaker: last?.kind === "dialogue" && at - 1 > row ? last.speaker : null});
}

/** "＋ Option": a new option written after the last one (`row` is the choice's [endchoice], [choice] or one of its options). */
export function addOption(row: number) {
  settle(row);
  const list = blocks();
  const structure = choiceStructure(list);
  const head = list[row]?.kind === "choiceHead" ? row : structure.head[row] ?? -1;
  if (head < 0) return;
  const end = structure.end.get(head) ?? list.length;
  newDraftAt(end, {option: true});
}

/** Writes option row `row`'s option (text, target, condition) as one undo step. */
export function setOption(row: number, option: NonNullable<Extract<StoryBlock, {kind: "option"}>["option"]>, group?: string): boolean {
  const block = blocks()[row];
  if (block?.kind !== "option") return false;
  return commitLines(row, [optionLine(block, option)], group);
}

/** Removes option `row` with its lines (the whole choice when it is the last option). */
export function removeOption(row: number): boolean {
  settle();
  const list = blocks();
  if (list[row]?.kind !== "option") return false;
  return deleteRows(row, row);
}

/** Moves option `row` (with its lines) one place up or down among its choice's options. */
export function moveOption(row: number, delta: -1 | 1): boolean {
  settle();
  const edit = writeRows(moveUnits(blocks(), row, row, delta), "move", `moveOption:${doc?.path}`);
  if (!edit) return false;
  useEditor.setState({anchor: edit.first, focus: edit.first, editing: null});
  requestScroll(edit.first);
  return true;
}

/** Why option `row`'s lines cannot become a label it jumps to (null: they can). */
export function branchToLabelUnavailable(row: number) {
  return doc ? branchToLabelBlockOf(row) : "not-option";
}

function branchToLabelBlockOf(row: number) {
  return doc ? branchToLabelCheck(doc.model, row) : "not-option";
}

/** "Move these lines to a label": the option's lines become a label after the choice, the option jumps there and back. */
export function convertBranchToLabel(row: number): boolean {
  settle();
  if (!doc) return false;
  const plan = branchToLabel(doc.model, row, generatedLabelNames());
  if (!plan) return false;
  useEditor.setState({editing: null, picker: null, extras: null});
  if (!writeText(plan.text)) return false;
  const index = blockIndexAtLine(plan.focusLine - 2);
  if (index >= 0) {
    useEditor.setState({anchor: index, focus: index});
    requestScroll(index, "center");
  }
  focusSurface();
  return true;
}

/**
 * References to `label` of this scene from other Story files (jumps, calls
 * and options naming this scene), in every language's copy. A file not read
 * yet counts as one, to be safe, and is read now: the count is exact once it
 * is.
 */
function otherSceneReferences(label: string): number {
  const project = useProject.getState();
  const here = project.scenes.find((scene) => scene.path === doc?.path || Object.values(scene.sources).includes(doc?.path ?? ""))?.id;
  if (!here) return 0;
  let count = 0;
  const unread: string[] = [];
  for (const scene of project.scenes) {
    for (const source of new Set([scene.path, ...Object.values(scene.sources)])) {
      if (!source || source === doc?.path) continue;
      const text = project.documents[source]?.text;
      if (text === undefined || text === null) {
        unread.push(source);
        count += 1;
        continue;
      }
      for (const edge of storyFacts(source, text).facts.edges) if (edge.scene === here && edge.label === label) count += 1;
    }
  }
  if (unread.length > 0) void loadTexts(unread).catch(() => undefined);
  return count;
}

/** Why option `row`'s label cannot become its own lines (null: it can). */
export function labelToBranchUnavailable(row: number) {
  if (!doc) return "not-option";
  const block = blocks()[row];
  const label = block?.kind === "option" && block.option ? block.option.target.trim().split(/\s+/u)[0] ?? "" : "";
  return labelToBranchCheck(doc.model, doc.facts, row, label ? otherSceneReferences(label) : 0);
}

/** "Move the label's lines into the option": the label's section becomes the option's lines, the jump and label go. */
export function convertLabelToBranch(row: number): boolean {
  settle();
  if (!doc) return false;
  const block = blocks()[row];
  const label = block?.kind === "option" && block.option ? block.option.target.trim().split(/\s+/u)[0] ?? "" : "";
  const plan = labelToBranch(doc.model, doc.facts, row, label ? otherSceneReferences(label) : 0, generatedLabelNames().rejoin);
  if (!plan) return false;
  useEditor.setState({editing: null, picker: null, extras: null});
  if (!writeText(plan.text)) return false;
  toggleCollapsed(row, {value: false});
  useEditor.setState({anchor: row, focus: row});
  requestScroll(row, "center");
  focusSurface();
  return true;
}

/** Whether option `row` can get "+ New label" (a label outside every [if] and option's lines). */
export function canAddLabelFor(row: number): boolean {
  return !!doc && newLabelUnavailable(doc.model, row) === null;
}

export {choiceRange, placeRow};

// The stage ----------------------------------------------------------------------------------

/**
 * Writes a gesture on the stage (lib/story/stage-edit.ts) as one undo step
 * and keeps the line the author was on selected (or the new line, when it
 * comes after it, so the stage shows it); `group` merges a gesture repeated on the
 * same line (framing the camera) into that step. Returns the edit's line, or
 * null when nothing was written.
 */
export function applyStageEdit(edit: StageEdit, group?: string): number | null {
  if (!edit.ok || !doc) return null;
  flushEdits();
  if (!writeText(edit.text, group ?? `stage:${Date.now()}`)) return null;
  select(edit.row, {align: "auto"});
  return edit.line;
}
