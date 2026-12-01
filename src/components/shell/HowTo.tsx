import {useMemo, useState} from "react";
import {ArrowRight, Lightbulb} from "lucide-react";
import {useLocale, useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {helpTasks, searchHelp, type HelpTask} from "@/lib/help-tasks";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {openLibrary} from "@/components/library/store";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {SearchInput} from "@/components/studio/primitives";
import {openAppDialog, useAppDialogs} from "./AppDialogs";

// Help → How do I…?: a searchable list of the tasks a first-time author asks
// about (lib/help-tasks.ts). "Take me there" opens the place and points at
// the control for a moment. The developer documents are a separate entry.

/** Points at a control for a moment (waits for it to appear after a workspace opens). */
export function pointAt(selector: string | undefined) {
  if (!selector) return;
  const started = Date.now();
  const tick = () => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) {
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
    if (hasProject) openLibrary();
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
