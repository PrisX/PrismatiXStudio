import {useEffect, useRef, useState} from "react";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {cn} from "@/lib/utils";
import {ConditionText} from "./CommandSummary";
import {FloatingPanel} from "./floating";
import {ConditionBuilder} from "./VariableFields";

// A condition edited in the blocks (an [if] / [elseif], a choice option's
// "if"): the same builder as the details panel, in a panel under the line,
// each change written at once (one undo step per edit). Its "type it" mode is
// the builder's own. Escape or 完成 close it, Tab past its last control goes on; a click
// outside leaves it too.

export type ConditionFinish = "enter" | "tab" | "backtab" | "escape" | "blur";

/** A picker's list, menu or dialog the builder opened: part of the panel, not outside it. */
function insideOwnPopups(target: Element): boolean {
  return target.closest("[data-radix-popper-content-wrapper], [role='dialog'], [role='menu'], [role='listbox'], [data-story-keep]") !== null;
}

export function ConditionInline({value, row, placeholder, prefix, onChange, onFinish, className}: {
  value: string | undefined;
  /** The Story row: the variables in reach there. */
  row: number;
  placeholder?: string;
  prefix?: React.ReactNode;
  onChange(value: string | undefined): void;
  onFinish(how: ConditionFinish): void;
  className?: string;
}) {
  const tc = useT(common);
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  const finish = (how: ConditionFinish) => {
    if (done.current) return;
    done.current = true;
    onFinish(how);
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (panel.current?.contains(target) || anchor?.contains(target) || insideOwnPopups(target)) return;
      finishRef.current("blur");
    };
    document.addEventListener("pointerdown", onPointer, true);
    return () => document.removeEventListener("pointerdown", onPointer, true);
  }, [anchor]);

  // The panel takes the keyboard: its first control is focused once it shows (a hidden panel, still being
  // placed, ignores focus(), so this tries again each frame for a short while).
  useEffect(() => {
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      const root = panel.current;
      const first = root?.querySelector<HTMLElement>("button, input, select");
      first?.focus({preventScroll: true});
      if ((!root || !root.contains(document.activeElement)) && ++tries < 30) frame = requestAnimationFrame(attempt);
    };
    frame = requestAnimationFrame(attempt);
    return () => cancelAnimationFrame(frame);
  }, [anchor]);

  return (
    <>
      <span ref={setAnchor} className={cn("flex min-w-0 items-center gap-1 rounded bg-blue/10 px-1 ring-1 ring-blue/40", className)}>
        {prefix}
        {value ? <span className="min-w-0 truncate text-sm"><ConditionText value={value} /></span>
          : <span className="min-w-0 truncate text-sm text-faint-foreground">{placeholder ?? ""}</span>}
      </span>
      <FloatingPanel anchor={anchor} width={380} className="p-2">
        <div
          ref={panel}
          data-testid="condition-inline"
          className="space-y-2"
          onKeyDown={(event) => {
            if (event.defaultPrevented || event.nativeEvent.isComposing) return;
            // Enter stays with the control that has focus (a button, a picker); Escape or 完成 close the panel.
            if (event.key === "Escape") {
              event.preventDefault();
              finish("escape");
            } else if (event.key === "Tab" && event.target instanceof HTMLElement && !nextFocusable(panel.current, event.target, event.shiftKey)) {
              event.preventDefault();
              finish(event.shiftKey ? "backtab" : "tab");
            }
          }}
        >
          <ConditionBuilder value={value} onChange={onChange} row={row} />
          <div className="flex justify-end">
            <button type="button" onClick={() => finish("escape")} className="h-7 rounded-md bg-white/[0.08] px-2.5 text-sm text-foreground hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue">
              {tc("action.done")}
            </button>
          </div>
        </div>
      </FloatingPanel>
    </>
  );
}

/** The control Tab would move to inside `root` (null: it would leave it). */
function nextFocusable(root: HTMLElement | null, from: HTMLElement, back: boolean): HTMLElement | null {
  if (!root) return null;
  const all = [...root.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])")];
  const at = all.indexOf(from);
  if (at < 0) return null;
  return all[at + (back ? -1 : 1)] ?? null;
}
