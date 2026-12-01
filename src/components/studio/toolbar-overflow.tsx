import {useLayoutEffect, useRef, useState, type ReactNode, type RefObject} from "react";
import {Check, MoreHorizontal, type LucideIcon} from "lucide-react";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useUiScale} from "@/lib/ui-scale";
import {IconButton, ShortcutKeys} from "@/components/studio/primitives";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// A toolbar that keeps its main actions and moves the rest into ⋯ when it
// does not fit (a small window, a larger interface size), never clipped or
// scrolled out of sight: the Story toolbar's pattern, shared. The toolbar
// measures itself: while everything is shown and it overflows, it remembers
// the width it needed and folds; once it is that wide again, it unfolds.

export interface FitState {
  fits: boolean;
  /** The width (px) the full toolbar needed when it last overflowed. */
  need: number;
}

/** The next state from a measurement of the toolbar (pure: node tests run it). */
export function nextFit(state: FitState, clientWidth: number, scrollWidth: number): FitState {
  if (clientWidth <= 0) return state;
  if (state.fits) return scrollWidth > clientWidth + 1 ? {fits: false, need: scrollWidth} : state;
  return clientWidth >= state.need ? {fits: true, need: state.need} : state;
}

/**
 * Whether the toolbar at `ref` shows everything (true) or folds its
 * secondary actions into ⋯ (false). `content` names what changes the
 * toolbar's full width (a selection adding buttons): it is measured again.
 */
export function useToolbarFits(ref: RefObject<HTMLElement | null>, content: unknown = null): boolean {
  const scale = useUiScale((state) => state.scale);
  const [state, setState] = useState<FitState>({fits: true, need: 0});
  const latest = useRef(state);
  latest.current = state;
  // A different interface size or content: show everything and measure again (before the frame is drawn).
  const key = `${scale}|${String(content)}`;
  const measured = useRef(key);
  useLayoutEffect(() => {
    if (measured.current === key) return;
    measured.current = key;
    setState({fits: true, need: 0});
  }, [key]);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const next = nextFit(latest.current, element.clientWidth, element.scrollWidth);
    if (next !== latest.current) setState(next);
  });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const next = nextFit(latest.current, element.clientWidth, element.scrollWidth);
      if (next !== latest.current) setState(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return state.fits;
}

/** The ⋯ button and its menu; `help` lists the How do I…? targets inside (components/shell/HowTo.tsx). */
export function OverflowMenu({children, help, label}: {children: ReactNode; help?: string; label?: string}) {
  const t = useT(common);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild data-help-more={help}>
        <IconButton icon={MoreHorizontal} label={label ?? t("action.more")} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="glass-strong w-64 border-white/10">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One action in the ⋯ menu: the same icon, label and shortcut as its toolbar button. */
export function OverflowItem({icon: Icon, label, onSelect, shortcut, disabled, checked, help}: {
  icon: LucideIcon;
  label: string;
  onSelect(): void;
  shortcut?: string;
  disabled?: boolean;
  /** A toggle: shows a check while on. */
  checked?: boolean;
  help?: string;
}) {
  return (
    <DropdownMenuItem data-help={help} disabled={disabled} onSelect={() => requestAnimationFrame(onSelect)} className="gap-2 text-sm">
      <Icon className="size-4" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {checked && <Check className="size-3.5 text-foreground" strokeWidth={2} />}
      {shortcut && <DropdownMenuShortcut><ShortcutKeys shortcut={shortcut} /></DropdownMenuShortcut>}
    </DropdownMenuItem>
  );
}
