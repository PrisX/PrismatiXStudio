import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {createPortal} from "react-dom";
import {cn} from "@/lib/utils";

// A glass panel pinned to an element (above or below it, whichever fits),
// drawn in a portal so the scrolling block list never clips it. Elements
// inside carry `data-story-keep` so editors know focus has not really left.

export function FloatingPanel({anchor, children, className, placement = "below", offset = 6, width, align = "start", tour}: {
  anchor: HTMLElement | null;
  /** `data-tour` name, for the tour and the Story tutorial to point at. */
  tour?: string;
  children: ReactNode;
  className?: string;
  placement?: "below" | "above";
  offset?: number;
  width?: number;
  align?: "start" | "end";
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{left: number; top: number; flipped: boolean} | null>(null);

  useLayoutEffect(() => {
    if (!anchor) return;
    let frame = 0;
    let last = "";
    const update = () => {
      const rect = anchor.getBoundingClientRect();
      const height = panel.current?.offsetHeight ?? 0;
      const panelWidth = panel.current?.offsetWidth ?? width ?? 280;
      const below = rect.bottom + offset;
      const above = rect.top - offset - height;
      const fitsBelow = below + height <= window.innerHeight - 8;
      const fitsAbove = above >= 8;
      const useAbove = placement === "above" ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove;
      const leftBase = align === "end" ? rect.right - panelWidth : rect.left;
      const left = Math.max(8, Math.min(leftBase, window.innerWidth - panelWidth - 8));
      const top = useAbove ? above : below;
      const key = `${left}|${top}|${useAbove}`;
      if (key !== last) {
        last = key;
        setPosition({left, top, flipped: useAbove});
      }
      frame = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(frame);
  }, [anchor, placement, offset, width, align]);

  // The panel stays hidden until it is placed, and a hidden field ignores
  // focus() (so `autoFocus` silently fails): fields marked
  // `data-autofocus` are focused once it shows.
  const shown = position !== null;
  useEffect(() => {
    if (shown) panel.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({preventScroll: true});
  }, [shown]);

  if (!anchor) return null;
  return createPortal(
    <div
      ref={panel}
      data-story-keep=""
      data-tour={tour}
      className={cn("glass-strong fixed z-50 rounded-lg text-popover-foreground", !position && "invisible", className)}
      style={{left: position?.left ?? 0, top: position?.top ?? 0, width}}
      onMouseDown={(event) => {
        // Keep focus in the editor unless an input inside the panel is clicked.
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** True when focus moved into something that belongs to the editor's floating UI. */
export function keepsFocus(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-story-keep]") !== null;
}
