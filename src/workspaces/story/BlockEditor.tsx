import {memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from "react";
import {ArrowDown, ArrowUp, AtSign, Braces} from "lucide-react";
import {openSaveCommand} from "./SaveMacroDialog";
import {triggerShortcuts} from "@/lib/story/line-triggers";
import {useHintFolded} from "./WriteHint";
import {SceneSwitcher, type SceneSwitch} from "./SceneSwitcher";
import {ReachMark, useSceneReach} from "./scene-reach";
import {reachOf} from "@/lib/project/scene-reach";
import {useVirtualizer} from "@tanstack/react-virtual";
import {
  AlertTriangle, AlignLeft, Clapperboard, Code, CopyPlus, FileCode2, FolderOpen, GraduationCap, Keyboard, LayoutList, Merge, MessageSquareQuote, MoreHorizontal,
  PenLine, Play, Plus, Redo2, Rows3, Search, ShieldAlert, SlidersHorizontal, Trash2, UnfoldHorizontal, Undo2,
} from "lucide-react";
import {checksHeld} from "@/lib/project/trust";
import {useEngineMatch} from "@/lib/engine-match";
import {PausedState} from "@/components/studio/paused-state";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {useWidth} from "@/lib/use-width";
import {foldProblems, shownProblemCount} from "@/lib/project/problem-fold";
import {
  defaultView, densityMetrics, densityOrder, dragWidth, presetOf, presetWidth, widthPresetOrder, type Density, type WidthPreset,
} from "@/lib/story/editor-view";
import {loadEditorView, useEditorView} from "./view-settings";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {usePlay} from "@/lib/play";
import {tutorial} from "@/lib/i18n/messages/tutorial";
import {tutorialEvent} from "@/lib/story/tutorial/events";
import {useTutorial} from "@/lib/story/tutorial/store";
import {useFileDiagnostics} from "@/lib/project/diagnostics";
import {useProject, type Diagnostic} from "@/lib/project/store";
import type {SceneInfo} from "@/lib/project/types";
import {useStoryCursor} from "@/lib/story/cursor";
import {blockAtLine} from "@/lib/story/editor-ops";
import {problemsByBlock} from "@/lib/story/block-problems";
import {canRedo, canUndo, subscribeHistory} from "@/lib/story/history";
import {checkMerge, type MergeCheck} from "@/lib/story/line-options";
import type {StoryBlock} from "@/lib/story/model";
import {choiceStructure, inMacroBody, isMacroEndRow, isMacroHeadRow, macroStructure} from "@/lib/story/flat";
import {macroShapeAt} from "@/lib/story/macro-rows";
import {MacroFieldsContext, type MacroFieldsInfo} from "./macro-fields";
import {storySpeakerScopes} from "@/lib/story/parse";
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {EmptyState, IconButton, Pill, Segmented, ShortcutKeys, ToolbarDivider} from "@/components/studio/primitives";
import {VirtualList} from "@/components/studio/virtual-list";
import {DiagnosticActions, DiagnosticDetails, DiagnosticFix, DiagnosticHintLine, diagnosticHeadline, diagnosticTitle} from "@/components/studio/diagnostic-text";
import {
  bindDoc, canMoveToOption, characterResolver, copySelection, moveSelectionToOption, formatScene, hiddenRows, deleteSelection, doc, duplicateSelection, mergeFrom, mergeIntoLine, newDraftAt, newLineBelow,
  pasteFromClipboard, pasteText, placeOpenedScene, redo, rememberPlace, revealLine, rightIsShown, scopeSpeakerAt, selectionText, setMode,
  setSurface, startEdit, surfaceFocused, tidyLineOptions, toggleCommentSelection, toggleNavigator, toggleRightColumn, undo, useEditor,
} from "./controller";
import {isIdsMarker, isPassiveRow} from "@/lib/story/layout";
import {keyTrigger} from "@/lib/story/line-triggers";
import {checkMerge as checkLineMerge, mergeTargetOf} from "@/lib/story/line-options";
import {editFocused, openCheatsheet} from "./commands";
import {FindBar} from "./FindBar";
import {LiveCheck} from "./live-check";
import {useQuietBlocks} from "./problems";
import {useFind, useHighlight, openFind} from "./find-state";
import {BlockRow, DraftRow} from "./Rows";
import {SourceEditor} from "./SourceEditor";
import {uiScale, useUiScale} from "@/lib/ui-scale";

// The centre panel: toolbar, find bar and the block list. Only the rows on
// screen are rendered, so a 2,000-line scene scrolls as lightly as a short one.

function estimate(block: StoryBlock | undefined, blocks: readonly StoryBlock[]): number {
  if (!block) return 32;
  if (isIdsMarker(block, blocks)) return 14;
  if (isPassiveRow(block, blocks)) return 0;
  switch (block.kind) {
    case "blank":
      return 10;
    case "command":
      return block.name === "chapter" ? 44 : 28;
    case "label":
      return 40;
    case "choiceHead":
    case "choiceEnd":
      return 30;
    case "option":
      return 32;
    case "speaker":
      return 8 + Math.max(1, block.texts.length) * 28;
    case "macro":
    case "credits":
      return 44 + Math.min(8, block.body.length) * 19;
    case "dialogue":
    case "narration":
      return 8 + Math.ceil(Math.max(1, block.text.length) / 34) * 27;
    default:
      return 28;
  }
}

function useHistoryFlags(path: string | null) {
  return useSyncExternalStore(subscribeHistory, () => `${canUndo(path)}|${canRedo(path)}`);
}

export function BlockEditor({path, text, scene, loading, error, reserveRight = 0, above, switcher}: {
  /** The scene name in the header becomes a scene switcher. */
  switcher?: SceneSwitch;
  path: string;
  text: string | null;
  scene: SceneInfo | null;
  loading: boolean;
  error: string | null;
  /** Space the writing column leaves on its right for the floating stage (CSS px). */
  reserveRight?: number;
  /** Shown between the toolbar and the column (the stage docked above it). */
  above?: ReactNode;
}) {
  const t = useT(story);
  bindDoc(path, text);
  const model = doc?.path === path ? doc.model : null;
  const facts = doc?.path === path ? doc.facts : null;
  const blocks = useMemo(() => model?.blocks ?? [], [model]);
  const collapsed = useEditor((state) => state.collapsed);
  const anchor = useEditor((state) => state.anchor);
  const focus = useEditor((state) => state.focus);
  const editing = useEditor((state) => state.editing);
  const draft = useEditor((state) => state.draft);
  const scroll = useEditor((state) => state.scroll);
  const mode = useEditor((state) => state.mode);
  const findOpen = useFind((state) => state.open);
  const findActive = useFind((state) => state.active);
  const highlight = useHighlight();
  // This scene's problems only: a check of another file, or one that finds nothing new, renders nothing here.
  const diagnostics = useFileDiagnostics(path);
  const characters = useProject((state) => state.characters);
  const quiet = useQuietBlocks();
  const scrollRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const history = useHistoryFlags(path);
  const [undoable, redoable] = history.split("|").map((value) => value === "true");
  const view = useEditorView();
  useEffect(() => {
    void loadEditorView();
  }, []);

  const starts = doc?.starts ?? [0];
  const first = Math.min(anchor, focus);
  const last = Math.max(anchor, focus);

  // Rows: the blocks, plus the line being written when it is not inside a speaker block.
  const draftRow = draft && !draft.within ? Math.min(draft.at, blocks.length) : -1;
  const count = blocks.length + (draftRow >= 0 ? 1 : 0);
  const blockOfRow = (row: number) => (draftRow >= 0 && row > draftRow ? row - 1 : row);
  const rowOfBlock = (index: number) => (draftRow >= 0 && index >= draftRow ? index + 1 : index);

  // Speaker scope that each empty line ends (for its subtle mark).
  const scopeBefore = useMemo(() => storySpeakerScopes(blocks), [blocks]);

  // [show]/[act] lines that could be the options of the dialogue below them:
  // each such dialogue's check, and each command's check through its dialogue.
  const merges = useMemo(() => {
    const map = new Map<number, MergeCheck>();
    const resolve = characterResolver();
    blocks.forEach((block, index) => {
      if (block.kind !== "dialogue") return;
      const check = checkMerge(blocks, index, resolve);
      if (!check) return;
      map.set(index, check);
      for (const source of check.ok ? check.plan.sources : check.sources) map.set(source, check);
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, characters]);

  // Rows keep their problem lists (and the toolbar its map) while the problems are the same objects.
  const lastProblems = useRef<Map<number, Diagnostic[]> | null>(null);
  const problems = useMemo(() => {
    const map = problemsByBlock(diagnostics, path, starts, lastProblems.current);
    lastProblems.current = map;
    return map;
  }, [diagnostics, path, starts]);

  const matchLines = useMemo(() => {
    if (!highlight || !text) return null;
    const lines = new Set<number>();
    let active = -1;
    const split = text.split(/\r?\n/u);
    let found = 0;
    split.forEach((line, index) => {
      const pattern = new RegExp(highlight.source, highlight.flags);
      if (pattern.test(line)) {
        const block = blockAtLine(starts, index);
        lines.add(block);
        let count = 0;
        const global = new RegExp(highlight.source, highlight.flags.includes("g") ? highlight.flags : `${highlight.flags}g`);
        while (global.exec(line)) {
          if (found + count === findActive) active = block;
          count += 1;
          if (global.lastIndex === 0) break;
        }
        found += count;
      }
    });
    return {lines, active};
  }, [highlight, text, starts, findActive]);

  // Rows inside folded options are not drawn (and the arrow keys skip them).
  const hidden = useMemo(() => hiddenRows(blocks), [blocks, collapsed]);
  // Custom command definitions: each one's fields for its rows (the same object while the definition reads the same).
  const macroCache = useRef(new Map<string, MacroFieldsInfo>());
  const macros = useMemo(() => {
    const structure = macroStructure(blocks);
    const byHead = new Map<number, MacroFieldsInfo>();
    const cache = new Map<string, MacroFieldsInfo>();
    for (const [head, end] of structure.end) {
      const shape = macroShapeAt(blocks, head);
      if (!shape) continue;
      const closed = isMacroEndRow(blocks[end]);
      const key = JSON.stringify([shape, closed]);
      const info = macroCache.current.get(key) ?? {command: shape.name, fields: shape.fields, shape, closed};
      cache.set(key, info);
      byHead.set(head, info);
    }
    macroCache.current = cache;
    return {structure, byHead};
  }, [blocks]);
  // How deep the line being written sits (choice branches and [if]s), for its guide lines.
  const draftDepth = useMemo(() => {
    if (!draft || !facts) return 0;
    const at = draft.within ? draft.within.index + 1 : draft.at;
    if (draft.option) {
      const head = choiceStructure(blocks).head[at] ?? -1;
      return head >= 0 ? facts.depthOf.get(blocks[head]!.id) ?? 0 : 0;
    }
    const previous = blocks[at - 1];
    if (!previous) return 0;
    // In a custom command's definition: one deeper than its [macro] line.
    if (isMacroHeadRow(previous)) return 1;
    const base = facts.depthOf.get(previous.id) ?? (inMacroBody(blocks, at - 1) ? 1 + (choiceStructure(blocks).depth[at - 1] ?? 0) : 0);
    return previous.kind === "option" || previous.kind === "choiceHead" ? base + 1 : base;
  }, [draft, facts, blocks]);

  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    // Estimates are px at 100 %; measured rows replace them as they render.
    estimateSize: (row) => uiScale() * (row === draftRow ? 34 + (draft?.blankBefore ? 20 : 0) : hidden.has(blockOfRow(row)) ? 0 : estimate(blocks[blockOfRow(row)], blocks)),
    overscan: 10,
    paddingStart: 12,
    paddingEnd: 160,
  });
  // A new interface size changes every row's height: measure them again.
  const scale = useUiScale((state) => state.scale);
  useEffect(() => virtualizer.measure(), [scale, virtualizer]);

  useLayoutEffect(() => {
    setSurface(surfaceRef.current);
    return () => setSurface(null);
  }, []);

  useEffect(() => {
    if (!scroll) return;
    const row = rowOfBlock(scroll.index);
    if (row >= 0 && row < count) virtualizer.scrollToIndex(row, {align: scroll.align === "start" ? "start" : scroll.align});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scroll]);

  useEffect(() => {
    if (draftRow >= 0) virtualizer.scrollToIndex(draftRow, {align: "auto"});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft?.nonce]);

  // A scene opens at the line last worked on, scrolled as it was; a new one at its first dialogue line.
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || loading || text === null || !model) return;
    const place = placeOpenedScene(path);
    if (!place) return;
    placed.current = true;
    requestAnimationFrame(() => {
      virtualizer.scrollToIndex(rowOfBlock(place.top), {align: "start"});
      // Estimated rows above settle as they render: aim again once they have.
      requestAnimationFrame(() => virtualizer.scrollToIndex(rowOfBlock(place.top), {align: "start"}));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, text, loading, model]);
  // And remembers where the author is (the focused line and the first line in view).
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const save = () => {
      timer = null;
      const first = virtualizer.getVirtualItems().find((item) => item.end > element.scrollTop + 4);
      rememberPlace(path, useEditor.getState().focus, first ? blockOfRow(first.index) : 0);
    };
    const schedule = () => {
      if (timer === null) timer = setTimeout(save, 400);
    };
    element.addEventListener("scroll", schedule, {passive: true});
    const unsubscribe = useEditor.subscribe((state, previous) => {
      if (state.focus !== previous.focus) schedule();
    });
    return () => {
      element.removeEventListener("scroll", schedule);
      unsubscribe();
      if (timer !== null) {
        clearTimeout(timer);
        save();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, mode]);

  // Play from here follows the focused line.
  useEffect(() => {
    const block = blocks[focus];
    const line = block && facts ? facts.lineOf.get(block.id) ?? null : null;
    useStoryCursor.getState().set(scene?.id ?? null, scene ? line : null);
  }, [blocks, focus, facts, scene]);

  // Clipboard on the block list: the native events carry text in and out.
  const pending = useRef<"copy" | "cut" | "paste" | null>(null);
  const onSurfaceKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget && !(event.target instanceof HTMLButtonElement)) return;
    if (isImeKey(event)) return;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && !event.shiftKey && !event.altKey && (key === "c" || key === "x" || key === "v")) {
      // Let the browser raise copy/cut/paste; stop the global shortcut from doing it twice.
      event.stopPropagation();
      const kind = key === "c" ? "copy" : key === "x" ? "cut" : "paste";
      pending.current = kind;
      setTimeout(() => {
        if (pending.current !== kind) return;
        pending.current = null;
        if (kind === "paste") void pasteFromClipboard();
        else copySelection(kind === "cut");
      }, 80);
      return;
    }
    // "/" or "@" (or the full-width ／ and ＠ of a Chinese or Japanese keyboard) start a line with that list open.
    const trigger = keyTrigger(event.key);
    if (!mod && !event.altKey && trigger) {
      event.preventDefault();
      newLineBelow({text: trigger});
    }
  };

  // Every hook comes before the early return below: `error` arrives after the first render.
  const malformed = useMemo(() => blocks.filter((block) => block.kind === "narration" && block.lines[0]!.trim().startsWith("@")).length, [blocks]);

  if (error) {
    return (
      <EmptyState icon={AlertTriangle} title={t("error.load")} description={t("error.loadHint", {message: error})}>
        <button type="button" onClick={() => void useProject.getState().reload()} className="h-7 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground">
          {t("error.reload")}
        </button>
      </EmptyState>
    );
  }

  const emptyScene = !loading && blocks.every((block) => block.kind === "blank" || isPassiveRow(block, blocks)) && !draft;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <LiveCheck path={path} text={text} />
      <EditorToolbar
        scene={scene}
        path={path}
        undoable={undoable!}
        redoable={redoable!}
        malformed={malformed}
        problems={problems}
        fileProblems={diagnostics}
        mode={mode}
        switcher={switcher}
      />
      {findOpen && (mode === "blocks" || useFind.getState().scope === "all") && <FindBar text={text ?? ""} />}
      {above}
      {mode === "source" && text !== null ? (
        <div className="flex min-h-0 flex-1 flex-col" style={reserveRight ? {marginRight: reserveRight} : undefined}>
          <SourceEditor path={path} text={text} sceneId={scene?.id ?? null} />
        </div>
      ) : (
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            ref={scrollRef}
            data-tour="story-editor"
            className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
            // The floating stage's strip: the column never runs under it.
            style={reserveRight ? {marginRight: reserveRight} : undefined}
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) surfaceRef.current?.focus({preventScroll: true});
            }}
          >
            <div
              ref={surfaceRef}
              tabIndex={0}
              data-story-surface=""
              role="listbox"
              aria-multiselectable
              aria-label={scene?.title ?? path}
              onKeyDown={onSurfaceKey}
              onCopy={(event) => {
                if (!surfaceFocused()) return;
                pending.current = null;
                event.preventDefault();
                event.clipboardData.setData("text/plain", selectionText());
              }}
              onCut={(event) => {
                if (!surfaceFocused()) return;
                pending.current = null;
                event.preventDefault();
                event.clipboardData.setData("text/plain", selectionText());
                deleteSelection();
              }}
              onPaste={(event) => {
                if (!surfaceFocused()) return;
                pending.current = null;
                event.preventDefault();
                pasteText(event.clipboardData.getData("text/plain"));
              }}
              data-density={view.density}
              className="relative mx-auto w-full outline-none"
              style={{
                height: virtualizer.getTotalSize(),
                // The column's width is set in 100 % pixels: it grows with the interface size.
                maxWidth: view.width ? view.width * scale : undefined,
                ["--story-row-py" as string]: `${densityMetrics[view.density].rowPadding / 16}rem`,
                ["--story-leading" as string]: String(densityMetrics[view.density].leading),
              }}
            >
              <ColumnEdge edge="left" scroller={scrollRef} />
              <ColumnEdge edge="right" scroller={scrollRef} />
              {loading && <LoadingRows />}
              {emptyScene && (
                <div className="absolute inset-x-0 top-10">
                  <EmptyState icon={PenLine} title={t("empty.blankScene")} description={t("empty.blankSceneHint")}>
                    <button
                      type="button"
                      onClick={() => newDraftAt(blocks.length)}
                      className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"
                    >
                      {t("empty.startWriting")} <ShortcutKeys shortcut="enter" className="opacity-70" />
                    </button>
                    {/* The few keys that get a first scene written; the cheatsheet has the rest. */}
                    <dl className="mt-3 grid basis-full grid-cols-[auto_auto] justify-center gap-x-3 gap-y-1.5 text-left text-sm text-muted-foreground">
                      {([["@", "empty.key.speaker"], ["/", "empty.key.insert"], ["f1", "empty.key.all"]] as const).map(([keys, label]) => (
                        <div key={keys} className="contents">
                          <dt className="flex justify-end"><ShortcutKeys shortcut={keys} /></dt>
                          <dd className="self-center">{t(label)}</dd>
                        </div>
                      ))}
                    </dl>
                  </EmptyState>
                </div>
              )}
              {!loading && virtualizer.getVirtualItems().map((item) => {
                const row = item.index;
                if (row === draftRow && draft) {
                  return (
                    <div key={`draft-${draft.nonce}`} data-index={row} ref={virtualizer.measureElement} className="absolute inset-x-0 top-0 px-2" style={{transform: `translateY(${item.start}px)`}}>
                      <DraftRow
                        draft={draft}
                        depth={draftDepth}
                        branchEnd={!draft.option && (blocks[draft.at]?.kind === "option" || blocks[draft.at]?.kind === "choiceEnd") &&
                          (blocks[draft.at - 1]?.kind === "option" || (choiceStructure(blocks).owner[draft.at - 1] ?? -1) >= 0)}
                        scopeSpeaker={draft.blankBefore || draft.option ? null : scopeSpeakerAt(draft.at)}
                      />
                    </div>
                  );
                }
                const index = blockOfRow(row);
                const block = blocks[index];
                if (!block) return null;
                const editingHere = editing && editing.index === index ? editing : null;
                if (hidden.has(index)) return <div key={row} data-index={row} ref={virtualizer.measureElement} className="absolute inset-x-0 top-0 h-0" style={{transform: `translateY(${item.start}px)`}} />;
                const macroHead = macros.structure.head[index] ?? -1;
                const macro = macroHead >= 0 ? macros.byHead.get(macroHead) ?? null : null;
                return (
                  <div key={row} data-index={row} ref={virtualizer.measureElement} className="absolute inset-x-0 top-0 px-2" style={{transform: `translateY(${item.start}px)`}}>
                    <MacroFieldsContext.Provider value={macro}>
                    <BlockRow
                      index={index}
                      block={block}
                      line={(starts[index] ?? 0) + 1}
                      depth={facts?.depthOf.get(block.id) ?? (macro && inMacroBody(blocks, index) ? 1 + (choiceStructure(blocks).depth[index] ?? 0) : 0)}
                      selected={index >= first && index <= last && !draft}
                      focused={index === focus}
                      editing={editingHere}
                      draftWithin={draft?.within?.index === index ? draft : null}
                      scopeSpeaker={block.kind === "narration" ? facts?.speakerOf.get(block.id) ?? null : block.kind === "blank" ? scopeBefore[index] ?? null : null}
                      problems={quiet.includes(index) ? noProblems : problems.get(index) ?? noProblems}
                      highlight={matchLines?.lines.has(index) ? highlight : null}
                      activeMatch={matchLines?.active === index}
                      merge={merges.get(index) ?? null}
                    />
                    </MacroFieldsContext.Provider>
                  </div>
                );
              })}
            </div>
          </div>
        </ContextMenuTrigger>
        <BlockContextMenu />
      </ContextMenu>
      )}
    </div>
  );
}

const noProblems: Diagnostic[] = [];

/**
 * One edge of the writing column: drag to resize it (it stays centred, so it
 * grows on both sides), double-click for the default width. The keyboard
 * sets it from the View menu and the command palette.
 */
function ColumnEdge({edge, scroller}: {edge: "left" | "right"; scroller: React.RefObject<HTMLDivElement | null>}) {
  const t = useT(story);
  const width = useEditorView((state) => state.width);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("view.width")}
      aria-valuenow={width ?? undefined}
      title={t("view.resize")}
      data-no-select=""
      className={cn(
        // Inside the rows' 8px side padding, so the column never overflows the panel.
        "group/edge absolute inset-y-0 z-10 w-2 cursor-col-resize touch-none",
        edge === "left" ? "left-0" : "right-0",
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const target = event.currentTarget;
        const column = target.parentElement;
        if (!column) return;
        target.setPointerCapture(event.pointerId);
        const startX = event.clientX;
        const start = column.getBoundingClientRect().width;
        const available = (scroller.current?.clientWidth ?? start) - 16;
        // Stored in 100 % pixels, like the presets.
        const factor = uiScale();
        const move = (moveEvent: PointerEvent) => useEditorView.getState().setWidth(dragWidth(start / factor, (moveEvent.clientX - startX) / factor, edge, available / factor));
        const up = () => {
          target.removeEventListener("pointermove", move);
          target.removeEventListener("pointerup", up);
        };
        target.addEventListener("pointermove", move);
        target.addEventListener("pointerup", up);
      }}
      onDoubleClick={() => useEditorView.getState().setWidth(defaultView.width)}
    >
      <span className="sticky top-1/3 mx-auto block h-16 w-[3px] rounded-full bg-white/0 transition-colors duration-150 group-hover/edge:bg-white/20 group-active/edge:bg-blue/60" />
    </div>
  );
}

/** Width presets and row density for the block list (per user; also in the command palette), as submenus of ⋯. */
function ViewSubmenus() {
  const t = useT(story);
  const width = useEditorView((state) => state.width);
  const density = useEditorView((state) => state.density);
  const preset = presetOf(width);
  return (
    <>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger className="gap-2 text-sm"><UnfoldHorizontal className="size-4" strokeWidth={1.75} />{t("view.width")}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="glass-strong w-52 border-white/10">
          <DropdownMenuRadioGroup value={preset} onValueChange={(value) => useEditorView.getState().setWidth(presetWidth(value as WidthPreset))}>
            {widthPresetOrder.map((item) => (
              <DropdownMenuRadioItem key={item} value={item} className="text-sm">
                {t(`view.width.${item}`)}
                {item !== "full" && <span className="ml-auto font-mono text-meta text-faint-foreground">{presetWidth(item)}</span>}
              </DropdownMenuRadioItem>
            ))}
            {preset === "custom" && width !== null && (
              <DropdownMenuRadioItem value="custom" disabled className="text-sm">{t("view.width.custom", {width})}</DropdownMenuRadioItem>
            )}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger className="gap-2 text-sm"><Rows3 className="size-4" strokeWidth={1.75} />{t("view.density")}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="glass-strong w-44 border-white/10">
          <DropdownMenuRadioGroup value={density} onValueChange={(value) => useEditorView.getState().setDensity(value as Density)}>
            {densityOrder.map((item) => (
              <DropdownMenuRadioItem key={item} value={item} className="text-sm">{t(`view.density.${item}`)}</DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </>
  );
}

function LoadingRows() {
  return (
    <div className="space-y-3 px-14 pt-6">
      {[72, 54, 88, 40, 66, 80, 48].map((width, index) => (
        <div key={index} className="flex items-center gap-4">
          <span className="h-3 w-20 animate-pulse rounded bg-white/[0.06]" />
          <span className="h-3 animate-pulse rounded bg-white/[0.05]" style={{width: `${width}%`}} />
        </div>
      ))}
    </div>
  );
}

function BlockContextMenu() {
  const t = useT(story);
  // A [show]/[act] that could be written as the next line's options: offered here, never as a chip on the row.
  const focus = useEditor((state) => state.focus);
  const mergeHere = useMemo(() => {
    const list = doc?.model.blocks ?? [];
    const block = list[focus];
    if (!block) return null;
    if (block.kind === "dialogue") {
      const check = checkLineMerge(list, focus, characterResolver());
      return check?.ok ? {label: t("merge.do"), run: () => mergeIntoLine(focus)} : null;
    }
    if (block.kind === "command" && (block.name === "show" || block.name === "act")) {
      const check = mergeTargetOf(list, focus, characterResolver());
      return check?.ok ? {label: t("merge.doFromCommand"), run: () => mergeFrom(focus)} : null;
    }
    return null;
  }, [focus, t]);
  const item = (label: string, shortcut: string | undefined, run: () => void, icon?: typeof Code, danger?: boolean) => {
    const Icon = icon;
    return (
      <ContextMenuItem onSelect={() => requestAnimationFrame(run)} className={cn("gap-2 text-sm", danger && "text-danger focus:text-danger")}>
        {Icon && <Icon className="size-3.5" strokeWidth={1.75} />}
        {label}
        {shortcut && <ContextMenuShortcut><ShortcutKeys shortcut={shortcut} /></ContextMenuShortcut>}
      </ContextMenuItem>
    );
  };
  return (
    <ContextMenuContent className="glass-strong w-60 border-white/10">
      {item(t("action.edit"), "f2", editFocused, PenLine)}
      {item(t("action.editRaw"), "shift+f2", () => startEdit(useEditor.getState().focus, {kind: "raw"}), Code)}
      <ContextMenuSeparator />
      {item(t("action.newBelow"), "mod+enter", () => newLineBelow(), Plus)}
      {item(t("action.newAbove"), "mod+shift+enter", () => newLineBelow({above: true}))}
      {item(t("action.insertMenu"), "mod+space", () => newLineBelow({text: "/"}))}
      <ContextMenuSeparator />
      {item(t("action.copy"), "mod+c", () => copySelection())}
      {item(t("action.cut"), "mod+x", () => copySelection(true))}
      {item(t("action.paste"), "mod+v", () => void pasteFromClipboard())}
      {item(t("action.duplicate"), "mod+d", duplicateSelection, CopyPlus)}
      {(canMoveToOption(-1) || canMoveToOption(1)) && <ContextMenuSeparator />}
      {canMoveToOption(-1) && item(t("choice.moveToPrevious"), "", () => moveSelectionToOption(-1), ArrowUp)}
      {canMoveToOption(1) && item(t("choice.moveToNext"), "", () => moveSelectionToOption(1), ArrowDown)}
      {item(t("action.toggleComment"), "mod+/", toggleCommentSelection, MessageSquareQuote)}
      {item(t("macro.save"), undefined, () => void openSaveCommand(), Braces)}
      <ContextMenuSeparator />
      {mergeHere && item(mergeHere.label, undefined, mergeHere.run, Merge)}
      {item(t("merge.tidy"), undefined, tidyLineOptions, Merge)}
      <ContextMenuSeparator />
      {item(t("action.playHere"), "shift+f5", () => void usePlay.getState().start({at: useStoryCursor.getState().at ?? undefined}), Play)}
      <ContextMenuSeparator />
      {item(t("action.delete"), "mod+shift+k", deleteSelection, Trash2, true)}
    </ContextMenuContent>
  );
}

// Memoized: the editor re-renders on every scroll step, the toolbar only when its facts change.
const EditorToolbar = memo(function EditorToolbar({scene, path, undoable, redoable, malformed, fileProblems, mode, switcher}: {
  scene: SceneInfo | null;
  path: string;
  /** The scene name opens this switcher (StoryWorkspace supplies the scenes). */
  switcher?: SceneSwitch;
  undoable: boolean;
  redoable: boolean;
  malformed: number;
  problems: Map<number, Diagnostic[]>;
  /** Every problem of this file: the badge counts them as the title bar does (lib/project/problem-fold.ts). */
  fileProblems: Diagnostic[];
  mode: "blocks" | "source";
}) {
  const t = useT(story);
  const tt = useT(tutorial);
  const tutorialOpen = useTutorial((state) => state.open);
  const size = useEditor((state) => state.size);
  const rightOn = useEditor((state) => rightIsShown(state));
  const hintFolded = useHintFolded();
  const headerRef = useRef<HTMLElement>(null);
  const width = useWidth(headerRef);
  const compact = size === "compact";
  // A narrow toolbar keeps the main actions and moves the rest into ⋯ (never clipped icons).
  const roomy = width === 0 || width / uiScale() >= 600;
  const all = fileProblems;
  const errors = all.filter((problem) => problem.severity === "error").length;
  // Not trusted: checks are paused; the list says so, with no count (lib/project/trust.ts).
  useEngineMatch((state) => state.status);
  const paused = useProject((state) => checksHeld(state));
  const fileName = path.split("/").pop() ?? path;
  const reachKind = reachOf(useSceneReach(), path, scene?.id);
  const playHere = () => void usePlay.getState().start({at: useStoryCursor.getState().at ?? undefined});
  const menuItem = (label: string, icon: typeof Code, run: () => void, options: {shortcut?: string; disabled?: boolean; help?: string} = {}) => {
    const Icon = icon;
    return (
      <DropdownMenuItem data-help={options.help} disabled={options.disabled} onSelect={() => requestAnimationFrame(run)} className="gap-2 text-sm">
        <Icon className="size-4" strokeWidth={1.75} />{label}
        {options.shortcut && <DropdownMenuShortcut><ShortcutKeys shortcut={options.shortcut} /></DropdownMenuShortcut>}
      </DropdownMenuItem>
    );
  };
  return (
    <header ref={headerRef} className="hairline-b flex h-11 shrink-0 items-center gap-1.5 px-2.5">
      {compact && <IconButton icon={FolderOpen} label={t("nav.expand")} shortcut="mod+b" onClick={toggleNavigator} />}
      <div className="flex min-w-[3rem] flex-1 items-baseline gap-2 pl-1">
        {switcher ? (
          <h2 className="flex min-w-0"><SceneSwitcher title={scene?.title ?? fileName} tip={scene ? scene.id : path} current={path} switcher={switcher} /></h2>
        ) : (
          <h2 className="truncate text-sm font-semibold tracking-[-0.01em] text-foreground" title={scene ? scene.id : path}>{scene?.title ?? fileName}</h2>
        )}
        {reachKind && <ReachMark kind={reachKind} path={path} addable className="self-center" />}
      </div>
      {malformed > 0 && (
        <Pill tone="warning" className="shrink-0"><AlertTriangle className="size-3" strokeWidth={2} />{malformed}</Pill>
      )}
      <Popover onOpenChange={(open) => open && tutorialEvent({type: "problems"})}>
        <PopoverTrigger asChild>
          <button type="button" className="shrink-0" aria-label={t("toolbar.problems")} data-tour="story-problems">
            {paused ? <Pill><ShieldAlert className="size-3 text-warning" strokeWidth={2} /></Pill>
              : all.length > 0 ? <Pill tone={errors > 0 ? "danger" : "warning"}>{shownProblemCount(all)}</Pill> : <Pill tone="success">0</Pill>}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="glass-strong w-96 border-white/10 p-1">
          {paused && <PausedState />}
          {!paused && all.length === 0 && <p className="px-3 py-4 text-center text-sm text-muted-foreground">{t("toolbar.noProblems")}</p>}
          {malformed > 0 && <p className="px-2 py-1.5 text-sm text-warning">{t("toolbar.malformed", {count: malformed})}</p>}
          <ProblemList problems={all} />
        </PopoverContent>
      </Popover>
      <ToolbarDivider />
      <span data-tour="story-mode" className="inline-flex shrink-0">
        <Segmented
          size="xs"
          value={mode}
          onChange={(next) => setMode(next)}
          options={[
            {value: "blocks", label: roomy ? t("toolbar.blocks") : undefined, icon: LayoutList, title: `${t("toolbar.blocks")} · Ctrl+E`},
            {value: "source", label: roomy ? t("toolbar.source") : undefined, icon: FileCode2, title: `${t("toolbar.source")} · Ctrl+E`},
          ]}
        />
      </span>
      <ToolbarDivider />
      {roomy && (
        <>
          <IconButton icon={Undo2} data-help="story-undo" label={t("toolbar.undo")} shortcut="mod+z" onClick={undo} disabled={!undoable || mode === "source"} />
          <IconButton icon={Redo2} label={t("toolbar.redo")} shortcut="mod+shift+z" onClick={redo} disabled={!redoable || mode === "source"} />
          <IconButton icon={Search} label={t("toolbar.find")} shortcut="mod+f" onClick={() => openFind({scope: "scene"})} />
          <IconButton icon={Plus} data-help="story-insert" label={t("toolbar.insert")} shortcut="mod+space" onClick={() => newLineBelow({text: "/"})} disabled={mode === "source"} />
          {/* The "/ @" hint line folded away: its "@" lives here (the "/" is the + above). */}
          {hintFolded && <IconButton icon={AtSign} label={t("hint.speaker")} shortcut={triggerShortcuts["@"]} onClick={() => newLineBelow({text: "@"})} disabled={mode === "source"} />}
        </>
      )}
      {mode === "source" && <IconButton icon={AlignLeft} label={t("action.format")} shortcut="shift+alt+f" onClick={() => void formatScene()} />}
      <IconButton icon={Play} label={t("toolbar.playHere")} shortcut="shift+f5" data-tour="story-play-here" onClick={playHere} />
      <IconButton icon={Clapperboard} label={rightOn ? t("toolbar.hideStage") : t("toolbar.showStage")} shortcut="mod+alt+b" active={rightOn} onClick={toggleRightColumn} />
      {compact && <IconButton icon={SlidersHorizontal} label={t("toolbar.details")} onClick={() => useEditor.setState({sheet: true})} />}
      <DropdownMenu>
        {/* Narrow: How do I…? reaches Undo and Insert through this menu (components/shell/HowTo.tsx). */}
        <DropdownMenuTrigger asChild data-help-more={roomy ? undefined : "story-undo story-insert"}>
          <IconButton icon={MoreHorizontal} label={t("toolbar.more")} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="glass-strong w-64 border-white/10">
          {!roomy && (
            <>
              {menuItem(t("toolbar.undo"), Undo2, undo, {shortcut: "mod+z", disabled: !undoable || mode === "source", help: "story-undo"})}
              {menuItem(t("toolbar.redo"), Redo2, redo, {shortcut: "mod+shift+z", disabled: !redoable || mode === "source"})}
              {menuItem(t("toolbar.find"), Search, () => openFind({scope: "scene"}), {shortcut: "mod+f"})}
              {menuItem(t("toolbar.insert"), Plus, () => newLineBelow({text: "/"}), {shortcut: "mod+space", disabled: mode === "source", help: "story-insert"})}
              {hintFolded && menuItem(t("hint.speaker"), AtSign, () => newLineBelow({text: "@"}), {shortcut: triggerShortcuts["@"], disabled: mode === "source"})}
              <DropdownMenuSeparator />
            </>
          )}
          {menuItem(tt("title"), GraduationCap, () => (tutorialOpen ? useTutorial.getState().hide() : useTutorial.getState().show()))}
          {menuItem(t("toolbar.shortcuts"), Keyboard, openCheatsheet, {shortcut: "mod+shift+?"})}
          {menuItem(t("action.format"), AlignLeft, () => void formatScene(), {shortcut: "shift+alt+f"})}
          {mode === "blocks" && (
            <>
              <DropdownMenuSeparator />
              <ViewSubmenus />
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
});

/** The Problems list: what is wrong first, consequences folded under one line (lib/project/problem-fold.ts). */
function ProblemList({problems}: {problems: Diagnostic[]}) {
  const t = useT(story);
  const fold = foldProblems(problems);
  const [unfolded, setUnfolded] = useState(false);
  const shown = unfolded ? [...fold.lead, ...fold.followers] : fold.lead;
  return (
    <>
      <VirtualList
        className="max-h-80 overflow-y-auto"
        count={shown.length}
        estimateSize={() => 48}
        renderRow={(index) => {
          const problem = shown[index]!;
          return (
            <div className="rounded-md hover:bg-white/[0.06]">
              <button
                type="button"
                title={diagnosticTitle(problem)}
                onClick={() => problem.line && revealLine(problem.line)}
                className="flex w-full items-start gap-2 px-2 py-1.5 text-left"
              >
                <AlertTriangle className={cn("mt-1 size-3 shrink-0", problem.severity === "error" ? "text-danger" : "text-warning")} strokeWidth={2} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-foreground">{diagnosticHeadline(problem)}</span>
                  <DiagnosticHintLine record={problem} />
                  <span className="text-meta text-faint-foreground">{t("inspector.line", {line: problem.line ?? 0})}</span>
                </span>
              </button>
              <DiagnosticDetails record={problem} className="mb-1.5 ml-[1.75rem]" />
              <DiagnosticFix record={problem} className="mb-1.5 ml-[1.75rem]" />
              <DiagnosticActions record={problem} className="mb-1.5 ml-[1.75rem]" />
            </div>
          );
        }}
      />
      {fold.followers.length > 0 && !unfolded && (
        <button type="button" onClick={() => setUnfolded(true)} className="w-full rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
          {t("problems.folded", {count: fold.followers.length})}
        </button>
      )}
    </>
  );
}
