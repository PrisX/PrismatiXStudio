import {memo, useMemo, useRef, useState, type ReactNode} from "react";
import {useStoryLang} from "./story-lang";
import {
  AlertTriangle, ArrowDown, ArrowUp, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleAlert, CornerDownRight, CornerLeftUp, Fingerprint, Hash,
  ListPlus, MoreHorizontal, Plus, Smile, Trash2, TriangleAlert, Wrench, type LucideIcon,
} from "lucide-react";
import {storyEditing} from "@/lib/i18n/messages/story-editing";
import {isExpressionChange} from "@/lib/story/expression-change";
import {cn} from "@/lib/utils";
import {diagnosticHeadline} from "@/components/studio/diagnostic-text";
import {useLocale, useT} from "@/lib/i18n";
import {commandLabel, story, valueLabel, type StoryKey} from "@/lib/i18n/messages/story";
import type {Diagnostic} from "@/lib/project/store";
import {categoryTone, commandSpec, labelIcon, useCommandCatalogVersion} from "@/lib/story/catalog";
import {parseFlowTarget} from "@/lib/story/analyze";
import {decodeValue, formatArgs} from "@/lib/story/args";
import type {MergeCheck} from "@/lib/story/line-options";
import type {
  BodyBlock, ChoiceEndBlock, ChoiceHeadBlock, CommandBlock, CommentBlock, DialogueBlock, LabelBlock, NarrationBlock, OptionBlock, SpeakerBlock, StoryBlock,
} from "@/lib/story/model";
import {optionRowsOf} from "@/lib/story/flat";
import {branchSummary} from "@/lib/story/choice-edit";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {ShortcutKeys} from "@/components/studio/primitives";
import {BreakpointDot, useStoppedOn} from "@/components/debug/breakpoints";
import {AiMark} from "./AiMark";
import {
  addLineToBranch, addOption, branchToLabelUnavailable, convertBranchToLabel, convertLabelToBranch, doc, isCollapsed, isMalformed,
  closeChoiceAt, labelToBranchUnavailable, moveOption, newDraftAt, openSpeakerPicker, removeBlock, removeOption, select, shownProse, startEdit, toggleCollapsed, useEditor,
  type Draft, type Editing,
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
import {LineVoice, subLine} from "./LineVoice";
import {isIdsMarker, isStrayIdsMarker, isTemplateComment} from "@/lib/story/layout";
import {labelHead} from "@/lib/story/scope";
import {shownValue} from "@/lib/story/value";
import {macroWords} from "@/lib/story/macros";
import {fieldReference, isMacroDocRow, isMacroEndRow, isMacroHeadRow, splitFieldReferences} from "@/lib/story/macro-rows";
import type {StoryLabels} from "@/lib/story/sdk/story-labels.js";
import {InfoTip} from "@/components/studio/info-tip";
import {FieldChip, FieldReference, useMacroFields} from "./macro-fields";
import {MapPlaceMark, useMapPlace} from "./MapPlaces";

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
  const path = doc?.path;
  // The Story debugger paused on this row's lines.
  const stopped = useStoppedOn(path, line, block.lines.length);
  return (
    <ProblemProvider value={marks}>
    <div
      data-row={index}
      data-stopped={stopped || undefined}
      className={cn(
        "group/row relative flex items-stretch rounded-md transition-colors duration-100",
        selected ? cn("bg-blue/[0.07] ring-1 ring-inset", focused ? "ring-blue/45" : "ring-blue/20") : "hover:bg-white/[0.025]",
        activeMatch && !selected && "bg-warning/[0.07]",
        stopped && "bg-warning/[0.12] ring-1 ring-warning/40 ring-inset",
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
        requestAnimationFrame(() => {
          // The second press of a double click lands here too: the editor it opened keeps the focus.
          if (useEditor.getState().editing) return;
          (document.querySelector("[data-story-surface]") as HTMLElement | null)?.focus({preventScroll: true});
        });
      }}
      onDoubleClick={(event) => {
        if (interactive(event.target)) return;
        startEdit(index);
      }}
    >
      <div className="flex w-12 shrink-0 items-start justify-end gap-1 pt-[calc(var(--story-row-py,3px)+2px)] pr-2">
        {path && !hideLine && <span className="mr-auto pl-0.5"><BreakpointDot path={path} line={line} /></span>}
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
          {path && <AiMark path={path} line={line} count={block.lines.length} />}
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
  // A custom command's line said by one of its fields (`@%誰`): the field's chip.
  const field = useMacroFields() ? fieldReference(speaker) : null;
  if (field) {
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
          className="flex max-w-full min-w-0 items-center rounded-md py-0.5 pr-1 text-left transition-colors hover:bg-white/[0.06]"
        >
          <FieldReference name={field} />
        </button>
        {picker && <SpeakerPicker anchor={anchor.current} purpose="block" index={index} current={speaker} />}
      </>
    );
  }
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
  const macro = useMacroFields();
  // In a custom command's definition, `%台詞` is the field's chip.
  const parts = macro && text.includes("%") ? splitFieldReferences(text, macro.fields.map((field) => field.name)) : null;
  return (
    <div data-text-sub={sub ?? ""} lang={useStoryLang()} className={cn(proseClass, "selectable min-h-[calc(var(--story-leading,1.75)*1em)] cursor-text text-foreground/95")}>
      {parts && parts.some((part) => "field" in part) ? parts.map((part, at) => ("field" in part
        ? <FieldReference key={at} name={part.field} className="mx-0.5 align-[2px]" />
        : <MarkupText key={at} text={part.text} highlight={highlight} varTitle={(name) => t("markup.var", {name})} unknownTitle={t("markup.unknownTag")} />))
        : <MarkupText text={text} highlight={highlight} varTitle={(name) => t("markup.var", {name})} unknownTitle={t("markup.unknownTag")} />}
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
        {!block.options?.some((option) => option.name === "voice") && <LineVoice path={doc?.path} line={props.line} />}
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
          <div className="min-w-0 flex-1"><DisplayText text={shownProse(block.text)} highlight={highlight} /></div>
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
          <div className="min-w-0 flex-1"><DisplayText text={shownProse(text)} sub={sub} highlight={highlight} /></div>
        )}
        <LineExtras index={index} sub={sub} speaker={block.speaker} options={null} form="block" active={editingThis} lineHover />
        <LineVoice path={doc?.path} line={subLine(props.line, block.lines, sub)} />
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
function CommandTitle({name, known = true, as}: {name: string; known?: boolean; as?: {label: string; icon: LucideIcon}}) {
  const t = useT(story);
  const spec = commandSpec(name);
  const tone = categoryTone[spec?.category ?? "system"];
  const Icon = as?.icon ?? spec?.icon;
  return (
    <span
      className={cn("inline-flex max-w-[11rem] shrink-0 items-center gap-1 rounded-[5px] py-px pr-1.5 pl-1", known ? cn(tone.soft, tone.text) : "bg-white/[0.06] text-muted-foreground")}
      title={`[${name}]`}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" strokeWidth={1.75} /> : <span className="font-mono text-xs">[ ]</span>}
      <span className={cn("truncate text-sm", !known && "font-mono")}>{as?.label ?? (known ? commandLabel(t, name) : name)}</span>
    </span>
  );
}

const CommandRow = memo(function CommandRow(props: RowProps & {block: CommandBlock}) {
  const {block} = props;
  const t = useT(story);
  const macro = useMacroFields();
  if (macro && isMacroHeadRow(block)) return <MacroHeadRow {...props} />;
  if (macro && isMacroEndRow(block)) return <MacroEndRow {...props} />;
  return <PlainCommandRow {...props} t={t} />;
});

function PlainCommandRow(props: RowProps & {block: CommandBlock; t: ReturnType<typeof useT<StoryKey>>}) {
  const {block, index, editing, t} = props;
  const te = useT(storyEditing);
  // A command of the project's own made or renamed a moment ago: the row learns it as the catalog does.
  useCommandCatalogVersion();
  const spec = commandSpec(block.name);
  // A line the parser could not read as one command (`[endchoice] ; done`): shown as written, as a problem line.
  if (block.name === "" && editing?.target.kind !== "raw") {
    return (
      <RowFrame props={props}>
        <div className="flex min-w-0 items-center gap-3 py-[var(--story-row-py,3px)] pr-3">
          <div className={leftColumn} />
          <span className="shrink-0 rounded-[5px] bg-danger/12 px-1.5 py-px text-sm text-danger">{t("block.malformed")}</span>
          <span className="truncate font-mono text-sm text-muted-foreground">{block.lines.join(" ").trim()}</span>
        </div>
      </RowFrame>
    );
  }
  const chapter = block.name === "chapter";
  const flowEdge = block.name === "else" || block.name === "endif";
  // `[show 角色 表情]` for a character already on stage reads as what it does: 換表情.
  const expressionChange = block.name === "show" && !!doc && isExpressionChange(doc.model.blocks, index) ? {label: te("expression.title"), icon: Smile} : undefined;
  return (
    <RowFrame props={props} className={cn(chapter && "mt-3")}>
      <div className={cn("flex min-w-0 items-center gap-3 pr-3", chapter ? "py-1.5" : "py-[var(--story-row-py,3px)]", flowEdge && "opacity-80")}>
        <div className={leftColumn} />
        <CommandTitle name={block.name} known={!!spec} as={expressionChange} />
        {editing?.target.kind === "param" || editing?.target.kind === "more" ? (
          <ParamInline block={block} index={index} editing={editing as Editing & {target: {kind: "param"; param: string} | {kind: "more"}}} />
        ) : editing?.target.kind === "raw" ? (
          <RawInline block={block} index={index} editing={editing} />
        ) : (
          <>
            <CommandSummary block={block} expressionChange={!!expressionChange} />
            {!spec && <Chip className="shrink-0 text-faint-foreground">{t("block.unknownCommand")}</Chip>}
          </>
        )}
      </div>
      {chapter && <span aria-hidden className="mr-3 mb-1 ml-[8.25rem] h-px bg-cat-flow/20" />}
    </RowFrame>
  );
}

// Custom command definitions: the [macro] line as the command's label and fields, its body as ordinary rows, and [endmacro].

/** A definition's first row: what the command is called and the fields it takes (the inspector edits them). */
function MacroHeadRow(props: RowProps & {block: CommandBlock}) {
  const {block, index, editing} = props;
  const t = useT(story);
  const locale = useLocale((state) => state.locale);
  const macro = useMacroFields()!;
  const words = macroWords({name: macro.shape.name, description: macro.shape.description, labels: macro.shape.labels as StoryLabels}, locale);
  const label = words.label ?? macro.shape.name;
  return (
    <RowFrame props={props} className="mt-2">
      <div className="flex min-w-0 items-center gap-2 py-1 pr-3">
        <div className={cn(leftColumn, "flex justify-end")}><CommandTitle name="macro" /></div>
        {editing?.target.kind === "raw" ? (
          <RawInline block={block} index={index} editing={editing} />
        ) : (
          <>
            <span className="min-w-0 shrink truncate text-base font-medium text-foreground" title={label !== macro.shape.name ? `[${macro.shape.name}]` : undefined}>{label}</span>
            {words.hint && <InfoTip side="bottom">{words.hint}</InfoTip>}
            <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
              {macro.fields.map((field) => (
                <FieldChip
                  key={field.name}
                  field={field}
                  suffix={field.defaultRaw !== undefined ? <span className="shrink-0 text-faint-foreground">= {shownDefault(t, field.defaultRaw)}</span> : undefined}
                />
              ))}
              {macro.fields.length === 0 && <span className="text-sm text-faint-foreground">{t("macro.noFields")}</span>}
            </span>
            {!macro.closed && <Chip className="shrink-0 text-warning">{t("block.unclosed", {close: "[endmacro]"})}</Chip>}
          </>
        )}
      </div>
    </RowFrame>
  );
}

/** A default as the author reads it: a position's or a value's word, quotes taken off. */
function shownDefault(t: ReturnType<typeof useT<StoryKey>>, raw: string): string {
  const value = decodeValue(raw);
  return value === "" ? "“”" : valueLabel(t, value);
}

/** A definition's `[endmacro]`: where its lines end, and a line added there. */
function MacroEndRow(props: RowProps & {block: CommandBlock}) {
  const {block, index, editing} = props;
  const t = useT(story);
  return (
    <RowFrame props={props}>
      <div className="flex min-w-0 items-center gap-3 py-[var(--story-row-py,3px)] pr-3">
        <div className={cn(leftColumn, "flex justify-end")}>
          <span aria-hidden className="mr-[3px] h-2.5 w-2.5 rounded-bl-[3px] border-b border-l border-cat-system/40" />
        </div>
        {editing?.target.kind === "raw" ? <RawInline block={block} index={index} editing={editing} /> : (
          <>
            <span className="truncate text-sm text-faint-foreground">{t("macro.end")}</span>
            <button
              type="button"
              data-no-select=""
              onClick={(event) => {
                event.stopPropagation();
                newDraftAt(index, {speaker: null});
              }}
              className="flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 hover:bg-white/[0.06] hover:text-foreground focus-visible:opacity-100"
            >
              <Plus className="size-3.5" strokeWidth={2} />{t("macro.addLine")}
            </button>
          </>
        )}
      </div>
    </RowFrame>
  );
}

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
          {editing?.target.kind !== "label" && <span className="truncate text-sm font-medium">{labelHead(block.name).name}</span>}
        </span>
        {/* A subroutine's parameters, each with its default. */}
        {editing?.target.kind !== "label" && editing?.target.kind !== "raw" && labelHead(block.name).params.map((param) => (
          <span key={param.name} className="shrink-0 rounded-[5px] border border-cat-flow/25 px-1.5 text-sm text-cat-flow/90">
            {param.name}<span className="text-faint-foreground"> = {shownValue(param.raw) || "“”"}</span>
          </span>
        ))}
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
  if (isTemplateComment(block) && editing?.target.kind !== "raw") return <div aria-hidden className="h-0" />;
  // The ids marker (the one the engine reads): a small mark in the line-number gutter, never selected.
  const blocks = doc?.model.blocks;
  if (isIdsMarker(block, blocks) && editing?.target.kind !== "raw") return <IdsMarker />;
  // A custom command's documentation: its header row and the inspector show it.
  if (blocks && isMacroDocRow(block, blocks) && editing?.target.kind !== "raw") return <div aria-hidden className="h-0" />;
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

// Choices: the [choice] line, each option with its lines under it (ordinary rows, one level deeper), and [endchoice].

const ChoiceHeadRow = memo(function ChoiceHeadRow(props: RowProps & {block: ChoiceHeadBlock}) {
  const {block, index, editing} = props;
  const t = useT(story);
  const options = doc ? optionRowsOf(doc.model.blocks, index).length : 0;
  const settings = formatArgs(block.args ?? []);
  return (
    <RowFrame props={props}>
      <div className="flex min-w-0 items-center gap-3 py-[var(--story-row-py,3px)] pr-3">
        <div className={cn(leftColumn, "flex justify-end")}><CommandTitle name="choice" /></div>
        {editing?.target.kind === "raw" ? (
          <RawInline block={block} index={index} editing={editing} />
        ) : (
          <>
            <span className="truncate text-sm text-muted-foreground">{t("block.options", {count: options})}</span>
            {settings && <Chip mono className="text-faint-foreground">{settings}</Chip>}
            {!block.closed && (
              <>
                <Chip className="text-warning">{t("block.choiceUnclosed")}</Chip>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    closeChoiceAt(index);
                  }}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[5px] bg-white/[0.06] px-1.5 text-sm text-foreground/90 transition-colors hover:bg-white/[0.11]"
                >
                  <Wrench className="size-3" strokeWidth={1.75} />{t("block.closeChoice")}
                </button>
              </>
            )}
            <ChoiceFoldAll index={index} />
          </>
        )}
      </div>
    </RowFrame>
  );
});

/** Hover action on the [choice] line: fold or unfold every option's lines. */
function ChoiceFoldAll({index}: {index: number}) {
  const t = useT(story);
  useEditor((state) => state.collapsed);
  const rows = doc ? optionRowsOf(doc.model.blocks, index) : [];
  if (rows.length === 0) return null;
  const allFolded = rows.every((row) => isCollapsed(row));
  return (
    <button
      type="button"
      data-no-select=""
      title={allFolded ? t("choice.expandAll") : t("choice.collapseAll")}
      onClick={(event) => {
        event.stopPropagation();
        toggleCollapsed(rows[0]!, {all: true, value: !allFolded});
      }}
      className="ml-auto flex size-6 shrink-0 items-center justify-center rounded-md text-faint-foreground opacity-0 transition-opacity group-hover/row:opacity-100 hover:bg-white/[0.06] hover:text-foreground focus-visible:opacity-100"
    >
      {allFolded ? <ChevronsUpDown className="size-3.5" strokeWidth={1.75} /> : <ChevronsDownUp className="size-3.5" strokeWidth={1.75} />}
    </button>
  );
}

const OptionRow = memo(function OptionRow(props: RowProps & {block: OptionBlock}) {
  const {block, index, editing, selected} = props;
  const t = useT(story);
  const collapsedState = useEditor((state) => state.collapsed);
  const list = doc?.model.blocks ?? [];
  const summary = useMemo(() => branchSummary(list, index), [list, index]);
  const folded = useMemo(() => isCollapsed(index), [index, collapsedState, list]);
  // A choice drawn on a map (Map select's [map.open] before it): a pin for a place on the map, a list mark for one beside it.
  const mapPlace = useMapPlace(list, index);
  const conditionColumn = useMemo(() => optionRowsOf(list, index).some((row) => list[row]?.kind === "option" && !!(list[row] as OptionBlock).option?.condition), [list, index]);
  if (!block.option || editing?.target.kind === "raw") {
    return (
      <RowFrame props={props}>
        <div className="flex min-w-0 items-start gap-3 py-[var(--story-row-py,3px)] pr-3">
          <div className={cn(leftColumn, "flex justify-end pt-[3px]")}><OptionMark /></div>
          {editing ? <RawInline block={block} index={index} editing={editing} /> : (
            <code className="min-w-0 flex-1 truncate pt-[3px] font-mono text-sm text-danger/85">{block.lines[0]?.trim()}</code>
          )}
        </div>
      </RowFrame>
    );
  }
  const option = block.option;
  const target = parseFlowTarget(option.target);
  const hasTarget = !!option.target.trim();
  const field = editing?.target.kind === "option" ? editing.target.field ?? "text" : null;
  return (
    <RowFrame props={props}>
      <div className="flex min-w-0 items-center gap-3 py-[var(--story-row-py,3px)] pr-3">
        <div className={cn(leftColumn, "flex items-center justify-end gap-1")}>
          {summary ? (
            <button
              type="button"
              data-no-select=""
              aria-expanded={!folded}
              title={folded ? t("choice.expand") : t("choice.collapse")}
              onClick={(event) => {
                event.stopPropagation();
                toggleCollapsed(index);
              }}
              className="flex size-5 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.06] hover:text-foreground"
            >
              <ChevronRight className={cn("size-3.5 transition-transform duration-150", !folded && "rotate-90")} strokeWidth={2} />
            </button>
          ) : null}
          {mapPlace ? <MapPlaceMark place={mapPlace} /> : <OptionMark />}
        </div>
        {field === "text" ? (
          <OptionInline block={block} index={index} editing={editing!} />
        ) : (
          <span
            className="min-w-0 shrink cursor-text truncate text-prose font-medium text-foreground"
            onMouseDown={(event) => {
              if (event.button !== 0 || event.shiftKey) return;
              event.preventDefault();
              event.stopPropagation();
              startEdit(index, {kind: "option", field: "text"}, "end");
            }}
          >
            {option.text}
          </span>
        )}
        {folded && summary && (
          <button
            type="button"
            data-no-select=""
            onClick={(event) => {
              event.stopPropagation();
              toggleCollapsed(index, {value: false});
            }}
            className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left text-sm text-muted-foreground hover:text-foreground"
            title={t("choice.expand")}
          >
            <span className="min-w-0 truncate">{shownProse(summary.first)}</span>
            <span className="shrink-0 text-faint-foreground">· {t("choice.lines", {count: summary.count})}</span>
          </button>
        )}
        {!(folded && summary) && <span className="flex-1" />}
        {/* A choice whose options have conditions keeps them in one fixed column, so the jump targets line up option under option. */}
        {field === "target" ? (
          <OptionInline block={block} index={index} editing={editing!} />
        ) : hasTarget ? (
          <span className="flex max-w-[12rem] min-w-0 shrink items-center gap-1" title={summary ? t("choice.thenTip") : undefined}>
            {summary && <span className="shrink-0 text-sm text-muted-foreground">{t("choice.then")}</span>}
            <Flagged value={target.label} also={target.scene}><TargetChip label={target.label} scene={target.scene} /></Flagged>
          </span>
        ) : null}
        {field === "condition" ? (
          <OptionInline block={block} index={index} editing={editing!} />
        ) : option.condition ? (
          <span className={cn("flex min-w-0 items-center gap-1 rounded-[5px] bg-white/[0.05] px-1.5 py-0.5", conditionColumn ? "w-[14rem] shrink-0" : "max-w-[14rem] shrink")}>
            <span className="font-mono text-xs text-cat-flow">if</span>
            <ConditionText value={option.condition} />
          </span>
        ) : conditionColumn && <span aria-hidden className="w-[14rem] shrink-0" />}
        {!field && <OptionActions index={index} selected={selected} />}
      </div>
      {!summary && !hasTarget && !field && (
        <button
          type="button"
          data-no-select=""
          onClick={(event) => {
            event.stopPropagation();
            addLineToBranch(index);
          }}
          className="mb-0.5 ml-[calc(6rem+0.75rem+14px)] flex h-6 items-center gap-1.5 self-start rounded-md px-1.5 text-sm text-faint-foreground hover:bg-white/[0.05] hover:text-muted-foreground"
        >
          <Plus className="size-3.5" strokeWidth={2} />
          {t("choice.addLine")}
        </button>
      )}
      {field && <p className="ml-[calc(6rem+0.75rem)] pb-1 text-sm text-faint-foreground">{t("option.fieldsHint")}</p>}
    </RowFrame>
  );
});

function OptionMark() {
  return <span aria-hidden className="size-1.5 shrink-0 rotate-45 rounded-[1px] bg-cat-flow/80" />;
}

/** An option row's hover actions: a line at the end of its lines, and the rest in a menu. */
function OptionActions({index, selected}: {index: number; selected: boolean}) {
  const t = useT(story);
  const [open, setOpen] = useState(false);
  const toLabel = open && branchToLabelUnavailable(index) === null;
  const toBody = open && labelToBranchUnavailable(index) === null;
  const rows = doc ? optionRowsOf(doc.model.blocks, index) : [];
  const order = rows.indexOf(index);
  return (
    <span className={cn("flex shrink-0 items-center gap-0.5 transition-opacity", selected || open ? "opacity-100" : "opacity-0 group-hover/row:opacity-100 focus-within:opacity-100")}>
      <button
        type="button"
        data-no-select=""
        title={t("choice.addLineTip")}
        aria-label={t("choice.addLineTip")}
        onClick={(event) => {
          event.stopPropagation();
          addLineToBranch(index);
        }}
        className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
      >
        <Plus className="size-3.5" strokeWidth={2} />
      </button>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-no-select=""
            aria-label={t("toolbar.more")}
            onMouseDown={(event) => event.stopPropagation()}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          >
            <MoreHorizontal className="size-3.5" strokeWidth={2} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="glass-strong w-64 border-white/10">
          <DropdownMenuItem className="gap-2 text-sm" onSelect={() => requestAnimationFrame(() => addLineToBranch(index))}>
            <Plus className="size-4" strokeWidth={1.75} />{t("choice.addLineTip")}
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2 text-sm" onSelect={() => requestAnimationFrame(() => addOption(index))}>
            <ListPlus className="size-4" strokeWidth={1.75} />{t("choice.addOptionTip")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2 text-sm" disabled={order <= 0} onSelect={() => requestAnimationFrame(() => moveOption(index, -1))}>
            <ArrowUp className="size-4" strokeWidth={1.75} />{t("choice.moveUp")}<DropdownMenuShortcut><ShortcutKeys shortcut="alt+arrowup" /></DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem className="gap-2 text-sm" disabled={order < 0 || order >= rows.length - 1} onSelect={() => requestAnimationFrame(() => moveOption(index, 1))}>
            <ArrowDown className="size-4" strokeWidth={1.75} />{t("choice.moveDown")}<DropdownMenuShortcut><ShortcutKeys shortcut="alt+arrowdown" /></DropdownMenuShortcut>
          </DropdownMenuItem>
          {(toLabel || toBody) && <DropdownMenuSeparator />}
          {toLabel && (
            <DropdownMenuItem className="gap-2 text-sm" title={t("choice.toLabelTip")} onSelect={() => requestAnimationFrame(() => void convertBranchToLabel(index))}>
              <CornerDownRight className="size-4" strokeWidth={1.75} />{t("choice.toLabel")}
            </DropdownMenuItem>
          )}
          {toBody && (
            <DropdownMenuItem className="gap-2 text-sm" title={t("choice.toBodyTip")} onSelect={() => requestAnimationFrame(() => void convertLabelToBranch(index))}>
              <CornerLeftUp className="size-4" strokeWidth={1.75} />{t("choice.toBody")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="gap-2 text-sm text-danger focus:text-danger" onSelect={() => requestAnimationFrame(() => void removeOption(index))}>
            <Trash2 className="size-4" strokeWidth={1.75} />{t("choice.remove")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

const ChoiceEndRow = memo(function ChoiceEndRow(props: RowProps & {block: ChoiceEndBlock}) {
  const {block, index, editing} = props;
  const t = useT(story);
  return (
    <RowFrame props={props}>
      <div className="flex min-w-0 items-center gap-3 py-[var(--story-row-py,3px)] pr-3">
        <div className={cn(leftColumn, "flex justify-end")}>
          <span aria-hidden className="mr-[3px] h-2.5 w-2.5 rounded-bl-[3px] border-b border-l border-cat-flow/40" />
        </div>
        {editing?.target.kind === "raw" ? <RawInline block={block} index={index} editing={editing} /> : (
          <>
            <span className="truncate text-sm text-faint-foreground" title={t("choice.endTip")}>{t("choice.end")}</span>
            <button
              type="button"
              data-no-select=""
              title={t("choice.addOptionTip")}
              onClick={(event) => {
                event.stopPropagation();
                addOption(index);
              }}
              className="flex h-6 shrink-0 items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
            >
              <Plus className="size-3.5" strokeWidth={2} />{t("choice.addOption")}
            </button>
          </>
        )}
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
    case "choiceHead":
      return <ChoiceHeadRow {...props} block={block} />;
    case "option":
      return <OptionRow {...props} block={block} />;
    case "choiceEnd":
      return <ChoiceEndRow {...props} block={block} />;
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

/** The space a row at `depth` is indented by, with its guide lines (as RowFrame draws them). */
function DepthGuides({depth}: {depth: number}) {
  if (depth <= 0) return null;
  return (
    <span aria-hidden className="relative shrink-0 self-stretch" style={{width: depth * 14}}>
      {Array.from({length: depth}, (_, level) => (
        <span key={level} className="absolute top-0 bottom-0 w-px bg-cat-flow/15" style={{left: level * 14 + 4}} />
      ))}
    </span>
  );
}

export function DraftRow({draft, scopeSpeaker, depth = 0, branchEnd = false}: {
  draft: Draft;
  scopeSpeaker: string | null;
  depth?: number;
  /** The line is the last of an option's lines (an empty Enter there offers the next option). */
  branchEnd?: boolean;
}) {
  const t = useT(story);
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const menuOpen = useEditor((state) => state.menuOpen);
  if (draft.option) {
    return (
      <div className="relative flex flex-col">
        <div className="flex items-center rounded-md bg-blue/[0.07] ring-1 ring-blue/45 ring-inset">
          <div className="w-12 shrink-0" />
          <DepthGuides depth={depth} />
          <div className="flex min-w-0 flex-1 items-center gap-3 py-[var(--story-row-py,3px)] pr-3">
            <div className={cn(leftColumn, "flex justify-end")}><OptionMark /></div>
            <div className="min-w-0 flex-1 font-medium">
              <LineEditor mode="draft" value={draft.text} caret={draft.caret} nonce={draft.nonce} placeholder={t("choice.nextOption")} />
            </div>
          </div>
        </div>
      </div>
    );
  }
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
      <div className="flex items-stretch rounded-md bg-blue/[0.07] ring-1 ring-blue/45 ring-inset">
        <div className="w-12 shrink-0" />
        <DepthGuides depth={depth} />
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
              placeholder={branchEnd ? t("choice.branchLine") : draft.speaker ? t("block.typeHere") : t("block.typeNarration")}
            />
          </div>
          {draft.speaker && <DraftExtras speaker={draft.speaker} options={draft.options} />}
        </div>
      </div>
      {menuOpen && draft.text.startsWith("/") && <InsertMenu anchor={host} query={draft.text.slice(1)} />}
    </div>
  );
}
