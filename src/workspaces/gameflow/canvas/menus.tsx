import {
  ArrowDown, ArrowRightLeft, ArrowUp, Check, Copy, ExternalLink, FilePlus2, House, LayoutGrid, Maximize, MousePointer2, Play, RotateCcw, Sparkles,
  Spline, Trash2, type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {gameflowMessages} from "@/lib/i18n/messages/gameflow";
import type {GameFlow, Point} from "@/lib/gameflow/model";
import {
  ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuShortcut, ContextMenuSub, ContextMenuSubContent,
  ContextMenuSubTrigger,
} from "@/components/ui/context-menu";
import {ShortcutKeys} from "@/components/studio/primitives";
import {useGameflowUi} from "../ui";
import {
  addSplash, convertToStudio, copyStockScreen, copyText, moveSplash, openScene, openScreen, playGame, playScene, previewScreen, removeSplash,
  setConfirmation, setStartScreen, splashes,
} from "../actions";
import {resetRow, rowOf} from "../connect";

// The canvas's right-click menus: one for a node (what it is decides what it
// offers), one for a transition and one for the empty canvas. Items name
// their key where they have one; the keys are commands the canvas registers.

export type MenuTarget = {kind: "node"; id: string} | {kind: "edge"; id: string} | {kind: "pane"; point: Point};

export interface CanvasOps {
  fit(): void;
  autoLayout(): void;
  newScreenAt(point?: Point): void;
}

function Item({icon: Icon, label, shortcut, onSelect, danger, disabled}: {
  icon?: LucideIcon;
  label: string;
  shortcut?: string;
  onSelect(): void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <ContextMenuItem
      disabled={disabled}
      onSelect={() => requestAnimationFrame(onSelect)}
      className={cn("gap-2 text-xs", danger && "text-danger focus:text-danger [&_svg:not([class*='text-'])]:text-danger")}
    >
      {Icon ? <Icon className="size-3.5" strokeWidth={1.75} /> : <span className="size-3.5" />}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {shortcut && <ContextMenuShortcut className="tracking-normal"><ShortcutKeys shortcut={shortcut} /></ContextMenuShortcut>}
    </ContextMenuItem>
  );
}

const contentClass = "glass-strong w-60 border-white/10";

function NodeMenu({flow, id}: {flow: GameFlow; id: string}) {
  const t = useT(gameflowMessages);
  const node = flow.byId.get(id);
  if (!node) return null;
  if (node.kind === "screen") {
    const {screen} = node;
    const isSplash = splashes().some((splash) => splash.scene === screen.source);
    const exists = screen.status !== "missing" && screen.status !== "stock";
    return (
      <ContextMenuContent className={contentClass}>
        <ContextMenuLabel className="font-mono text-2xs font-normal text-faint-foreground">{screen.route}</ContextMenuLabel>
        {exists && <Item icon={ExternalLink} label={t("menu.open")} shortcut="enter" onSelect={() => openScreen(screen.route)} />}
        {node.start
          ? <Item icon={Play} label={t("inspector.playGame")} shortcut="shift+f5" onSelect={playGame} />
          : screen.status !== "missing" && <Item icon={Play} label={t("menu.preview")} shortcut="shift+f5" onSelect={() => previewScreen(screen.route)} />}
        <ContextMenuSeparator />
        {node.registered && !node.start && <Item icon={House} label={t("menu.setStart")} onSelect={() => void setStartScreen(screen.route)} />}
        {node.registered && !isSplash && <Item icon={Sparkles} label={t("menu.addSplash")} onSelect={() => void addSplash(screen.route)} />}
        {(screen.status === "code" || screen.status === "canonical") && <Item icon={ArrowRightLeft} label={t("menu.convert")} onSelect={() => void convertToStudio(screen.route)} />}
        {screen.status === "stock" && <Item icon={ArrowRightLeft} label={t("menu.copyStock")} onSelect={() => void copyStockScreen(screen.route)} />}
        {screen.status === "missing" && !node.registered && (
          <Item icon={FilePlus2} label={t("inspector.createMissing", {route: screen.route})} onSelect={() => useGameflowUi.getState().openNewScreen({route: screen.route})} />
        )}
        <Item icon={Copy} label={t("menu.copyRoute")} onSelect={() => copyText(screen.route)} />
      </ContextMenuContent>
    );
  }
  if (node.kind === "splash") {
    const count = splashes().length;
    return (
      <ContextMenuContent className={contentClass}>
        <ContextMenuLabel className="text-2xs font-normal text-faint-foreground">{t("node.splash", {n: node.index + 1})}</ContextMenuLabel>
        {node.route && <Item icon={ExternalLink} label={t("menu.open")} shortcut="enter" onSelect={() => openScreen(node.route!)} />}
        {node.route && <Item icon={Play} label={t("menu.preview")} shortcut="shift+f5" onSelect={() => previewScreen(node.route!)} />}
        <ContextMenuSeparator />
        <Item icon={ArrowUp} label={t("inspector.moveUp")} disabled={node.index === 0} onSelect={() => void moveSplash(node.index, node.index - 1)} />
        <Item icon={ArrowDown} label={t("inspector.moveDown")} disabled={node.index >= count - 1} onSelect={() => void moveSplash(node.index, node.index + 1)} />
        <ContextMenuSeparator />
        <Item icon={Trash2} label={t("inspector.removeSplash")} shortcut="delete" danger onSelect={() => void removeSplash(node.index)} />
      </ContextMenuContent>
    );
  }
  if (node.kind === "story" || node.kind === "scene") {
    const scene = node.kind === "story" ? node.entryScene : node.scene;
    return (
      <ContextMenuContent className={contentClass}>
        <Item icon={ExternalLink} label={t("inspector.openStory")} shortcut="enter" onSelect={() => openScene(scene)} />
        <Item icon={Play} label={t("inspector.playFrom")} shortcut="shift+f5" disabled={!scene} onSelect={() => scene && playScene(scene)} />
      </ContextMenuContent>
    );
  }
  if (node.kind === "launch") {
    return (
      <ContextMenuContent className={contentClass}>
        <Item icon={Play} label={t("inspector.playGame")} shortcut="shift+f5" onSelect={playGame} />
        <Item icon={Sparkles} label={t("toolbar.addSplash")} onSelect={() => useGameflowUi.getState().openNewScreen({splash: true, starter: "splash", route: "logo"})} />
      </ContextMenuContent>
    );
  }
  if (node.kind === "ending") {
    const row = rowOf(flow, "ending", "after");
    return (
      <ContextMenuContent className={contentClass}>
        <ContextMenuLabel className="text-2xs font-normal text-faint-foreground">{t("node.ending")}</ContextMenuLabel>
        <Item icon={Spline} label={t("menu.retarget")} onSelect={() => {
          useGameflowUi.getState().select({type: "node", id});
          useGameflowUi.getState().pick({source: "ending", handle: "after"});
        }} />
        <Item icon={RotateCcw} label={t("menu.reset")} disabled={!node.authored} onSelect={() => void resetRow(row)} />
      </ContextMenuContent>
    );
  }
  return (
    <ContextMenuContent className={contentClass}>
      <ContextMenuLabel className="text-2xs font-normal text-faint-foreground">{t("node.quit")}</ContextMenuLabel>
      <Item icon={node.asks ? Check : undefined} label={t("inspector.asksQuit")} onSelect={() => void setConfirmation("exit", !node.asks)} />
    </ContextMenuContent>
  );
}

function EdgeMenu({flow, id}: {flow: GameFlow; id: string}) {
  const t = useT(gameflowMessages);
  const edge = flow.edges.find((item) => item.id === id);
  if (!edge) return null;
  const ui = () => useGameflowUi.getState();
  const row = rowOf(flow, edge.source, edge.sourceHandle);
  const editable = row.kind !== "fixed" && (row.kind !== "button" || row.editable);
  return (
    <ContextMenuContent className={contentClass}>
      <ContextMenuLabel className="text-2xs font-normal text-faint-foreground">{t(`origin.${edge.origin}` as const)}</ContextMenuLabel>
      <Item icon={Spline} label={t("menu.retarget")} disabled={!editable} onSelect={() => {
        ui().select({type: "edge", id});
        ui().pick({source: edge.source, handle: edge.sourceHandle});
      }} />
      {editable && row.kind === "button" && <Item icon={Trash2} label={t("menu.removeAction")} shortcut="delete" danger onSelect={() => void resetRow(row)} />}
      {editable && row.kind !== "button" && edge.origin !== "default" && <Item icon={RotateCcw} label={t("menu.reset")} shortcut="delete" onSelect={() => void resetRow(row)} />}
      <ContextMenuSeparator />
      <Item icon={MousePointer2} label={t("menu.source")} onSelect={() => {
        ui().select({type: "node", id: edge.source});
        ui().focusNode(edge.source);
      }} />
      <Item icon={MousePointer2} label={t("menu.target")} onSelect={() => {
        ui().select({type: "node", id: edge.target});
        ui().focusNode(edge.target);
      }} />
    </ContextMenuContent>
  );
}

function PaneMenu({flow, point, ops}: {flow: GameFlow; point: Point; ops: CanvasOps}) {
  const t = useT(gameflowMessages);
  const routes = flow.nodes.flatMap((node) => (node.kind === "screen" && node.registered ? [node.screen.route] : []));
  return (
    <ContextMenuContent className={contentClass}>
      <Item icon={FilePlus2} label={t("menu.newScreenHere")} shortcut="n" onSelect={() => ops.newScreenAt(point)} />
      <ContextMenuSub>
        <ContextMenuSubTrigger className="gap-2 text-xs">
          <Sparkles className="size-3.5" strokeWidth={1.75} />{t("toolbar.addSplash")}
        </ContextMenuSubTrigger>
        <ContextMenuSubContent className="glass-strong max-h-72 w-52 overflow-y-auto border-white/10">
          <Item icon={FilePlus2} label={t("inspector.newLogo")} onSelect={() => useGameflowUi.getState().openNewScreen({splash: true, starter: "splash", route: "logo"})} />
          <ContextMenuSeparator />
          {routes.map((route) => <Item key={route} label={route} onSelect={() => void addSplash(route)} />)}
        </ContextMenuSubContent>
      </ContextMenuSub>
      <ContextMenuSeparator />
      <Item icon={LayoutGrid} label={t("toolbar.autoLayout")} shortcut="shift+l" onSelect={ops.autoLayout} />
      <Item icon={Maximize} label={t("toolbar.fit")} shortcut="f" onSelect={ops.fit} />
      <Item icon={Play} label={t("inspector.playGame")} onSelect={playGame} />
    </ContextMenuContent>
  );
}

export function CanvasMenu({target, flow, ops}: {target: MenuTarget | null; flow: GameFlow; ops: CanvasOps}) {
  if (!target) return null;
  if (target.kind === "node") return <NodeMenu flow={flow} id={target.id} />;
  if (target.kind === "edge") return <EdgeMenu flow={flow} id={target.id} />;
  return <PaneMenu flow={flow} point={target.point} ops={ops} />;
}

