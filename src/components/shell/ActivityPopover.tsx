import {useState} from "react";
import {Ban, Bell, CheckCircle2, ChevronRight, CircleAlert, Info, Loader2, TriangleAlert, XCircle} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {useActivity, workLabel, type FinishedWork} from "@/lib/activity";
import {useMessagesLog, type LoggedMessage} from "@/lib/messages-log";
import {taskKind} from "@/lib/running-work";
import {useTasks} from "@/lib/ship/tasks";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";

// The status bar's activity button: what is running, the recent tasks
// (kept across projects) and the recent messages (toasts that went by).

function time(at: number, locale: string) {
  return new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit"}).format(at);
}

const outcomeIcon = {success: CheckCircle2, failed: XCircle, cancelled: Ban} as const;
const messageIcon = {error: CircleAlert, warning: TriangleAlert, success: CheckCircle2, info: Info} as const;

function TaskRow({work, locale}: {work: FinishedWork; locale: string}) {
  const Icon = outcomeIcon[work.outcome];
  return (
    <li className="flex items-center gap-2 px-3 py-1.5" title={work.detail}>
      <Icon className={cn("size-3.5 shrink-0", work.outcome === "success" ? "text-success" : work.outcome === "failed" ? "text-danger" : "text-muted-foreground")} strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{workLabel(work.kind)}</span>
      {work.project && <span className="max-w-28 truncate text-sm text-muted-foreground">{work.project}</span>}
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{time(work.endedAt, locale)}</span>
    </li>
  );
}

function MessageRow({message, locale}: {message: LoggedMessage; locale: string}) {
  const t = useT(appBasics);
  const [open, setOpen] = useState(false);
  const Icon = messageIcon[message.kind];
  return (
    <li className="px-3 py-1.5">
      <div className="flex items-start gap-2">
        <Icon className={cn("mt-0.5 size-3.5 shrink-0", message.kind === "error" ? "text-danger" : message.kind === "warning" ? "text-warning" : message.kind === "success" ? "text-success" : "text-muted-foreground")} strokeWidth={1.75} />
        <span className="min-w-0 flex-1 text-sm text-foreground">{message.title}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{time(message.at, locale)}</span>
      </div>
      {message.details && (
        <>
          <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="mt-0.5 ml-5.5 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ChevronRight className={cn("size-3 transition-transform", open && "rotate-90")} />
            {t("messages.details")}
          </button>
          {open && <pre className="selectable mt-1 ml-5.5 max-h-28 overflow-auto font-mono text-xs whitespace-pre-wrap text-muted-foreground">{message.details}</pre>}
        </>
      )}
    </li>
  );
}

export function ActivityPopover() {
  const t = useT(appBasics);
  const locale = useLocale((state) => state.locale);
  const history = useActivity((state) => state.history);
  const ownRunning = Object.values(useActivity((state) => state.running));
  const tasks = useTasks((state) => state.tasks);
  const running = [...Object.values(tasks).filter((task) => task.status === "running").map((task) => taskKind(task.args)), ...ownRunning.map((work) => work.kind)];
  const {messages, unseen} = useMessagesLog();
  return (
    <Popover onOpenChange={(open) => open && useMessagesLog.setState({unseen: 0})}>
      <PopoverTrigger
        aria-label={t("tasks.history")}
        title={`${t("tasks.history")} · ${t("messages.title")}`}
        className="flex items-center gap-1 rounded px-1 text-faint-foreground hover:bg-white/[0.06] hover:text-muted-foreground"
      >
        {running.length > 0 ? <Loader2 className="size-3 animate-spin" /> : <Bell className="size-3" />}
        {running.length > 0 && <span>{workLabel(running[0]!)}</span>}
        {unseen > 0 && <span className="size-1.5 rounded-full bg-danger" aria-hidden />}
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="glass-strong w-96 border-white/10 bg-popover p-0">
        <section className="border-b border-edge py-2">
          <h2 className="px-3 pb-1 text-sm font-medium text-muted-foreground">{t("tasks.history")}</h2>
          {running.length === 0 && history.length === 0 ? (
            <p className="px-3 py-1.5 text-sm text-muted-foreground">{t("tasks.empty")}</p>
          ) : (
            <ul className="max-h-52 overflow-y-auto">
              {running.map((kind, index) => (
                <li key={`running-${index}`} className="flex items-center gap-2 px-3 py-1.5">
                  <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />
                  <span className="text-sm text-foreground">{workLabel(kind)}</span>
                </li>
              ))}
              {history.map((work) => <TaskRow key={work.id} work={work} locale={locale} />)}
            </ul>
          )}
        </section>
        <section className="py-2">
          <div className="flex items-center px-3 pb-1">
            <h2 className="flex-1 text-sm font-medium text-muted-foreground">{t("messages.title")}</h2>
            {messages.length > 0 && (
              <button type="button" onClick={() => useMessagesLog.setState({messages: [], unseen: 0})} className="text-sm text-muted-foreground hover:text-foreground">{t("messages.clear")}</button>
            )}
          </div>
          {messages.length === 0 ? <p className="px-3 py-1.5 text-sm text-muted-foreground">{t("messages.empty")}</p> : (
            <ul className="max-h-64 overflow-y-auto">
              {messages.map((message) => <MessageRow key={message.id} message={message} locale={locale} />)}
            </ul>
          )}
        </section>
      </PopoverContent>
    </Popover>
  );
}
