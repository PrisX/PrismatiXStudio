import {useEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {useVirtualizer} from "@tanstack/react-virtual";
import {
  AlertTriangle, CheckCircle2, ChevronRight, CircleDashed, CircleSlash, CircleX, File, FolderOpen, Info, Loader2, Terminal,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {common} from "@/lib/i18n/messages/common";
import type {CliRecord} from "@/lib/host/bridge";
import {pickFiles, pickFolder} from "@/lib/host/native";
import {useProject} from "@/lib/project/store";
import {shipHost} from "@/lib/ship/host";
import {showError} from "@/components/studio/error-toast";
import type {TaskLine, TaskProgress, TaskStatus} from "@/lib/ship/tasks";
import {revealDiagnostic} from "@/components/shell/ValidationPill";
import {DiagnosticDetails, DiagnosticFix, DiagnosticHintLine, diagnosticHeadline, diagnosticTitle} from "@/components/studio/diagnostic-text";
import {inputClass} from "@/components/studio/fields";
import {IconButton} from "@/components/studio/primitives";

// Pieces shared by the Ship and Play workspaces: task status, streamed CLI
// logs with readable records, clickable diagnostics and path fields.

export function TaskStatusIcon({status, className}: {status: TaskStatus | "idle" | undefined; className?: string}) {
  if (status === "running") return <Loader2 className={cn("size-3.5 animate-spin text-blue", className)} strokeWidth={2} />;
  if (status === "success") return <CheckCircle2 className={cn("size-3.5 text-success", className)} strokeWidth={1.75} />;
  if (status === "failed") return <CircleX className={cn("size-3.5 text-danger", className)} strokeWidth={1.75} />;
  if (status === "cancelled") return <CircleSlash className={cn("size-3.5 text-faint-foreground", className)} strokeWidth={1.75} />;
  return <CircleDashed className={cn("size-3.5 text-faint-foreground/70", className)} strokeWidth={1.75} />;
}

/** Opens the file a CLI record points at in the workspace that edits it. */
export function revealRecord(record: CliRecord) {
  const path = record.span?.path ?? (typeof record.path === "string" ? record.path : undefined);
  if (!path || path === ".") return;
  revealDiagnostic({...record, file: useProject.getState().abs(path), line: record.span?.start.line});
}

function locationOf(record: CliRecord): string | null {
  const path = record.span?.path ?? (typeof record.path === "string" ? record.path : undefined);
  if (!path || path === ".") return null;
  return record.span ? `${path}:${record.span.start.line}` : path;
}

export function DiagnosticRow({record, compact}: {record: CliRecord; compact?: boolean}) {
  const location = locationOf(record);
  const error = record.severity === "error";
  return (
    <div className={cn("rounded-md", location && "hover:bg-white/[0.06]")}>
      <button
        type="button"
        disabled={!location}
        title={[diagnosticTitle(record), record.code].filter(Boolean).join("\n") || undefined}
        onClick={() => revealRecord(record)}
        className={cn("flex w-full items-start gap-2 px-2 text-left", compact ? "py-1" : "py-1.5")}
      >
        {error ? <CircleX className="mt-0.5 size-3.5 shrink-0 text-danger" strokeWidth={1.75} /> : <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.75} />}
        <span className="min-w-0 flex-1">
          <span className="selectable block text-sm leading-snug break-words text-foreground">{diagnosticHeadline(record)}</span>
          <DiagnosticHintLine record={record} className="selectable break-words" />
          {/* Where it is; the code is for whoever looks it up (on hover). */}
          {location && <span className="mt-0.5 block truncate font-mono text-xs text-faint-foreground">{location}</span>}
        </span>
      </button>
      {!compact && <DiagnosticDetails record={record} className="mb-1.5 ml-[1.875rem]" />}
      {!compact && <DiagnosticFix record={record} className="mb-1.5 ml-[1.875rem]" />}
    </div>
  );
}

export function DiagnosticList({records, empty}: {records: CliRecord[]; empty?: ReactNode}) {
  if (records.length === 0) return <>{empty ?? null}</>;
  return <div className="space-y-0.5">{records.map((record, index) => <DiagnosticRow key={index} record={record} />)}</div>;
}

function summarise(record: Record<string, unknown>): string {
  return Object.entries(record)
    .filter(([, value]) => value === null || ["string", "number", "boolean"].includes(typeof value))
    .slice(0, 6)
    .map(([key, value]) => `${key}=${typeof value === "string" && value.length > 60 ? `…${value.slice(-56)}` : String(value)}`)
    .join("  ");
}

/** A log record's details, one click away (a log stays one line per record by default). */
export function LogDetails({text}: {text: string}) {
  const t = useT(common);
  return (
    <details className="group">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-muted-foreground select-none hover:text-foreground">
        <ChevronRight className="size-3 transition-transform group-open:rotate-90" strokeWidth={1.75} />
        {t("diag.details")}
      </summary>
      <span className="selectable block break-words whitespace-pre-wrap text-faint-foreground">{text}</span>
    </details>
  );
}

function LogRow({line}: {line: TaskLine}) {
  const record = line.record;
  if (line.stream === "studio") return <div className="px-3 pt-1.5 pb-0.5 font-mono text-xs text-foreground">{line.text}</div>;
  if (record && (record.severity === "error" || record.severity === "warning")) {
    const location = locationOf(record);
    return (
      <div className={cn("flex items-start gap-2 px-3 py-[3px] font-mono text-xs leading-[1.125rem]", record.severity === "error" ? "bg-danger/[0.06]" : "bg-warning/[0.04]")}>
        {record.severity === "error" ? <CircleX className="mt-[3px] size-3 shrink-0 text-danger" /> : <AlertTriangle className="mt-[3px] size-3 shrink-0 text-warning" />}
        <span className="min-w-0 flex-1">
          <span className={record.severity === "error" ? "text-danger" : "text-warning"}>{record.code}</span>{" "}
          <span className="selectable text-foreground">{record.message}</span>{" "}
          {location && <button type="button" onClick={() => revealRecord(record)} className="text-blue/90 hover:underline">{location}</button>}
          {/* What to do on its own line; the engine's details one click away (a log row is the engine's own words). */}
          {typeof record.hint === "string" && record.hint.trim() !== "" && <span className="selectable block text-muted-foreground">{record.hint}</span>}
          {typeof record.details === "string" && record.details.trim() !== "" && <LogDetails text={record.details} />}
        </span>
      </div>
    );
  }
  if (record) {
    const message = typeof record.message === "string" ? record.message : null;
    const result = !message && !record.event && !record.protocolVersion;
    return (
      <div className="flex items-start gap-2 px-3 py-[3px] font-mono text-xs leading-[1.125rem]">
        {result ? <CheckCircle2 className="mt-[3px] size-3 shrink-0 text-success" /> : <Info className="mt-[3px] size-3 shrink-0 text-faint-foreground/60" />}
        <span className={cn("selectable min-w-0 flex-1 break-words", result ? "text-foreground" : "text-muted-foreground")}>
          {record.code && <span className="mr-2 text-faint-foreground">{record.code}</span>}
          {message ?? summarise(record as Record<string, unknown>)}
        </span>
      </div>
    );
  }
  return (
    <div className={cn("selectable px-3 py-[3px] pl-8 font-mono text-xs leading-[1.125rem] break-words whitespace-pre-wrap", line.stream === "stderr" ? "text-muted-foreground" : "text-foreground")}>
      {line.text}
    </div>
  );
}

/** A streamed CLI log: progress, diagnostics and results drawn as rows. */
export function TaskLog({lines, className, showProgress = true}: {lines: TaskLine[]; className?: string; showProgress?: boolean}) {
  const t = useT(messages);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const rows = useMemo(() => showProgress ? lines : lines.filter((line) => line.record?.event !== "progress"), [lines, showProgress]);
  const virtualizer = useVirtualizer({count: rows.length, getScrollElement: () => scrollRef.current, estimateSize: () => 22, overscan: 16});
  useEffect(() => {
    if (follow && rows.length > 0) virtualizer.scrollToIndex(rows.length - 1, {align: "end"});
  }, [rows.length, follow, virtualizer]);
  if (rows.length === 0) {
    return (
      <div className={cn("well flex items-center justify-center gap-2 rounded-md text-xs text-faint-foreground", className)}>
        <Terminal className="size-3.5" strokeWidth={1.75} /> {t("log.empty")}
      </div>
    );
  }
  return (
    <div
      ref={scrollRef}
      onScroll={() => {
        const element = scrollRef.current;
        if (!element) return;
        const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 24;
        if (atBottom !== follow) setFollow(atBottom);
      }}
      className={cn("well overflow-auto rounded-md py-1", className)}
    >
      <div style={{height: virtualizer.getTotalSize(), position: "relative"}}>
        {virtualizer.getVirtualItems().map((item) => (
          <div key={item.key} data-index={item.index} ref={virtualizer.measureElement} className="absolute right-0 left-0" style={{transform: `translateY(${item.start}px)`}}>
            <LogRow line={rows[item.index]!} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ProgressLine({progress, running}: {progress: TaskProgress | null; running: boolean}) {
  if (!progress) return running ? <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]"><div className="h-full w-1/3 animate-pulse rounded-full bg-blue/60" /></div> : null;
  const ratio = progress.total ? Math.min(1, (progress.current ?? 0) / progress.total) : progress.done ? 1 : null;
  return (
    <div className="space-y-1">
      <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]">
        {ratio === null
          ? <div className="h-full w-1/3 animate-pulse rounded-full bg-blue/60" />
          : <div className={cn("h-full rounded-full transition-[width] duration-200", running ? "bg-blue" : "bg-success/70")} style={{width: `${Math.max(2, ratio * 100)}%`}} />}
      </div>
      <p className="truncate text-xs text-faint-foreground" title={progress.message}>{progress.message}</p>
    </div>
  );
}

/** A path typed or picked with the system dialog (desktop app). */
export function PathField({value, onChange, placeholder, mode = "folder", extensions, className}: {
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  mode?: "folder" | "file";
  extensions?: string[];
  className?: string;
}) {
  const t = useT(messages);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const browse = async () => {
    const picked = mode === "folder" ? await pickFolder() : (await pickFiles({extensions}))[0] ?? null;
    if (picked) onChange(picked);
  };
  return (
    <div className={cn("flex min-w-0 gap-1", className)}>
      <input
        value={draft}
        spellCheck={false}
        placeholder={placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onChange(draft.trim())}
        onKeyDown={(event) => {
          if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        }}
        className={cn(inputClass, "min-w-0 flex-1 font-mono")}
      />
      <IconButton icon={mode === "folder" ? FolderOpen : File} label={t("path.browse")} onClick={() => void browse()} className="well size-7" />
    </div>
  );
}

/** Label and value rows. */
export function Facts({rows, className}: {rows: [ReactNode, ReactNode][]; className?: string}) {
  return (
    <dl className={cn("grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm", className)}>
      {rows.map(([label, value], index) => (
        <div key={index} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="selectable min-w-0 truncate text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function shortHash(value: string | undefined, length = 12): string {
  return value ? value.slice(0, length) : "—";
}

/** Ship's "Run game": the published game starts, as a player would start it ("Open folder" shows it instead). */
export function runPublishedGame(path: string, failed: string) {
  const root = useProject.getState().root;
  if (!root) return;
  void shipHost.runGame(path, root).catch((error: unknown) => showError(failed, error));
}
