import {memo} from "react";
import {uiScale, useUiScale} from "@/lib/ui-scale";
import {Handle, Position, useStore, type Node, type NodeProps} from "@xyflow/react";
import {
  AlertTriangle, ArrowRightLeft, BookOpen, CornerUpLeft, ExternalLink, Flag, House, Keyboard, LayoutTemplate, LogOut, MoreHorizontal,
  MousePointerClick, Play, Power, Sparkles, type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {gameflowMessages} from "@/lib/i18n/messages/gameflow";
import type {FlowButton, FlowNode, KeyRow, NavTarget, ScreenStatusKind} from "@/lib/gameflow/model";
import {useGameflowUi} from "../ui";
import {convertToStudio, copyStockScreen, openScene, openScreen, playGame, playScene, previewScreen, targetText} from "../actions";

// Node faces in the house style of Flow (Geist workflow nodes): a card with
// a header row (icon tile, title, status badges), then one row per way out
// (a button, a key, a setting) carrying its own connection handle on the
// right. Rows the Player decides by itself say "default". Hovering a node
// shows a small toolbar above it (open, play, the rest of its menu).

export type Emphasis = "normal" | "dim";

export type CardData = {
  node: FlowNode;
  /** Edges that leave from each row handle, by handle id (only rows with one get an arrow). */
  linked: ReadonlySet<string>;
  problem: boolean;
  emphasis: Emphasis;
};
export type CardFlowNode = Node<CardData, "card">;

export const nodeWidth: Record<FlowNode["kind"], number> = {
  launch: 232, splash: 232, screen: 272, story: 288, scene: 224, ending: 248, quit: 200,
};
const headerHeight = 48;
const rowHeight = 28;

/** Rows each node shows, for layout before React Flow measures it. */
export function rowCount(node: FlowNode): number {
  switch (node.kind) {
    case "launch": return 1;
    case "splash": return 1;
    case "screen": return Math.max(1, node.screen.buttons?.length ?? 1) + (node.screen.status === "studio" ? 0 : 1);
    case "story": return 3 + node.keys.length;
    case "scene": return 1;
    case "ending": return 1;
    case "quit": return 1;
  }
}

/**
 * The node's height before React Flow measures it. Node text is sized in rem,
 * so a larger interface size makes every node taller and wider: the layout
 * scales with it, or nodes would overlap and cover each other's buttons.
 */
export function estimateHeight(node: FlowNode, scale = uiScale()): number {
  return (headerHeight + rowCount(node) * rowHeight + 10) * scale;
}

/** The node's width at this interface size. */
export function nodeWidthOf(kind: FlowNode["kind"], scale = uiScale()): number {
  return Math.round(nodeWidth[kind] * scale);
}

const nodeFrame = "relative overflow-visible rounded-lg border bg-surface text-left shadow-[0_6px_20px_-8px_rgb(0_0_0/0.9)] transition-[opacity,box-shadow,border-color] duration-150";
const nodeSelected = "border-blue shadow-[0_0_0_1px_var(--blue),0_6px_20px_-8px_rgb(0_0_0/0.9)]";

function NodeTile({icon: Icon, tint}: {icon: LucideIcon; tint?: string}) {
  return (
    <span
      className="flex size-6 shrink-0 items-center justify-center rounded-md border border-edge-strong bg-surface-3 text-muted-foreground"
      style={tint ? {color: tint, background: `color-mix(in oklab, ${tint} 13%, #0a0a0a)`, borderColor: `color-mix(in oklab, ${tint} 30%, transparent)`} : undefined}
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
    </span>
  );
}

export function Badge({tone, children, title}: {tone: "flow" | "effect" | "system" | "stage" | "neutral" | "warning" | "danger"; children: React.ReactNode; title?: string}) {
  const tones = {
    flow: "border-cat-flow/30 bg-cat-flow/10 text-cat-flow",
    effect: "border-cat-effect/30 bg-cat-effect/10 text-cat-effect",
    system: "border-cat-system/30 bg-cat-system/10 text-cat-system",
    stage: "border-cat-stage/30 bg-cat-stage/10 text-cat-stage",
    neutral: "border-edge-strong bg-surface-3 text-muted-foreground",
    warning: "border-warning/30 bg-warning/10 text-warning",
    danger: "border-danger/30 bg-danger/10 text-danger",
  };
  return (
    <span title={title} className={cn("inline-flex h-[1.125rem] shrink-0 items-center gap-1 rounded-full border px-1.5 text-sm leading-none font-medium", tones[tone])}>
      {children}
    </span>
  );
}

export const statusTone: Record<ScreenStatusKind, "neutral" | "stage" | "warning" | "danger" | "system"> = {
  studio: "stage", detached: "warning", code: "neutral", canonical: "neutral", missing: "danger", stock: "system",
};

const zoomedIn = (state: {transform: [number, number, number]}) => state.transform[2] >= 0.5;

function ToolButton({icon: Icon, label, onClick}: {icon: LucideIcon; label: string; onClick(event: React.MouseEvent<HTMLButtonElement>): void}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick(event);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      className="flex size-6 items-center justify-center rounded-[5px] text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground"
    >
      <Icon className="size-3.5" strokeWidth={1.75} />
    </button>
  );
}

/** Opens the node's right-click menu from a button (the canvas builds the menu). */
function openMenuAt(element: HTMLElement) {
  const rect = element.getBoundingClientRect();
  element.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, button: 2, clientX: rect.left, clientY: rect.bottom + 4}));
}

function HoverTools({onOpen, onPlay, openLabel, playLabel}: {onOpen?: () => void; onPlay?: () => void; openLabel: string; playLabel: string}) {
  const t = useT(gameflowMessages);
  const show = useStore(zoomedIn);
  if (!show) return null;
  return (
    <div className="nodrag nopan pointer-events-none absolute right-0 bottom-full pb-1.5 opacity-0 transition-opacity duration-150 group-hover/node:pointer-events-auto group-hover/node:opacity-100">
      <div className="glass-strong flex items-center gap-0.5 rounded-md p-0.5">
        {onOpen && <ToolButton icon={ExternalLink} label={`${openLabel} (Enter)`} onClick={onOpen} />}
        {onPlay && <ToolButton icon={Play} label={`${playLabel} (Shift+F5)`} onClick={onPlay} />}
        <ToolButton icon={MoreHorizontal} label={t("menu.more")} onClick={(event) => openMenuAt(event.currentTarget)} />
      </div>
    </div>
  );
}

/** A way out of a node: a button, a key or a setting, with its handle on the right. */
function Row({handle, icon: Icon, name, target, origin, linked, muted, title}: {
  /** The row's connection handle; none for a row that only informs. */
  handle?: string;
  icon?: LucideIcon;
  name: React.ReactNode;
  target: React.ReactNode;
  origin?: "default" | "setting" | "input" | "button";
  linked: boolean;
  muted?: boolean;
  title?: string;
}) {
  const t = useT(gameflowMessages);
  return (
    <div className="relative flex h-7 items-center gap-2 px-3 hover:bg-white/[0.03]" title={title} data-row={handle}>
      {Icon && <Icon className="size-3 shrink-0 text-faint-foreground" strokeWidth={1.75} />}
      <span className={cn("min-w-0 shrink truncate text-xs", muted ? "text-faint-foreground" : "text-foreground")}>{name}</span>
      <span className="ml-auto flex min-w-0 items-center gap-1">
        {origin === "default" && <span className="shrink-0 rounded-[4px] border border-dashed border-edge-hover px-1 text-xs leading-[0.875rem] text-faint-foreground">{t("node.default")}</span>}
        <span className={cn("min-w-0 truncate text-right font-mono text-xs", linked ? "text-muted-foreground" : "text-faint-foreground")}>{target}</span>
      </span>
      {handle && <Handle type="source" position={Position.Right} id={handle} />}
    </div>
  );
}

function buttonIcon(target: NavTarget): LucideIcon {
  if (target.kind === "back") return CornerUpLeft;
  if (target.kind === "quit") return LogOut;
  if (target.kind === "story" || target.kind === "continue") return Play;
  return MousePointerClick;
}

function ButtonRow({button, linked, origin}: {button: FlowButton; linked: boolean; origin: "button" | "default"}) {
  return (
    <Row
      handle={`button:${button.key}`}
      icon={buttonIcon(button.target)}
      name={button.label ?? button.name}
      title={`${button.name} · ${button.action.id}`}
      target={targetText(button.target)}
      origin={origin === "default" ? "default" : undefined}
      linked={linked}
    />
  );
}

function keyName(row: KeyRow, t: (key: "key.menu" | "key.rightClick" | "key.backlog" | "key.save") => string): string {
  if (row.id === "menu") return row.keys.length > 0 && row.keys[0] !== "Esc" ? row.keys.join(" / ") : t("key.menu");
  if (row.id === "rightClick") return t("key.rightClick");
  if (row.id === "backlog") return row.keys.join(" / ") || t("key.backlog");
  if (row.id === "save") return row.keys.join(" / ") || t("key.save");
  return row.keys.join(" / ") || row.id.slice(6);
}

function Header({icon, tint, title, subtitle, children}: {icon: LucideIcon; tint?: string; title: React.ReactNode; subtitle?: React.ReactNode; children?: React.ReactNode}) {
  return (
    <div className="flex h-12 items-center gap-2.5 rounded-t-lg border-b border-edge bg-surface-2 px-3">
      <NodeTile icon={icon} tint={tint} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm leading-[1.125rem] font-semibold tracking-[-0.01em] text-foreground">{title}</div>
        {subtitle !== undefined && <div className="truncate font-mono text-xs leading-[0.875rem] text-faint-foreground">{subtitle}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-1">{children}</div>}
    </div>
  );
}

function ScreenFace({node, linked}: {node: Extract<FlowNode, {kind: "screen"}>; linked: ReadonlySet<string>}) {
  const t = useT(gameflowMessages);
  const {screen} = node;
  const readOnly = screen.status !== "studio";
  return (
    <>
      <Header
        icon={node.start ? House : LayoutTemplate}
        tint={node.start ? "var(--cat-flow)" : screen.status === "stock" ? "var(--cat-system)" : undefined}
        title={screen.route}
        subtitle={screen.source ?? t("node.screen.stockHint")}
      >
        {node.start && <Badge tone="flow">{t("node.screen.start")}</Badge>}
        {node.splashOf.map((index) => <Badge key={index} tone="system">{t("node.screen.splash", {n: index + 1})}</Badge>)}
        <Badge tone={statusTone[screen.status]}>{t(`node.status.${screen.status}` as const)}</Badge>
      </Header>
      <div className="py-1">
        {screen.buttons === null && <p className="flex h-7 items-center px-3 text-xs text-faint-foreground">{t("node.screen.reading")}</p>}
        {screen.buttons?.length === 0 && <p className="flex h-7 items-center px-3 text-xs text-faint-foreground">{t("node.screen.noButtons")}</p>}
        {screen.buttons?.map((button) => (
          <ButtonRow key={button.key} button={button} linked={linked.has(`button:${button.key}`)} origin={screen.status === "stock" ? "default" : "button"} />
        ))}
      </div>
      {readOnly && screen.status !== "missing" && (
        <div className="flex h-[1.875rem] items-center gap-1.5 rounded-b-lg border-t border-edge bg-black/40 px-3">
          <span className="min-w-0 flex-1 truncate text-xs text-faint-foreground">
            {screen.status === "stock" ? t("node.screen.stockHint") : t("node.screen.readOnly")}
          </span>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              void (screen.status === "stock" ? copyStockScreen(screen.route) : convertToStudio(screen.route));
            }}
            className="nodrag inline-flex h-5 shrink-0 items-center gap-1 rounded-[5px] border border-edge-strong px-1.5 text-sm text-muted-foreground hover:border-edge-hover hover:text-foreground"
          >
            <ArrowRightLeft className="size-3" strokeWidth={1.75} />
            {screen.status === "stock" ? t("node.screen.copyStock") : t("node.screen.convert")}
          </button>
        </div>
      )}
    </>
  );
}

export const CardNode = memo(function CardNode({data, selected}: NodeProps<CardFlowNode>) {
  const t = useT(gameflowMessages);
  const {node, linked} = data;
  const picking = useGameflowUi((state) => state.picking !== null);
  const scale = useUiScale((state) => state.scale);
  let body: React.ReactNode;
  let tools: React.ReactNode = null;
  switch (node.kind) {
    case "launch":
      body = (
        <>
          <Header icon={Power} tint="var(--cat-audio)" title={t("node.launch")} subtitle={t("node.launch.body")} />
          <div className="py-1">
            <Row handle="out" name={node.splashes > 0 ? t("node.launch.splashes", {count: node.splashes}) : t("node.launch.none")} target="" linked muted={node.splashes === 0} origin={node.splashes === 0 ? "default" : undefined} />
          </div>
        </>
      );
      tools = <HoverTools onPlay={playGame} openLabel={t("menu.open")} playLabel={t("inspector.playGame")} />;
      break;
    case "splash": {
      const duration = typeof node.splash.minimumDuration === "number" ? node.splash.minimumDuration : 2;
      body = (
        <>
          <Header icon={Sparkles} tint="var(--cat-system)" title={node.route ?? String(node.splash.scene)} subtitle={t("node.splash", {n: node.index + 1})}>
            {!node.route && <AlertTriangle className="size-3.5 text-danger" strokeWidth={1.75} />}
          </Header>
          <div className="py-1">
            <Row
              handle="out"
              name={t("node.splash.duration", {seconds: duration})}
              target={node.splash.skippable === false ? t("node.splash.locked") : t("node.splash.skippable")}
              linked
            />
          </div>
        </>
      );
      if (node.route) tools = <HoverTools onOpen={() => openScreen(node.route!)} onPlay={() => previewScreen(node.route!)} openLabel={t("menu.open")} playLabel={t("menu.preview")} />;
      break;
    }
    case "screen":
      body = <ScreenFace node={node} linked={linked} />;
      tools = (
        <HoverTools
          onOpen={node.screen.status !== "stock" && node.screen.status !== "missing" ? () => openScreen(node.screen.route) : undefined}
          onPlay={node.screen.status !== "missing" ? () => (node.start ? playGame() : previewScreen(node.screen.route)) : undefined}
          openLabel={t("menu.open")}
          playLabel={node.start ? t("inspector.playGame") : t("menu.preview")}
        />
      );
      break;
    case "story":
      body = (
        <>
          <Header icon={BookOpen} tint="var(--cat-flow)" title={t("node.story")} subtitle={t("node.story.sub")} />
          <div className="py-1">
            <Row name={t("node.story.entry")} target={node.entryScene ?? t("node.story.noEntry")} linked={false} />
            <Row handle="plays" name={t("node.story.plays")} target="hud" origin="default" linked />
            <Row handle="end" name={t("node.story.end")} target={t("node.ending")} linked />
            <div className="mx-3 my-1 flex items-center gap-1.5 border-t border-edge pt-1.5 text-xs text-faint-foreground">
              <Keyboard className="size-3" strokeWidth={1.75} />{t("inspector.keys")}
            </div>
            {node.keys.map((row) => (
              <Row
                key={row.id}
                handle={`key:${row.id}`}
                name={keyName(row, t)}
                target={targetText(row.target)}
                origin={row.origin === "default" ? "default" : undefined}
                linked={linked.has(`key:${row.id}`)}
                muted={!row.editable}
              />
            ))}
          </div>
        </>
      );
      tools = <HoverTools onOpen={() => openScene(node.entryScene)} onPlay={() => node.entryScene && playScene(node.entryScene)} openLabel={t("inspector.openStory")} playLabel={t("inspector.playFrom")} />;
      break;
    case "scene":
      body = (
        <>
          <Header icon={Play} tint="var(--cat-flow)" title={node.scene} subtitle={t("node.scene")} />
          <div className="py-1">
            <Row handle="plays" name={t("node.story.plays")} target={t("node.story")} origin="default" linked />
          </div>
        </>
      );
      tools = <HoverTools onOpen={() => openScene(node.scene)} onPlay={() => playScene(node.scene)} openLabel={t("inspector.openStory")} playLabel={t("inspector.playFrom")} />;
      break;
    case "ending":
      body = (
        <>
          <Header icon={Flag} tint="var(--cat-effect)" title={t("node.ending")} subtitle={t("node.ending.sub")} />
          <div className="py-1">
            <Row
              handle="after"
              name={t("node.ending.after")}
              target={node.after.kind === "screen" ? node.after.route : targetText(node.after)}
              origin={node.authored ? "setting" : "default"}
              linked={linked.has("after")}
            />
          </div>
        </>
      );
      break;
    case "quit":
      body = (
        <>
          <Header icon={LogOut} tint="var(--cat-effect)" title={t("node.quit")} />
          <div className="flex h-8 items-center px-3 text-sm text-muted-foreground">
            {node.asks ? t("node.quit.asks") : <span className="flex items-center gap-1.5">{t("node.quit.direct")}<span className="rounded-[4px] border border-dashed border-edge-hover px-1 text-xs leading-[0.875rem] text-faint-foreground">{t("node.default")}</span></span>}
          </div>
        </>
      );
      break;
  }
  return (
    <div
      className={cn(
        nodeFrame, "group/node",
        selected ? nodeSelected : data.problem ? "border-danger/55" : "border-edge-strong hover:border-edge-hover",
        data.emphasis === "dim" && "opacity-30 saturate-50",
        picking && "cursor-crosshair",
      )}
      style={{width: nodeWidthOf(node.kind, scale)}}
    >
      {tools}
      {node.kind !== "launch" && <Handle type="target" position={Position.Left} id="in" isConnectableStart={false} style={{top: (headerHeight * scale) / 2}} />}
      {body}
    </div>
  );
});

export const nodeTypes = {card: CardNode};
