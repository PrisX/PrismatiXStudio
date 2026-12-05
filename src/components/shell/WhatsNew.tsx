import {useEffect, useState} from "react";
import {ArrowUpRight, Check} from "lucide-react";
import {create} from "zustand";
import {useLocale, useT} from "@/lib/i18n";
import {update as messages} from "@/lib/i18n/messages/update";
import {whatsNew} from "@/lib/i18n/messages/whats-new";
import {app, shell} from "@/lib/host/bridge";
import {isTauri} from "@/lib/host/native";
import {updateSettings} from "@/lib/settings";
import {useNav} from "@/lib/nav";
import {finishPrompt, promptShown, usePromptTurn} from "@/lib/onboarding";
import {useProject} from "@/lib/project/store";
import {currentWork, useUpdate} from "@/lib/update/store";
import {highlightsFor, whatsNewOnStart} from "@/lib/update/whats-new";
import {Pill} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";

// What's new: after the Studio was updated, its first start shows the new
// version's highlights once (lib/update/whats-new.ts decides, the highlights
// are in lib/i18n/messages/whats-new.ts). It waits its turn among first-run
// prompts and for a quiet moment: no dialog, menu, tour or task open. The
// command palette, the Help menu and About open it again.

/** Settings key: the version the Studio last started as. */
const seenKey = "whatsNewSeen";
/** Testing: `?whatsNew` in the address, or this browser-storage key set to 1, shows it on every start. */
const forceKey = "prismatix.whatsNew.force";
/** How often a waiting dialog looks for a quiet moment. */
const idlePollMs = 1500;

const useWhatsNew = create<{open: boolean}>(() => ({open: false}));

/** Shows the running version's highlights (from the palette, Help or About). */
export function openWhatsNew() {
  useWhatsNew.setState({open: true});
}

function currentVersion(): string {
  return useUpdate.getState().support?.current || __STUDIO_VERSION__;
}

function forcedForTesting(): boolean {
  try {
    return new URLSearchParams(window.location.search).has("whatsNew") || localStorage.getItem(forceKey) === "1";
  } catch {
    return false;
  }
}

/** Nothing on screen that the dialog would cover or interrupt. */
function quiet(): boolean {
  if (document.visibilityState !== "visible") return false;
  if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [data-slot="popover-content"]')) return false;
  if (useNav.getState().paletteOpen || useProject.getState().loading) return false;
  const work = currentWork();
  return !work.playing && work.tasks === 0;
}

/** Decides once per start whether to show What's new, then waits for a quiet moment. */
export function WhatsNew() {
  const [wants, setWants] = useState(false);

  useEffect(() => {
    const forced = forcedForTesting();
    // The browser preview and a development run only show it when forced.
    if (!forced && (!isTauri() || import.meta.env.DEV)) return;
    let cancelled = false;
    void (async () => {
      await useUpdate.getState().init();
      const settings = await app.readSettings().catch(() => null);
      // Settings that cannot be read say nothing about the last version: show nothing, store nothing.
      if (cancelled || (settings === null && !forced)) return;
      const current = currentVersion();
      const decision = whatsNewOnStart({current, lastSeen: settings?.[seenKey], table: whatsNew, forced});
      if (decision.record) void updateSettings((existing) => ({...existing, [seenKey]: decision.record})).catch(() => undefined);
      if (decision.show && !cancelled) setWants(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const turn = usePromptTurn("whatsNew", wants);
  useEffect(() => {
    if (!turn) return;
    let quietPolls = 0;
    const timer = setInterval(() => {
      quietPolls = quiet() ? quietPolls + 1 : 0;
      // Quiet for two looks in a row, so it does not land right as something opens.
      if (quietPolls >= 2) {
        clearInterval(timer);
        // On screen: it keeps its turn while open (its own dialog does not hide it).
        promptShown("whatsNew");
        openWhatsNew();
      }
    }, idlePollMs);
    return () => clearInterval(timer);
  }, [turn]);
  // Closed: the next first-run prompt may show.
  return <WhatsNewDialog onClosed={() => setWants(false)} />;
}

function WhatsNewDialog({onClosed}: {onClosed(): void}) {
  const t = useT(messages);
  const {locale} = useLocale();
  const open = useWhatsNew((state) => state.open);
  const support = useUpdate((state) => state.support);
  const version = support?.current || __STUDIO_VERSION__;
  const entry = highlightsFor(whatsNew, version);
  const lines = entry ? (locale === "en" ? entry.en : entry.zh) : [];
  const notesPage = support?.notesPage ?? null;
  const close = () => {
    useWhatsNew.setState({open: false});
    finishPrompt("whatsNew");
    onClosed();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="glass-strong max-w-md border-white/10 bg-popover" showCloseButton={false}>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <DialogTitle>{t("whatsNew")}</DialogTitle>
            <Pill>{version}</Pill>
          </div>
          <DialogDescription className="sr-only">{t("whatsNew.version", {version})}</DialogDescription>
        </DialogHeader>
        {entry?.picture && <img src={entry.picture} alt="" className="w-full rounded-lg border border-white/10" />}
        {lines.length > 0 ? (
          <ul className="space-y-2.5">
            {lines.map((line, index) => (
              <li key={index} className="flex gap-2.5 text-sm leading-snug text-foreground/90">
                <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
                {line}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("whatsNew.none")}</p>
        )}
        <DialogFooter className="items-center gap-2 sm:justify-between">
          {notesPage ? (
            <button
              type="button"
              onClick={() => void shell.openUrl(notesPage).catch((error: unknown) => console.error("PrismatiX Studio: could not open", notesPage, error))}
              className="flex items-center gap-1 text-sm text-blue hover:underline"
            >
              {t("notes.full")} <ArrowUpRight className="size-3" />
            </button>
          ) : <span />}
          <Button onClick={close}>{t("whatsNew.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
