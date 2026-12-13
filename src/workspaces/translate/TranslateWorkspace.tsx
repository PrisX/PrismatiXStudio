import * as React from "react";
import {AlertTriangle, Languages, Loader2, Plus, RefreshCw} from "lucide-react";
import {toast} from "sonner";
import {localeName, useT} from "@/lib/i18n";
import {l10n as messages} from "@/lib/i18n/messages/l10n";
import {diagnostics as diagnosticWords} from "@/lib/i18n/messages/diagnostics";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {addLanguageFonts} from "@/lib/project/language-fonts";
import {commonLocales, isLocale} from "@/lib/project-settings/manifest";
import {l10nAdd} from "@/lib/l10n/engine";
import {useL10n} from "@/lib/l10n/store";
import {useIds} from "@/lib/ship/ids";
import {requireTrust} from "@/lib/project/trust";
import {diagnosticHeadline} from "@/components/studio/diagnostic-text";
import {EmptyState, IconButton, NewButton, Panel, PanelBody, PanelHeader} from "@/components/studio/primitives";
import {PausedState} from "@/components/studio/paused-state";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {TranslateEditor} from "./Editor";
import {ProgressBar, TranslateOverview, percent} from "./Overview";
import {useTranslateUi, type TranslateTab} from "./ui-state";

// Languages: every language the game is translated into, how far each is
// (translated, outdated, untranslated, by file), the file to send a
// translator and the one that comes back, and an editor to translate in the
// Studio. All by line ID, through the engine's `prismatix l10n`.

let handledReveal = 0;

function AddLanguage({existing, onAdd}: {existing: readonly string[]; onAdd(locale: string): void}) {
  const t = useT(messages);
  const [open, setOpen] = React.useState(false);
  const [value, setValue] = React.useState("");
  const choices = commonLocales.filter((locale) => !existing.some((other) => other.toLowerCase() === locale.toLowerCase()));
  const add = (locale: string) => {
    setOpen(false);
    setValue("");
    onAdd(locale);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <NewButton tooltip={t("add")}>{t("add")}</NewButton>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <form className="flex gap-1.5" onSubmit={(event) => {
          event.preventDefault();
          const locale = value.trim();
          if (isLocale(locale) && !existing.includes(locale)) add(locale);
        }}>
          <input autoFocus value={value} onChange={(event) => setValue(event.target.value)} placeholder={t("add.placeholder")}
            className="field h-7 min-w-0 flex-1 rounded-md px-2 font-mono text-sm text-foreground outline-none placeholder:font-sans placeholder:text-faint-foreground" />
          <Button size="sm" type="submit" disabled={!isLocale(value.trim()) || existing.includes(value.trim())}><Plus />{t("add")}</Button>
        </form>
        <ul className="mt-2 max-h-64 overflow-y-auto">
          {choices.map((locale) => (
            <li key={locale}>
              <button type="button" onClick={() => add(locale)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-white/[0.06]">
                <span className="truncate">{localeName(locale)}</span>
                <span className="font-mono text-xs text-faint-foreground">{locale}</span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export default function TranslateWorkspace() {
  const t = useT(messages);
  const td = useT(diagnosticWords);
  const root = useProject((state) => state.root);
  const status = useL10n((state) => state.status);
  const locale = useL10n((state) => state.locale);
  const tab = useTranslateUi((state) => state.tab);
  const reveal = useNav((state) => state.reveal);
  const [adding, setAdding] = React.useState<string | null>(null);
  const idsBusy = useIds((state) => state.busy);

  React.useEffect(() => {
    if (root) void useL10n.getState().refresh();
  }, [root]);

  // Asked for from elsewhere (the problems list, a line's ID).
  React.useEffect(() => {
    if (!reveal || reveal.workspace !== "translate" || reveal.nonce === handledReveal) return;
    handledReveal = reveal.nonce;
    if (reveal.label) useL10n.getState().select(reveal.label);
    if (reveal.item) useTranslateUi.setState({tab: "translate", focus: {id: reveal.item}});
  }, [reveal]);

  const add = async (next: string) => {
    if (!root || !requireTrust(() => void add(next))) return;
    setAdding(next);
    const id = toast.loading(t("add.adding", {locale: next}));
    await useProject.getState().saveAll();
    const result = await l10nAdd(root, next);
    setAdding(null);
    if (result.status !== "ok") {
      toast.error(t("add.failed", {locale: next}), {id, description: result.status === "failed" ? (result.problems[0] ? diagnosticHeadline(result.problems[0]) : result.message) : undefined});
      return;
    }
    toast.success(t("add.done", {locale: next}), {id});
    await useProject.getState().reload();
    useL10n.getState().select(next);
    await useL10n.getState().refresh();
    // The new language's own font, as Project › General does (lib/project/language-fonts.ts).
    void addLanguageFonts({quietWhenNone: true});
  };

  const writeIds = async () => {
    const result = await useIds.getState().write(false);
    if (result.paused) return;
    if (result.ok) {
      toast.success(t("ids.done"));
      void useL10n.getState().refresh();
    } else toast.error(t("ids.failed"), {action: {label: t("ids.review"), onClick: () => useNav.getState().show({workspace: "ship", item: "identities"})}});
  };

  if (!root) return null;
  const value = status.state === "ready" ? status.value : null;
  const languages = value?.locales ?? [];
  const current = languages.find((entry) => entry.locale === locale) ?? null;
  const existing = value ? [value.sourceLocale, ...languages.map((entry) => entry.locale)] : [];

  return (
    <>
      <Panel className="w-[15rem] shrink-0 xl:w-[18rem]">
        <PanelHeader title={t("title")}>
          {value && <AddLanguage existing={existing} onAdd={(next) => void add(next)} />}
        </PanelHeader>
        <PanelBody className="px-1.5 py-1.5">
          {status.state === "paused" ? <PausedState /> : status.state === "unsupported" ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">{t("unsupported")}</p>
          ) : status.state === "failed" ? (
            <div className="space-y-2 px-2 py-3">
              <p className="flex items-center gap-1.5 text-sm text-danger"><AlertTriangle className="size-3.5" />{t("failed")}</p>
              {status.problems.slice(0, 3).map((record, index) => <p key={index} className="text-sm text-muted-foreground">{diagnosticHeadline(record)}</p>)}
              <Button size="xs" variant="secondary" onClick={() => void useL10n.getState().refresh()}><RefreshCw />{t("retry")}</Button>
            </div>
          ) : !value ? (
            <p className="flex items-center gap-1.5 px-2 py-3 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t("loading")}</p>
          ) : (
            <>
              <div className="flex items-center gap-2 px-2 py-1.5">
                <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{localeName(value.sourceLocale)}</span>
                <span className="font-mono text-xs text-faint-foreground">{value.sourceLocale}</span>
                <span className="rounded-full border border-edge-strong bg-surface-3 px-1.5 text-xs text-muted-foreground">{t("source")}</span>
              </div>
              <div className="my-1 h-px bg-edge" />
              {languages.map((entry) => (
                <button
                  key={entry.locale}
                  type="button"
                  aria-current={entry.locale === locale ? "true" : undefined}
                  onClick={() => useL10n.getState().select(entry.locale)}
                  className={cn("w-full rounded-md px-2 py-1.5 text-left transition-colors duration-150",
                    entry.locale === locale ? "bg-surface-3 text-foreground ring-1 ring-edge-strong ring-inset" : "text-muted-foreground hover:bg-white/[0.05] hover:text-foreground")}
                >
                  <span className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-sm">{localeName(entry.locale)}</span>
                    <span className="font-mono text-xs text-faint-foreground">{entry.locale}</span>
                    <span className="w-10 text-right font-mono text-xs tabular-nums">{percent(entry)}%</span>
                  </span>
                  <ProgressBar value={entry} className="mt-1.5" />
                </button>
              ))}
              {adding && <p className="flex items-center gap-1.5 px-2 py-1.5 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" />{t("add.adding", {locale: adding})}</p>}
              {value.provisionalIds > 0 && (
                <div className="mx-1 mt-3 rounded-md border border-warning/25 bg-warning/[0.06] p-2">
                  <p className="text-sm leading-snug text-foreground">{td("l10n.noIds", {count: value.provisionalIds})}</p>
                  <Button size="xs" variant="secondary" className="mt-2" disabled={idsBusy !== null} onClick={() => void writeIds()}>
                    {idsBusy === "write" && <Loader2 className="animate-spin" />}{t("ids.write")}
                  </Button>
                </div>
              )}
            </>
          )}
        </PanelBody>
      </Panel>
      <Panel className="min-w-0 flex-1">
        {!value || !current ? (
          value && languages.length === 0 ? (
            <EmptyState icon={Languages} title={t("empty.title")} description={t("empty.body")}>
              <AddLanguage existing={existing} onAdd={(next) => void add(next)} />
            </EmptyState>
          ) : <div className="flex-1" />
        ) : (
          <>
            <PanelHeader title={localeName(current.locale)} subtitle={<span className="font-mono text-xs">{current.locale}</span>}>
              <nav className="mr-2 flex h-11 items-stretch gap-3" aria-label={t("title")}>
                {(["overview", "translate"] as TranslateTab[]).map((id) => (
                  <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => useTranslateUi.setState({tab: id})}
                    className={cn("border-b-2 px-0.5 text-sm transition-colors", tab === id ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                    {t(`tab.${id}`)}
                  </button>
                ))}
              </nav>
              <IconButton icon={RefreshCw} label={t("refresh")} onClick={() => {
                void useL10n.getState().refresh();
                if (tab === "translate") void useL10n.getState().loadUnits(true);
              }} />
            </PanelHeader>
            {tab === "overview" ? (
              <PanelBody><TranslateOverview root={root} progress={current} /></PanelBody>
            ) : (
              <TranslateEditor key={current.locale} locale={current.locale} />
            )}
          </>
        )}
      </Panel>
    </>
  );
}
