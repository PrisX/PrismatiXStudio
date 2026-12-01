import {useEffect, useMemo, useRef, useState} from "react";
import {AlertTriangle, CornerDownRight, ExternalLink, Info, PenLine, Play, Split, Variable} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import {usePlay} from "@/lib/play";
import {useProject} from "@/lib/project/store";
import {categoryTone, commandSpec} from "@/lib/story/catalog";
import {formatStoryValue} from "@/lib/play/expression";
import type {Snapshot, Step, StepNote, Trace} from "@/lib/play/storyboard";
import {findCharacter} from "@/components/stage/StageView";
import {stripMarkup} from "@/components/stage/markup";
import {Button} from "@/components/ui/button";
import {EmptyState, Panel, PanelBody, PanelHeader, SearchInput, Segmented} from "@/components/studio/primitives";
import {openInStory} from "./links";

type Tab = "step" | "vars" | "backlog";

export function StepSidebar({trace, current, snapshot, onSeekStep, onChoose, overlay = false}: {
  /** Over the storyboard (a narrow window) instead of beside it. */
  overlay?: boolean;
  trace: Trace | null;
  current: number;
  snapshot: Snapshot | null;
  onSeekStep(index: number): void;
  onChoose(step: number, option: number): void;
}) {
  const t = useT(messages);
  const [tab, setTab] = useState<Tab>("step");
  const step = trace?.steps[current];
  return (
    <Panel className={overlay ? "glass-strong absolute top-0 right-0 bottom-0 z-30 w-[min(20rem,90%)] shadow-2xl ring-1 ring-white/10" : "w-[16.25rem] xl:w-80 shrink-0"}>
      <PanelHeader>
        <Segmented<Tab>
          size="xs"
          className="w-full"
          value={tab}
          onChange={setTab}
          options={[
            {value: "step", label: t("side.step")},
            {value: "vars", label: t("side.vars")},
            {value: "backlog", label: t("side.backlog")},
          ]}
        />
      </PanelHeader>
      {tab === "step" && <StepInspector trace={trace} step={step} onChoose={onChoose} />}
      {tab === "vars" && <VariablesWatch trace={trace} step={step} snapshot={snapshot} />}
      {tab === "backlog" && <Backlog trace={trace} current={current} onSeekStep={onSeekStep} />}
    </Panel>
  );
}

function StepInspector({trace, step, onChoose}: {trace: Trace | null; step: Step | undefined; onChoose(step: number, option: number): void}) {
  const t = useT(messages);
  const characters = useProject((state) => state.characters);
  if (!trace || !step) return <EmptyState title={t("side.noStep")} />;
  const scene = trace.scenes.get(step.sceneId);
  const block = scene?.scene.model.blocks[step.blockIndex];
  const tone = categoryTone[step.category];
  const Icon = step.kind === "choice" ? Split : step.kind === "text" ? PenLine : commandSpec(step.name)?.icon ?? Info;
  const speaker = step.speaker ? findCharacter(characters, step.speaker)?.displayName ?? step.speaker : null;
  const source = block?.lines ?? [];
  const noteText = (note: StepNote) => t(`note.${note.kind}` as const, {detail: note.detail});

  return (
    <PanelBody className="space-y-4 p-3">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <span className={cn("flex h-6 items-center gap-1.5 rounded-md border px-2 text-sm font-medium", tone.soft, tone.border, tone.text)}>
            <Icon className="size-3" strokeWidth={1.75} />
            {step.kind === "text" ? t("side.kind.text") : step.kind === "choice" ? t("side.kind.choice") : `[${step.name}]`}
          </span>
          <span className="font-mono text-xs text-faint-foreground">#{step.index + 1}</span>
          <button type="button" onClick={() => openInStory(step.sceneId, step.line)} className="ml-auto font-mono text-xs text-muted-foreground hover:text-foreground hover:underline">
            {step.sceneId}:{step.line}
          </button>
        </div>
        {step.kind === "text" && (
          <div className="well rounded-md p-2.5">
            {speaker && <p className="mb-1 text-sm font-medium text-cat-text">{speaker}</p>}
            <p className="selectable text-sm leading-relaxed whitespace-pre-wrap text-foreground">{stripMarkup(step.text ?? "")}</p>
          </div>
        )}
        {source.length > 0 && step.kind !== "text" && (
          <pre className="selectable well overflow-x-auto rounded-md px-2.5 py-2 font-mono text-xs leading-[1.125rem] text-muted-foreground">{source.join("\n")}</pre>
        )}
        {/* Side by side when they fit; the second wraps under the first in a narrow panel. */}
        <div className="flex flex-wrap gap-1.5">
          <Button size="xs" variant="secondary" className="flex-1" onClick={() => openInStory(step.sceneId, step.line)}>
            <ExternalLink className="size-3" strokeWidth={1.75} /> {t("side.openStory")}
          </Button>
          <Button size="xs" variant="secondary" className="flex-1" onClick={() => void usePlay.getState().start({at: `${step.sceneId}:${step.line}`})}>
            <Play className="size-3" strokeWidth={1.75} /> {t("side.playHere")}
          </Button>
        </div>
      </div>

      {step.choice && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-muted-foreground">{t("side.options")}</p>
          {step.choice.options.map((option, index) => (
            <button
              key={index}
              type="button"
              onClick={() => onChoose(step.index, index)}
              className={cn(
                "flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white/[0.06]",
                step.choice!.chosen === index && "bg-blue/12",
              )}
            >
              <span className="mt-0.5 font-mono text-xs text-faint-foreground">{index + 1}</span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-xs", option.available ? "text-foreground" : "text-faint-foreground line-through")}>{stripMarkup(option.text)}</span>
                <span className="mt-0.5 flex items-center gap-1 font-mono text-xs text-faint-foreground">
                  <CornerDownRight className="size-2.5" />
                  {[option.label && `*${option.label}`, option.scene && `scene=${option.scene}`].filter(Boolean).join(" ") || t("choice.continue")}
                  {option.condition && <span className={option.unknown ? "text-warning" : undefined}>if {option.condition}</span>}
                </span>
              </span>
              {step.choice!.chosen === index && <span className="text-sm text-blue">{step.choice!.decided ? t("choice.chosen") : t("choice.assumed")}</span>}
            </button>
          ))}
        </div>
      )}

      {step.notes.length > 0 && (
        <div className="space-y-1.5">
          {step.notes.map((note, index) => {
            const warn = note.kind === "condition-unknown" || note.kind === "choice-condition-unknown" || note.kind === "choice-unavailable";
            return (
              <div key={index} className={cn("flex items-start gap-2 rounded-md px-2.5 py-2 text-sm leading-relaxed", warn ? "bg-warning/10 text-warning" : "bg-white/[0.04] text-muted-foreground")}>
                {warn ? <AlertTriangle className="mt-px size-3 shrink-0" strokeWidth={1.75} /> : <Info className="mt-px size-3 shrink-0" strokeWidth={1.75} />}
                <span className="selectable">{noteText(note)}</span>
              </div>
            );
          })}
        </div>
      )}

      {step.assign && step.assign.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">{t("side.changes")}</p>
          {step.assign.map((item) => (
            <p key={item.name} className="flex items-center gap-2 font-mono text-xs">
              <Variable className="size-3 text-cat-system" strokeWidth={1.75} />
              <span className="text-foreground">{item.name}</span>
              <span className="text-faint-foreground">=</span>
              <span className="text-cat-system">{formatStoryValue(item.value)}</span>
            </p>
          ))}
        </div>
      )}
    </PanelBody>
  );
}

function VariablesWatch({trace, step, snapshot}: {trace: Trace | null; step: Step | undefined; snapshot: Snapshot | null}) {
  const t = useT(messages);
  const [query, setQuery] = useState("");
  const rows = useMemo(() => {
    if (!trace || !snapshot) return [];
    const names = new Set([...trace.initial.keys(), ...snapshot.vars.keys()]);
    const lowered = query.trim().toLowerCase();
    return [...names].filter((name) => !lowered || name.toLowerCase().includes(lowered)).sort().map((name) => ({
      name, value: snapshot.vars.get(name), initial: trace.initial.get(name), declared: trace.initial.has(name),
      changedNow: step?.assign?.some((item) => item.name === name) ?? false,
    }));
  }, [trace, snapshot, step, query]);

  if (!trace) return <EmptyState title={t("side.noStep")} />;
  if (trace.initial.size === 0 && rows.length === 0) {
    return <EmptyState icon={Variable} title={t("vars.empty.title")} description={t("vars.empty.description")} />;
  }
  return (
    <>
      <div className="hairline-b p-2">
        <SearchInput value={query} onChange={setQuery} placeholder={t("vars.search")} />
      </div>
      <PanelBody className="p-1.5">
        {rows.map((row) => {
          const changed = row.value !== row.initial;
          return (
            <div key={row.name} className={cn("flex items-center gap-2 rounded-md px-2 py-1.5", row.changedNow && "bg-blue/12")}>
              <span className={cn("size-1.5 shrink-0 rounded-full", row.changedNow ? "bg-blue" : changed ? "bg-cat-system" : "bg-white/15")} />
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground" title={row.name}>{row.name}</span>
              <span className={cn("max-w-32 truncate font-mono text-xs", changed ? "text-cat-system" : "text-muted-foreground")} title={formatStoryValue(row.value)}>
                {formatStoryValue(row.value)}
              </span>
              {!row.declared && <span className="text-sm text-warning" title={t("vars.undeclared")}>?</span>}
            </div>
          );
        })}
        <p className="px-2 pt-2 text-xs leading-relaxed text-faint-foreground">{t("vars.hint")}</p>
      </PanelBody>
    </>
  );
}

function Backlog({trace, current, onSeekStep}: {trace: Trace | null; current: number; onSeekStep(index: number): void}) {
  const t = useT(messages);
  const characters = useProject((state) => state.characters);
  const endRef = useRef<HTMLDivElement>(null);
  const entries = useMemo(() => (trace ? trace.steps.slice(0, current + 1).filter((step) => step.kind === "text" || step.kind === "choice") : []), [trace, current]);
  useEffect(() => endRef.current?.scrollIntoView({block: "end"}), [entries.length]);
  if (entries.length === 0) return <EmptyState title={t("backlog.empty")} />;
  return (
    <PanelBody className="space-y-0.5 p-1.5">
      {entries.map((step) => {
        if (step.kind === "choice") {
          const option = step.choice?.chosen !== null && step.choice?.chosen !== undefined ? step.choice.options[step.choice.chosen] : undefined;
          return (
            <button key={step.index} type="button" onClick={() => onSeekStep(step.index)} className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-sm text-cat-flow hover:bg-white/[0.05]">
              <Split className="size-3" strokeWidth={1.75} /> {option ? stripMarkup(option.text) : t("choice.waiting")}
            </button>
          );
        }
        const speaker = step.speaker ? findCharacter(characters, step.speaker)?.displayName ?? step.speaker : null;
        return (
          <button
            key={step.index}
            type="button"
            onClick={() => onSeekStep(step.index)}
            className={cn("block w-full rounded-md px-2 py-1.5 text-left hover:bg-white/[0.05]", step.index === current && "bg-surface-3 ring-1 ring-inset ring-edge-strong")}
          >
            {speaker && <span className="block text-sm font-medium text-muted-foreground">{speaker}</span>}
            <span className="block text-sm leading-relaxed text-foreground">{stripMarkup(step.text ?? "")}</span>
          </button>
        );
      })}
      <div ref={endRef} />
    </PanelBody>
  );
}
