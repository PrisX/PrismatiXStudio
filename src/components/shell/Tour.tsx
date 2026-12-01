import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {ArrowLeft, ArrowRight} from "lucide-react";
import {cn, isImeKey} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {help} from "@/lib/i18n/messages/help";
import {useHelp} from "@/lib/help";
import {PrismMark} from "./TitleBar";

// The guided tour: one part of the window lit at a time, everything else
// dimmed and inert, with a card that explains it. ← → (or Enter) move,
// Esc leaves. A step whose target is not on screen is passed over.

const cardWidth = 344;
const gap = 14;
const margin = 12;

function sameRect(a: DOMRect | null, b: DOMRect) {
  return a !== null && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

/** The first of `names` (`[data-tour="…"]`) that is on screen. */
export function tourTarget(names: readonly string[]): Element | null {
  for (const name of names) {
    const element = document.querySelector(`[data-tour="${name}"]`);
    if (element && element.getClientRects().length > 0) return element;
  }
  return null;
}

/** Where the first of `names` on screen is, followed every frame (panels resize, menus come and go). */
export function useTargetRect(names: readonly string[] | null): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const key = names?.join("|") ?? "";
  useEffect(() => {
    setRect(null);
    if (!key) return;
    const list = key.split("|");
    let frame = 0;
    const tick = () => {
      const next = tourTarget(list)?.getBoundingClientRect() ?? null;
      setRect((current) => (next === null ? null : sameRect(current, next) ? current : next));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [key]);
  return rect;
}

/**
 * The lit outline around a target. `dim` darkens everything else (the tour,
 * which owns the window); without it the ring only points, and the page
 * stays usable (the Story tutorial).
 */
export function Spotlight({rect, pad, dim}: {rect: DOMRect; pad: number; dim: boolean}) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none rounded-xl transition-[top,left,width,height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]", dim ? "absolute" : "fixed z-[60]")}
      style={{
        top: rect.top - pad,
        left: rect.left - pad,
        width: rect.width + pad * 2,
        height: rect.height + pad * 2,
        boxShadow: dim
          ? "0 0 0 1px rgb(255 255 255 / 0.22), 0 0 0 9999px rgb(0 0 0 / 0.66)"
          : "0 0 0 1px rgb(255 255 255 / 0.5), 0 0 0 5px rgb(255 255 255 / 0.07), 0 0 24px 2px rgb(255 255 255 / 0.06)",
      }}
    />
  );
}

export function Tour() {
  const step = useHelp((state) => state.step);
  if (step === null) return null;
  return createPortal(<TourStep index={step} />, document.body);
}

function TourStep({index}: {index: number}) {
  const t = useT(help);
  const goTo = useHelp((state) => state.goTo);
  const endTour = useHelp((state) => state.endTour);
  const tourSteps = useHelp((state) => state.steps);
  const step = tourSteps[index]!;
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardHeight, setCardHeight] = useState(200);
  const card = useRef<HTMLDivElement>(null);
  const direction = useRef(1);
  const last = index === tourSteps.length - 1;

  const move = (delta: number) => {
    direction.current = delta;
    goTo(index + delta);
  };

  // Follow the target every frame: workspaces load lazily and panels resize.
  useEffect(() => {
    setRect(null);
    if (!step.target) return;
    const started = performance.now();
    let frame = 0;
    const tick = () => {
      const element = tourTarget([step.target!]);
      if (element) {
        const next = element.getBoundingClientRect();
        setRect((current) => (sameRect(current, next) ? current : next));
      } else if (performance.now() - started > 1500) {
        // Not on screen (no project, a narrow window...): pass over it.
        if (index + direction.current < 0) endTour();
        else goTo(index + direction.current);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [step, index, goTo, endTour]);

  useLayoutEffect(() => {
    if (card.current) setCardHeight(card.current.offsetHeight);
  }, [index, rect === null]);

  // The tour owns the keyboard while it runs.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (isImeKey(event)) return;
      const keys: Record<string, () => void> = {
        ArrowRight: () => move(1),
        Enter: () => move(1),
        ArrowLeft: () => move(-1),
        Escape: endTour,
      };
      const action = keys[event.key];
      event.stopPropagation();
      if (action) {
        event.preventDefault();
        action();
      } else if (event.key !== "Tab") event.preventDefault();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  });

  useEffect(() => {
    card.current?.querySelector<HTMLButtonElement>("[data-primary]")?.focus({preventScroll: true});
  }, [index]);

  const viewport = {width: window.innerWidth, height: window.innerHeight};
  const clampLeft = (left: number) => Math.max(margin, Math.min(left, viewport.width - cardWidth - margin));
  const clampTop = (top: number) => Math.max(margin, Math.min(top, viewport.height - cardHeight - margin));
  let position: {left: number; top: number};
  if (!rect || !step.target) position = {left: (viewport.width - cardWidth) / 2, top: (viewport.height - cardHeight) / 2};
  else if (step.placement === "right") position = {left: clampLeft(rect.right + gap), top: clampTop(rect.top + 24)};
  else if (step.placement === "bottom") position = {left: clampLeft(rect.right - cardWidth), top: clampTop(rect.bottom + gap)};
  else position = {left: clampLeft(rect.left + (rect.width - cardWidth) / 2), top: clampTop(rect.bottom - cardHeight - 28)};

  const pad = step.placement === "inside" ? 0 : 6;
  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <Spotlight rect={rect} pad={pad} dim />
      ) : (
        <div aria-hidden className="absolute inset-0 bg-black/66" />
      )}
      <div
        ref={card}
        className="glass-strong absolute flex flex-col gap-3 rounded-xl p-4 transition-[top,left] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{width: cardWidth, ...position}}
      >
        {step.id === "welcome" && <PrismMark className="size-9" />}
        <div className="flex items-center gap-1" aria-hidden>
          {tourSteps.map((item, at) => (
            <span key={item.id} className={cn("h-1 rounded-full transition-all duration-300", at === index ? "w-4 bg-foreground" : at < index ? "w-1 bg-white/45" : "w-1 bg-white/15")} />
          ))}
          <span className="ml-auto font-mono text-[11px] text-faint-foreground tabular-nums">
            {t("tour.progress", {current: index + 1, total: tourSteps.length})}
          </span>
        </div>
        <div>
          <h2 id="tour-title" className="text-[15px] font-semibold tracking-[-0.01em] text-foreground">{t(`tour.${step.id}.title`)}</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{t(`tour.${step.id}.body`)}</p>
        </div>
        <div className="mt-1 flex items-center gap-1.5">
          {!last && (
            <button type="button" onClick={endTour} className="h-7 rounded-md px-2 text-xs text-faint-foreground transition-colors hover:text-foreground">
              {t("tour.skip")}
            </button>
          )}
          <span className="flex-1" />
          {index > 0 && (
            <button
              type="button"
              onClick={() => move(-1)}
              aria-label={t("tour.back")}
              className="flex size-7 items-center justify-center rounded-md border border-edge-strong text-muted-foreground transition-colors hover:border-edge-hover hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            data-primary=""
            onClick={() => move(1)}
            className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-colors hover:bg-[#cfcfcf]"
          >
            {last ? t("tour.done") : t("tour.next")}
            {!last && <ArrowRight className="size-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
