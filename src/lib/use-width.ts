import {useLayoutEffect, useState, type RefObject} from "react";

/** The width of an element, following resizes (0 until it is measured). */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/**
 * Side panel widths that leave the middle at least `middle` px of `total`:
 * both shrink in proportion, down to their floors. A small window (a
 * 1366×768 laptop at 125 %) keeps every panel usable instead of crushing the
 * editor; the widths the author dragged are kept for a larger window.
 */
export function fitSides(total: number, sides: readonly number[], floors: readonly number[], middle: number): number[] {
  if (total <= 0) return [...sides];
  const room = Math.max(0, total - middle);
  const sum = sides.reduce((a, b) => a + b, 0);
  if (sum <= room || sum === 0) return [...sides];
  const scale = room / sum;
  return sides.map((side, index) => Math.max(floors[index] ?? 0, Math.floor(side * scale)));
}
