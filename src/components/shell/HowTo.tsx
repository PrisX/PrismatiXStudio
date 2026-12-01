import {useMemo, useState} from "react";
import {ArrowRight, Lightbulb} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {helpTasks, searchHelp, type HelpTask} from "@/lib/help-tasks";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {openLibrary} from "@/components/library/store";
import type {Category} from "@/lib/library/catalog";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {SearchInput} from "@/components/studio/primitives";
import {openAppDialog, useAppDialogs} from "./AppDialogs";

// Help → How do I…?: a searchable list of the tasks a first-time author asks
// about (lib/help-tasks.ts). "Take me there" opens the place and points at
// the control for a moment. The developer documents are a separate entry.

/** The first of `selectors` that is on screen (drawn, not hidden behind a modal's inert page). */
function shownTarget(selectors: readonly string[]): {element: HTMLElement; rank: number} | null {
  for (const [rank, selector] of selectors.entries()) {
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      if (element.getClientRects().length > 0 && !element.closest("[inert], [aria-hidden=true]")) return {element, rank};
    }
  }
  return null;
}

/** The ⋯ button holding a control a narrow toolbar moved into its menu (`data-help-more="story-insert …"`). */
function overflowFor(selectors: readonly string[]): HTMLElement | null {
  for (const selector of selectors) {
    const id = /data-help=['"]?([\w.-]+)/u.exec(selector)?.[1];
    if (!id) continue;
    const more = document.querySelector<HTMLElement>(`[data-help-more~="${id}"]`);
    if (more && more.getClientRects().length > 0) return more;
  }
  return null;
}

/**
 * Points at a control for a moment (waits for it to appear after a workspace
 * opens). Several selectors: the first one shown. A control inside a ⋯ menu
 * at this width: the menu opens and its entry is pointed at.
 */
export function pointAt(selector: string | readonly string[] | undefined) {
  const selectors = selector === undefined ? [] : typeof selector === "string" ? [selector] : selector;
  if (selectors.length === 0) return;
  const started = Date.now();
  let opened = false;
  const tick = () => {
    const found = shownTarget(selectors);
    // A fallback (New character) may be drawn before the better target (a character card) has loaded: wait a moment for it.
    const element = found && (found.rank === 0 || Date.now() - started > 900) ? found.element : null;
    if (!element) {
      const more = opened || found ? null : overflowFor(selectors);
      if (more) {
        opened = true;
        // Radix menus open on pointer down (a click alone does not open them).
        more.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, cancelable: true, button: 0, pointerType: "mouse"}));
      }
      if (Date.now() - started < 2500) setTimeout(tick, 100);
      return;
    }
    element.scrollIntoView({block: "nearest", inline: "nearest"});
    element.classList.remove("help-highlight");
    void element.offsetWidth;
    element.classList.add("help-highlight");
    setTimeout(() => element.classList.remove("help-highlight"), 2600);
  };
  setTimeout(tick, 150);
}

/** Goes where a task is done and points at the control. */
export function runHelpTask(task: HelpTask) {
  const hasProject = useProject.getState().root !== null;
  useAppDialogs.setState({open: null});
  if (task.go.kind === "dialog") openAppDialog(task.go.dialog);
  else if (task.go.kind === "library") {
    if (hasProject) openLibrary(task.go.category ? {category: task.go.category as Category} : {});
  } else if (hasProject) useNav.getState().show({workspace: task.go.workspace, item: task.go.item});
  pointAt(task.highlight);
}

export function HowToDialog({open, onClose}: {open: boolean; onClose(): void}) {
  const t = useT(appBasics);
  const english = useLocale((state) => state.locale) === "en";
  const hasProject = useProject((state) => state.root !== null);
  const [query, setQuery] = useState("");
  const results = useMemo(() => searchHelp(query), [query]);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="glass-strong flex max-h-[min(86vh,40rem)] max-w-lg flex-col gap-3 border-white/10 bg-popover p-5">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Lightbulb className="size-4" strokeWidth={1.75} />{t("howto.title")}</DialogTitle>
          <DialogDescription className="sr-only">{t("howto.title")}</DialogDescription>
        </DialogHeader>
        <SearchInput value={query} onChange={setQuery} placeholder={t("howto.search")} autoFocus />
        <ul className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
          {results.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">{t("howto.none")}</li>}
          {results.map((task) => {
            const text = english ? task.en : task.zh;
            const reachable = hasProject || task.go.kind === "dialog";
            return (
              <li key={task.id} className="flex items-start gap-3 rounded-md px-2 py-2 hover:bg-white/[0.04]">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">{text.title}</p>
                  <p className="text-sm text-muted-foreground">{text.text}</p>
                </div>
                <button
                  type="button"
                  disabled={!reachable}
                  title={reachable ? undefined : t("howto.needsProject")}
                  onClick={() => runHelpTask(task)}
                  className="mt-0.5 flex h-7 shrink-0 items-center gap-1 rounded-md bg-white/[0.07] px-2 text-sm text-foreground transition-colors hover:bg-white/[0.12] disabled:opacity-40"
                >
                  {t("howto.go")} <ArrowRight className="size-3.5" strokeWidth={1.75} />
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" onClick={() => openAppDialog("docs")} className="self-start text-sm text-muted-foreground hover:text-foreground">
          {t("howto.devDocs")} →
        </button>
      </DialogContent>
    </Dialog>
  );
}

export {helpTasks};
