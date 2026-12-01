import {createContext, useContext} from "react";
import {
  AlertTriangle, ArrowDown, ArrowRightLeft, ArrowUp, ExternalLink, FilePlus2, House, Play, RotateCcw, Sparkles, Spline, Trash2,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {gameflowMessages} from "@/lib/i18n/messages/gameflow";
import {appBasics} from "@/lib/i18n/messages/app";
import {PausedState} from "@/components/studio/paused-state";
import {useProject} from "@/lib/project/store";
import type {FlowNode, GameFlow, SplashEntry} from "@/lib/gameflow/model";
import {routeOfSource} from "@/lib/gameflow/model";
import {EmptyState, Pill} from "@/components/studio/primitives";
import {Field, NumberInput, Picker, SwitchInput, type PickerOption} from "@/components/studio/fields";
import {useGameflowUi} from "./ui";
import {
  addSplash, convertToStudio, copyStockScreen, editSplash, moveSplash, openScene, openScreen, playGame, playScene, previewScreen, removeSplash,
  setConfirmation, setEntry, setStartScreen, splashes,
} from "./actions";
import {resetRow, rowOf, setRowTarget, targetOptions, type RowKind} from "./connect";
import {Badge, statusTone} from "./canvas/nodes";

// The side panel: what is selected, with everything about it editable in
// place. Every picker writes the same file the canvas would (a screen's
// layout, a setting, an input action), as one undo step.

function ActionButton({icon: Icon, children, onClick, primary, disabled}: {icon: typeof Play; children: React.ReactNode; onClick(): void; primary?: boolean; disabled?: boolean}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs disabled:pointer-events-none disabled:opacity-40",
        primary ? "bg-primary font-medium text-primary-foreground hover:opacity-90" : "bg-white/[0.07] text-foreground hover:bg-white/[0.11]",
      )}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />{children}
    </button>
  );
}

function SectionTitle({children, hint}: {children: React.ReactNode; hint?: React.ReactNode}) {
  return (
    <div className="mb-2 space-y-0.5">
      <h3 className="text-xs font-medium text-muted-foreground">{children}</h3>
      {hint && <p className="text-xs leading-snug text-faint-foreground">{hint}</p>}
    </div>
  );
}

function useScenes(): string[] {
  const scenes = useProject((state) => state.scenes);
  return scenes.map((scene) => scene.id);
}

/** A picker for where a row goes. */
function RowTarget({row, value}: {row: RowKind; value: string}) {
  const scenes = useScenes();
  const options: PickerOption[] = targetOptions(row, scenes).map((option) => ({value: option.key, label: option.label, group: option.group}));
  const disabled = row.kind === "fixed" || (row.kind === "button" && !row.editable);
  if (disabled) {
    const label = options.find((option) => option.value === value)?.label ?? value;
    return <div className="flex h-7 items-center truncate rounded-md border border-edge px-2 font-mono text-xs text-muted-foreground">{label}</div>;
  }
  return <Picker value={value} options={options} onCommit={(next) => next && void setRowTarget(row, next)} />;
}

function currentKey(row: RowKind): string {
  switch (row.kind) {
    case "button": {
      const target = row.current;
      return target.kind === "screen" ? `screen:${target.route}` : target.kind === "story" && target.scene ? `story:${target.scene}` : target.kind;
    }
    case "after":
    case "rightClick":
    case "input":
      return row.current;
    case "menu":
      return row.current ?? "none";
    case "fixed":
      return "";
  }
}

function SplashEditor({index, splash}: {index: number; splash: SplashEntry}) {
  const t = useT(gameflowMessages);
  const manifest = useProject((state) => state.manifest);
  const routes = Object.keys(manifest?.uiEntryPoints ?? {});
  const route = routeOfSource(manifest?.uiEntryPoints, splash.scene);
  const count = splashes().length;
  return (
    <div className="space-y-2 rounded-md border border-edge bg-white/[0.015] p-2.5">
      <div className="flex items-center gap-1.5">
        <span className="font-mono text-xs text-faint-foreground">#{index + 1}</span>
        <div className="min-w-0 flex-1">
          <Picker
            value={route}
            placeholder={splash.scene}
            options={routes.map((item) => ({value: item, label: item, detail: manifest?.uiEntryPoints?.[item]}))}
            onCommit={(value) => {
              const source = value ? manifest?.uiEntryPoints?.[value] : undefined;
              if (source && source !== splash.scene) void editSplash(index, {scene: source});
            }}
          />
        </div>
        <button type="button" title={t("inspector.moveUp")} aria-label={t("inspector.moveUp")} disabled={index === 0} onClick={() => void moveSplash(index, index - 1)} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground disabled:opacity-30">
          <ArrowUp className="size-3.5" strokeWidth={1.75} />
        </button>
        <button type="button" title={t("inspector.moveDown")} aria-label={t("inspector.moveDown")} disabled={index >= count - 1} onClick={() => void moveSplash(index, index + 1)} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground disabled:opacity-30">
          <ArrowDown className="size-3.5" strokeWidth={1.75} />
        </button>
        <button type="button" title={t("inspector.removeSplash")} aria-label={t("inspector.removeSplash")} onClick={() => void removeSplash(index)} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-danger/15 hover:text-danger">
          <Trash2 className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
      {!route && <p className="flex items-center gap-1.5 text-xs text-danger"><AlertTriangle className="size-3" strokeWidth={1.75} />{t("node.splash.unregistered")}</p>}
      <Field label={t("inspector.minimumDuration")}>
        <NumberInput value={typeof splash.minimumDuration === "number" ? splash.minimumDuration : 2} min={0} step={0.5} unit="s" onCommit={(value) => void editSplash(index, {minimumDuration: value})} />
      </Field>
      <Field label={t("inspector.skippable")}>
        <SwitchInput value={splash.skippable !== false} onCommit={(value) => void editSplash(index, {skippable: value})} />
      </Field>
      {splash.skippable !== false && (
        <Field label={t("inspector.skipAfter")}>
          <NumberInput value={typeof splash.skipAllowedAfter === "number" ? splash.skipAllowedAfter : 0.5} min={0} step={0.1} unit="s" onCommit={(value) => void editSplash(index, {skipAllowedAfter: value})} />
        </Field>
      )}
      {route && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <ActionButton icon={ExternalLink} onClick={() => openScreen(route)}>{t("inspector.openScreens")}</ActionButton>
          <ActionButton icon={Play} onClick={() => previewScreen(route)}>{t("inspector.preview")}</ActionButton>
        </div>
      )}
    </div>
  );
}

function SplashList() {
  const t = useT(gameflowMessages);
  const manifest = useProject((state) => state.manifest);
  const list = splashes();
  const used = new Set(list.map((splash) => routeOfSource(manifest?.uiEntryPoints, splash.scene)));
  const free = Object.keys(manifest?.uiEntryPoints ?? {}).filter((route) => !used.has(route) && route !== "hud");
  return (
    <section className="space-y-2">
      <SectionTitle hint={t("inspector.splashesHint")}>{t("inspector.splashes")}</SectionTitle>
      {list.map((splash, index) => <SplashEditor key={`${index}:${splash.scene}`} index={index} splash={splash} />)}
      <div className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1">
          <Picker
            value={undefined}
            placeholder={t("inspector.addSplash")}
            options={free.map((route) => ({value: route, label: route, detail: manifest?.uiEntryPoints?.[route]}))}
            onCommit={(value) => value && void addSplash(value)}
          />
        </div>
        <ActionButton icon={FilePlus2} onClick={() => useGameflowUi.getState().openNewScreen({splash: true, starter: "splash", route: "logo"})}>{t("inspector.newLogo")}</ActionButton>
      </div>
    </section>
  );
}

function ScreenInspector({node}: {node: Extract<FlowNode, {kind: "screen"}>}) {
  const t = useT(gameflowMessages);
  const {screen} = node;
  const isSplash = splashes().some((splash) => splash.scene === screen.source);
  const note = screen.status === "code" || screen.status === "canonical" ? t("inspector.readOnly")
    : screen.status === "stock" ? t("inspector.stock")
    : screen.status === "detached" ? t("inspector.detached")
    : screen.status === "missing" ? (node.registered ? t("inspector.missing") : t("inspector.unregistered", {route: screen.route}))
    : null;
  return (
    <div className="space-y-4 p-3">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1">
          {node.start && <Badge tone="flow">{t("node.screen.start")}</Badge>}
          {node.splashOf.map((index) => <Badge key={index} tone="system">{t("node.screen.splash", {n: index + 1})}</Badge>)}
          <Badge tone={statusTone[screen.status]}>{t(`node.status.${screen.status}` as const)}</Badge>
        </div>
        <Field label={t("inspector.route")}><div className="selectable truncate font-mono text-xs text-foreground">{screen.route}</div></Field>
        {screen.source && <Field label={t("inspector.file")}><div className="truncate font-mono text-xs text-faint-foreground" title={screen.source}>{screen.source}</div></Field>}
        {node.start && <p className="text-xs leading-snug text-faint-foreground">{t("inspector.isStart")}</p>}
        {note && <p className="rounded-md border border-edge bg-white/[0.02] px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">{note}</p>}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {screen.status !== "stock" && screen.status !== "missing" && <ActionButton icon={ExternalLink} primary onClick={() => openScreen(screen.route)}>{t("inspector.openScreens")}</ActionButton>}
          {(screen.status === "code" || screen.status === "canonical") && <ActionButton icon={ArrowRightLeft} primary onClick={() => void convertToStudio(screen.route)}>{t("node.screen.convert")}</ActionButton>}
          {screen.status === "stock" && <ActionButton icon={ArrowRightLeft} primary onClick={() => void copyStockScreen(screen.route)}>{t("menu.copyStock")}</ActionButton>}
          {screen.status === "missing" && !node.registered && <ActionButton icon={FilePlus2} primary onClick={() => useGameflowUi.getState().openNewScreen({route: screen.route})}>{t("inspector.createMissing", {route: screen.route})}</ActionButton>}
          {node.start ? <ActionButton icon={Play} onClick={playGame}>{t("inspector.playGame")}</ActionButton>
            : screen.status !== "missing" && <ActionButton icon={Play} onClick={() => previewScreen(screen.route)}>{t("inspector.preview")}</ActionButton>}
          {node.registered && !node.start && <ActionButton icon={House} onClick={() => void setStartScreen(screen.route)}>{t("inspector.setStart")}</ActionButton>}
          {node.registered && !isSplash && <ActionButton icon={Sparkles} onClick={() => void addSplash(screen.route)}>{t("menu.addSplash")}</ActionButton>}
        </div>
      </div>
      <ButtonsSection node={node} />
    </div>
  );
}

function ButtonsSection({node}: {node: Extract<FlowNode, {kind: "screen"}>}) {
  const t = useT(gameflowMessages);
  const tp = useT(appBasics);
  const flow = useCurrentFlow();
  const buttons = node.screen.buttons ?? [];
  return (
    <section>
      <SectionTitle hint={node.screen.status === "studio" ? t("inspector.buttonsHint") : undefined}>{t("inspector.buttons")}</SectionTitle>
      {node.screen.buttons === null && <p className="text-xs text-faint-foreground">{t("node.screen.reading")}</p>}
      {node.screen.paused && <PausedState layout="inline" message={tp("restricted.screen")} />}
      {!node.screen.paused && node.screen.buttons?.length === 0 && <p className="text-xs text-faint-foreground">{t("node.screen.noButtons")}</p>}
      <div className="space-y-2">
        {flow && buttons.map((button) => {
          const row = rowOf(flow, node.id, `button:${button.key}`);
          return (
            <div key={button.key} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2">
              <span className="truncate text-xs text-foreground" title={`${button.name} · ${button.action.id}`}>{button.label ?? button.name}</span>
              <RowTarget row={row} value={currentKey(row)} />
            </div>
          );
        })}
      </div>
    </section>
  );
}

const FlowContext = createContext<GameFlow | null>(null);
/** The flow the inspector shows; rows are resolved against it. */
function useCurrentFlow(): GameFlow | null {
  return useContext(FlowContext);
}

function StoryInspector({node}: {node: Extract<FlowNode, {kind: "story"}>}) {
  const t = useT(gameflowMessages);
  const index = useProject((state) => state.storyIndex);
  const scenes = useProject((state) => state.scenes);
  const manifest = useProject((state) => state.manifest);
  const confirmations = (manifest?.settings as Record<string, unknown> | undefined)?.["player.confirmations"] as Record<string, unknown> | undefined;
  const flow = useCurrentFlow();
  return (
    <div className="space-y-4 p-3">
      <section className="space-y-2">
        <SectionTitle hint={index ? t("inspector.entryHint") : t("inspector.noIndex")}>{t("inspector.entryScene")}</SectionTitle>
        {index && (
          <Picker
            value={node.entryScene}
            options={scenes.map((scene) => ({value: scene.id, label: scene.title, detail: scene.id}))}
            onCommit={(value) => value && value !== node.entryScene && void setEntry(value)}
          />
        )}
        <div className="flex flex-wrap gap-1.5 pt-1">
          <ActionButton icon={ExternalLink} primary onClick={() => openScene(node.entryScene)}>{t("inspector.openStory")}</ActionButton>
          <ActionButton icon={Play} disabled={!node.entryScene} onClick={() => node.entryScene && playScene(node.entryScene)}>{t("inspector.playFrom")}</ActionButton>
        </div>
      </section>
      <section className="space-y-2">
        <SectionTitle hint={t("inspector.keysHint")}>{t("inspector.keys")}</SectionTitle>
        {flow && node.keys.map((key) => {
          const row = rowOf(flow, "story", `key:${key.id}`);
          const label = key.id === "menu" ? t("inspector.menuKey") : key.id === "rightClick" ? t("inspector.rightClick") : key.keys.join(" / ") || key.id;
          const value = row.kind === "fixed" ? (key.target.kind === "screen" ? `screen:${key.target.route}` : key.target.kind) : currentKey(row);
          return (
            <div key={key.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2">
              <span className="flex min-w-0 items-center gap-1 text-xs text-foreground">
                <span className="truncate">{label}</span>
                {key.origin === "default" && <span className="shrink-0 rounded-[4px] border border-dashed border-edge-hover px-1 text-xs leading-[0.875rem] text-faint-foreground">{t("node.default")}</span>}
              </span>
              {row.kind === "fixed"
                ? <div className="flex h-7 items-center truncate rounded-md border border-edge px-2 font-mono text-xs text-muted-foreground">{key.target.kind === "screen" ? key.target.route : key.target.kind}</div>
                : <RowTarget row={row} value={value} />}
            </div>
          );
        })}
      </section>
      <section>
        <Field label={t("inspector.asksTitle")} hint={t("inspector.asksTitleHint")} stacked>
          <SwitchInput value={Boolean(confirmations && "returnToTitle" in confirmations)} onCommit={(value) => void setConfirmation("returnToTitle", value)} />
        </Field>
      </section>
    </div>
  );
}

function EndingInspector({node}: {node: Extract<FlowNode, {kind: "ending"}>}) {
  const t = useT(gameflowMessages);
  const flow = useCurrentFlow();
  if (!flow) return null;
  const row = rowOf(flow, "ending", "after");
  return (
    <div className="space-y-3 p-3">
      <SectionTitle hint={t("inspector.afterHint")}>{t("inspector.after")}</SectionTitle>
      <RowTarget row={row} value={currentKey(row)} />
      {!node.authored && <p className="text-xs leading-snug text-faint-foreground">{t("inspector.defaultNote")}</p>}
      {node.after.kind === "screen" && <p className="text-xs leading-snug text-faint-foreground">{t("inspector.afterScreenHint")}</p>}
      {node.authored && <ActionButton icon={RotateCcw} onClick={() => void resetRow(row)}>{t("inspector.reset")}</ActionButton>}
    </div>
  );
}

function QuitInspector({node}: {node: Extract<FlowNode, {kind: "quit"}>}) {
  const t = useT(gameflowMessages);
  return (
    <div className="space-y-3 p-3">
      <Field label={t("inspector.asksQuit")} hint={t("inspector.asksQuitHint")} stacked>
        <SwitchInput value={node.asks} onCommit={(value) => void setConfirmation("exit", value)} />
      </Field>
      {!node.asks && <p className="text-xs leading-snug text-faint-foreground">{t("inspector.defaultNote")}</p>}
    </div>
  );
}

function EdgeInspector({flow, id}: {flow: GameFlow; id: string}) {
  const t = useT(gameflowMessages);
  const edge = flow.edges.find((item) => item.id === id);
  if (!edge) return null;
  const source = flow.byId.get(edge.source);
  const target = flow.byId.get(edge.target);
  const row = rowOf(flow, edge.source, edge.sourceHandle);
  const name = (node: FlowNode | undefined) => {
    if (!node) return "?";
    switch (node.kind) {
      case "screen": return node.screen.route;
      case "splash": return node.route ?? t("node.splash", {n: node.index + 1});
      case "launch": return t("node.launch");
      case "story": return t("node.story");
      case "scene": return node.scene;
      case "ending": return t("node.ending");
      case "quit": return t("node.quit");
    }
  };
  const via = row.kind === "button" ? row.name : row.kind === "after" ? t("node.ending.after")
    : row.kind === "menu" ? t("key.menu") : row.kind === "rightClick" ? t("key.rightClick") : row.kind === "input" ? row.id
    : edge.ref.kind === "sequence" ? t("inspector.splashes") : edge.ref.kind === "plays" ? t("node.story.plays") : edge.ref.kind === "end" ? t("node.story.end") : "";
  const editable = row.kind !== "fixed" && (row.kind !== "button" || row.editable);
  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center gap-1">
        <Pill tone={edge.origin === "default" ? "neutral" : edge.origin === "setting" ? "blue" : "neutral"}>{t(`origin.${edge.origin}` as const)}</Pill>
      </div>
      <Field label={t("inspector.from")}><div className="truncate font-mono text-xs text-foreground">{name(source)}</div></Field>
      {via && <Field label={t("inspector.via")}><div className="truncate text-xs text-foreground">{via}</div></Field>}
      <Field label={t("inspector.to")}>
        {row.kind === "fixed" ? <div className="truncate font-mono text-xs text-foreground">{name(target)}</div> : <RowTarget row={row} value={currentKey(row)} />}
      </Field>
      {edge.origin === "default" && <p className="text-xs leading-snug text-faint-foreground">{t("inspector.defaultNote")}</p>}
      {row.kind === "button" && !row.editable && <p className="text-xs leading-snug text-faint-foreground">{t("toast.readOnly")}</p>}
      <div className="flex flex-wrap gap-1.5">
        {editable && <ActionButton icon={Spline} onClick={() => useGameflowUi.getState().pick({source: edge.source, handle: edge.sourceHandle})}>{t("inspector.retarget")}</ActionButton>}
        {editable && row.kind === "button" && <ActionButton icon={Trash2} onClick={() => void resetRow(row)}>{t("inspector.removeAction")}</ActionButton>}
        {editable && row.kind !== "button" && edge.origin !== "default" && <ActionButton icon={RotateCcw} onClick={() => void resetRow(row)}>{t("inspector.reset")}</ActionButton>}
      </div>
    </div>
  );
}

function Problems({flow}: {flow: GameFlow}) {
  const t = useT(gameflowMessages);
  if (flow.problems.length === 0) return null;
  return (
    <section className="space-y-1 border-t border-edge p-3">
      <SectionTitle>{t("inspector.problems")}</SectionTitle>
      {flow.problems.map((problem) => (
        <button
          key={problem.id}
          type="button"
          onClick={() => {
            if (!problem.node) return;
            useGameflowUi.getState().select({type: "node", id: problem.node});
            useGameflowUi.getState().focusNode(problem.node);
          }}
          className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left text-xs text-muted-foreground hover:bg-white/[0.05]"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-danger" strokeWidth={1.75} />
          <span>{t(`problem.${problem.message}` as const, {detail: problem.detail ?? ""})}</span>
        </button>
      ))}
    </section>
  );
}

export function Inspector({flow}: {flow: GameFlow}) {
  const t = useT(gameflowMessages);
  const selection = useGameflowUi((state) => state.selection);
  const node = selection?.type === "node" ? flow.byId.get(selection.id) : undefined;
  let body: React.ReactNode;
  if (selection?.type === "edge") body = <EdgeInspector flow={flow} id={selection.id} />;
  else if (!node) body = (
    <>
      <EmptyState title={t("inspector.empty")} description={t("inspector.emptyHint")} className="py-8" />
      <Problems flow={flow} />
    </>
  );
  else switch (node.kind) {
    case "launch":
      body = (
        <div className="space-y-4 p-3">
          <div className="flex flex-wrap gap-1.5"><ActionButton icon={Play} primary onClick={playGame}>{t("inspector.playGame")}</ActionButton></div>
          <SplashList />
        </div>
      );
      break;
    case "splash":
      body = (
        <div className="space-y-3 p-3">
          <SectionTitle hint={t("inspector.splashesHint")}>{t("node.splash", {n: node.index + 1})}</SectionTitle>
          <SplashEditor index={node.index} splash={node.splash} />
        </div>
      );
      break;
    case "screen":
      body = <ScreenInspector node={node} />;
      break;
    case "story":
      body = <StoryInspector node={node} />;
      break;
    case "scene":
      body = (
        <div className="space-y-3 p-3">
          <Field label={t("node.scene")}><div className="truncate font-mono text-xs text-foreground">{node.scene}</div></Field>
          <div className="flex flex-wrap gap-1.5">
            <ActionButton icon={ExternalLink} primary onClick={() => openScene(node.scene)}>{t("inspector.openStory")}</ActionButton>
            <ActionButton icon={Play} onClick={() => playScene(node.scene)}>{t("inspector.playFrom")}</ActionButton>
          </div>
        </div>
      );
      break;
    case "ending":
      body = <EndingInspector node={node} />;
      break;
    case "quit":
      body = <QuitInspector node={node} />;
      break;
  }
  return <FlowContext.Provider value={flow}><div className="min-h-0 flex-1 overflow-y-auto">{body}</div></FlowContext.Provider>;
}
