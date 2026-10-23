import {useEffect, useRef} from "react";
import {Ban, ChevronsRight, Eye, Hand, MousePointerClick, ShieldAlert, type LucideIcon} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT, type MessageTable, type Translate} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {paintSteps, type ClickContext, type ClickOutcome, type HitTree, type Tone} from "@/lib/screens/hit-test";
import {actionLabel} from "./fields";
import {useCanvasView} from "./view";

type ScreenKey = typeof screens extends MessageTable<infer K> ? K : never;

// The click-target view: every point of the screen tinted by what a press
// there does in the game (red: a control eats it, blue: an action runs), and
// a readout of the control under the pointer.

const fills: Record<Exclude<Tone, "clear">, string> = {
  swallow: "rgb(239 68 68 / 0.34)",
  action: "rgb(82 168 255 / 0.13)",
};

/** The click map, painted in screen space so edges stay crisp at any zoom. */
export function ClickMapLayer({tree, context}: {tree: HitTree; context: ClickContext}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const {zoom, x, y, viewport} = useCanvasView();
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(viewport.w * ratio));
    canvas.height = Math.max(1, Math.round(viewport.h * ratio));
    const draw = canvas.getContext("2d");
    if (!draw) return;
    draw.setTransform(ratio * zoom, 0, 0, ratio * zoom, ratio * x, ratio * y);
    // Later steps cover earlier ones, as the engine tries the last-painted control first.
    for (const step of paintSteps(tree, context)) {
      draw.save();
      for (const clip of step.clips) {
        draw.beginPath();
        draw.rect(clip.x, clip.y, clip.w, clip.h);
        draw.clip();
      }
      draw.clearRect(step.rect.x, step.rect.y, step.rect.w, step.rect.h);
      if (step.tone !== "clear") {
        draw.fillStyle = fills[step.tone];
        draw.fillRect(step.rect.x, step.rect.y, step.rect.w, step.rect.h);
      }
      draw.restore();
    }
  }, [tree, context, zoom, x, y, viewport.w, viewport.h]);
  return <canvas ref={ref} data-testid="click-map" className="pointer-events-none absolute top-0 left-0" style={{width: viewport.w, height: viewport.h}} />;
}

interface Readout {
  icon: LucideIcon;
  tone: "action" | "advance" | "swallow" | "neutral";
  title: string;
  detail?: string;
}

export function describeClick(t: Translate<ScreenKey>, locale: Parameters<typeof actionLabel>[0], outcome: ClickOutcome): Readout {
  switch (outcome.kind) {
    case "reveal":
      return {icon: Eye, tone: "advance", title: t("click.reveal"), detail: t("click.revealDetail")};
    case "action": {
      const {action, itemIndex} = outcome;
      const label = actionLabel(locale, action.id);
      const title = action.id === "choice.select" && itemIndex !== undefined ? t("click.choice", {n: itemIndex + 1})
        : itemIndex !== undefined && Object.values(action.arguments ?? {}).some((value) => value === "$index" || value === "$key") ? t("click.item", {action: label, n: itemIndex + 1})
        : label;
      const where = t("click.on", {name: outcome.handler.name});
      const detail = outcome.blocked ? t("click.blocked") : outcome.advances ? `${where} · ${t("click.alsoAdvances")}` : where;
      return {icon: MousePointerClick, tone: outcome.blocked ? "neutral" : "action", title, detail};
    }
    case "control":
      return {icon: Hand, tone: "action", title: t("click.control", {name: outcome.handler.name}), detail: outcome.advances ? t("click.alsoAdvances") : undefined};
    case "player":
      return {icon: Hand, tone: "action", title: t("click.player", {name: outcome.handler.name}), detail: outcome.advances ? t("click.alsoAdvances") : undefined};
    case "advance":
      return {
        icon: ChevronsRight, tone: "advance", title: t("click.advance"),
        detail: outcome.target ? t("click.advanceThrough", {name: outcome.target.name, filter: outcome.target.filter}) : t("click.advanceNothing"),
      };
    case "idle":
      return {icon: ChevronsRight, tone: "neutral", title: t(`click.idle.${outcome.reason}`), detail: outcome.target ? t("click.on", {name: outcome.target.name}) : undefined};
    case "modal":
      return {icon: ShieldAlert, tone: "neutral", title: t("click.modal", {name: outcome.modal.name}), detail: t("click.modalDetail")};
    case "swallow":
      return {icon: Ban, tone: "swallow", title: t("click.swallow", {name: outcome.target.name}), detail: t("click.swallowDetail")};
  }
}

const toneClass: Record<Readout["tone"], string> = {
  action: "text-blue",
  advance: "text-success",
  swallow: "text-danger",
  neutral: "text-muted-foreground",
};

/** What a click at the pointer does, next to the pointer. */
export function ClickReadout({outcome, x, y, bounds}: {outcome: ClickOutcome; x: number; y: number; bounds: {w: number; h: number}}) {
  const t = useT(screens);
  const locale = useLocale((state) => state.locale);
  const readout = describeClick(t, locale, outcome);
  const Icon = readout.icon;
  // Keep it on screen: flip to the pointer's other side near an edge.
  const left = x + 300 > bounds.w ? Math.max(8, x - 296) : x + 16;
  const top = y + 72 > bounds.h ? Math.max(8, y - 64) : y + 18;
  return (
    <div
      data-testid="click-readout"
      className="pointer-events-none absolute z-20 w-[280px] rounded-md border border-edge-strong bg-[oklch(0.17_0_0/0.96)] px-2.5 py-2 shadow-[0_8px_24px_rgb(0_0_0/0.5)]"
      style={{left, top}}
    >
      <div className="flex items-start gap-1.5">
        <Icon className={cn("mt-px size-3.5 shrink-0", toneClass[readout.tone])} strokeWidth={1.75} />
        <span className="text-xs leading-snug font-medium text-foreground">{readout.title}</span>
      </div>
      {readout.detail && <p className="mt-0.5 pl-5 text-2xs leading-snug text-faint-foreground">{readout.detail}</p>}
    </div>
  );
}

/** Legend for the tints, in a corner of the canvas. */
export function ClickLegend() {
  const t = useT(screens);
  return (
    <div className="pointer-events-none absolute bottom-3 left-8 flex items-center gap-3 rounded-md border border-edge bg-black/60 px-2 py-1 text-2xs text-muted-foreground backdrop-blur">
      <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-[rgb(239_68_68/0.6)]" />{t("click.legend.swallow")}</span>
      <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-[2px] bg-[rgb(82_168_255/0.45)]" />{t("click.legend.action")}</span>
    </div>
  );
}
