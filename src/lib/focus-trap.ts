import {useEffect, useRef, type RefObject} from "react";
import {isImeKey} from "@/lib/utils";

// Keyboard focus for a panel that opens over the page (the Story scene list
// over the rail): focus moves into it when it opens, Tab and Shift+Tab stay
// inside while it is open, Esc closes it, and focus goes back to the control
// that opened it. The order logic is pure so node tests run it.

/** Where Tab (or Shift+Tab) goes among `count` stops from `at` (-1: focus is outside): it wraps at both ends. */
export function nextTrapIndex(count: number, at: number, backwards: boolean): number | null {
  if (count === 0) return null;
  if (at < 0) return backwards ? count - 1 : 0;
  if (backwards) return at === 0 ? count - 1 : null;
  return at === count - 1 ? 0 : null;
}

const focusable = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1']), [contenteditable='true']";

/** The controls Tab stops at inside `container`, in document order. */
export function tabStops(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(focusable)].filter((element) =>
    element.tabIndex >= 0 && !element.closest("[inert], [hidden]") && element.getClientRects().length > 0);
}

/**
 * While `active`: focus the first field (or control) in `ref`, keep Tab inside
 * it, close with Esc (`onEscape`), and give focus back to what had it before
 * once it closes.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, onEscape: () => void) {
  const escape = useRef(onEscape);
  escape.current = onEscape;
  useEffect(() => {
    const container = ref.current;
    if (!active || !container) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = requestAnimationFrame(() => {
      if (container.contains(document.activeElement)) return;
      (container.querySelector<HTMLElement>("input:not([disabled])") ?? tabStops(container)[0])?.focus();
    });
    const onKey = (event: KeyboardEvent) => {
      if (isImeKey(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        escape.current();
        return;
      }
      if (event.key !== "Tab") return;
      const stops = tabStops(container);
      const next = nextTrapIndex(stops.length, stops.indexOf(document.activeElement as HTMLElement), event.shiftKey);
      if (next === null) return;
      event.preventDefault();
      stops[next]!.focus();
    };
    container.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      container.removeEventListener("keydown", onKey);
      // Back to the opener, unless the author already moved on (opened a scene and is typing).
      const now = document.activeElement;
      if (previous?.isConnected && (!now || now === document.body || container.contains(now))) previous.focus();
    };
  }, [active, ref]);
}
