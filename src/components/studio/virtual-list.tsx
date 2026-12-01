import {useImperativeHandle, useRef, type FocusEvent, type HTMLAttributes, type MutableRefObject, type ReactNode, type Ref} from "react";
import {defaultRangeExtractor, useVirtualizer, type Range} from "@tanstack/react-virtual";

// A scrolling list that draws only the rows on screen (rows may differ in
// height; each is measured once drawn). Keyboard use keeps working: Tab moves
// row to row as before, and the row holding focus stays drawn while scrolled
// away, so focus is never dropped.

/** A range extractor that also keeps the row at `focused` drawn. */
export function keepFocusedRange(focused: MutableRefObject<number | null>) {
  return (range: Range): number[] => {
    const indexes = defaultRangeExtractor(range);
    const at = focused.current;
    return at === null || at >= range.count || indexes.includes(at) ? indexes : [...indexes, at].sort((a, b) => a - b);
  };
}

/** Focus handlers for the scroll container: they track which row (`data-index`) holds focus. */
export function trackFocusedRow(focused: MutableRefObject<number | null>) {
  return {
    onFocus(event: FocusEvent<HTMLElement>) {
      const row = (event.target as HTMLElement).closest<HTMLElement>("[data-index]");
      focused.current = row ? Number(row.dataset.index) : null;
    },
    onBlur(event: FocusEvent<HTMLElement>) {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) focused.current = null;
    },
  };
}

/** What a list's owner can do from outside (keyboard selection in a search field). */
export interface VirtualListHandle {
  scrollToIndex(index: number, align?: "auto" | "start" | "center" | "end"): void;
  /** Rows that fit in the visible height, for Page Up / Page Down. */
  pageSize(estimate: number): number;
}

export function VirtualList({count, estimateSize, getKey, renderRow, className, overscan = 8, paddingStart, paddingEnd, listProps, handle}: {
  count: number;
  /** A row's height before it is measured. */
  estimateSize(index: number): number;
  getKey?(index: number): string | number;
  renderRow(index: number): ReactNode;
  /** The scroll container's classes (give it a height or max-height). */
  className?: string;
  overscan?: number;
  paddingStart?: number;
  paddingEnd?: number;
  /** Attributes of the element holding the rows (a listbox's role, id and label). */
  listProps?: HTMLAttributes<HTMLDivElement>;
  handle?: Ref<VirtualListHandle>;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const focused = useRef<number | null>(null);
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scrollRef.current,
    estimateSize,
    ...(getKey ? {getItemKey: getKey} : {}),
    overscan,
    paddingStart: paddingStart ?? 0,
    paddingEnd: paddingEnd ?? 0,
    rangeExtractor: keepFocusedRange(focused),
  });
  useImperativeHandle(handle, () => ({
    scrollToIndex: (index, align = "auto") => virtualizer.scrollToIndex(index, {align}),
    pageSize: (estimate) => Math.max(1, Math.floor((scrollRef.current?.clientHeight ?? estimate * 10) / estimate) - 1),
  }), [virtualizer]);
  return (
    <div ref={scrollRef} className={className} {...trackFocusedRow(focused)}>
      <div {...listProps} className="relative w-full" style={{height: virtualizer.getTotalSize()}}>
        {virtualizer.getVirtualItems().map((virtual) => (
          <div
            key={virtual.key}
            role="presentation"
            data-index={virtual.index}
            ref={virtualizer.measureElement}
            className="absolute inset-x-0 top-0"
            style={{transform: `translateY(${virtual.start}px)`}}
          >
            {renderRow(virtual.index)}
          </div>
        ))}
      </div>
    </div>
  );
}
