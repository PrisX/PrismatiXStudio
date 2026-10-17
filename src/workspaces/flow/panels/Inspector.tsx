import {useMemo} from "react";
import {
  ArrowDown, ArrowRight, ArrowUp, CircleSlash, ExternalLink, Flag, GitBranch, IterationCw, ListChecks, MousePointerClick,
  Move, Play, Plus, Scissors, Spline, Trash2, TriangleAlert,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT, type Translate} from "@/lib/i18n";
import {sceneMessages} from "@/lib/i18n/messages/scenes";
import {flowMessages, type FlowKey} from "@/lib/i18n/messages/flow";
import {basename, useProject} from "@/lib/project/store";
import {storyFacts} from "@/lib/story/analyze";
import {EmptyState, IconButton, Pill, Section} from "@/components/studio/primitives";
import {Field, Picker, TextInput, type PickerOption} from "@/components/studio/fields";
import type {FlowGraph, GraphEdge, GraphScene} from "@/lib/flow/graph";
import {topKey} from "@/lib/flow/graph";
import {enclosingConditions} from "@/lib/flow/facts";
import {chapterKey, unlistedChapter} from "@/lib/flow/layout";
import type {CharacterFace} from "../canvas/nodes";
import {useFlowUi} from "../ui";
import {
  createStoryIndexFromMain, deleteChapter, deleteEdge, editEdge, moveSceneTo, openInStory, playFrom, renameChapterTitle, retitleScene, setEntry,
} from "../actions";
import {ConditionInput, type VariableOption} from "./ConditionInput";

// The side panel's first tab: what is selected, with everything about it
// editable in place (titles, targets, choice text, conditions, order).

const kindIcon = {jump: ArrowRight, call: IterationCw, choice: ListChecks} as const;

export function edgeTargetText(graph: FlowGraph, edge: GraphEdge, t: Translate<FlowKey>): string {
  if (edge.endsStory) return t("edge.endsStory");
  if (edge.broken === "scene") return `${edge.brokenName}?`;
  if (edge.broken === "after-last") return "scene=next ?";
  const scene = edge.target ? graph.byId.get(edge.target) : undefined;
  const name = edge.internal ? "" : scene?.title ?? edge.target ?? "";
  return [name, edge.targetLabel ? `*${edge.targetLabel}` : ""].filter(Boolean).join(" ");
}

function EdgeRow({graph, edge, incoming}: {graph: FlowGraph; edge: GraphEdge; incoming?: boolean}) {
  const t = useT(flowMessages);
  const select = useFlowUi((state) => state.select);
  const Icon = kindIcon[edge.kind];
  const other = incoming ? graph.byId.get(edge.sceneId)?.title ?? edge.sceneId : edgeTargetText(graph, edge, t);
  return (
    <button
      type="button"
      onClick={() => select({type: "edge", id: edge.id})}
      onDoubleClick={() => openInStory(edge.sceneId, {line: edge.line})}
      className="flex min-h-7 w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-white/[0.05]"
    >
      <Icon className={cn("size-3.5 shrink-0", edge.kind === "choice" ? "text-cat-flow" : "text-muted-foreground", edge.broken && "text-danger")} strokeWidth={1.75} />
      <span className="min-w-0 flex-1">
        {edge.kind === "choice" && edge.text !== undefined && <span className="block truncate text-xs text-foreground">{edge.text}</span>}
        <span className={cn("block truncate text-2xs", edge.broken ? "text-danger" : "text-muted-foreground")}>
          {!incoming && <ArrowRight className="mr-0.5 inline size-3 align-[-2px]" strokeWidth={1.75} aria-hidden />}
          {other}
          {edge.next && <span className="ml-1 font-mono text-faint-foreground">next</span>}
        </span>
      </span>
      {(edge.condition || edge.conditional) && <span className="shrink-0 rounded bg-white/[0.06] px-1 font-mono text-[10px] text-faint-foreground">if</span>}
      <span className="shrink-0 font-mono text-[10px] tabular-nums text-faint-foreground">{edge.line}</span>
    </button>
  );
}

function Stat({label, value}: {label: string; value: string | number}) {
  return (
    <div className="rounded-md bg-white/[0.035] px-2 py-1.5">
      <div className="font-mono text-sm tabular-nums text-foreground">{value}</div>
      <div className="text-2xs text-faint-foreground">{label}</div>
    </div>
  );
}

function SceneInspector({graph, scene, faces, uiEntry}: {graph: FlowGraph; scene: GraphScene; faces: (speakers: readonly string[]) => {faces: CharacterFace[]; extra: number}; uiEntry: boolean}) {
  const t = useT(flowMessages);
  const ts = useT(sceneMessages);
  const index = useProject((state) => state.storyIndex);
  const openDialog = useFlowUi((state) => state.openDialog);
  const outgoing = graph.outgoing.get(scene.id) ?? [];
  const incoming = (graph.incoming.get(scene.id) ?? []).filter((edge) => edge.sceneId !== scene.id);
  const speakerFaces = useMemo(() => faces(scene.speakers), [faces, scene.speakers]);
  const chapter = index?.chapters.find((item) => item.id === scene.chapterId);
  const position = chapter ? chapter.scenes.indexOf(scene.id) : -1;
  const chapterOptions: PickerOption[] = [
    ...(index?.chapters ?? []).map((item) => ({value: item.id, label: item.title || item.id, detail: item.id})),
    {value: unlistedChapter, label: t("chapter.unlisted")},
  ];
  const problems = graph.problems.filter((problem) => problem.sceneId === scene.id);
  const required = new Set(scene.requiredLabels);

  return (
    <div>
      <div className="space-y-2.5 px-3 pt-3 pb-3">
        <div className="flex flex-wrap items-center gap-1">
          {scene.entry && <Pill className="bg-cat-flow/12 text-cat-flow"><Play className="size-2.5 fill-current" />{t("node.entry")}</Pill>}
          {uiEntry && <Pill>{t("node.uiEntry")}</Pill>}
          {scene.endsStory && <Pill><Flag className="size-2.5 text-cat-effect" />{t("node.ending")}</Pill>}
          {scene.unreachable && !uiEntry && <Pill tone="warning"><CircleSlash className="size-2.5" />{t("node.unreachable")}</Pill>}
          {scene.runsOff && <Pill tone="warning">{t("node.runsOff")}</Pill>}
        </div>
        {index ? (
          <Field label={t("scene.title")}>
            <TextInput value={scene.title} onCommit={(value) => void retitleScene(scene.id, value)} />
          </Field>
        ) : (
          <div className="text-sm font-medium">{scene.title}</div>
        )}
        <Field label={t("scene.id")}>
          <div className="selectable truncate font-mono text-xs text-muted-foreground">{scene.id}</div>
        </Field>
        {index && (
          <Field label={t("scene.chapter")}>
            <Picker
              value={chapterKey(scene.chapterId)}
              options={chapterOptions}
              onCommit={(value) => {
                if (!value || value === chapterKey(scene.chapterId)) return;
                const title = chapterOptions.find((option) => option.value === value)?.label;
                void moveSceneTo(scene.id, value === unlistedChapter ? null : value, undefined, typeof title === "string" ? title : value);
              }}
            />
          </Field>
        )}
        <Field label={t("scene.file")}>
          <div className="truncate font-mono text-2xs text-faint-foreground" title={scene.path}>{basename(scene.path)}</div>
        </Field>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button type="button" onClick={() => openInStory(scene.id)} className="inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90">
            <ExternalLink className="size-3.5" strokeWidth={1.75} />{t("scene.open")}
          </button>
          <button type="button" onClick={() => playFrom(scene.id)} className="inline-flex h-7 items-center gap-1.5 rounded-md bg-white/[0.07] px-2.5 text-xs text-foreground hover:bg-white/[0.11]">
            <Play className="size-3.5" strokeWidth={1.75} />{t("scene.play")}
          </button>
          {index && !scene.entry && (
            <button type="button" onClick={() => void setEntry(scene.id)} className="inline-flex h-7 items-center gap-1.5 rounded-md bg-white/[0.07] px-2.5 text-xs text-foreground hover:bg-white/[0.11]">
              {t("scene.setEntry")}
            </button>
          )}
          {index && (
            <button
              type="button"
              onClick={() => openDialog({kind: "deleteScene", sceneId: scene.id})}
              title={`${ts("delete.action")} (Delete)`}
              className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-danger/15 hover:text-danger"
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} />{ts("delete.action")}
            </button>
          )}
        </div>
      </div>

      {problems.length > 0 && (
        <div className="mx-3 mb-3 space-y-1 rounded-md bg-danger/[0.07] p-2">
          {problems.map((problem) => (
            <p key={problem.id} className={cn("flex items-start gap-1.5 text-2xs leading-snug", problem.severity === "error" ? "text-danger" : "text-warning")}>
              <TriangleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />
              {t(`problem.${problem.kind}` as const, {name: problem.name ?? ""})}
            </p>
          ))}
        </div>
      )}

      <Section title={t("scene.stats")}>
        <div className="grid grid-cols-3 gap-1.5">
          <Stat label={t("node.lines", {count: ""}).trim()} value={scene.lines} />
          <Stat label={t("node.chars", {count: ""}).trim()} value={scene.characters} />
          <Stat label={t("scene.labels")} value={scene.labels.length} />
        </div>
        {speakerFaces.faces.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {speakerFaces.faces.map((face) => (
              <span key={face.name} className="inline-flex h-6 items-center gap-1.5 rounded-full bg-white/[0.05] pr-2 pl-0.5 text-2xs text-muted-foreground">
                <span className="size-[18px] rounded-full" style={{background: face.color ?? "oklch(0.72 0.02 285)"}} />
                {face.name}
              </span>
            ))}
            {speakerFaces.extra > 0 && <span className="text-2xs text-faint-foreground">+{speakerFaces.extra}</span>}
          </div>
        )}
      </Section>

      {index && chapter && (
        <Section title={t("scene.order")}>
          <div className="flex items-center gap-1">
            <span className="flex-1 truncate text-xs text-muted-foreground">{chapter.title || chapter.id} · {position + 1}/{chapter.scenes.length}</span>
            <IconButton icon={ArrowUp} label={t("scene.moveUp")} disabled={position <= 0} onClick={() => void moveSceneTo(scene.id, chapter.id, position - 1, chapter.title)} />
            <IconButton icon={ArrowDown} label={t("scene.moveDown")} disabled={position >= chapter.scenes.length - 1} onClick={() => void moveSceneTo(scene.id, chapter.id, position + 1, chapter.title)} />
            <IconButton icon={Plus} label={t("scene.newAfter")} onClick={() => openDialog({kind: "newScene", chapterId: chapter.id, after: scene.id})} />
          </div>
          <p className="text-2xs leading-snug text-faint-foreground">{t("scene.orderHint")}</p>
        </Section>
      )}

      <Section title={`${t("scene.labels")} · ${scene.labels.length}`} defaultOpen={scene.labels.length <= 12}>
        {scene.sections.filter((section) => section.label !== null).length === 0 && <p className="text-2xs text-faint-foreground">{t("scene.none")}</p>}
        <div className="-mx-1.5">
          {scene.sections.filter((section) => section.label !== null).map((section, position) => (
            <div key={section.label} className="group/label flex h-7 items-center gap-2 rounded-md px-1.5 hover:bg-white/[0.05]">
              <button type="button" onClick={() => openInStory(scene.id, {label: section.label!, line: section.line})} className="min-w-0 flex-1 truncate text-left font-mono text-xs text-cat-flow">
                *{section.label}
              </button>
              {required.has(section.label!) && <span className="text-[10px] text-cat-flow">{t("scene.required")}</span>}
              <span className="font-mono text-[10px] tabular-nums text-faint-foreground">{section.line}</span>
              {index && (position > 0 || scene.sections[0]?.hasContent) && (
                <IconButton
                  icon={Scissors}
                  label={t("scene.split")}
                  className="size-6 opacity-0 group-hover/label:opacity-100 focus-visible:opacity-100"
                  onClick={() => openDialog({kind: "split", sceneId: scene.id, label: section.label!})}
                />
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title={`${t("scene.outgoing")} · ${outgoing.length}`}>
        {outgoing.length === 0 ? <p className="text-2xs text-faint-foreground">{t("scene.none")}</p> : (
          <div className="-mx-1.5">{outgoing.map((edge) => <EdgeRow key={edge.id} graph={graph} edge={edge} />)}</div>
        )}
      </Section>
      <Section title={`${t("scene.incoming")} · ${incoming.length}`}>
        {incoming.length === 0 ? <p className="text-2xs text-faint-foreground">{t("scene.none")}</p> : (
          <div className="-mx-1.5">{incoming.slice(0, 200).map((edge) => <EdgeRow key={edge.id} graph={graph} edge={edge} incoming />)}</div>
        )}
      </Section>
    </div>
  );
}

function targetOptions(graph: FlowGraph, t: (key: "target.start") => string): PickerOption[] {
  const options: PickerOption[] = [];
  for (const scene of graph.scenes) {
    options.push({value: `${scene.id}#`, label: `${scene.title}`, detail: scene.id === scene.title ? t("target.start") : scene.id, keywords: scene.id});
    for (const label of scene.labels)
      options.push({value: `${scene.id}#${label}`, label: `${scene.title} › *${label}`, detail: scene.id, keywords: `${scene.id} ${label}`});
  }
  return options;
}

function EdgeInspector({graph, edge, variables}: {graph: FlowGraph; edge: GraphEdge; variables: readonly VariableOption[]}) {
  const t = useT(flowMessages);
  const select = useFlowUi((state) => state.select);
  const scene = graph.byId.get(edge.sceneId);
  // Select the stable object, derive the list outside the selector (a new array each call loops).
  const sources = useProject((state) => (scene ? state.scenes.find((item) => item.id === scene.id)?.sources : undefined));
  const locales = useMemo(() => Object.keys(sources ?? {}), [sources]);
  const text = useProject((state) => (scene ? state.documents[scene.path]?.text : undefined));
  const enclosing = useMemo(() => {
    if (!scene || text === undefined || !edge.conditional) return [];
    const {model, facts} = storyFacts(scene.path, text);
    return enclosingConditions(model, facts, edge.line);
  }, [scene, text, edge.conditional, edge.line]);
  const options = useMemo(() => targetOptions(graph, t), [graph, t]);
  const defaultLocale = useProject((state) => state.manifest?.defaultLocale ?? state.locales[0] ?? "");
  if (!scene) return null;
  const Icon = kindIcon[edge.kind];
  const current = edge.target ? `${edge.target}#${edge.targetLabel ?? ""}` : undefined;
  return (
    <div>
      <div className="space-y-2.5 px-3 pt-3 pb-3">
        <div className="flex items-center gap-2">
          <span className={cn("flex size-6 items-center justify-center rounded-md", edge.kind === "choice" ? "bg-cat-flow/12 text-cat-flow" : "bg-white/[0.07] text-muted-foreground")}>
            <Icon className="size-3.5" strokeWidth={1.75} />
          </span>
          <span className="text-sm font-medium">{t(`edge.${edge.kind}` as const)}</span>
          {edge.next && <Pill>{t("edge.next")}</Pill>}
          {edge.conditional && <Pill tone="warning">{t("edge.conditional")}</Pill>}
          <span className="ml-auto font-mono text-2xs text-faint-foreground">{t("edge.line", {line: edge.line})}</span>
        </div>
        {edge.broken && (
          <p className="flex items-start gap-1.5 rounded-md bg-danger/10 p-2 text-2xs text-danger">
            <TriangleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />
            {edge.broken === "after-last" ? t("edge.brokenAfterLast") : t("edge.broken", {name: edge.brokenName ?? ""})}
          </p>
        )}
        <Field label={t("edge.from")}>
          <button type="button" onClick={() => select({type: "scene", id: scene.id})} className="flex w-full min-w-0 items-center gap-1.5 truncate rounded-md text-left text-xs text-foreground hover:text-foreground">
            <span className="truncate">{scene.title}</span>
            {edge.sourceSection && <span className="font-mono text-2xs text-cat-flow">*{edge.sourceSection}</span>}
          </button>
        </Field>
        <Field label={t("edge.to")}>
          <Picker
            value={current}
            options={options}
            placeholder={t("target.pick")}
            renderValue={(option) => (
              <span className={cn("min-w-0 flex-1 truncate", edge.broken && "text-danger")}>
                {option ? option.label : edgeTargetText(graph, edge, t)}
              </span>
            )}
            onCommit={(value) => {
              if (!value || value === current) return;
              const [sceneId, label] = value.split("#");
              void editEdge(edge, {target: {scene: sceneId === edge.sceneId ? null : sceneId!, label: label || null}});
            }}
          />
        </Field>
        {edge.kind === "choice" && (
          <>
            <Field label={t("edge.text")}>
              <TextInput value={edge.text ?? ""} onCommit={(value) => void editEdge(edge, {text: value})} />
            </Field>
            <Field label={t("edge.condition")} hint={t("edge.conditionHint")}>
              <ConditionInput value={edge.condition ?? ""} variables={variables} placeholder="—" onCommit={(value) => void editEdge(edge, {condition: value})} />
            </Field>
          </>
        )}
        {enclosing.length > 0 && (
          <Field label={t("edge.insideIf")}>
            <div className="space-y-1">
              {enclosing.map((item) => (
                <button key={item.line} type="button" onClick={() => openInStory(scene.id, {line: item.line})} className="flex w-full items-center gap-1.5 truncate text-left font-mono text-2xs text-muted-foreground hover:text-foreground">
                  <GitBranch className="size-3 shrink-0 text-cat-flow" strokeWidth={1.75} />
                  <span className="truncate">{item.kind === "else" ? `else (${item.condition})` : `${item.kind} ${item.condition}`}</span>
                </button>
              ))}
            </div>
          </Field>
        )}
        {locales.length > 1 && <p className="text-2xs leading-snug text-faint-foreground">{t("edge.locales", {locale: defaultLocale})}</p>}
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button type="button" onClick={() => openInStory(scene.id, {line: edge.line})} className="inline-flex h-7 items-center gap-1.5 rounded-md bg-white/[0.07] px-2.5 text-xs text-foreground hover:bg-white/[0.11]">
            <ExternalLink className="size-3.5" strokeWidth={1.75} />{t("edge.open")}
          </button>
          <button
            type="button"
            onClick={() => {
              void deleteEdge(edge);
              select(null);
            }}
            className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-danger/15 hover:text-danger"
          >
            <Trash2 className="size-3.5" strokeWidth={1.75} />{t("edge.delete")}
          </button>
        </div>
      </div>
    </div>
  );
}

function ChapterInspector({graph, chapterId}: {graph: FlowGraph; chapterId: string}) {
  const t = useT(flowMessages);
  const index = useProject((state) => state.storyIndex);
  const openDialog = useFlowUi((state) => state.openDialog);
  const select = useFlowUi((state) => state.select);
  const focusNode = useFlowUi((state) => state.focusNode);
  const unlisted = chapterId === unlistedChapter;
  const chapter = index?.chapters.find((item) => item.id === chapterId);
  const scenes = graph.scenes.filter((scene) => chapterKey(scene.chapterId) === chapterId);
  if (!unlisted && !chapter) return null;
  return (
    <div>
      <div className="space-y-2.5 px-3 pt-3 pb-3">
        {chapter ? (
          <>
            <Field label={t("chapter.name")}>
              <TextInput value={chapter.title} onCommit={(value) => value.trim() && void renameChapterTitle(chapter.id, value.trim())} />
            </Field>
            <Field label={t("chapter.id")}>
              <div className="selectable truncate font-mono text-xs text-muted-foreground">{chapter.id}</div>
            </Field>
          </>
        ) : (
          <div className="text-sm font-medium">{t("chapter.unlisted")}</div>
        )}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {chapter && (
            <button type="button" onClick={() => openDialog({kind: "newScene", chapterId: chapter.id})} className="inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90">
              <Plus className="size-3.5" strokeWidth={1.75} />{t("chapter.newScene")}
            </button>
          )}
          {chapter && (
            <button
              type="button"
              disabled={scenes.length > 0}
              title={scenes.length > 0 ? t("chapter.deleteBlocked") : undefined}
              onClick={() => {
                void deleteChapter(chapter.id);
                select(null);
              }}
              className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground hover:bg-danger/15 hover:text-danger disabled:pointer-events-none disabled:opacity-40"
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} />{t("chapter.delete")}
            </button>
          )}
        </div>
      </div>
      <Section title={`${t("chapter.count")} · ${scenes.length}`}>
        <div className="-mx-1.5">
          {scenes.map((scene, position) => (
            <button
              key={scene.id}
              type="button"
              onClick={() => {
                select({type: "scene", id: scene.id});
                focusNode(scene.id);
              }}
              className="flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-white/[0.05]"
            >
              <span className="w-5 shrink-0 text-right font-mono text-[10px] tabular-nums text-faint-foreground">{position + 1}</span>
              <span className="min-w-0 flex-1 truncate text-xs">{scene.title}</span>
              {scene.entry && <Play className="size-3 fill-current text-blue" strokeWidth={1.75} />}
              {scene.endsStory && <Flag className="size-3 text-cat-effect" strokeWidth={1.75} />}
            </button>
          ))}
        </div>
      </Section>
    </div>
  );
}

function LabelInspector({graph, sceneId, labelKey}: {graph: FlowGraph; sceneId: string; labelKey: string}) {
  const t = useT(flowMessages);
  const scene = graph.byId.get(sceneId);
  const section = scene?.sections.find((item) => (item.label ?? topKey) === labelKey);
  if (!scene || !section) return null;
  const first = scene.sections.find((item) => item.label !== null || item.hasContent) === section;
  const outgoing = (graph.outgoing.get(sceneId) ?? []).filter((edge) => (edge.sourceSection ?? topKey) === labelKey);
  const incoming = (graph.outgoing.get(sceneId) ?? []).filter((edge) => edge.internal && edge.targetLabel === section.label && section.label !== null);
  return (
    <div>
      <div className="space-y-2.5 px-3 pt-3 pb-3">
        <div className="font-mono text-sm text-cat-flow">{section.label ? `*${section.label}` : t("node.top")}</div>
        <Field label={t("label.title")}>
          <span className="font-mono text-2xs text-faint-foreground">{t("label.line", {line: section.line})}</span>
        </Field>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <button type="button" onClick={() => openInStory(sceneId, {label: section.label ?? undefined, line: section.line})} className="inline-flex h-7 items-center gap-1.5 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:opacity-90">
            <ExternalLink className="size-3.5" strokeWidth={1.75} />{t("scene.open")}
          </button>
          <button type="button" onClick={() => playFrom(sceneId, section.line)} className="inline-flex h-7 items-center gap-1.5 rounded-md bg-white/[0.07] px-2.5 text-xs text-foreground hover:bg-white/[0.11]">
            <Play className="size-3.5" strokeWidth={1.75} />{t("scene.play")}
          </button>
          {section.label && !first && (
            <button
              type="button"
              onClick={() => {
                const label = section.label!;
                const open = (id: string) => useFlowUi.getState().openDialog({kind: "split", sceneId: id, label});
                if (useProject.getState().storyIndex) open(sceneId);
                else void createStoryIndexFromMain().then((ok) => ok && open(useProject.getState().scenes[0]?.id ?? sceneId));
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-md bg-white/[0.07] px-2.5 text-xs text-foreground hover:bg-white/[0.11]"
            >
              <Scissors className="size-3.5" strokeWidth={1.75} />{t("scene.split")}
            </button>
          )}
        </div>
      </div>
      <Section title={`${t("scene.outgoing")} · ${outgoing.length}`}>
        <div className="-mx-1.5">{outgoing.map((edge) => <EdgeRow key={edge.id} graph={graph} edge={edge} />)}</div>
      </Section>
      <Section title={`${t("scene.incoming")} · ${incoming.length}`}>
        <div className="-mx-1.5">{incoming.map((edge) => <EdgeRow key={edge.id} graph={graph} edge={edge} incoming />)}</div>
      </Section>
    </div>
  );
}

function Legend() {
  const t = useT(flowMessages);
  const items: {label: string; stroke: string; dash?: string}[] = [
    {label: t("legend.jump"), stroke: "oklch(1 0 0 / 0.5)"},
    {label: t("legend.choice"), stroke: "oklch(0.84 0.12 80 / 0.8)"},
    {label: t("legend.call"), stroke: "oklch(1 0 0 / 0.5)", dash: "6 4"},
    {label: t("legend.conditional"), stroke: "oklch(1 0 0 / 0.5)", dash: "1.5 4.5"},
    {label: t("legend.next"), stroke: "oklch(1 0 0 / 0.2)"},
    {label: t("legend.broken"), stroke: "var(--danger)"},
  ];
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
      {items.map((item) => (
        <div key={item.label} className="flex items-center gap-2 text-2xs text-muted-foreground">
          <svg width="28" height="8" aria-hidden className="shrink-0">
            <line x1="1" y1="4" x2="27" y2="4" stroke={item.stroke} strokeWidth="1.5" strokeDasharray={item.dash} strokeLinecap="round" />
          </svg>
          {item.label}
        </div>
      ))}
    </div>
  );
}

export function Inspector({graph, labelScene, faces, uiEntries, variables}: {
  graph: FlowGraph;
  labelScene: string | null;
  faces(speakers: readonly string[]): {faces: CharacterFace[]; extra: number};
  uiEntries: ReadonlySet<string>;
  variables: readonly VariableOption[];
}) {
  const t = useT(flowMessages);
  const selection = useFlowUi((state) => state.selection);
  if (selection?.type === "scene") {
    const scene = graph.byId.get(selection.id);
    if (scene) return <SceneInspector key={scene.id} graph={graph} scene={scene} faces={faces} uiEntry={uiEntries.has(scene.id)} />;
  }
  if (selection?.type === "edge") {
    const edge = graph.edgesById.get(selection.id);
    if (edge) return <EdgeInspector key={edge.id} graph={graph} edge={edge} variables={variables} />;
  }
  if (selection?.type === "chapter") return <ChapterInspector graph={graph} chapterId={selection.id} />;
  if (selection?.type === "label" && labelScene) return <LabelInspector graph={graph} sceneId={labelScene} labelKey={selection.id} />;
  return (
    <div>
      <EmptyState icon={MousePointerClick} title={t("inspector.none.title")} description={t("inspector.none.body")} className="py-8" />
      <Section title={t("inspector.tips")}>
        <ul className="space-y-1.5 text-2xs text-muted-foreground">
          <li className="flex items-center gap-2"><Spline className="size-3.5 text-faint-foreground" strokeWidth={1.75} />{t("inspector.tip.connect")}</li>
          <li className="flex items-center gap-2"><ExternalLink className="size-3.5 text-faint-foreground" strokeWidth={1.75} />{t("inspector.tip.open")}</li>
          {!labelScene && <li className="flex items-center gap-2"><Move className="size-3.5 text-faint-foreground" strokeWidth={1.75} />{t("inspector.tip.move")}</li>}
        </ul>
        <Legend />
      </Section>
    </div>
  );
}
