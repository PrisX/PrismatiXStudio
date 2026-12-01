import {useEffect} from "react";
import {ReactFlowProvider} from "@xyflow/react";
import {FilePlus2, LayoutGrid, Library, Maximize, Minus, PanelRight, Play, Plus, Sparkles, Waypoints} from "lucide-react";
import {useT} from "@/lib/i18n";
import {gameflowMessages} from "@/lib/i18n/messages/gameflow";
import {library} from "@/lib/i18n/messages/library";
import {openLibrary} from "@/components/library/store";
import {useRegisterCommands} from "@/lib/commands";
import {useNav} from "@/lib/nav";
import {useEditHistory} from "@/lib/project/history";
import {HistoryButtons} from "@/lib/project/history-buttons";
import {useProject} from "@/lib/project/store";
import {useScreenContract} from "@/lib/screens/client";
import {screenId} from "@/lib/gameflow/model";
import {useStatusText} from "@/components/shell/status-slot";
import {EmptyState, IconButton, Panel, PanelHeader, ToolbarDivider} from "@/components/studio/primitives";
import {OverflowItem, OverflowMenu} from "@/components/studio/toolbar-overflow";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";
import {useGameFlowData} from "./data";
import {useGameflowUi} from "./ui";
import {gameflowHistory, playGame} from "./actions";
import {GameFlowCanvas} from "./canvas/GameFlowCanvas";
import {Inspector} from "./Inspector";
import {NewScreenDialog} from "./dialogs";

// Screen flow: how the game goes from launch through its startup screens and
// title to every menu, into the Story and out again. The Player's defaults
// are drawn too (dashed, marked "default") until the project changes them;
// everything here is read from and written back to the files the engine
// reads. The Story's own branching is Story map's.

function Legend() {
  const t = useT(gameflowMessages);
  const items: {label: string; color: string; dashed?: boolean}[] = [
    {label: t("legend.button"), color: "#a1a1a1"},
    {label: t("legend.setting"), color: "#c5b2f2"},
    {label: t("legend.input"), color: "#8cc4f0"},
    {label: t("legend.default"), color: "#8f8f8f", dashed: true},
  ];
  return (
    <div className="hairline-b flex h-9 shrink-0 items-center gap-4 overflow-x-auto px-3">
      {items.map((item) => (
        <span key={item.label} className="flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground">
          <svg width="22" height="6" aria-hidden className="shrink-0">
            <line x1="1" y1="3" x2="21" y2="3" stroke={item.color} strokeWidth="1.5" strokeDasharray={item.dashed ? "4 3" : undefined} />
          </svg>
          {item.label}
        </span>
      ))}
    </div>
  );
}

function ZoomControls() {
  const t = useT(gameflowMessages);
  const canvas = useGameflowUi((state) => state.canvas);
  return (
    <div className="glass-strong absolute bottom-3 left-3 z-10 flex items-center gap-0.5 rounded-lg p-0.5">
      <IconButton icon={Minus} label={t("toolbar.zoomOut")} side="top" onClick={() => canvas?.zoomOut()} />
      <IconButton icon={Plus} label={t("toolbar.zoomIn")} side="top" onClick={() => canvas?.zoomIn()} />
      <IconButton icon={Maximize} label={t("toolbar.fit")} shortcut="f" side="top" onClick={() => canvas?.fit()} />
    </div>
  );
}

export default function GameFlowWorkspace() {
  const t = useT(gameflowMessages);
  const tl = useT(library);
  const root = useProject((state) => state.root);
  const panelOpen = useGameflowUi((state) => state.panelOpen);
  // A small window or a large interface size: the inspector opens over the map, closed at first (lib/use-width.ts dockedSides).
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  useEffect(() => {
    if (!docked.right) useGameflowUi.getState().setPanelOpen(false);
  }, [docked.right]);
  const {flow, loading} = useGameFlowData();
  const loadContract = useScreenContract((state) => state.load);
  useEffect(() => {
    if (root) void loadContract(root);
  }, [root, loadContract]);

  // A new project: nothing selected, nothing placed.
  useEffect(() => {
    useGameflowUi.setState({selection: null, picking: null, placements: new Map(), newScreen: null});
  }, [root]);

  // Leave nothing selected that no longer exists.
  const selection = useGameflowUi((state) => state.selection);
  useEffect(() => {
    if (!selection) return;
    const exists = selection.type === "node" ? flow.byId.has(selection.id) : flow.edges.some((edge) => edge.id === selection.id);
    if (!exists) useGameflowUi.getState().select(null);
  }, [flow, selection]);

  // Other workspaces can ask to show a screen here: useNav.show({workspace: "gameflow", item: route}).
  const reveal = useNav((state) => state.reveal);
  useEffect(() => {
    if (reveal?.workspace !== "gameflow" || !reveal.item) return;
    const id = flow.byId.has(reveal.item) ? reveal.item : screenId(reveal.item);
    if (!flow.byId.has(id)) return;
    useGameflowUi.getState().select({type: "node", id});
    setTimeout(() => useGameflowUi.getState().focusNode(id), 50);
  }, [reveal]); // eslint-disable-line react-hooks/exhaustive-deps

  const history = useEditHistory(gameflowHistory, {
    group: t("cmd.group"),
    describe: (path) => (path.endsWith("/.prismatix-studio/gameflow.json") ? t("history.positions") : undefined),
  });

  const screens = flow.nodes.filter((node) => node.kind === "screen").length;
  useStatusText(
    root ? <span className="tabular-nums">{t("status", {screens, edges: flow.edges.length, problems: flow.problems.length})}</span> : null,
    [root, screens, flow.edges.length, flow.problems.length, t],
  );

  const newScreen = () => useGameflowUi.getState().openNewScreen({});
  const addSplash = () => useGameflowUi.getState().openNewScreen({splash: true, starter: "splash", route: "logo"});
  useRegisterCommands(() => [
    {id: "gameflow.newScreen", title: t("cmd.newScreen"), group: t("cmd.group"), icon: FilePlus2, shortcut: "n", run: newScreen, enabled: () => root !== null},
    {id: "gameflow.addSplash", title: t("cmd.addSplash"), group: t("cmd.group"), icon: Sparkles, run: addSplash, enabled: () => root !== null},
    {id: "gameflow.fit", title: t("cmd.fit"), group: t("cmd.group"), icon: Maximize, shortcut: "f", run: () => useGameflowUi.getState().canvas?.fit()},
    {id: "gameflow.autoLayout", title: t("cmd.autoLayout"), group: t("cmd.group"), icon: LayoutGrid, shortcut: "shift+l", run: () => useGameflowUi.getState().canvas?.autoLayout()},
  ], [t, root]);

  if (!root) {
    return (
      <div className="flex min-h-0 min-w-0 flex-1 gap-2">
        <Panel className="flex-1">
          <PanelHeader icon={Waypoints} title={t("title")} />
          <EmptyState icon={Waypoints} title={t("empty.title")} description={t("empty.body")} />
        </Panel>
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <div className="relative flex min-h-0 min-w-0 flex-1 gap-2">
        <Panel className="min-w-0 flex-1">
          <PanelHeader icon={Waypoints} title={t("title")} subtitle={loading ? t("loading") : t("subtitle", {screens, edges: flow.edges.length})}>
            <HistoryButtons history={history} />
            <ToolbarDivider />
            <IconButton icon={FilePlus2} label={t("toolbar.newScreen")} shortcut="n" onClick={newScreen} />
            {/* Narrow: the less used actions fold into ⋯ (components/studio/toolbar-overflow.tsx). */}
            {docked.left && (
              <>
                <IconButton icon={Sparkles} label={t("toolbar.addSplash")} onClick={addSplash} />
                <IconButton icon={Library} label={tl("title")} onClick={() => openLibrary({category: "sets", scope: gameflowHistory})} />
                <ToolbarDivider />
                <IconButton icon={LayoutGrid} label={t("toolbar.autoLayout")} shortcut="shift+l" onClick={() => useGameflowUi.getState().canvas?.autoLayout()} />
                <IconButton icon={Maximize} label={t("toolbar.fit")} shortcut="f" onClick={() => useGameflowUi.getState().canvas?.fit()} />
              </>
            )}
            <IconButton icon={Play} label={t("inspector.playGame")} shortcut="f5" onClick={playGame} />
            <ToolbarDivider />
            <IconButton icon={PanelRight} label={t("toolbar.panel")} onClick={() => useGameflowUi.getState().setPanelOpen(!panelOpen)} active={panelOpen} />
            {!docked.left && (
              <OverflowMenu>
                <OverflowItem icon={Sparkles} label={t("toolbar.addSplash")} onSelect={addSplash} />
                <OverflowItem icon={Library} label={tl("title")} onSelect={() => openLibrary({category: "sets", scope: gameflowHistory})} />
                <OverflowItem icon={LayoutGrid} label={t("toolbar.autoLayout")} shortcut="shift+l" onSelect={() => useGameflowUi.getState().canvas?.autoLayout()} />
                <OverflowItem icon={Maximize} label={t("toolbar.fit")} shortcut="f" onSelect={() => useGameflowUi.getState().canvas?.fit()} />
              </OverflowMenu>
            )}
          </PanelHeader>
          <Legend />
          <div className="relative flex min-h-0 flex-1">
            <GameFlowCanvas key={root} flow={flow} ready={!loading} />
            <ZoomControls />
          </div>
        </Panel>
        {panelOpen && (
          <Panel className={docked.right ? "w-[16.25rem] xl:w-[20rem] shrink-0" : "glass-strong absolute top-0 right-0 bottom-0 z-30 w-[min(20rem,90%)] shadow-2xl ring-1 ring-white/10"}>
            <PanelHeader title={t("toolbar.panel")} />
            <Inspector flow={flow} />
          </Panel>
        )}
      </div>
      <NewScreenDialog flow={flow} />
    </ReactFlowProvider>
  );
}
