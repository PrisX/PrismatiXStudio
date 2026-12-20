import * as React from "react";
import {AlertTriangle, Copy, Drama, FilePlus2, MoreHorizontal, Trash2, Unlink} from "lucide-react";
import {cn} from "@/lib/utils";
import {NewButton, Pill, SearchInput} from "@/components/studio/primitives";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {useMotionT} from "../shared";
import {useMotionUi} from "../state";
import {createEmpty, duplicate, removePerformance, unlistPerformance} from "./actions";
import {findEntry, usePerformanceEntries, usePerformanceList, type PerformanceEntry} from "./entries";

// The Performances section's list: the built-in ones, then the project's,
// each by its name in the interface language with its length; the file
// shows on hover; a file with a problem says so on its row.

/** A time as people read it: 950 ms, 1.2 s. */
export function readableMs(ms: number): string {
  return ms >= 1000 ? `${Number((ms / 1000).toFixed(2))} s` : `${Math.round(ms)} ms`;
}

function Row({entry, active, all}: {entry: PerformanceEntry; active: boolean; all: readonly PerformanceEntry[]}) {
  const t = useMotionT();
  const open = () => useMotionUi.getState().openPerformance(entry.key);
  const performances = all.flatMap((item) => (item.performance ? [item.performance] : []));
  const trouble = entry.missing || entry.problems.length > 0;
  return (
    <div className={cn("group/file flex items-center rounded-md transition-colors", active ? "bg-surface-3 ring-1 ring-inset ring-edge-strong" : "hover:bg-white/[0.05]")}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" onClick={open} className="flex min-w-0 flex-1 flex-col items-start px-2 py-1.5 text-left">
            <span className={cn("flex w-full min-w-0 items-center gap-1.5 text-sm", active ? "text-foreground" : "text-muted-foreground group-hover/file:text-foreground")}>
              <span className="min-w-0 truncate">{entry.label}</span>
              {trouble && <AlertTriangle className="size-3.5 shrink-0 text-warning" strokeWidth={1.75} aria-label={t("perf.hasProblem")} />}
            </span>
            <span className="flex w-full items-center gap-1.5 truncate text-xs text-faint-foreground">
              {entry.performance ? <span className="tabular-nums">{readableMs(entry.performance.length)}</span> : <span>{entry.missing ? t("perf.missing") : t("perf.unreadableShort")}</span>}
              {entry.replaced && <span className="truncate">· {t("perf.replaced")}</span>}
              {entry.replacesStock && <span className="truncate">· {t("perf.replaces")}</span>}
              <Pill className="ml-auto">{entry.stock ? t("perf.stock") : t("perf.project")}</Pill>
            </span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-72">
          {entry.stock ? t("perf.stockTip") : t("perf.file", {file: entry.rel ?? ""})}
        </TooltipContent>
      </Tooltip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={t("file.more")} className="mr-1 flex size-7 shrink-0 items-center justify-center rounded text-faint-foreground opacity-0 group-hover/file:opacity-100 hover:text-foreground focus-visible:opacity-100 data-[state=open]:opacity-100">
            <MoreHorizontal className="size-3.5" strokeWidth={1.75} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          {entry.performance && (
            <DropdownMenuItem onSelect={() => void duplicate(entry.performance!, performances)}><Copy /> {t("perf.duplicate")}</DropdownMenuItem>
          )}
          {!entry.stock && entry.rel && (
            <>
              {entry.performance && <DropdownMenuSeparator />}
              {entry.missing
                ? <DropdownMenuItem onSelect={() => void unlistPerformance(entry.rel!, t("perf.unlisted", {name: entry.label}))}><Unlink /> {t("perf.removeFromList")}</DropdownMenuItem>
                : <DropdownMenuItem variant="destructive" onSelect={() => void removePerformance(entry.rel!, t("perf.removed", {name: entry.label}))}><Trash2 /> {t("perf.delete")}</DropdownMenuItem>}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function PerformanceList() {
  const t = useMotionT();
  usePerformanceList();
  const {entries} = usePerformanceEntries();
  const selected = useMotionUi((state) => state.performance);
  const [query, setQuery] = React.useState("");
  const active = findEntry(entries, selected)?.key;
  const lowered = query.trim().toLowerCase();
  const shown = lowered
    ? entries.filter((entry) => `${entry.label} ${entry.name} ${Object.values(entry.performance?.labels ?? {}).join(" ")}`.toLowerCase().includes(lowered))
    : entries;
  const stock = shown.filter((entry) => entry.stock);
  const project = shown.filter((entry) => !entry.stock);
  const performances = entries.flatMap((entry) => (entry.performance ? [entry.performance] : []));
  return (
    <>
      <div className="flex items-center gap-1 p-1.5 pb-1">
        {/* The search is there once the list is long enough to need it. */}
        {entries.length > 8 ? <SearchInput value={query} onChange={setQuery} placeholder={t("perf.search")} className="min-w-0 flex-1" /> : <span className="flex-1" />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <NewButton icon={FilePlus2} tooltip={t("perf.new")}>{t("file.newShort")}</NewButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuItem onSelect={() => void createEmpty(performances)}><Drama /> {t("perf.newEmpty")}</DropdownMenuItem>
            <DropdownMenuSeparator />
            {entries.filter((entry) => entry.performance).map((entry) => (
              <DropdownMenuItem key={entry.key} onSelect={() => void duplicate(entry.performance!, performances)}>
                <Copy /> <span className="min-w-0 flex-1 truncate">{t("perf.duplicateOf", {name: entry.label})}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5 pt-0">
        {stock.length > 0 && <p className="px-2 pt-1.5 pb-1 text-xs font-medium text-faint-foreground">{t("perf.groupStock")}</p>}
        <div className="space-y-0.5">
          {stock.map((entry) => <Row key={entry.key} entry={entry} active={entry.key === active} all={entries} />)}
        </div>
        <p className="px-2 pt-3 pb-1 text-xs font-medium text-faint-foreground">{t("perf.groupProject")}</p>
        <div className="space-y-0.5">
          {project.map((entry) => <Row key={entry.key} entry={entry} active={entry.key === active} all={entries} />)}
        </div>
        {project.length === 0 && !lowered && <p className="px-2 py-2 text-xs leading-relaxed text-faint-foreground">{t("perf.noProject")}</p>}
        {shown.length === 0 && lowered && <p className="px-2 py-4 text-xs text-faint-foreground">{t("perf.noMatch")}</p>}
      </div>
    </>
  );
}
