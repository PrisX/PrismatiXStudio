import {useEffect, useMemo, useState, type ReactNode} from "react";
import {AlignLeft, ArrowDown, ArrowUp, CornerDownRight, CornerLeftUp, Asterisk, Braces, Clapperboard, CopyPlus, EyeOff, FileCode2, MessageSquare, MessageSquareQuote, MessagesSquare, Minus, Plus, ScrollText, Smile, Split, SquareMousePointer, Trash2, type LucideIcon, Wrench, X} from "lucide-react";
import {cn} from "@/lib/utils";
import {diagnosticHeadline} from "@/components/studio/diagnostic-text";
import {useT} from "@/lib/i18n";
import {commandHint, commandLabel, paramLabel, story, valueLabel} from "@/lib/i18n/messages/story";
import {storyEditing} from "@/lib/i18n/messages/story-editing";
import {isExpressionChange} from "@/lib/story/expression-change";
import {useFileDiagnostics} from "@/lib/project/diagnostics";
import {useProject, type Diagnostic} from "@/lib/project/store";
import {useResolveStoryAsset} from "@/lib/project/assets";
import {parseFlowTarget} from "@/lib/story/analyze";
import {encodeValue, formatArgs, parseArgs, tokenize} from "@/lib/story/args";
import {actorActions, categoryTone, commandSpec, type ParamSpec} from "@/lib/story/catalog";
import {readParam, readResult, unknownArgs, writeParam, writeResult} from "@/lib/story/edit";
import {blockAtLine, rawBlock, renameLabelReferences, serializeBlocks} from "@/lib/story/editor-ops";
import {optionIndex, readOption} from "@/lib/story/line-options";
import type {
  BodyBlock, CommandBlock, CommentBlock, DialogueBlock, LabelBlock, NarrationBlock, OptionBlock, SpeakerBlock, StoryArg, StoryBlock,
} from "@/lib/story/model";
import {choiceStructure, isMacroEndRow, isMacroHeadRow, macroStructure, optionRowsOf} from "@/lib/story/flat";
import {branchSummary} from "@/lib/story/choice-edit";
import {withChanges} from "@/lib/story/parse";
import {simulateStage, type StageState} from "@/lib/story/stage";
import {easeAt, mixCamera} from "@/lib/story/camera-depth";
import {StageView} from "@/components/stage/StageView";
import {PreviewSurface} from "@/components/preview/PreviewSurface";
import {PseudoToggle} from "@/components/preview/PseudoToggle";
import {EmptyState, IconButton, PanelHeader, Section, Segmented} from "@/components/studio/primitives";
import {direction} from "@/lib/i18n/messages/direction";
import {Field, Picker, TextInput} from "@/components/studio/fields";
import {Checkbox} from "@/components/ui/checkbox";
import {
  addLineToBranch, addOption, applySpeaker, bindDoc, branchToLabelUnavailable, commitBlock, convertBranchToLabel, convertLabelToBranch, deleteSelection,
  doc, duplicateSelection, isMalformed, labelToBranchUnavailable, moveOption, removeOption, select, selectionRange, setLineOption, setOption, setParam, setParams,
  setMode, startEdit, toggleCommentSelection, toggleRightColumn, useEditor, writeText,
} from "./controller";
import {Button} from "@/components/ui/button";
import {InfoTip} from "@/components/studio/info-tip";
import {
  AssetField, CharacterField, EnumField, ExpressionGrid, LabelField, ParamField, PositionField, SceneField, TabPicks, TextArea, VariableField,
} from "./ParamFields";
import {quickFixes, useQuietBlocks} from "./problems";
import {useSpeakerLook} from "./media";
import {TextStyleSection} from "./TextStyle";
import {InlineSection} from "./InlineTools";
import {CallFields, LabelParamsEditor} from "./SubroutineFields";
import {ForFields} from "./CollectionFields";
import {ChangeFields, ConditionBuilder, DeclarationFields, OptionConditionFields} from "./VariableFields";
import {TransitionField} from "./staging-ui";
import {StageDragLayer, StageTools, useStageTools} from "./stage-drag";
import {MusicFields} from "./MusicFields";
import {StageCommandFields, stageCommandAdvanced, stageCommandNames} from "./StageFields";
import {openPerformance} from "@/workspaces/motion/performances/open";
import {openSaveCommand} from "./SaveMacroDialog";
import {MacroInspector} from "./MacroInspector";
import {MapOpenFields} from "./MapPlaces";
import {PackCommandFields} from "./PackFields";
import {mapOpenCommand} from "@/lib/story/map-choice";
import {MacroFieldsContext, type MacroFieldsInfo} from "./macro-fields";
import {macroShapeAt} from "@/lib/story/macro-rows";
import {labelHead, labelLine, type LabelParam} from "@/lib/story/scope";

// The right panel: every setting of the selected block as a control, its
// source, its problems and the Stage as it looks at this line.

export function Header({icon: Icon, tone, title, subtitle, children}: {icon: LucideIcon; tone: string; title: ReactNode; subtitle?: ReactNode; children?: ReactNode}) {
  return (
    <div className="hairline-b flex items-start gap-2.5 px-3 py-3">
      <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md border border-current/20", tone)}>
        <Icon className="size-3.5" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold tracking-[-0.01em] text-foreground">{title}</p>
        {subtitle && <p className="truncate text-xs text-faint-foreground">{subtitle}</p>}
      </div>
      <div className="flex shrink-0 items-center">{children}</div>
    </div>
  );
}

export function BlockActions() {
  const t = useT(story);
  return (
    <>
      <IconButton icon={CopyPlus} label={t("inspector.duplicate")} shortcut="mod+d" onClick={duplicateSelection} />
      <IconButton icon={MessageSquareQuote} label={t("inspector.commentOut")} shortcut="mod+/" onClick={toggleCommentSelection} />
      <IconButton icon={Trash2} label={t("inspector.delete")} shortcut="mod+shift+k" tone="danger" onClick={deleteSelection} />
    </>
  );
}

export function Inspector({path}: {path: string | null}) {
  const t = useT(story);
  const text = useProject((state) => (path ? state.documents[path]?.text ?? null : null));
  const focus = useEditor((state) => state.focus);
  const anchor = useEditor((state) => state.anchor);
  const draft = useEditor((state) => state.draft);
  const diagnostics = useFileDiagnostics(path);
  // Like the row: the block being written shows its problems once it is left.
  const quiet = useQuietBlocks().includes(focus);
  bindDoc(path, text);
  const blocks = doc && doc.path === path ? doc.model.blocks : [];
  const index = Math.min(focus, blocks.length - 1);
  const block = blocks[index];
  const multi = anchor !== focus;
  const lineStart = doc?.starts[index] ?? 0;

  const problems = useMemo(() => {
    if (!path || !block || !doc || quiet) return [] as Diagnostic[];
    const starts = doc.starts;
    return diagnostics.filter((diagnostic) => diagnostic.file?.toLowerCase() === path.toLowerCase() && diagnostic.line !== undefined &&
      blockAtLine(starts, diagnostic.line - 1) === index);
  }, [diagnostics, path, block, index, quiet]);

  if (!path || !doc) return <PanelHeader title={t("inspector.title")} />;

  return (
    <TabPicks>
    <div data-story-details="" className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!block || draft ? (
          <>
            <PanelHeader title={t("inspector.title")} />
            <EmptyState icon={SquareMousePointer} title={t("inspector.nothing")} description={t("inspector.nothingHint")} />
          </>
        ) : multi ? (
          <MultiInspector />
        ) : (
          <div key={`${path}:${index}:${block.kind}:${isMalformed(block) ? "!" : ""}`}>
            <MacroFieldsContext.Provider value={macroFieldsAt(blocks, index)}>
              <BlockInspector block={block} index={index} />
            </MacroFieldsContext.Provider>
            {problems.length > 0 && (
              <Section title={t("inspector.problems")}>
                {problems.map((problem, at) => (
                  <div key={at} className="space-y-1">
                    <p className={cn("text-sm leading-snug", problem.severity === "error" ? "text-danger" : "text-warning")} title={problem.code}>
                      {diagnosticHeadline(problem)}
                    </p>
                    {quickFixes(problem, block, index).map((fix) => (
                      <button
                        key={fix.label}
                        type="button"
                        onClick={fix.run}
                        className="inline-flex h-6 items-center gap-1.5 rounded-md bg-white/[0.07] px-2 text-sm text-foreground hover:bg-white/[0.11]"
                      >
                        <Wrench className="size-3" strokeWidth={1.75} />{fix.label}
                      </button>
                    ))}
                  </div>
                ))}
              </Section>
            )}
            {!(isMacroHeadRow(block) || isMacroEndRow(block)) && <Section title={t("inspector.raw")} defaultOpen={block.kind === "command" && !commandSpec(block.name) || isMalformed(block)}>
              <pre className="well max-h-48 overflow-auto rounded-md px-2 py-1.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground selectable">
                {block.lines.map((line, at) => (
                  <span key={at} className="block"><span className="mr-2 inline-block w-6 text-right text-faint-foreground select-none">{lineStart + at + 1}</span>{line || " "}</span>
                ))}
              </pre>
              <p className="text-xs text-faint-foreground">{t("inspector.rawHint")}</p>
            </Section>}
          </div>
        )}
      </div>
    </div>
    </TabPicks>
  );
}

/** The stage as it looks at the selected line: the top of the right column, or (compact) a floating thumbnail. */
/** The fields of the definition a row is in (a line of a custom command's body shows `%誰` as its field), or null. */
function macroFieldsAt(blocks: readonly StoryBlock[], index: number): MacroFieldsInfo | null {
  const head = macroStructure(blocks).head[index] ?? -1;
  const shape = head >= 0 ? macroShapeAt(blocks, head) : null;
  if (!shape) return null;
  const end = macroStructure(blocks).end.get(head) ?? head;
  return {command: shape.name, fields: shape.fields, shape, closed: isMacroEndRow(blocks[end]) && end > head};
}

export function StagePreview({path, floating = false, strip = false}: {path: string; floating?: boolean; strip?: boolean}) {
  const t = useT(story);
  const text = useProject((state) => state.documents[path]?.text ?? null);
  const focus = useEditor((state) => state.focus);
  const resolve = useResolveStoryAsset();
  const rel = useProject((state) => state.rel);
  bindDoc(path, text);
  const blocks = doc && doc.path === path ? doc.model.blocks : noBlocks;
  const index = Math.max(0, Math.min(focus, blocks.length - 1));
  const line = (doc && doc.path === path ? doc.starts[index] ?? 0 : 0) + 1;
  const resolution = useProject((store) => store.manifest?.resolution);
  const size = useMemo(() => ({width: resolution?.width ?? 1920, height: resolution?.height ?? 1080}), [resolution]);
  const simulated = useMemo(() => simulateStage(blocks, index, size), [blocks, index, size]);
  // 播放預覽 on this line (StageFields.tsx): the engine plays on from it; the sketch moves to it.
  const replay = useStageTools((tools) => tools.replay);
  const playing = replay && replay.index === index ? replay : null;
  useEffect(() => {
    if (!playing) return;
    // Then back to the line as it stands (the engine seeks to it again).
    const timer = window.setTimeout(() => useStageTools.setState((tools) => (tools.replay?.nonce === playing.nonce ? {replay: null} : {})), playing.ms + 1500);
    return () => window.clearTimeout(timer);
  }, [playing]);
  const before = useMemo(() => (playing ? simulateStage(blocks, index - 1, size) : null), [playing, blocks, index, size]);
  const moving = useSketchReplay(playing, before, simulated);
  // A shot being framed on the stage (stage-drag.tsx) shows before it is written.
  const framing = useStageTools((tools) => tools.camera);
  const state = useMemo(() => (framing ? {...simulated, camera: framing} : moving ?? simulated), [simulated, framing, moving]);
  // Nothing drawable at this line (no background, layer, character or text):
  // say so in the frame instead of showing a bare black box.
  const empty = !(state.background && resolve("bg", state.background.asset)) &&
    !state.images.some((image) => resolve("bg", image.asset)) &&
    state.characters.length === 0 && !state.dialogue && !(state.nvl && state.nvl.length > 0);
  // A new object for each play (its nonce): the surface plays again.
  const target = useMemo(() => ({story: {sourceUri: rel(path), line, ...(playing ? {play: true, nonce: playing.nonce} : {})}}), [rel, path, line, playing]);
  // The engine draws the line itself; the Studio's sketch shows at once and
  // stays when the engine view is unavailable.
  // A background that is not drawn yet: a labelled stand-in (as the Player draws while writing), one click from picking the real one.
  const missingBackground = state.background && !resolve("bg", state.background.asset) ? state.background.asset : null;
  const pickBackground = () => {
    for (let row = index; row >= 0; row -= 1) {
      const block = blocks[row];
      if (block?.kind === "command" && block.name === "bg") {
        startEdit(row, {kind: "param", param: "asset"}, "all");
        return;
      }
    }
  };
  const sketch = missingBackground ? (
    <div className="flex size-full flex-col items-center justify-center gap-2 bg-[repeating-linear-gradient(135deg,#2a2c33_0_12px,#24262c_12px_24px)] px-4 text-center">
      <span className="max-w-full truncate rounded-md bg-black/40 px-2 py-0.5 text-sm text-foreground">{missingBackground}</span>
      <span className="text-sm text-muted-foreground">{t("stage.missingPicture")}</span>
    </div>
  ) : empty ? (
    <div className="well flex size-full flex-col items-center justify-center gap-2 px-4 text-center">
      <span className="flex size-8 items-center justify-center rounded-md border border-edge-strong bg-surface-3">
        <Clapperboard className="size-4 text-muted-foreground" strokeWidth={1.5} />
      </span>
      <InfoLine text={t("inspector.stageEmpty")} tip={t("inspector.stageEmptyHint")} />
    </div>
  ) : (
    <StageView state={state} className="size-full" />
  );
  // The engine draws a labelled stand-in for a picture not drawn yet (its Preview builds with --placeholder-images);
  // over it, as over the Studio's own sketch, one click picks the real one.
  const pick = missingBackground ? (
    <button type="button" onClick={pickBackground}
      className="absolute bottom-2 left-1/2 h-7 -translate-x-1/2 rounded-md bg-primary px-2.5 text-sm font-medium text-primary-foreground shadow-lg">
      {t("stage.pickPicture")}
    </button>
  ) : null;
  if (strip) {
    // Compact and narrow: a small stage docked above the column, beside its name and the close button.
    return (
      <div data-tour="story-stage" className="hairline-b flex shrink-0 items-center gap-2 px-3 py-1.5">
        {/* In CSS px: the strip stays small at a large interface size. */}
        {/* Nothing on stage: the thumbnail shows only the icon; the words and their tip sit beside it, where they fit. */}
        <PreviewSurface
          pseudoAware
          target={target}
          placeholder={empty ? <div className="well flex size-full items-center justify-center"><Clapperboard className="size-4 text-muted-foreground" strokeWidth={1.5} /></div> : sketch}
          className="aspect-video w-[112px] shrink-0 overflow-hidden rounded-md ring-1 ring-white/10"
        />
        {empty
          ? <span className="min-w-0 flex-1"><InfoLine text={t("inspector.stageEmpty")} tip={t("inspector.stageEmptyHint")} /></span>
          : <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{t("inspector.stage")}</span>}
        <IconButton icon={X} label={t("stage.hide")} onClick={toggleRightColumn} />
      </div>
    );
  }
  if (floating) {
    return (
      <div data-tour="story-stage" className="bg-background">
        <div className="relative">
          <PreviewSurface pseudoAware target={target} animate={!!playing} placeholder={sketch} badgeSide="right" className="aspect-video w-full" />
          <StageDragLayer state={state} index={index} />
          {pick}
        </div>
        <div className="flex h-8 items-center justify-between gap-2 px-2">
          <span className="truncate text-sm text-muted-foreground">{t("inspector.stage")}</span>
          <IconButton icon={X} label={t("stage.hide")} onClick={toggleRightColumn} />
        </div>
      </div>
    );
  }
  return (
    <div data-tour="story-stage" className="shrink-0 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-foreground">{t("inspector.stage")}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-faint-foreground" title={t("inspector.stageHint")}>{state.chapter ?? ""}</span>
        <PseudoToggle />
        <StageTools state={state} index={index} />
      </div>
      <div className="relative">
        <PreviewSurface pseudoAware target={target} animate={!!playing} placeholder={sketch} badgeSide="right" className="aspect-video w-full rounded-md ring-1 ring-white/10" />
        <StageDragLayer state={state} index={index} />
        {pick}
      </div>
    </div>
  );
}

const noBlocks: StoryBlock[] = [];

/**
 * The sketch while a line plays: the camera and depths eased from the line
 * before to this one over the play's time (the engine's picture, when it is
 * on, plays the line itself).
 */
function useSketchReplay(playing: {ms: number; nonce: number} | null, before: StageState | null, after: StageState): StageState | null {
  const [now, setNow] = useState<StageState | null>(null);
  useEffect(() => {
    if (!playing || !before) {
      setNow(null);
      return;
    }
    const start = performance.now();
    const from = {rotation: 0, focus: 0, blur: 0, sway: 0, ...before.camera};
    const to = {rotation: 0, focus: 0, blur: 0, sway: 0, ...after.camera};
    let frame = 0;
    const step = () => {
      const t = Math.min(1, (performance.now() - start) / playing.ms);
      const k = easeAt("inOutCubic", t);
      const keys = new Set([...Object.keys(before.depths ?? {}), ...Object.keys(after.depths ?? {})]);
      const depths = Object.fromEntries([...keys].map((key) => [key, (before.depths?.[key] ?? 0) + ((after.depths?.[key] ?? 0) - (before.depths?.[key] ?? 0)) * k]));
      setNow({...after, camera: mixCamera(from, to, k), depths});
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [playing, before, after]);
  return now;
}

function InfoLine({text, tip}: {text: string; tip: string}) {
  return (
    <p className="flex items-center gap-1 text-sm font-medium text-foreground">
      {text}
      <InfoTip>{tip}</InfoTip>
    </p>
  );
}

function MultiInspector() {
  const t = useT(story);
  const [first, last] = selectionRange();
  const lines = (doc?.starts[last + 1] ?? 0) - (doc?.starts[first] ?? 0);
  // Any lines can become a custom command; the SDK says when a selection cannot (and what to select).
  return (
    <>
      <Header icon={MessagesSquare} tone="bg-blue/15 text-blue" title={t("inspector.multi", {count: last - first + 1})} subtitle={t("inspector.blockLines", {from: (doc?.starts[first] ?? 0) + 1, to: (doc?.starts[first] ?? 0) + lines})}>
        <BlockActions />
      </Header>
      <div className="px-3 py-3">
        <button
          type="button"
          onClick={() => openSaveCommand()}
          className="flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-edge-strong text-sm text-foreground transition-colors hover:bg-white/[0.06]"
        >
          <Braces className="size-3.5" strokeWidth={1.75} />{t("macro.save")}
        </button>
      </div>
    </>
  );
}

function BlockInspector({block, index}: {block: StoryBlock; index: number}) {
  const t = useT(story);
  const from = (doc?.starts[index] ?? 0) + 1;
  const to = from + block.lines.length - 1;
  const where = from === to ? t("inspector.line", {line: from}) : t("inspector.blockLines", {from, to});
  switch (block.kind) {
    case "dialogue":
      return <DialogueInspector block={block} index={index} where={where} />;
    case "narration":
      return <NarrationInspector block={block} index={index} where={where} />;
    case "speaker":
      return <SpeakerInspector block={block} index={index} where={where} />;
    case "command": {
      // A custom command's definition: its [macro] or [endmacro] row edits the whole definition.
      const head = isMacroHeadRow(block) || isMacroEndRow(block) ? macroStructure(doc?.model.blocks ?? []).head[index] ?? -1 : -1;
      if (head >= 0) return <MacroInspector head={head} where={where} />;
      return <CommandInspector block={block} index={index} where={where} />;
    }
    case "choiceHead":
    case "choiceEnd":
      return <ChoiceInspector block={block} index={index} where={where} />;
    case "option":
      return <OptionInspector block={block} index={index} where={where} />;
    case "label":
      return <LabelInspector block={block} index={index} where={where} />;
    case "comment":
      return <CommentInspector block={block} index={index} where={where} />;
    case "macro":
    case "credits":
      return <BodyInspector block={block} index={index} where={where} />;
    case "blank":
      return (
        <>
          <Header icon={Minus} tone="bg-white/[0.06] text-muted-foreground" title={t("block.blank")} subtitle={where}><BlockActions /></Header>
          <p className="px-3 py-3 text-sm leading-relaxed text-muted-foreground">{t("inspector.blank")}</p>
        </>
      );
  }
}

// Text -----------------------------------------------------------------------------------------

const optionKinds = ["expression", "position", "voice", "face", "act", "direction"] as const;
type OptionKind = (typeof optionKinds)[number];

function DialogueInspector({block, index, where}: {block: DialogueBlock; index: number; where: string}) {
  const t = useT(story);
  const td = useT(direction);
  const look = useSpeakerLook(block.speaker);
  const options = block.options ?? [];
  const read = (kind: OptionKind) => readOption(block.options, kind);
  // One undo step per change, like the chips on the row.
  const write = (kind: OptionKind, value: string | undefined) => setLineOption(index, undefined, kind, value);
  const claimed = new Set(optionKinds.map((kind) => optionIndex(options, kind)));
  const extra = options.filter((_, at) => !claimed.has(at));
  return (
    <>
      <Header icon={MessageSquare} tone={cn(categoryTone.text.soft, categoryTone.text.text)} title={<span style={{color: look.color}}>{look.label}</span>} subtitle={`${t("block.dialogue")} · ${where}`}>
        <BlockActions />
      </Header>
      <div className="space-y-2.5 px-3 py-3">
        <Field label={t("inspector.speaker")}>
          <CharacterField value={block.speaker} onChange={(value) => applySpeaker(value ?? null, index)} allowNone={t("speaker.narration")} />
        </Field>
      </div>
      <TextStyleSection index={index} text={block.text} />
      <InlineSection index={index} text={block.text} />
      <Section title={t("inspector.lineOptions")}>
        {!look.character && <p className="text-xs text-faint-foreground">{t("inspector.optionsNeedCharacter")}</p>}
        <Field label={t("inspector.expression")} stacked onReset={read("expression") ? () => write("expression", undefined) : undefined}>
          <ExpressionGrid character={block.speaker} value={read("expression")} onChange={(value) => write("expression", value)} />
        </Field>
        <Field label={t("inspector.position")} onReset={read("position") ? () => write("position", undefined) : undefined}>
          <PositionField value={read("position")} onChange={(value) => write("position", value)} character={block.speaker} expression={read("expression")} />
        </Field>
        <Field label={t("inspector.voice")} onReset={read("voice") ? () => write("voice", undefined) : undefined}>
          <AssetField category="voice" value={read("voice")} onChange={(value) => write("voice", value)} />
        </Field>
        <Field label={t("inspector.face")} onReset={read("face") ? () => write("face", undefined) : undefined}>
          <Picker
            value={read("face")}
            allowCustom
            emptyLabel={t("inspector.none")}
            onCommit={(value) => write("face", value)}
            options={[{value: "none", label: valueLabel(t, "none")}, ...(look.character?.doc?.expressions ?? []).map((expression) => ({value: expression.aliases[0] ?? expression.name, label: expression.aliases[0] ?? expression.name, detail: expression.name}))]}
          />
        </Field>
        <Field label={t("inspector.act")} onReset={read("act") ? () => write("act", undefined) : undefined}>
          <EnumField values={actorActions} value={read("act")} onChange={(value) => write("act", value)} />
        </Field>
        {/* @kei[direction=off]: the line leaves automatic direction's focus where it is. */}
        <Field label={td("line.direction")} hint={td("line.direction.hint")}>
          <Segmented
            value={read("direction") === "off" ? "off" : "follow"}
            onChange={(value) => write("direction", value === "off" ? "off" : undefined)}
            className="w-full"
            options={[{value: "follow", label: td("line.direction.follow")}, {value: "off", label: td("line.direction.hold")}]}
          />
        </Field>
        {extra.length > 0 && (
          <RawArgs
            args={extra}
            onChange={(next) => {
              const kept = options.filter((option) => !extra.includes(option));
              commitBlock(index, withChanges(block, {options: [...kept, ...next].length > 0 ? [...kept, ...next] : null}));
            }}
          />
        )}
      </Section>
    </>
  );
}

function NarrationInspector({block, index, where}: {block: NarrationBlock; index: number; where: string}) {
  const t = useT(story);
  const scope = doc?.facts.speakerOf.get(block.id) ?? null;
  const look = useSpeakerLook(scope);
  if (isMalformed(block)) {
    return (
      <>
        <Header icon={AlignLeft} tone="bg-danger/15 text-danger" title={t("block.malformed")} subtitle={where}><BlockActions /></Header>
        <div className="px-3 py-3"><TextArea mono value={block.lines.join("\n")} onChange={(value) => commitBlock(index, rawBlock((value ?? "").split("\n")))} rows={4} /></div>
      </>
    );
  }
  return (
    <>
      <Header icon={AlignLeft} tone={cn(categoryTone.text.soft, categoryTone.text.text)} title={t("block.narration")} subtitle={where}><BlockActions /></Header>
      <div className="space-y-2.5 px-3 py-3">
        {scope && <p className="flex items-center gap-1 text-sm text-muted-foreground">{t("inspector.narrationScope", {speaker: look.label})}<InfoTip>{t("extras.blockHint")}</InfoTip></p>}
        <Field label={t("inspector.convertDialogue")}>
          <CharacterField value={undefined} onChange={(value) => value && applySpeaker(value, index)} />
        </Field>
      </div>
      <TextStyleSection index={index} text={block.text} />
      <InlineSection index={index} text={block.text} />
    </>
  );
}

function SpeakerInspector({block, index, where}: {block: SpeakerBlock; index: number; where: string}) {
  const t = useT(story);
  const look = useSpeakerLook(block.speaker);
  // Text style follows the line being edited; otherwise the line picked below it.
  const editingSub = useEditor((state) => (state.editing?.index === index && state.editing.target.kind === "text" ? state.editing.target.sub ?? 0 : null));
  const [chosen, setChosen] = useState(0);
  const styled = Math.min(editingSub ?? chosen, Math.max(0, block.texts.length - 1));
  return (
    <>
      <Header icon={MessagesSquare} tone={cn(categoryTone.text.soft, categoryTone.text.text)} title={<span style={{color: look.color}}>{look.label}</span>} subtitle={`${t("block.speaker")} · ${where}`}>
        <BlockActions />
      </Header>
      <div className="space-y-2.5 px-3 py-3">
        <Field label={t("inspector.speaker")} hint={t("extras.blockHint")}>
          <CharacterField value={block.speaker} onChange={(value) => value && applySpeaker(value, index)} />
        </Field>
      </div>
      {block.texts.length > 0 && (
        <TextStyleSection
          key={styled}
          index={index}
          sub={styled}
          text={block.texts[styled] ?? ""}
          title={block.texts.length > 1 ? `${t("style.title")} · ${t("style.lineOf", {n: styled + 1})}` : undefined}
          lines={block.texts.length > 1 && editingSub === null ? {count: block.texts.length, current: styled, choose: setChosen} : undefined}
        />
      )}
      {block.texts.length > 0 && <InlineSection key={`inline:${styled}`} index={index} sub={styled} text={block.texts[styled] ?? ""} />}
    </>
  );
}

// Commands -------------------------------------------------------------------------------------

function RawArgs({args, onChange}: {args: StoryArg[]; onChange(args: StoryArg[]): void}) {
  const t = useT(story);
  const update = (at: number, change: Partial<StoryArg>) => onChange(args.map((arg, index) => (index === at ? {...arg, ...change} : arg)));
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-muted-foreground">{t("inspector.otherArgs")}</p>
      {args.map((arg, at) => (
        <div key={at} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_auto] items-center gap-1">
          <TextInput value={arg.name ?? ""} mono placeholder="—" onCommit={(value) => update(at, {name: value.trim() || undefined})} />
          <TextInput value={arg.raw} mono onCommit={(value) => update(at, {raw: value})} />
          <IconButton icon={X} label={t("inspector.removeOption")} onClick={() => onChange(args.filter((_, index) => index !== at))} />
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...args, {name: "key", raw: "value"}])}
        className="flex h-6 items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
      >
        <Plus className="size-3" strokeWidth={2} /> {t("inspector.addArg")}
      </button>
    </div>
  );
}

function CommandInspector({block, index, where}: {block: CommandBlock; index: number; where: string}) {
  const t = useT(story);
  const te = useT(storyEditing);
  // `[show 角色 表情]` for a character on stage: 換表情 (lib/story/expression-change.ts).
  const expressionChange = block.name === "show" && !!doc && isExpressionChange(doc.model.blocks, index);
  const spec = commandSpec(block.name);
  const tone = categoryTone[spec?.category ?? "system"];
  const Icon = spec?.icon ?? Braces;
  const read = (name: string) => readParam(block, name);
  const hint = commandHint(t, block.name);
  const header = (
    <Header icon={expressionChange ? Smile : Icon} tone={cn(tone.soft, tone.text)} title={expressionChange ? te("expression.title") : commandLabel(t, block.name)} subtitle={<span title={`[${block.name}]`}>{where}</span>}>
      <BlockActions />
    </Header>
  );

  if (!spec) {
    return (
      <>
        {header}
        <div className="space-y-2.5 px-3 py-3">
          {/* Not a command of the engine, an extension or a macro: the line as written is the way to fix it. */}
          <p className="text-sm leading-relaxed text-muted-foreground">{t("inspector.unknownHint")}</p>
          <Button size="sm" variant="secondary" onClick={() => setMode("source")}><FileCode2 /> {t("toolbar.source")}</Button>
        </div>
      </>
    );
  }

  // Variables in words (VariableFields.tsx): the change as a picked operation, the declaration with its type, range and notice.
  if (block.name === "var") return <>{header}<DeclarationFields block={block} index={index} /></>;
  if (block.name === "set" || block.name === "add" || block.name === "list.add" || block.name === "list.remove" || block.name === "list.clear") return <>{header}<ChangeFields block={block} index={index} /></>;
  // A call is a form: the subroutine, a value for each of its parameters, where the result goes.
  if (block.name === "call") return <>{header}<CallFields block={block} index={index} /></>;
  if (block.name === "for") return <>{header}<ForFields block={block} index={index} /></>;

  const set = (param: string) => (value: string | undefined) => setParam(index, param, value);
  // How the change appears: one section with the style's picture, its time and what it takes.
  const transition = transitionOf(block);
  // Music: the tracks (接著播放) and the loop points on the waveform stand in for the asset and loop fields.
  const music = block.name === "bgm" || block.name === "bgm.queue" || block.name === "ambience";
  const inSection = new Set([...(transition ? [transition.styleName, ...transitionParamNames] : []), ...(music ? ["asset", "loop-start", "loop-end"] : [])]);
  // [camera], [depth], [perform]: named moves, a distance ruler, a performance with its values (StageFields.tsx).
  const staged = stageCommandNames.has(block.name);
  const main = staged ? [] : spec.params.filter((param) => !param.advanced && !inSection.has(param.name));
  const advanced = staged ? stageCommandAdvanced(block) : spec.params.filter((param) => param.advanced && !inSection.has(param.name));
  const extra = block.name === "perform" ? [] : unknownArgs(block);

  return (
    <>
      {header}
      {hint && <p className="px-3 pt-2.5 text-xs leading-relaxed text-faint-foreground">{hint}</p>}
      {/* An extension command the Preview does not run (manifest preview "skip", or not preview-safe): said before it surprises. */}
      {spec.previewSkipped && (
        <p className="flex items-center gap-1.5 px-3 pt-2 text-xs text-warning" title={spec.previewSkipped.effect}>
          <EyeOff className="size-3.5 shrink-0" strokeWidth={1.75} />
          <span className={cn(spec.previewSkipped.effect && "underline decoration-dotted underline-offset-2")}>{t("inspector.previewSkipped")}</span>
        </p>
      )}
      <div className="space-y-2.5 px-3 py-3">
        {music && <MusicFields block={block} index={index} />}
        {block.name === "if" || block.name === "elseif" || block.name === "while" ? (
          <Field label={paramLabel(t, "condition")} stacked>
            <ConditionBuilder value={read("condition")} onChange={set("condition")} row={index} />
          </Field>
        ) : block.name === "chapter" ? (
          <Field label={paramLabel(t, "title")}>
            <TextInput value={read("title")} onCommit={(value) => set("title")(value || undefined)} />
          </Field>
        ) : staged ? (
          <StageCommandFields block={block} index={index} onEdit={openPerformance} />
        ) : (
          main.map((param) => <ParamRow key={param.name} block={block} param={param} onChange={set(param.name)} />)
        )}
        {/* Map select (prisx/map-select): the map with its places, placed by dragging. */}
        {spec.extension && block.name === mapOpenCommand && <MapOpenFields block={block} index={index} />}
        {/* TIPS (prisx/tips) and Phone messages (prisx/phone): their editors, the phone's conversation as a chat. */}
        {spec.extension && <PackCommandFields block={block} index={index} />}
        {/* `-> name`: the variable what the command gives back goes to, of the type it gives. */}
        {spec.result && (
          <Field label={t("sub.result")} onReset={readResult(block) ? () => commitBlock(index, withChanges(block, {args: writeResult(block, undefined)})) : undefined}>
            <VariableField type={spec.result} value={readResult(block)} onChange={(name) => commitBlock(index, withChanges(block, {args: writeResult(block, name)}))} />
          </Field>
        )}
        {main.length === 0 && !staged && !spec.result && block.name !== "if" && block.name !== "elseif" && block.name !== "while" && block.name !== "chapter" && (
          <p className="text-xs text-faint-foreground">{t("inspector.none")}</p>
        )}
      </div>
      {transition && (
        <Section title={t("tr.section")}>
          <TransitionField
            values={{
              style: read(transition.styleName), duration: read("duration"), color: read("color"), hold: read("hold"),
              rule: read("rule"), softness: read("softness"), reverse: read("reverse"),
            }}
            allowAuto={block.name === "show" || block.name === "face"}
            defaultStyle={block.name === "face" ? "auto" : "dissolve"}
            defaultDuration={block.name === "bg" ? "400ms" : "500ms"}
            sceneDefault={block.name === "bg" ? sceneDefaultTransition(index) : undefined}
            onChange={(changes) => {
              const written: Record<string, string | undefined> = {};
              for (const [name, value] of Object.entries(changes)) written[name === "style" ? transition.styleName : name] = value;
              setParams(index, written);
            }}
          />
        </Section>
      )}
      {advanced.length > 0 && (
        <Section title={t("inspector.advanced")} defaultOpen={advanced.some((param) => read(param.name) !== undefined)}>
          {advanced.map((param) => <ParamRow key={param.name} block={block} param={param} onChange={set(param.name)} />)}
        </Section>
      )}
      {extra.length > 0 && (
        <Section title={t("inspector.otherArgs")}>
          <RawArgs
            args={extra}
            onChange={(next) => {
              const kept = block.args.filter((arg) => !extra.includes(arg));
              commitBlock(index, withChanges(block, {args: [...kept, ...next]}));
            }}
          />
        </Section>
      )}
    </>
  );
}

const transitionParamNames = ["duration", "color", "hold", "rule", "softness", "reverse"];

/** The transition a command takes (its style's parameter), or null: [hide image=] fades a layer only. */
function transitionOf(block: CommandBlock): {styleName: string} | null {
  if (block.name === "transition" || block.name === "transition.default") return block.args.some((arg) => arg.name === "effect") ? null : {styleName: "style"};
  if (block.name === "hide" && block.args.some((arg) => arg.name === "image")) return null;
  return block.name === "bg" || block.name === "show" || block.name === "hide" || block.name === "face" ? {styleName: "transition"} : null;
}

/** The style of the last [transition.default] above `index`: what a [bg] without one uses. */
function sceneDefaultTransition(index: number): string | undefined {
  const list = doc?.model.blocks ?? [];
  for (let row = index - 1; row >= 0; row -= 1) {
    const item = list[row];
    if (item?.kind === "command" && item.name === "transition.default") return readParam(item, "style");
  }
  return undefined;
}

function ParamRow({block, param, onChange}: {block: CommandBlock; param: ParamSpec; onChange(value: string | undefined): void}) {
  return <ParamField spec={param} value={readParam(block, param.name)} onChange={onChange} read={(name) => readParam(block, name)} command={block.name} />;
}

// Structure ------------------------------------------------------------------------------------

function TargetEditor({target, onChange}: {target: string; onChange(target: string): void}) {
  const t = useT(story);
  const parsed = parseFlowTarget(target);
  const compose = (label: string | undefined, scene: string | undefined) =>
    [label, scene ? `scene=${encodeValue(scene)}` : undefined].filter(Boolean).join(" ");
  const sceneId = parsed.scene && parsed.scene !== "next" ? parsed.scene : undefined;
  return (
    <div className="grid grid-cols-2 gap-1.5">
      <SceneField value={parsed.scene} allowNone={t("inspector.currentScene")} onChange={(scene) => onChange(compose(parsed.label, scene))} />
      <LabelField value={parsed.label} sceneId={sceneId} onChange={(label) => onChange(compose(label, parsed.scene))} />
    </div>
  );
}

/** The [choice] line (or its [endchoice]): every option, in order, with where it goes. */
function ChoiceInspector({block, index, where}: {block: StoryBlock; index: number; where: string}) {
  const t = useT(story);
  const list = doc?.model.blocks ?? [];
  const head = block.kind === "choiceHead" ? index : choiceStructure(list).head[index] ?? index;
  const rows = optionRowsOf(list, head);
  return (
    <>
      <Header icon={Split} tone={cn(categoryTone.flow.soft, categoryTone.flow.text)} title={t("block.choice")} subtitle={`${t("block.options", {count: rows.length})} · ${where}`}>
        <BlockActions />
      </Header>
      <div className="space-y-1.5 px-3 py-3">
        {rows.map((row, order) => {
          const item = list[row];
          if (item?.kind !== "option" || !item.option) return null;
          const summary = branchSummary(list, row);
          return (
            <div key={row} className="well flex items-center gap-1 rounded-md p-1.5">
              <button
                type="button"
                onClick={() => select(row, {align: "center"})}
                className="min-w-0 flex-1 truncate text-left text-base text-foreground hover:underline"
              >
                {item.option.text}
                <span className="ml-2 text-sm text-faint-foreground">{summary ? t("choice.lines", {count: summary.count}) : ""}{item.option.target.trim() ? ` → ${item.option.target.trim()}` : ""}</span>
              </button>
              <IconButton icon={ArrowUp} label={t("choice.moveUp")} disabled={order === 0} onClick={() => moveOption(row, -1)} />
              <IconButton icon={ArrowDown} label={t("choice.moveDown")} disabled={order === rows.length - 1} onClick={() => moveOption(row, 1)} />
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => addOption(head)}
          className="flex h-7 w-full items-center justify-center gap-1 rounded-md border border-dashed border-white/12 text-sm text-muted-foreground hover:border-white/25 hover:text-foreground"
        >
          <Plus className="size-3" strokeWidth={2} /> {t("inspector.addOption")}
        </button>
      </div>
    </>
  );
}

/** One option: its text, where it goes after its lines, when it shows; moving, converting, removing. */
function OptionInspector({block, index, where}: {block: OptionBlock; index: number; where: string}) {
  const t = useT(story);
  const option = block.option;
  const list = doc?.model.blocks ?? [];
  const rows = optionRowsOf(list, index);
  const order = rows.indexOf(index);
  if (!option) {
    return (
      <>
        <Header icon={Split} tone={cn(categoryTone.flow.soft, categoryTone.flow.text)} title={t("block.choice")} subtitle={where}><BlockActions /></Header>
        <p className="px-3 py-3 font-mono text-sm break-all text-muted-foreground">{block.lines[0]?.trim()}</p>
      </>
    );
  }
  const update = (change: Partial<typeof option>) => setOption(index, {...option, ...change});
  const toLabel = branchToLabelUnavailable(index) === null;
  const toBody = labelToBranchUnavailable(index) === null;
  return (
    <>
      <Header icon={Split} tone={cn(categoryTone.flow.soft, categoryTone.flow.text)} title={option.text} subtitle={`${t("block.choice")} · ${where}`}>
        <IconButton icon={ArrowUp} label={t("choice.moveUp")} disabled={order <= 0} onClick={() => moveOption(index, -1)} />
        <IconButton icon={ArrowDown} label={t("choice.moveDown")} disabled={order < 0 || order >= rows.length - 1} onClick={() => moveOption(index, 1)} />
        <IconButton icon={Trash2} label={t("choice.remove")} tone="danger" onClick={() => removeOption(index)} />
      </Header>
      <div className="space-y-2 px-3 py-3">
        <TextInput value={option.text} onCommit={(text) => text.trim() && update({text: text.trim()})} />
        <TargetEditor target={option.target} onChange={(target) => update({target})} />
        <OptionConditionFields option={option} row={index} onChange={update} />
        <button
          type="button"
          onClick={() => addLineToBranch(index)}
          className="flex h-7 w-full items-center justify-center gap-1 rounded-md border border-dashed border-white/12 text-sm text-muted-foreground hover:border-white/25 hover:text-foreground"
        >
          <Plus className="size-3" strokeWidth={2} /> {t("choice.addLineTip")}
        </button>
        {toLabel && (
          <button type="button" title={t("choice.toLabelTip")} onClick={() => convertBranchToLabel(index)}
            className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
            <CornerDownRight className="size-3.5" strokeWidth={1.75} />{t("choice.toLabel")}
          </button>
        )}
        {toBody && (
          <button type="button" title={t("choice.toBodyTip")} onClick={() => convertLabelToBranch(index)}
            className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
            <CornerLeftUp className="size-3.5" strokeWidth={1.75} />{t("choice.toBody")}
          </button>
        )}
      </div>
    </>
  );
}

function LabelInspector({block, index, where}: {block: LabelBlock; index: number; where: string}) {
  const t = useT(story);
  const [updateRefs, setUpdateRefs] = useState(true);
  // The label line holds its name and, for a subroutine, its parameters (*値段 品物="" 個数=1).
  const head = labelHead(block.name);
  const written = (name: string, params: LabelParam[]) => labelLine(name, params).slice(1);
  const references = (doc?.facts.edges ?? []).filter((edge) => edge.label === head.name && !edge.scene).length;
  const rename = (name: string) => {
    const next = name.trim().replace(/\s+/gu, "_");
    if (!next || next === head.name || !doc) return;
    const renamedBlock = withChanges(block, {name: written(next, head.params)});
    if (!updateRefs || references === 0) {
      commitBlock(index, renamedBlock);
      return;
    }
    const lines = doc.model.blocks.flatMap((item, at) => (at === index ? renamedBlock.lines : item.lines));
    const renamed = renameLabelReferences(lines, head.name, next);
    writeText(serializeBlocks(doc.model, [rawBlock(renamed.lines)]));
  };
  return (
    <>
      <Header icon={Asterisk} tone={cn(categoryTone.flow.soft, categoryTone.flow.text)} title={<span>*{head.name}</span>} subtitle={`${t("block.label")} · ${where}`}>
        <BlockActions />
      </Header>
      <div className="space-y-2.5 px-3 py-3">
        <Field label={t("inspector.labelName")}>
          <TextInput value={head.name} onCommit={rename} />
        </Field>
        <LabelParamsEditor params={head.params} onChange={(params) => commitBlock(index, withChanges(block, {name: written(head.name, params)}))} />
        {references > 0 && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Checkbox checked={updateRefs} onCheckedChange={(value) => setUpdateRefs(value === true)} />
            {t("inspector.renameRefs", {count: references})}
          </label>
        )}
        <p className="text-xs leading-relaxed text-faint-foreground">{t("inspector.references", {count: references})} · {t("inspector.label", {name: head.name})}</p>
      </div>
    </>
  );
}

function CommentInspector({block, index, where}: {block: CommentBlock; index: number; where: string}) {
  const t = useT(story);
  return (
    <>
      <Header icon={MessageSquareQuote} tone="bg-white/[0.06] text-muted-foreground" title={t("block.comment")} subtitle={where}><BlockActions /></Header>
      <div className="px-3 py-3">
        <Field label={t("inspector.comment")} stacked>
          <TextArea value={block.text} onChange={(value) => commitBlock(index, withChanges(block, {text: value ?? ""}))} rows={2} />
        </Field>
      </div>
    </>
  );
}

function BodyInspector({block, index, where}: {block: BodyBlock; index: number; where: string}) {
  const t = useT(story);
  const spec = commandSpec(block.kind);
  const tone = categoryTone[spec?.category ?? "system"];
  const proxy: CommandBlock = {id: block.id, kind: "command", name: block.kind, args: block.args, lines: []};
  const setArg = (name: string, value: string | undefined) => commitBlock(index, withChanges(block, {args: writeParam(proxy, name, value)}));
  return (
    <>
      <Header icon={block.kind === "macro" ? Braces : ScrollText} tone={cn(tone.soft, tone.text)} title={commandLabel(t, block.kind)} subtitle={where}>
        <BlockActions />
      </Header>
      <div className="space-y-2.5 px-3 py-3">
        {block.kind === "macro" ? (
          <Field label={t("inspector.macroName")} stacked>
            <TextInput
              value={formatArgs(block.args)}
              mono
              onCommit={(value) => commitBlock(index, withChanges(block, {args: parseArgs(tokenize(value.trim()).tokens)}))}
            />
          </Field>
        ) : (
          spec?.params.map((param) => (
            <ParamField key={param.name} spec={param} value={readParam(proxy, param.name)} onChange={(value) => setArg(param.name, value)} read={(name) => readParam(proxy, name)} />
          ))
        )}
        <Field label={t("inspector.body")} stacked>
          <TextArea mono value={block.body.join("\n")} rows={Math.min(16, Math.max(4, block.body.length + 1))} onChange={(value) => commitBlock(index, withChanges(block, {body: (value ?? "").split("\n")}))} />
        </Field>
      </div>
    </>
  );
}
