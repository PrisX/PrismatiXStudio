import {useEffect, useMemo, useRef, useState} from "react";
import {useVirtualizer} from "@tanstack/react-virtual";
import {AlertTriangle, ArrowDownToLine, CircleX, Copy, Info, Eraser, SquareTerminal, Terminal} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import {causeLine, usePlay, type PlayLine} from "@/lib/play";
import {openLocation} from "./links";
import {LogDetails} from "@/workspaces/ship/parts";
import {EmptyState, IconButton, Panel, PanelBody, PanelHeader, Pill, SearchInput, Segmented, ToolbarDivider} from "@/components/studio/primitives";
import {Picker} from "@/components/studio/fields";
import {OverflowItem, OverflowMenu, useToolbarFits} from "@/components/studio/toolbar-overflow";
import {dockedSides, useViewportWidth} from "@/lib/use-width";
import {useUiScale} from "@/lib/ui-scale";

type Filter = "all" | "problems" | "cli" | "host";

function time(at: number) {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")}`;
}

export function LevelIcon({level, className}: {level: PlayLine["level"]; className?: string}) {
  if (level === "error") return <CircleX className={cn("size-3.5 shrink-0 text-danger", className)} strokeWidth={1.75} />;
  if (level === "warning") return <AlertTriangle className={cn("size-3.5 shrink-0 text-warning", className)} strokeWidth={1.75} />;
  if (level === "studio") return <Terminal className={cn("size-3.5 shrink-0 text-muted-foreground", className)} strokeWidth={1.75} />;
  return <Info className={cn("size-3.5 shrink-0 text-faint-foreground/70", className)} strokeWidth={1.75} />;
}

function Row({entry, marked}: {entry: PlayLine; marked?: boolean}) {
  const clickable = !!entry.file;
  return (
    <div
      className={cn(
        "group flex items-start gap-2 px-3 py-[3px] font-mono text-xs leading-[1.125rem]",
        entry.level === "error" && "bg-danger/[0.06]",
        marked && "ring-1 ring-inset ring-danger/60",
        entry.level === "warning" && "bg-warning/[0.04]",
        entry.level === "studio" && "mt-1.5 text-foreground",
      )}
    >
      <span className="w-14 shrink-0 text-faint-foreground tabular-nums">{time(entry.at)}</span>
      <LevelIcon level={entry.level} className="mt-[2px] size-3" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          {entry.code && <span className={cn("shrink-0", entry.level === "error" ? "text-danger" : entry.level === "warning" ? "text-warning" : "text-faint-foreground")}>{entry.code}</span>}
          <span className={cn("selectable break-words whitespace-pre-wrap", entry.level === "debug" || (entry.source === "host" && entry.level === "info") ? "text-muted-foreground" : "text-foreground")}>
            {entry.message}
          </span>
          {clickable && (
            <button
              type="button"
              onClick={() => openLocation(entry.file, entry.line, entry)}
              className="shrink-0 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {entry.file}{entry.line ? `:${entry.line}` : ""}{entry.column ? `:${entry.column}` : ""}
            </button>
          )}
        </div>
        {entry.detail && <p className="selectable mt-0.5 break-words whitespace-pre-wrap text-muted-foreground">{entry.detail}</p>}
        {entry.details && <LogDetails text={entry.details} />}
      </div>
    </div>
  );
}

/** `focus`: the entry another place asked to show (a failed Play's cause); `nonce` changes per request. */
export function ConsoleView({focus = null}: {focus?: {entry: number; nonce: number} | null} = {}) {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const docked = dockedSides(useViewportWidth(), useUiScale((state) => state.scale));
  const headerRef = useRef<HTMLElement>(null);
  const fits = useToolbarFits(headerRef);
  const log = usePlay((state) => state.log);
  const status = usePlay((state) => state.status);
  const clear = usePlay((state) => state.clear);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [follow, setFollow] = useState(focus === null);
  const [marked, setMarked] = useState<number | null>(focus?.entry ?? null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => {
    const lowered = query.trim().toLowerCase();
    return log.filter((entry) => {
      if (filter === "problems" && entry.level !== "error" && entry.level !== "warning") return false;
      if (filter === "cli" && entry.source === "host") return false;
      if (filter === "host" && entry.source !== "host") return false;
      if (!lowered) return true;
      return `${entry.code ?? ""} ${entry.message} ${entry.file ?? ""} ${entry.detail ?? ""} ${entry.details ?? ""}`.toLowerCase().includes(lowered);
    });
  }, [log, query, filter]);

  // Problems of the current (latest) run, without repeats.
  const problems = useMemo(() => {
    let start = 0;
    for (let index = log.length - 1; index >= 0; index -= 1) {
      if (log[index]!.level === "studio" && /^\$ prismatix (dev|run)\b/u.test(log[index]!.message)) {
        start = index;
        break;
      }
    }
    const seen = new Set<string>();
    return log.slice(start).filter((entry) => {
      if (entry.level !== "error" && entry.level !== "warning") return false;
      const key = `${entry.code}|${entry.file}|${entry.line}|${entry.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [log]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 22,
    overscan: 20,
  });

  useEffect(() => {
    if (follow && rows.length > 0) virtualizer.scrollToIndex(rows.length - 1, {align: "end"});
  }, [rows.length, follow, virtualizer]);

  // Asked to show one entry: every line in view, scrolled to it, marked, and no longer following the end.
  useEffect(() => {
    if (!focus) return;
    setQuery("");
    setFilter("all");
    setFollow(false);
    setMarked(focus.entry);
  }, [focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (marked === null || follow) return;
    const index = rows.findIndex((entry) => entry.id === marked);
    if (index >= 0) virtualizer.scrollToIndex(index, {align: "center"});
  }, [marked, rows, follow, virtualizer]);

  const onScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
    if (atBottom !== follow) setFollow(atBottom);
  };

  const copy = () => {
    void navigator.clipboard.writeText(rows.map((entry) => entry.text).join("\n"));
    toast.success(t("console.copied", {count: rows.length}));
  };

  const errors = problems.filter((entry) => entry.level === "error").length;
  const filters: {value: Filter; label: string}[] = [
    {value: "all", label: t("console.filter.all")},
    {value: "problems", label: t("console.filter.problems")},
    {value: "cli", label: t("console.filter.cli")},
    {value: "host", label: t("console.filter.host")},
  ];
  const problemList = problems.length === 0 ? (
    <EmptyState title={t("console.problems.none")} description={t("console.problems.noneHint")} />
  ) : problems.map((entry) => (
    <button
      key={entry.id}
      type="button"
      disabled={!entry.file}
      onClick={() => openLocation(entry.file, entry.line, entry)}
      className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left enabled:hover:bg-white/[0.06]"
    >
      <LevelIcon level={entry.level} className="mt-0.5" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm leading-snug text-foreground">{causeLine(entry, locale)}</span>
        <span className="mt-0.5 block truncate font-mono text-xs text-faint-foreground">
          {entry.code}{entry.file ? ` · ${entry.file}${entry.line ? `:${entry.line}` : ""}` : ""}
        </span>
      </span>
    </button>
  ));

  return (
    <>
      <Panel className="min-w-0 flex-1">
        {/* Narrow: the filter becomes a list and follow, copy and clear fold into ⋯ (components/studio/toolbar-overflow.tsx). */}
        <PanelHeader ref={headerRef} icon={SquareTerminal} title={t("console.title")} subtitle={fits ? t("console.lines", {count: log.length}) : undefined}>
          <SearchInput value={query} onChange={setQuery} placeholder={t("console.search")} className={fits ? "w-52" : "w-32"} />
          <ToolbarDivider />
          {fits ? (
            <Segmented<Filter> size="xs" value={filter} onChange={setFilter} options={filters} />
          ) : (
            <Picker className="h-7 w-28" value={filter} options={filters} onCommit={(value) => value && setFilter(value as Filter)} />
          )}
          <ToolbarDivider />
          {fits ? (
            <>
              <IconButton icon={ArrowDownToLine} label={t("console.follow")} active={follow} onClick={() => setFollow((value) => !value)} />
              <IconButton icon={Copy} label={t("console.copy")} onClick={copy} disabled={rows.length === 0} />
              <IconButton icon={Eraser} label={t("console.clear")} onClick={clear} disabled={log.length === 0} />
            </>
          ) : (
            <OverflowMenu>
              <OverflowItem icon={ArrowDownToLine} label={t("console.follow")} checked={follow} onSelect={() => setFollow((value) => !value)} />
              <OverflowItem icon={Copy} label={t("console.copy")} onSelect={copy} disabled={rows.length === 0} />
              <OverflowItem icon={Eraser} label={t("console.clear")} onSelect={clear} disabled={log.length === 0} />
            </OverflowMenu>
          )}
        </PanelHeader>
        <div className="relative min-h-0 flex-1">
          {log.length === 0 ? (
            <EmptyState icon={SquareTerminal} title={t("console.empty.title")} description={t("console.empty.description")} className="h-full" />
          ) : rows.length === 0 ? (
            <EmptyState title={t("console.noMatch")} className="h-full" />
          ) : (
            <div ref={scrollRef} onScroll={onScroll} className="well absolute inset-2 overflow-auto rounded-md py-1">
              <div style={{height: virtualizer.getTotalSize(), position: "relative"}}>
                {virtualizer.getVirtualItems().map((item) => (
                  <div key={rows[item.index]!.id} data-index={item.index} ref={virtualizer.measureElement} className="absolute right-0 left-0" style={{transform: `translateY(${item.start}px)`}}>
                    <Row entry={rows[item.index]!} marked={rows[item.index]!.id === marked} />
                  </div>
                ))}
              </div>
            </div>
          )}
          {!follow && rows.length > 0 && (
            <button
              type="button"
              onClick={() => setFollow(true)}
              className="glass-strong absolute right-6 bottom-5 flex h-7 items-center gap-1.5 rounded-full px-3 text-sm text-foreground"
            >
              <ArrowDownToLine className="size-3" strokeWidth={1.75} /> {t("console.latest")}
              {status === "running" && <span className="size-1.5 animate-pulse rounded-full bg-success" />}
            </button>
          )}
        </div>
        {/* Narrow: the problems under the output instead of beside it. */}
        {!docked.right && problems.length > 0 && (
          <div className="hairline-t max-h-[35%] shrink-0 overflow-y-auto p-1.5">
            <p className="flex items-center gap-2 px-2 pb-1 text-sm font-medium text-foreground">{t("console.problems")}<Pill tone={errors > 0 ? "danger" : "warning"}>{problems.length}</Pill></p>
            {problemList}
          </div>
        )}
      </Panel>
      {docked.right && (
      <Panel className="w-[15rem] xl:w-72 shrink-0">
        <PanelHeader title={t("console.problems")}>
          {problems.length > 0 && <Pill tone={errors > 0 ? "danger" : "warning"}>{problems.length}</Pill>}
        </PanelHeader>
        <PanelBody className="p-1.5">
          {problemList}
        </PanelBody>
      </Panel>
      )}
    </>
  );
}
