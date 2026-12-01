import {ArrowUpRight, CircleArrowUp, Loader2, RotateCw} from "lucide-react";
import {cn} from "@/lib/utils";
import {useLocale, useT} from "@/lib/i18n";
import {update as messages} from "@/lib/i18n/messages/update";
import {shell} from "@/lib/host/bridge";
import {useUpdate} from "@/lib/update/store";
import {downloadFraction, shortNotes, shownRelease, type Release} from "@/lib/update/logic";
import {Button} from "@/components/ui/button";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Progress} from "@/components/ui/progress";

// A small item in the title bar once a newer Studio exists: the version, then
// download progress, then "Restart to update". Its popover has the release's
// notes (short, with a link to all of them) and one primary action.

function openLink(url: string | null | undefined) {
  if (url) void shell.openUrl(url).catch((error: unknown) => console.error("PrismatiX Studio: could not open", url, error));
}

export function UpdateIndicator() {
  const t = useT(messages);
  const support = useUpdate((store) => store.support);
  const state = useUpdate((store) => store.state);
  const open = useUpdate((store) => store.popoverOpen);
  const setOpen = useUpdate((store) => store.setPopoverOpen);
  const release = shownRelease(state);
  if (!release || !support) return null;

  const fraction = downloadFraction(state);
  const percent = fraction === null ? "…" : `${Math.round(fraction * 100)}%`;
  const label = state.phase === "downloading" ? t("indicator.downloading", {percent})
    : state.phase === "ready" ? t("indicator.ready")
    : state.phase === "applying" ? t("indicator.applying")
    : t("indicator.available", {version: release.version});
  const icon = state.phase === "downloading" || state.phase === "applying" ? <Loader2 className="size-3.5 animate-spin" />
    : state.phase === "ready" ? <RotateCw className="size-3.5 text-blue" />
    : <CircleArrowUp className="size-3.5 text-blue" />;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        title={t("indicator.tip")}
        className="flex h-7 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground"
      >
        {icon}
        <span className="hidden tabular-nums md:inline">{label}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <UpdateDetails release={release} />
      </PopoverContent>
    </Popover>
  );
}

function UpdateDetails({release}: {release: Release}) {
  const t = useT(messages);
  const {locale} = useLocale();
  const support = useUpdate((store) => store.support);
  const state = useUpdate((store) => store.state);
  const hold = useUpdate((store) => store.hold);
  const applyFailed = useUpdate((store) => store.applyFailed);
  const notes = shortNotes(release.notes);
  const install = support?.mode === "install";
  const fraction = downloadFraction(state);
  const date = release.date === null ? null : new Intl.DateTimeFormat(locale, {dateStyle: "medium"}).format(new Date(release.date * 1000));

  let action: {label: string; run?: () => void; busy?: boolean};
  if (!install) action = {label: t("action.page"), run: () => openLink(release.page ?? support?.downloadPage)};
  else if (state.phase === "downloading") action = {label: t("action.downloading"), busy: true};
  else if (state.phase === "ready") action = {label: t("action.restart"), run: () => void useUpdate.getState().apply()};
  else if (state.phase === "applying") action = {label: t("action.applying"), busy: true};
  else action = {label: t("action.download"), run: () => void useUpdate.getState().download()};

  const hint = !install ? t("manual.hint")
    : state.phase === "downloading" ? t("download.hint")
    : state.phase === "ready" ? t("ready.hint")
    : null;

  return (
    <div>
      <div className="hairline-b px-3 py-2.5">
        <p className="text-sm font-medium text-foreground">PrismatiX Studio {release.version}</p>
        <p className="text-xs text-faint-foreground tabular-nums">
          {t("current", {version: support?.current ?? "…"})}{date && ` · ${date}`}
        </p>
      </div>
      <div className="space-y-2 px-3 py-2.5">
        {notes.lines.length > 0 && (
          <ul className="space-y-1 text-sm leading-snug text-muted-foreground">
            {notes.lines.map((line, index) => (
              <li key={index} className="flex gap-2"><span className="mt-[0.4375rem] size-1 shrink-0 rounded-full bg-faint-foreground" />{line}</li>
            ))}
          </ul>
        )}
        {release.page && (
          <button type="button" onClick={() => openLink(release.page)} className="flex items-center gap-1 text-sm text-blue hover:underline">
            {t("notes.full")}{notes.more && " …"} <ArrowUpRight className="size-3" />
          </button>
        )}
        {state.phase === "downloading" && <Progress value={(fraction ?? 0) * 100} className="h-1 bg-white/10" />}
        {hold && <p className="text-sm text-warning">{t(`hold.${hold}`)}</p>}
        {applyFailed && <p className="text-sm text-danger">{t("apply.failed")}</p>}
      </div>
      <div className="hairline-t flex flex-col gap-1.5 px-3 py-2.5">
        <Button size="sm" className={cn("w-full")} disabled={action.busy || !action.run} onClick={action.run}>
          {action.busy && <Loader2 className="animate-spin" />}
          {action.label}
        </Button>
        {hint && <p className="text-center text-xs text-faint-foreground">{hint}</p>}
      </div>
    </div>
  );
}
