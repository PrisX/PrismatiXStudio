import {memo, useMemo, useRef, useState, type ReactNode} from "react";
import {AlertTriangle, CircleAlert, CornerDownRight, Fingerprint, Hash, Split, TriangleAlert} from "lucide-react";
import {cn} from "@/lib/utils";
import {diagnosticHeadline} from "@/components/studio/diagnostic-text";
import {useT} from "@/lib/i18n";
import {commandLabel, story} from "@/lib/i18n/messages/story";
import type {Diagnostic} from "@/lib/project/store";
import {categoryTone, commandSpec, labelIcon} from "@/lib/story/catalog";
import {parseFlowTarget} from "@/lib/story/analyze";
import {formatArgs} from "@/lib/story/args";
import type {MergeCheck} from "@/lib/story/line-options";
import type {
  BodyBlock, ChoiceBlock, CommandBlock, CommentBlock, DialogueBlock, LabelBlock, NarrationBlock, SpeakerBlock, StoryBlock,
} from "@/lib/story/model";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {ShortcutKeys} from "@/components/studio/primitives";
import {
  doc, isMalformed, openSpeakerPicker, removeBlock, select, startEdit, useEditor, type Draft, type Editing,
} from "./controller";
import {BodyInline, CommentInline, LabelInline, OptionInline, ParamInline, RawInline} from "./InlineEditors";
import {CommandSummary, ConditionText, TargetChip} from "./CommandSummary";
import {LineEditor, proseClass} from "./LineEditor";
import {MarkupText, rawOffsetFromPoint} from "./Markup";
import {InsertMenu} from "./InsertMenu";
import {SpeakerPicker} from "./SpeakerPicker";
import {Flagged, ProblemNotes, ProblemProvider, RowSquiggle, problemMarks, quickFixes} from "./problems";
import {Avatar, Chip, useSpeakerLook} from "./media";
import {DraftExtras, LineExtras} from "./LineExtras";
import {isIdsMarker, isStrayIdsMarker, isTemplateComment} from "@/lib/story/layout";
import {labelTitleOf} from "@/lib/story/new-label";

// Every block kind drawn as one writing column: dialogue shows only its
// speaker in a narrow gutter; stage commands, sections and choices show as
// compact icon chips at the start of the column. The ids marker is a mark in
// the line-number gutter and never a row to select (lib/story/layout.ts).

export interface RowProps {
  index: number;
  block: StoryBlock;
  line: number;
  depth: number;
  selected: boolean;
  focused: boolean;
  editing: Editing | null;
  draftWithin: Draft | null;
  scopeSpeaker: string | null;
  problems: Diagnostic[];
  highlight: RegExp | null;
  activeMatch: boolean;
  /** A [show]/[act] above a dialogue line that could be its options: the dialogue's check, or for the command, its target's. */
  merge: MergeCheck | null;
}

/** The speaker gutter (dialogue rows only show who speaks). */
const leftColumn = "w-[6rem] shrink-0";

function interactive(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button, input, textarea, a, [data-no-select]") !== null;
}

/** Common frame: line number, problems, selection, indentation guides, mouse handling. */
function RowFrame({props, children, className, onTextMouseDown, hideLine}: {
  props: RowProps;
  children: ReactNode;
  className?: string;
  onTextMouseDown?: (event: React.MouseEvent, sub: number | undefined) => void;
  /** A collapsed row too short for its number (a blank line): the number would spill onto the next row's. */
  hideLine?: boolean;
}) {
  const {index, line, depth, selected, focused, problems, activeMatch, block} = props;
  const t = useT(story);
  const severity = problems.some((problem) => problem.severity === "error") ? "error" : problems.length > 0 ? "warning" : null;
  const marks = useMemo(() => problemMarks(problems, block, line), [problems, block, line]);
  return (
    <ProblemProvider value={marks}>
    <div
      data-row={index}
      className={cn(
        "group/row relative flex items-stretch rounded-md transition-colors duration-100",
        selected ? cn("bg-blue/[0.07] ring-1 ring-inset", focused ? "ring-blue/45" : "ring-blue/20") : "hover:bg-white/[0.025]",
        activeMatch && !selected && "bg-warning/[0.07]",
        className,
      )}
      onMouseDown={(event) => {
        if (event.button !== 0 && !(event.button === 2 && !selected)) return;
        if (interactive(event.target)) return;
        const textHost = event.target instanceof Element ? event.target.closest("[data-text-sub]") : null;
        if (textHost && onTextMouseDown && !event.shiftKey && event.button === 0) {
          const sub = textHost.getAttribute("data-text-sub");
          event.preventDefault();
          onTextMouseDown(event, sub === "" || sub === null ? undefined : Number(sub));
          return;
        }
        event.preventDefault();
        select(index, {extend: event.shiftKey, scroll: false});
        requestAnimationFrame(() => (document.querySelector("[data-story-surface]") as HTMLElement | null)?.focus({preventScroll: true}));
      }}
      onDoubleClick={(event) => {
        if (interactive(event.target)) return;
        startEdit(index);
      }}
    >
      <div className="flex w-9 shrink-0 items-start justify-end gap-1 pt-[calc(var(--story-row-py,3px)+2px)] pr-2">
        {severity && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span data-no-select className="mt-[1px]">
                {severity === "error" ? <CircleAlert className="size-3 text-danger" strokeWidth={2} /> : <TriangleAlert className="size-3 text-warning" strokeWidth={2} />}
              </span>
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-sm space-y-1">
              {problems.map((problem, at) => (
                <p key={at} className="text-xs"><span className="font-mono text-xs opacity-70">{problem.code}</span> {diagnosticHeadline(problem)}</p>
              ))}
              {problems.some((problem) => quickFixes(problem, block, index).length > 0) && (
                <p className="flex items-center gap-1 pt-0.5 text-sm opacity-70"><ShortcutKeys shortcut="mod+." />{t("action.quickFix")}</p>
              )}
            </TooltipContent>
          </Tooltip>
        )}
        {!hideLine && (
          <span className={cn("font-mono text-xs leading-4 tabular-nums select-none", selected ? "text-blue" : "text-faint-foreground group-hover/row:text-muted-foreground")}>
            {line}
          </span>
        )}
      </div>
      <div className="relative flex min-w-0 flex-1 flex-col" style={{paddingLeft: depth * 14}}>
        {Array.from({length: depth}, (_, level) => (
          <span key={level} aria-hidden className="absolute top-0 bottom-0 w-px bg-cat-flow/15" style={{left: level * 14 + 4}} />
        ))}
        <div className="relative min-w-0">
          {children}
          <RowSquiggle left={depth * 14 + 108} />
        </div>
        {selected && problems.length > 0 && <ProblemNotes problems={problems} block={block} index={index} />}
      </div>
    </div>
    </ProblemProvider>
  );
}

// Speakers ------------------------------------------------------------------------------

function SpeakerChip({speaker, index, faint}: {speaker: string; index: number; faint?: boolean}) {
  const look = useSpeakerLook(speaker);
  const anchor = useRef<HTMLButtonElement>(null);
  const picker = useEditor((state) => (state.picker?.purpose === "block" && state.picker.index === index ? state.picker : null));
  return (
    <>
      <button
        ref={anchor}
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          select(index, {scroll: false});
          openSpeakerPicker("block", index);
        }}
        className={cn("flex max-w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 pl-0.5 text-left transition-colors hover:bg-white/[0.06]", faint && "opacity-60")}
      >
        <Avatar name={speaker} size={20} />
        <span className="truncate text-base font-medium" style={{color: look.color ?? "var(--foreground)"}}>{look.label}</span>
      </button>
      {picker && <SpeakerPicker anchor={anchor.current} purpose="block" index={index} current={speaker} />}
    </>
  );
}

function ScopeHint({speaker}: {speaker: string}) {
  const look = useSpeakerLook(speaker);
  const t = useT(story);
  return (
    <span className="flex min-w-0 items-center gap-1 pt-[3px] pl-1 text-sm opacity-55" title={t("block.continues", {speaker: look.label})}>
      <CornerDownRight className="size-3 shrink-0" strokeWidth={1.75} style={{color: look.color}} />
      <span className="truncate" style={{color: look.color}}>{look.label}</span>
    </span>
  );
}

function DisplayText({text, sub, highlight}: {text: string; sub?: number; highlight: RegExp | null}) {
  const t = useT(story);
  return (
    <div data-text-sub={sub ?? ""} className={cn(proseClass, "selectable min-h-[calc(var(--story-leading,1.75)*1em)] cursor-text text-foreground/95")}>
      <MarkupText text={text} highlight={highlight} varTitle={(name) => t("markup.var", {name})} unknownTitle={t("markup.unknownTag")} />
    </div>
  );
}

function startTextEdit(index: number, sub: number | undefined, event: React.MouseEvent) {
  const offset = rawOffsetFromPoint(event.clientX, event.clientY);
  startEdit(index, {kind: "text", sub}, offset ?? "end");
}

const DialogueRow = memo(function DialogueRow(props: RowProps & {block: DialogueBlock}) {
  const {block, index, editing, highlight, selected} = props;
  const t = useT(story);
  const editingText = editing?.target.kind === "text";
  return (
    <RowFrame props={props} onTextMouseDown={(event) => startTextEdit(index, undefined, event)}>
      <div className="flex min-w-0 items-start gap-3 py-[var(--story-row-py,3px)] pr-3">
        <div className={cn(leftColumn, "pt-[1px]")}><SpeakerChip speaker={block.speaker} index={index} /></div>
        {editing?.target.kind === "raw" ? (
          <RawInline block={block} index={index} editing={editing} />
        ) : editingText ? (
          <LineEditor mode="block" value={block.text} index={index} caret={editing.caret} nonce={editing.nonce} placeholder={t("block.typeHere")} className="flex-1" />
        ) : (
          <div className="min-w-0 flex-1"><DisplayText text={block.text} highlight={highlight} /></div>
        )}
        <LineExtras index={index} speaker={block.speaker} options={block.options} form="dialogue" active={selected || editingText} />
      </div>
    </RowFrame>
  );
});

const NarrationRow = memo(function NarrationRow(props: RowProps & {block: NarrationBlock}) {
  const {block, index, editing, scopeSpeaker, highlight} = props;
  const t = useT(story);
  if (isMalformed(block)) {
    return (
      <RowFrame props={props}>
        <div className="flex min-w-0 items-start gap-3 py-[var(--story-row-py,3px)] pr-3">
          <div className={cn(leftColumn, "pt-[3px]")}><Chip className="text-danger/90"><AlertTriangle className="size-3" strokeWidth={1.75} />{t("block.malformed")}</Chip></div>
          {editing ? <RawInline block={block} index={index} editing={editing} /> : (
            <code className="min-w-0 flex-1 truncate pt-[3px] font-mono text-xs text-danger/85">{block.lines.join(" ⏎ ")}</code>
          )}
        </div>
      </RowFrame>
    );
  }
  return (
    <RowFrame props={props} onTextMouseDown={(event) => startTextEdit(index, undefined, event)}>
      <div className="flex min-w-0 items-start gap-3 py-[var(--story-row-py,3px)] pr-3">
        <div className={leftColumn}>{scopeSpeaker && <ScopeHint speaker={scopeSpeaker} />}</div>
        {editing?.target.kind === "raw" ? (
          <RawInline block={block} index={index} editing={editing} />
        ) : editing?.target.kind === "text" ? (
          <LineEditor mode="block" value={block.text} index={index} caret={editing.caret} nonce={editing.nonce} placeholder={t("block.typeNarration")} className="flex-1" />
        ) : (
          <div className="min-w-0 flex-1"><DisplayText text={block.text} highlight={highlight} /></div>
        )}
        {scopeSpeaker && editing?.target.kind !== "raw" && (
          <LineExtras index={index} speaker={scopeSpeaker} options={null} form="scoped" active={props.selected || editing?.target.kind === "text"} />
        )}
      </div>
    </RowFrame>
  );
});

const SpeakerRow = memo(function SpeakerRow(props: RowProps & {block: SpeakerBlock}) {
  const {block, index, editing, draftWithin, highlight} = props;
  const t = useT(story);
  if (editing?.target.kind === "raw") {
    return (
      <RowFrame props={props}>
        <div className="flex min-w-0 items-start gap-3 py-[var(--story-row-py,3px)] pr-3">
          <div className={leftColumn}><SpeakerChip speaker={block.speaker} index={index} /></div>
          <RawInline block={block} index={index} editing={editing} />
        </div>
      </RowFrame>
    );
  }
  const lines: ReactNode[] = [];
  const draftRow = (key: string) => draftWithin ? <DraftLine key={key} draft={draftWithin} /> : null;
  if (draftWithin && draftWithin.within?.sub === -1) lines.push(draftRow("draft-head"));
  block.texts.forEach((text, sub) => {
    const editingThis = editing?.target.kind === "text" && (editing.target.sub ?? 0) === sub;
    lines.push(
      <div key={sub} className="group/line flex min-w-0 items-start gap-3">
        {editingThis ? (
          <LineEditor mode="block" value={text} index={index} sub={sub} caret={editing!.caret} nonce={editing!.nonce} placeholder={t("block.typeHere")} className="flex-1" />
        ) : (
          <div className="min-w-0 flex-1"><DisplayText text={text} sub={sub} highlight={highlight} /></div>
        )}
        <LineExtras index={index} sub={sub} speaker={block.speaker} options={null} form="block" active={editingThis} lineHover />
      </div>,
    );
    if (draftWithin && draftWithin.within?.sub === sub) lines.push(draftRow(`draft-${sub}`));
  });
  return (
    <RowFrame props={props} onTextMouseDown={(event, sub) => startTextEdit(index, sub ?? 0, event)}>
      <div className="flex min-w-0 items-stretch gap-3 py-[var(--story-row-py,3px)] pr-3">
        <div className={cn(leftColumn, "pt-[1px]")}>
          <SpeakerChip speaker={block.speaker} index={index} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {lines}
          {block.texts.length === 0 && !draftWithin && <span className="pt-[3px] text-xs text-faint-foreground italic">{t("block.typeHere")}</span>}
        </div>
      </div>
    </RowFrame>
  );
});

// Commands -------------------------------------------------------------------------------

/** A command's kind as a compact chip: its icon and a short name (the source form on hover). */
function CommandTitle({name, known = true}: {name: string; known?: boolean}) {
  const t = useT(story);
  const spec = commandSpec(name);
  const tone = categoryTone[spec?.category ?? "system"];
  const Icon = spec?.icon;
  return (
    <span
      className={cn("inline-flex max-w-[11rem] shrink-0 items-center gap-1 rounded-[5px] py-px pr-1.5 pl-1", known ? cn(tone.soft, tone.text) : "bg-white/[0.06] text-muted-foreground")}
      title={`[${name}]`}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" strokeWidth={1.75} /> : <span className="font-mono text-xs">[ ]</span>}
      <span className={cn("truncate text-sm", !known && "font-mono")}>{known ? commandLabel(t, name) : name}</span>
    </span>
  );
}

const CommandRow = memo(function CommandRow(props: RowProps & {block: CommandBlock}) {
  const {block, index, editing} = props;
  const t = useT(story);
  const spec = commandSpec(block.name);
  const chapter = block.name === "chapter";
  const flowEdge = block.name === "else" || block.name === "endif";
  return (
    <RowFrame props={props} className={cn(chapter && "mt-3")}>
      <div className={cn("flex min-w-0 items-center gap-3 pr-3", chapter ? "py-1.5" : "py-[var(--story-row-py,3px)]", flowEdge && "opacity-80")}>
        <div className={leftColumn} />
        <CommandTitle name={block.name} known={!!spec} />
        {editing?.target.kind === "param" || editing?.target.kind === "more" ? (
          <ParamInline block={block} index={index} editing={editing as Editing & {target: {kind: "param"; param: string} | {kind: "more"}}} />
        ) : editing?.target.kind === "raw" ? (
          <RawInline block={block} index={index} editing={editing} />
        ) : (
          <>
            <CommandSummary block={block} />
            {!spec && <Chip className="shrink-0 text-faint-foreground">{t("block.unknownCommand")}</Chip>}
          </>
        )}
      </div>
      {chapter && <span aria-hidden className="mr-3 mb-1 ml-[8.25rem] h-px bg-cat-flow/20" />}
    </RowFrame>
  );
});

// Structure ------------------------------------------------------------------------------

const LabelRow = memo(function LabelRow(props: RowProps & {block: LabelBlock}) {
  const {block, index, editing} = props;
  const Icon = labelIcon;
  return (
    <RowFrame props={props} className="mt-2.5">
      <div className="flex min-w-0 items-center gap-3 py-1 pr-3">
        <div className={leftColumn} />
        <span className="inline-flex max-w-[60%] shrink-0 items-center gap-1 rounded-[5px] bg-cat-flow/10 py-px pr-1.5 pl-1 text-cat-flow" title={`*${block.name}`}>
          <Icon className="size-3.5 shrink-0" strokeWidth={2} />
          {editing?.target.kind !== "label" && <span className="truncate text-sm font-medium">{labelTitleOf(doc?.model.blocks[index - 1]) ?? block.name}</span>}
        </span>
        {editing?.target.kind === "label" ? (
          <LabelInline block={block} index={index} editing={editing} />
        ) : editing?.target.kind === "raw" ? (
          <RawInline block={block} index={index} editing={editing} />
        ) : (
          <span aria-hidden className="h-px flex-1 bg-cat-flow/20" />
        )}
      </div>
    </RowFrame>
  );
});

const CommentRow = memo(function CommentRow(props: RowProps & {block: CommentBlock}) {
  const {block, index, editing} = props;
  // The template's developer comment and a label's title line: kept in the file (text mode shows them), not rows.
  if ((isTemplateComment(block) || labelTitleOf(block) !== null) && editing?.target.kind !== "raw") return <div aria-hidden className="h-0" />;
  // The ids marker (the one the engine reads): a small mark in the line-number gutter, never selected.
  const blocks = doc?.model.blocks;
  if (isIdsMarker(block, blocks) && editing?.target.kind !== "raw") return <IdsMarker />;
  // A second copy, or one with more on the line: an ordinary comment with a gentle note and a remove button.
  const stray = !!blocks && isStrayIdsMarker(block, blocks);
  return (
    <RowFrame props={props}>
      <div className="flex min-w-0 items-center gap-3 py-[var(--story-row-py,3px)] pr-3">
        <div className={cn(leftColumn, "flex items-center justify-end pr-1 text-faint-foreground/70")}><Hash className="size-3" strokeWidth={1.75} /></div>
        {editing?.target.kind === "comment" ? (
          <CommentInline block={block} index={index} editing={editing} />
        ) : editing?.target.kind === "raw" ? (
          <RawInline block={block} index={index} editing={editing} />
        ) : stray ? (
          <StrayIdsMarker block={block} index={index} />
        ) : (
          <span className="min-w-0 flex-1 truncate text-sm text-faint-foreground italic">{block.text}</span>
        )}
      </div>
    </RowFrame>
  );
});

/** A comment that looks like the save marker but is not the one the engine reads: a note and one-click remove (undoable). */
function StrayIdsMarker({block, index}: {block: CommentBlock; index: number}) {
  const t = useT(story);
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <span className="min-w-0 truncate text-sm text-faint-foreground italic">{block.text}</span>
      <span className="flex shrink-0 items-center gap-1 text-sm text-warning">
        <TriangleAlert className="size-3.5" strokeWidth={1.75} />
        {t("block.strayIdsMarker")}
      </span>
      <button
        type="button"
        data-no-select=""
        title={t("block.strayIdsMarkerTip")}
        onClick={() => removeBlock(index)}
        className="h-6 shrink-0 rounded-md px-2 text-sm text-muted-foreground ring-1 ring-white/12 hover:bg-white/[0.06] hover:text-foreground"
      >
        {t("block.strayIdsMarkerRemove")}
      </button>
    </span>
  );
}

function IdsMarker() {
  const t = useT(story);
  return (
    <div data-no-select="" className="flex h-3.5 items-center">
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={-1} className="ml-4 flex size-3.5 cursor-help items-center justify-center text-faint-foreground/60 hover:text-muted-foreground" aria-label={t("block.idsMarker")}>
            <Fingerprint className="size-3" strokeWidth={1.75} />
          </span>
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-xs text-sm">{t("block.idsMarkerTip")}</TooltipContent>
      </Tooltip>
    </div>
  );
}

const ChoiceRow = memo(function ChoiceRow(props: RowProps & {block: ChoiceBlock}) {
  const {block, index, editing} = props;
  const t = useT(story);
  const closed = block.lines[block.lines.length - 1]!.trim() === "[endchoice]";
  if (editing?.target.kind === "raw") {
    return (
      <RowFrame props={props}>
        <div className="flex min-w-0 items-start gap-3 py-[var(--story-row-py,3px)] pr-3">
          <div className={cn(leftColumn, "flex justify-end")}><CommandTitle name="choice" /></div>
          <RawInline block={block} index={index} editing={editing} />
        </div>
      </RowFrame>
    );
  }
  return (
    <RowFrame props={props}>
      <div className="flex min-w-0 items-start gap-3 py-1 pr-3">
        <div className={cn(leftColumn, "flex justify-end pt-1")}><CommandTitle name="choice" /></div>
        <div className="min-w-0 flex-1 overflow-hidden rounded-md border border-cat-flow/20 bg-cat-flow/[0.04]">
          {block.items.map((item, sub) => {
            if (!item.option) {
              if (!item.raw?.trim()) return null;
              return <p key={sub} className="truncate px-2.5 py-0.5 font-mono text-xs text-faint-foreground">{item.raw}</p>;
            }
            const target = parseFlowTarget(item.option.target);
            const field = editing?.target.kind === "option" && editing.target.sub === sub ? editing.target.field ?? "text" : null;
            return (
              <div key={sub} className="flex min-h-7 items-center gap-2 border-b border-cat-flow/10 px-2.5 py-0.5 last:border-b-0">
                <Split className="size-3 shrink-0 text-cat-flow/70" strokeWidth={1.75} />
                {field === "text" ? (
                  <OptionInline block={block} index={index} editing={editing!} sub={sub} />
                ) : (
                  <span
                    className="min-w-0 flex-1 cursor-text truncate text-prose text-foreground/95"
                    onMouseDown={(event) => {
                      if (event.button !== 0 || event.shiftKey) return;
                      event.preventDefault();
                      event.stopPropagation();
                      startEdit(index, {kind: "option", sub}, "end");
                    }}
                  >
                    {item.option.text}
                  </span>
                )}
                {field === "target" ? (
                  <OptionInline block={block} index={index} editing={editing!} sub={sub} />
                ) : (
                  <Flagged value={target.label} also={target.scene}><TargetChip label={target.label} scene={target.scene} /></Flagged>
                )}
                {field === "condition" ? (
                  <OptionInline block={block} index={index} editing={editing!} sub={sub} />
                ) : item.option.condition && (
                  <span className="flex max-w-[40%] min-w-0 items-center gap-1 rounded-[5px] bg-white/[0.05] px-1.5 py-0.5">
                    <span className="font-mono text-xs text-cat-flow">if</span>
                    <ConditionText value={item.option.condition} />
                  </span>
                )}
              </div>
            );
          })}
          {!closed && <p className="px-2.5 py-1 text-sm text-warning">{t("block.unclosed", {close: "[endchoice]"})}</p>}
          {editing?.target.kind === "option" && <p className="hairline-t px-2.5 py-1 text-xs text-faint-foreground">{t("option.fieldsHint")}</p>}
        </div>
      </div>
    </RowFrame>
  );
});

const BodyRow = memo(function BodyRow(props: RowProps & {block: BodyBlock}) {
  const {block, index, editing} = props;
  const t = useT(story);
  const [expanded, setExpanded] = useState(false);
  const header = formatArgs(block.args);
  const limit = expanded ? block.body.length : 8;
  return (
    <RowFrame props={props}>
      <div className="flex min-w-0 items-start gap-3 py-1 pr-3">
        <div className={leftColumn} />
        <div className="min-w-0 flex-1 space-y-1">
          {editing?.target.kind === "raw" ? (
            <RawInline block={block} index={index} editing={editing} />
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-2 pt-[1px]">
                <CommandTitle name={block.kind} />
                {block.kind === "macro" ? (
                  <span className="truncate font-mono text-xs text-cat-system">{header || "—"}</span>
                ) : (
                  <span className="truncate font-mono text-xs text-muted-foreground">{header}</span>
                )}
                {!block.closed && <Chip className="text-warning">{t("block.unclosed", {close: `[end${block.kind}]`})}</Chip>}
              </div>
              <div className="well rounded-md px-2.5 py-1.5" data-no-select={editing?.target.kind === "body" ? "" : undefined}>
                {editing?.target.kind === "body" ? (
                  <BodyInline block={block} index={index} editing={editing} />
                ) : block.body.length === 0 ? (
                  <p className="text-xs text-faint-foreground">{t(block.kind === "macro" ? "block.emptyMacro" : "block.emptyCredits")}</p>
                ) : (
                  <>
                    <pre className="font-mono text-xs leading-[1.6] break-all whitespace-pre-wrap text-foreground/85">{block.body.slice(0, limit).join("\n")}</pre>
                    {block.body.length > 8 && (
                      <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-1 text-sm text-muted-foreground hover:text-foreground">
                        {expanded ? "−" : `+${block.body.length - 8}`} {t("block.lines", {count: block.body.length})}
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </RowFrame>
  );
});

const BlankRow = memo(function BlankRow(props: RowProps) {
  const {selected, scopeSpeaker, index, editing, block} = props;
  const t = useT(story);
  const look = useSpeakerLook(scopeSpeaker);
  if (editing?.target.kind === "raw") {
    return (
      <RowFrame props={props}>
        <div className="flex py-[var(--story-row-py,3px)] pr-3"><div className={leftColumn} /><RawInline block={block} index={index} editing={editing} /></div>
      </RowFrame>
    );
  }
  return (
    <RowFrame props={props} className={cn(selected ? "h-6" : "h-2.5")} hideLine={!selected}>
      <div className="flex h-full items-center gap-3 pr-3">
        <div className={leftColumn} />
        {selected && (
          <span className="text-xs text-faint-foreground">
            {t("block.blank")}{scopeSpeaker ? ` · ${t("block.scopeEnd", {speaker: look.label})}` : ""}
          </span>
        )}
      </div>
    </RowFrame>
  );
});

export const BlockRow = memo(function BlockRow(props: RowProps) {
  const {block} = props;
  switch (block.kind) {
    case "dialogue":
      return <DialogueRow {...props} block={block} />;
    case "narration":
      return <NarrationRow {...props} block={block} />;
    case "speaker":
      return <SpeakerRow {...props} block={block} />;
    case "command":
      return <CommandRow {...props} block={block} />;
    case "label":
      return <LabelRow {...props} block={block} />;
    case "comment":
      return <CommentRow {...props} block={block} />;
    case "choice":
      return <ChoiceRow {...props} block={block} />;
    case "macro":
    case "credits":
      return <BodyRow {...props} block={block} />;
    case "blank":
      return <BlankRow {...props} />;
  }
});

// The line being written ------------------------------------------------------------------

function DraftSpeaker({draft, scopeSpeaker}: {draft: Draft; scopeSpeaker: string | null}) {
  const t = useT(story);
  const anchor = useRef<HTMLButtonElement>(null);
  const picker = useEditor((state) => (state.picker && state.picker.purpose !== "block" ? state.picker : null));
  const look = useSpeakerLook(draft.speaker);
  return (
    <>
      <button
        ref={anchor}
        type="button"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => openSpeakerPicker("draft")}
        className="flex max-w-full min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1.5 pl-0.5 text-left transition-colors hover:bg-white/[0.06]"
      >
        {draft.speaker ? (
          <>
            <Avatar name={draft.speaker} size={20} />
            <span className="truncate text-base font-medium" style={{color: look.color ?? "var(--foreground)"}}>{look.label}</span>
          </>
        ) : scopeSpeaker && !draft.blankBefore ? (
          <ScopeHint speaker={scopeSpeaker} />
        ) : (
          <span className="flex items-center gap-1.5 pl-1 text-xs text-faint-foreground">
            <span className="size-1.5 rounded-full bg-white/25" />
            {t("block.narration")}
          </span>
        )}
      </button>
      {picker && <SpeakerPicker anchor={anchor.current} purpose={picker.purpose} current={draft.speaker} />}
    </>
  );
}

/** A draft inside a speaker block: only the text column. */
function DraftLine({draft}: {draft: Draft}) {
  const t = useT(story);
  // State, not a ref: a menu opened together with the line needs its anchor on the first render.
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const menuOpen = useEditor((state) => state.menuOpen);
  return (
    <div ref={setHost} className="relative min-w-0 rounded-[4px] bg-white/[0.035] ring-1 ring-blue/30">
      <LineEditor mode="draft" value={draft.text} caret={draft.caret} nonce={draft.nonce} placeholder={t("block.typeHere")} />
      {menuOpen && draft.text.startsWith("/") && <InsertMenu anchor={host} query={draft.text.slice(1)} />}
    </div>
  );
}

export function DraftRow({draft, scopeSpeaker}: {draft: Draft; scopeSpeaker: string | null}) {
  const t = useT(story);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const menuOpen = useEditor((state) => state.menuOpen);
  return (
    <div className="relative flex flex-col">
      {draft.blankBefore && (
        <div className="flex h-5 items-center pl-9">
          <div className={cn(leftColumn, "flex items-center")}>
            <span className="ml-[0.5625rem] h-px w-6 rounded-full bg-white/25" />
          </div>
          <span className="pl-3 text-xs text-faint-foreground">{t("block.blank")}</span>
        </div>
      )}
      <div className="flex items-start rounded-md bg-blue/[0.07] ring-1 ring-blue/45 ring-inset">
        <div className="w-9 shrink-0" />
        <div className="flex min-w-0 flex-1 items-start gap-3 py-[var(--story-row-py,3px)] pr-3">
          <div className={cn(leftColumn, "pt-[1px]")}>
            <DraftSpeaker draft={draft} scopeSpeaker={scopeSpeaker} />
          </div>
          <div ref={setHost} className="min-w-0 flex-1">
            <LineEditor
              mode="draft"
              value={draft.text}
              caret={draft.caret}
              nonce={draft.nonce}
              placeholder={draft.speaker ? t("block.typeHere") : t("block.typeNarration")}
            />
          </div>
          {draft.speaker && <DraftExtras speaker={draft.speaker} options={draft.options} />}
        </div>
      </div>
      {menuOpen && draft.text.startsWith("/") && <InsertMenu anchor={host} query={draft.text.slice(1)} />}
    </div>
  );
}
