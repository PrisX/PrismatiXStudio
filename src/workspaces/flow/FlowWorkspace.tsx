import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import {ReactFlowProvider} from "@xyflow/react";
import {
  ChevronDown, ChevronUp, FilePlus2, FolderPlus, LayoutGrid, ListTree, Maximize, Minus, PanelRight, Plus, Search, Tags,
  Route, Workflow, X, type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {useT} from "@/lib/i18n";
import {flowMessages} from "@/lib/i18n/messages/flow";
import {useRegisterCommands} from "@/lib/commands";
import {useNav} from "@/lib/nav";
import {useEditHistory} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {useProject} from "@/lib/project/store";
import {nameColorOf} from "@/lib/cast/name-style";
import {useStatusText} from "@/components/shell/status-slot";
import {EmptyState, IconButton, Panel, PanelHeader, Pill, SearchInput, Segmented, ToolbarDivider} from "@/components/studio/primitives";
import {Picker, type PickerOption} from "@/components/studio/fields";
import {buildLabelGraph, type FlowGraph, type RouteMode} from "@/lib/flow/graph";
import {useFlowGraph} from "./data";
import {useFlowUi, type SideTab} from "./ui";
import {FlowCanvas} from "./canvas/FlowCanvas";
import type {CharacterFace} from "./canvas/nodes";
import {Outline} from "./panels/Outline";
import {Inspector} from "./panels/Inspector";
import {EndingsTab, ProblemsTab, VariablesTab} from "./panels/Lists";
import type {VariableOption} from "./panels/ConditionInput";
import {FlowDialogs} from "./dialogs";
import {flowHistory} from "./actions";

// Flow: the story as a graph. Chapters are frames, scenes are cards, jumps
// and choices are edges; everything drawn here is read from (and written
// back to) the Story files and story.pxindex.

function useFaces() {
  const characters = useProject((state) => state.characters);
  return useMemo(() => {
    const byAlias = new Map<string, CharacterFace>();
    for (const character of characters) {
      const face = {name: character.displayName || character.alias, color: nameColorOf(character.doc)};
      byAlias.set(character.alias, face);
      for (const alias of character.doc?.aliases ?? []) byAlias.set(alias, face);
    }
    const cache = new Map<string, {faces: CharacterFace[]; extra: number}>();
    const faces = (speakers: readonly string[]) => {
      const key = speakers.join("\u0000");
      let hit = cache.get(key);
      if (!hit) {
        const unique = new Map<string, CharacterFace>();
        for (const speaker of speakers) {
          const face = byAlias.get(speaker) ?? {name: speaker.replace(/^"|"$/gu, "")};
          if (!unique.has(face.name)) unique.set(face.name, face);
        }
        const list = [...unique.values()];
        hit = {faces: list.slice(0, 4), extra: Math.max(0, list.length - 4)};
        cache.set(key, hit);
      }
      return hit;
    };
    return {faces, byAlias};
  }, [characters]);
}

function useMatches(graph: FlowGraph, labelScene: string | null): Set<string> | null {
  const search = useFlowUi((state) => state.search);
  const character = useFlowUi((state) => state.character);
  const variable = useFlowUi((state) => state.variable);
  return useMemo(() => {
    const query = search.trim().toLowerCase();
    if (labelScene) {
      if (!query) return null;
      const scene = graph.byId.get(labelScene);
      return new Set((scene?.sections ?? []).filter((section) => (section.label ?? "").toLowerCase().includes(query)).map((section) => section.label ?? "@top"));
    }
    if (!query && !character && !variable) return null;
    const usedBy = variable ? new Set(graph.variables.find((item) => item.name === variable)?.uses.map((use) => use.sceneId) ?? []) : null;
    if (variable) for (const declaration of graph.variables.find((item) => item.name === variable)?.declarations ?? []) usedBy?.add(declaration.sceneId);
    const result = new Set<string>();
    for (const scene of graph.scenes) {
      if (query && !`${scene.id}\u0000${scene.title}`.toLowerCase().includes(query)) continue;
      if (character && !scene.speakers.includes(character)) continue;
      if (usedBy && !usedBy.has(scene.id)) continue;
      result.add(scene.id);
    }
    return result;
  }, [graph, labelScene, search, character, variable]);
}

function Toolbar({graph, labelScene, matches, characterOptions, variableOptions}: {
  graph: FlowGraph;
  labelScene: string | null;
  matches: Set<string> | null;
  characterOptions: PickerOption[];
  variableOptions: PickerOption[];
}) {
  const t = useT(flowMessages);
  const search = useFlowUi((state) => state.search);
  const character = useFlowUi((state) => state.character);
  const variable = useFlowUi((state) => state.variable);
  const route = useFlowUi((state) => state.route);
  const selection = useFlowUi((state) => state.selection);
  const searchFocus = useFlowUi((state) => state.searchFocus);
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLDivElement>(null);
  const ordered = useMemo(() => {
    if (!matches) return [];
    if (labelScene) return [...matches];
    return graph.scenes.filter((scene) => matches.has(scene.id)).map((scene) => scene.id);
  }, [graph, matches, labelScene]);
  useEffect(() => setCursor(0), [search, character, variable]);
  useEffect(() => {
    if (searchFocus > 0) input.current?.querySelector("input")?.focus();
  }, [searchFocus]);

  const step = (delta: number) => {
    if (ordered.length === 0) return;
    const next = (cursor + delta + ordered.length) % ordered.length;
    setCursor(next);
    const id = ordered[next]!;
    const ui = useFlowUi.getState();
    ui.select({type: labelScene ? "label" : "scene", id});
    ui.focusNode(id);
  };
  const filtered = search.trim() !== "" || character !== null || variable !== null;

  return (
    <div className="hairline-b flex h-10 shrink-0 items-center gap-1.5 px-2">
      <div ref={input} className="w-56 shrink-0">
        <SearchInput
          value={search}
          onChange={(value) => useFlowUi.getState().setSearch(value)}
          placeholder={t("search.placeholder")}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              step(event.shiftKey ? -1 : 1);
            }
            if (event.key === "Escape") (event.target as HTMLInputElement).blur();
          }}
        />
      </div>
      {filtered && (
        <div className="flex items-center gap-0.5">
          <span className={cn("min-w-10 text-center font-mono text-xs tabular-nums", ordered.length === 0 ? "text-danger" : "text-faint-foreground")}>
            {ordered.length === 0 ? t("search.none") : t("search.matches", {index: Math.min(cursor + 1, ordered.length), count: ordered.length})}
          </span>
          <IconButton icon={ChevronUp} label="Shift+Enter" onClick={() => step(-1)} disabled={ordered.length === 0} className="size-6" />
          <IconButton icon={ChevronDown} label="Enter" onClick={() => step(1)} disabled={ordered.length === 0} className="size-6" />
        </div>
      )}
      {!labelScene && (
        <>
          <Picker
            value={character ?? undefined}
            options={characterOptions}
            emptyLabel={t("filter.anyCharacter")}
            placeholder={t("filter.character")}
            onCommit={(value) => useFlowUi.getState().setCharacter(value ?? null)}
            className={cn("w-32", character && "border-warning/40")}
          />
          <Picker
            value={variable ?? undefined}
            options={variableOptions}
            emptyLabel={t("filter.anyVariable")}
            placeholder={t("filter.variable")}
            onCommit={(value) => useFlowUi.getState().setVariable(value ?? null)}
            className={cn("w-32 font-mono", variable && "border-warning/40")}
          />
        </>
      )}
      {filtered && (
        <IconButton icon={X} label={t("filter.clear")} onClick={() => {
          const ui = useFlowUi.getState();
          ui.setSearch("");
          ui.setCharacter(null);
          ui.setVariable(null);
        }} />
      )}
      {!labelScene && (
        <div className="ml-auto flex items-center gap-1.5" title={route === "to" ? t("route.hint.to") : route === "from" ? t("route.hint.from") : undefined}>
          <Route className={cn("size-3.5", selection?.type === "scene" ? "text-muted-foreground" : "text-faint-foreground")} strokeWidth={1.75} />
          <Segmented<RouteMode>
            size="xs"
            value={route}
            onChange={(value) => useFlowUi.getState().setRoute(value)}
            options={[
              {value: "off", label: t("route.off")},
              {value: "to", label: t("route.to"), title: t("route.hint.to")},
              {value: "from", label: t("route.from"), title: t("route.hint.from")},
            ]}
          />
        </div>
      )}
    </div>
  );
}

function ZoomControls() {
  const t = useT(flowMessages);
  const canvas = useFlowUi((state) => state.canvas);
  return (
    <div className="glass-strong absolute bottom-3 left-3 z-10 flex items-center gap-0.5 rounded-lg p-0.5">
      <IconButton icon={Minus} label={t("toolbar.zoomOut")} side="top" onClick={() => canvas?.zoomOut()} />
      <IconButton icon={Plus} label={t("toolbar.zoomIn")} side="top" onClick={() => canvas?.zoomIn()} />
      <IconButton icon={Maximize} label={t("toolbar.fit")} shortcut="f" side="top" onClick={() => canvas?.fit()} />
    </div>
  );
}

const tabs: {id: SideTab; key: "tab.inspector" | "tab.variables" | "tab.endings" | "tab.problems"}[] = [
  {id: "inspector", key: "tab.inspector"},
  {id: "variables", key: "tab.variables"},
  {id: "endings", key: "tab.endings"},
  {id: "problems", key: "tab.problems"},
];

function SidePanel({graph, labelScene, faces, uiEntries, variables, complete, overlay = false}: {
  /** Over the canvas (a narrow window) instead of beside it. */
  overlay?: boolean;
  graph: FlowGraph;
  labelScene: string | null;
  faces(speakers: readonly string[]): {faces: CharacterFace[]; extra: number};
  uiEntries: ReadonlySet<string>;
  variables: readonly VariableOption[];
  complete: boolean;
}) {
  const t = useT(flowMessages);
  const tab = useFlowUi((state) => state.tab);
  const errors = graph.problems.filter((problem) => problem.severity === "error").length;
  return (
    <Panel className={overlay ? "glass-strong absolute top-0 right-0 bottom-0 z-30 w-[min(20rem,90%)] shadow-2xl ring-1 ring-white/10" : "w-[16.25rem] xl:w-[20rem] shrink-0"}>
      {/* The tabs never push one another out of the panel: they share its width, labels truncated. */}
      <div role="tablist" className="hairline-b flex h-11 shrink-0 items-stretch gap-0.5 px-1.5">
        {tabs.map((item) => {
          const count = item.id === "variables" ? graph.variables.length : item.id === "endings" ? graph.endings.length : item.id === "problems" ? graph.problems.length : 0;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => useFlowUi.getState().setTab(item.id)}
              className={cn(
                "relative flex min-w-0 items-center gap-1 px-1.5 text-sm transition-colors duration-150 after:absolute after:inset-x-1 after:bottom-0 after:h-0.5 after:rounded-full",
                tab === item.id ? "font-medium text-foreground after:bg-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="min-w-0 truncate" title={t(item.key)}>{t(item.key)}</span>
              {count > 0 && (
                <Pill tone={item.id === "problems" ? (errors > 0 ? "danger" : "warning") : "neutral"} className="h-4 px-1 text-sm">{count}</Pill>
              )}
            </button>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "inspector" && <Inspector graph={graph} labelScene={labelScene} faces={faces} uiEntries={uiEntries} variables={variables} />}
        {tab === "variables" && <VariablesTab graph={graph} />}
        {tab === "endings" && <EndingsTab graph={graph} />}
        {tab === "problems" && <ProblemsTab graph={graph} complete={complete} />}
      </div>
    </Panel>
  );
}

function HeaderButton({icon, label, shortcut, onClick, active, disabled}: {icon: LucideIcon; label: string; shortcut?: string; onClick(): void; active?: boolean; disabled?: boolean}) {
  return <IconButton icon={icon} label={label} shortcut={shortcut} onClick={onClick} active={active} disabled={disabled} />;
}

export default function FlowWorkspace() {
  const t = useT(flowMessages);
  const root = useProject((state) => state.root);
  const index = useProject((state) => state.storyIndex);
  const scenes = useProject((state) => state.scenes);
  const {graph, done, total, missing, uiEntries} = useFlowGraph();
  const {faces, byAlias} = useFaces();
  const outlineOpen = useFlowUi((state) => state.outlineOpen);
  const panelOpen = useFlowUi((state) => state.panelOpen);
  // A small window or a large interface size: the side panel opens over the map (its toolbar toggle), closed at first (lib/use-width.ts dockedSides).
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  useEffect(() => {
    if (!docked.right) useFlowUi.getState().setPanelOpen(false);
  }, [docked.right]);
  const showLabels = useFlowUi((state) => state.showLabels);
  const labelScene = !index && scenes.length === 1 ? scenes[0]!.id : null;
  const matches = useMatches(graph, labelScene);
  const complete = done >= total;
  const loadedRoot = useRef<string | null>(null);
  if (complete && total > 0) loadedRoot.current = root;
  const firstLoad = loadedRoot.current !== root;

  // Leave nothing selected that no longer exists (after an edit or reload).
  const selection = useFlowUi((state) => state.selection);
  useEffect(() => {
    if (!selection || !complete) return;
    const exists = selection.type === "scene" ? graph.byId.has(selection.id)
      : selection.type === "edge" ? graph.edgesById.has(selection.id)
      : selection.type === "chapter" ? selection.id === "@unlisted" || (index?.chapters.some((chapter) => chapter.id === selection.id) ?? false)
      : true;
    if (!exists) useFlowUi.getState().select(null);
  }, [graph, selection, index, complete]);
  const group = useFlowUi((state) => state.group);
  useEffect(() => {
    if (!complete || labelScene || group.size === 0) return;
    const kept = [...group].filter((id) => graph.byId.has(id));
    if (kept.length !== group.size) useFlowUi.getState().selectNodes("scene", kept);
  }, [graph, group, complete, labelScene]);

  // Reset view state when another project opens.
  useEffect(() => {
    useFlowUi.setState({
      selection: null, group: new Set(), renaming: null, picking: null, clipboard: [], placements: new Map(),
      search: "", character: null, variable: null, expanded: new Set(), dialog: null,
    });
  }, [root]);

  // Other workspaces can ask Flow to show a scene: useNav.show({workspace: "flow", item: sceneId}).
  const reveal = useNav((state) => state.reveal);
  useEffect(() => {
    if (reveal?.workspace !== "flow") return;
    const id = reveal.item ?? scenes.find((scene) => scene.path === reveal.path)?.id;
    if (!id) return;
    const ui = useFlowUi.getState();
    if (labelScene) {
      if (reveal.label) {
        ui.select({type: "label", id: reveal.label});
        setTimeout(() => ui.focusNode(reveal.label!), 50);
      }
      return;
    }
    ui.select({type: "scene", id});
    setTimeout(() => ui.focusNode(id), 50);
  }, [reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  const variables: VariableOption[] = useMemo(() => graph.variables.map((item) => ({name: item.name, type: item.type})), [graph.variables]);
  const characterOptions: PickerOption[] = useMemo(() => {
    const speakers = new Set<string>();
    for (const scene of graph.scenes) for (const speaker of scene.speakers) speakers.add(speaker);
    return [...speakers].sort().map((alias) => ({value: alias, label: byAlias.get(alias)?.name ?? alias, detail: alias, keywords: alias}));
  }, [graph.scenes, byAlias]);
  const variableOptions: PickerOption[] = useMemo(() => graph.variables.map((item) => ({value: item.name, label: item.name, detail: item.type})), [graph.variables]);

  const labelCount = labelScene ? buildLabelGraph(graph, labelScene).nodes.length : 0;
  const problems = graph.problems.length;
  useStatusText(
    total > 0 ? <span className="tabular-nums">{t("status", {scenes: graph.scenes.length, edges: graph.edges.length, problems})}</span> : null,
    [total, graph.scenes.length, graph.edges.length, problems, t],
  );

  const newScene = useCallback(() => {
    if (!useProject.getState().storyIndex) {
      useFlowUi.getState().openDialog({kind: "createIndex"});
      return;
    }
    const current = useFlowUi.getState().selection;
    const scene = current?.type === "scene" ? useProject.getState().scenes.find((item) => item.id === current.id) : undefined;
    useFlowUi.getState().openDialog({
      kind: "newScene",
      chapterId: current?.type === "chapter" && current.id !== "@unlisted" ? current.id : scene?.chapterId ?? undefined,
      after: scene?.id,
    });
  }, []);
  const newChapter = useCallback(() => {
    if (!useProject.getState().storyIndex) useFlowUi.getState().openDialog({kind: "createIndex"});
    else useFlowUi.getState().openDialog({kind: "newChapter"});
  }, []);
  const cycleRoute = useCallback(() => {
    const ui = useFlowUi.getState();
    ui.setRoute(ui.route === "off" ? "to" : ui.route === "to" ? "from" : "off");
  }, []);

  const history = useEditHistory(flowHistory, {
    group: t("cmd.group"),
    describe: (path) => (path.endsWith("/.prismatix-studio/flow.json") ? t("history.positions") : undefined),
  });

  useRegisterCommands(() => [
    {id: "flow.newScene", title: t("cmd.newScene"), group: t("cmd.group"), icon: FilePlus2, shortcut: "n", run: newScene, enabled: () => root !== null},
    {id: "flow.newChapter", title: t("cmd.newChapter"), group: t("cmd.group"), icon: FolderPlus, shortcut: "shift+n", run: newChapter, enabled: () => root !== null},
    {id: "flow.fit", title: t("cmd.fit"), group: t("cmd.group"), icon: Maximize, shortcut: "f", run: () => useFlowUi.getState().canvas?.fit()},
    {id: "flow.autoLayout", title: t("cmd.autoLayout"), group: t("cmd.group"), icon: LayoutGrid, shortcut: "shift+l", run: () => useFlowUi.getState().canvas?.autoLayout()},
    {id: "flow.labels", title: t("cmd.labels"), group: t("cmd.group"), icon: Tags, shortcut: "l", run: () => useFlowUi.getState().toggleLabels(), enabled: () => !labelScene},
    {id: "flow.search", title: t("cmd.search"), group: t("cmd.group"), icon: Search, shortcut: "mod+f", allowInInput: true, run: () => useFlowUi.getState().requestSearch()},
    {id: "flow.route", title: t("cmd.route"), group: t("cmd.group"), icon: Route, shortcut: "r", run: cycleRoute, enabled: () => !labelScene},
  ], [t, root, newScene, newChapter, cycleRoute, labelScene]);

  if (total === 0) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 gap-2">
        <Panel className="flex-1">
          <PanelHeader icon={Workflow} title={t("title")} />
          <EmptyState icon={Workflow} title={t("empty.title")} description={t("empty.body")}>
            {index && (
              <button type="button" onClick={newScene} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:opacity-90">
                <FilePlus2 className="size-3.5" strokeWidth={1.75} />{t("empty.newScene")}
              </button>
            )}
          </EmptyState>
        </Panel>
        <FlowDialogs graph={graph} />
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <div className="relative flex min-h-0 min-w-0 flex-1 gap-2">
        {outlineOpen && !labelScene && (
          <Panel className="w-[13rem] xl:w-[17.5rem] shrink-0">
            <PanelHeader icon={ListTree} title={t("outline.title")}>
              <IconButton icon={Plus} label={t("toolbar.newScene")} shortcut="n" onClick={newScene} />
              <IconButton icon={FolderPlus} label={t("toolbar.newChapter")} shortcut="shift+n" onClick={newChapter} />
            </PanelHeader>
            <Outline graph={graph} matches={matches} />
          </Panel>
        )}
        <Panel className="min-w-0 flex-1">
          <PanelHeader
            icon={Workflow}
            title={t("title")}
            subtitle={labelScene ? t("subtitle.labels", {labels: labelCount}) : t("subtitle.scenes", {scenes: graph.scenes.length, edges: graph.edges.length})}
          >
            {!labelScene && <HeaderButton icon={ListTree} label={t("toolbar.outline")} onClick={() => useFlowUi.getState().setOutlineOpen(!outlineOpen)} active={outlineOpen} />}
            {!labelScene && <ToolbarDivider />}
            <HistoryButtons history={history} />
            <ToolbarDivider />
            <HeaderButton icon={FilePlus2} label={t("toolbar.newScene")} shortcut="n" onClick={newScene} />
            {!labelScene && <HeaderButton icon={FolderPlus} label={t("toolbar.newChapter")} shortcut="shift+n" onClick={newChapter} />}
            <ToolbarDivider />
            {!labelScene && <HeaderButton icon={Tags} label={t("toolbar.labels")} shortcut="l" onClick={() => useFlowUi.getState().toggleLabels()} active={showLabels} />}
            <HeaderButton icon={LayoutGrid} label={t("toolbar.autoLayout")} shortcut="shift+l" onClick={() => useFlowUi.getState().canvas?.autoLayout()} />
            <HeaderButton icon={Maximize} label={t("toolbar.fit")} shortcut="f" onClick={() => useFlowUi.getState().canvas?.fit()} />
            <ToolbarDivider />
            <HeaderButton icon={PanelRight} label={t("toolbar.panel")} onClick={() => useFlowUi.getState().setPanelOpen(!panelOpen)} active={panelOpen} />
          </PanelHeader>
          <Toolbar graph={graph} labelScene={labelScene} matches={matches} characterOptions={characterOptions} variableOptions={variableOptions} />
          {labelScene && (
            <div className="hairline-b flex shrink-0 items-center gap-3 px-3 py-2">
              <p className="min-w-0 flex-1 text-sm text-muted-foreground">
                <span className="text-foreground">{t("noIndex.banner")}</span>
                <span className="ml-2 text-faint-foreground">{t("empty.noIndex.body")}</span>
              </p>
              <button
                type="button"
                onClick={() => useFlowUi.getState().openDialog({kind: "createIndex"})}
                className="h-7 shrink-0 rounded-md border border-edge-strong bg-surface px-2.5 text-sm text-foreground hover:border-edge-hover hover:bg-surface-3"
              >
                {t("noIndex.create")}
              </button>
            </div>
          )}
          <div className="relative flex min-h-0 flex-1">
            <FlowCanvas
              key={`${root ?? ""}#${labelScene ?? ""}`}
              graph={graph}
              labelScene={labelScene}
              matches={matches}
              faces={faces}
              uiEntries={uiEntries}
              missingFiles={missing}
              variables={variables}
              ready={complete}
            />
            <ZoomControls />
            {!complete && firstLoad && (
              <div className="pointer-events-none absolute inset-x-0 top-0 z-20 overflow-hidden">
                <div className="h-0.5 bg-white/[0.06]">
                  <div className="h-full bg-foreground/60 transition-[width] duration-200" style={{width: `${Math.round((done / Math.max(1, total)) * 100)}%`}} />
                </div>
                <p className="glass-strong mx-auto mt-3 w-fit rounded-full px-3 py-1 text-xs tabular-nums text-muted-foreground">{t("loading", {done, total})}</p>
              </div>
            )}
          </div>
        </Panel>
        {panelOpen && (
          <SidePanel graph={graph} labelScene={labelScene} faces={faces} uiEntries={uiEntries} variables={variables} complete={complete} overlay={!docked.right} />
        )}
      </div>
      <FlowDialogs graph={graph} />
    </ReactFlowProvider>
  );
}
