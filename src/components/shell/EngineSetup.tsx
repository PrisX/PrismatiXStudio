import {useEffect, useState} from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {project as projectMessages} from "@/lib/i18n/messages/project";
import {isTauri, pickFolder} from "@/lib/host/native";
import {useQuestionTurn} from "@/lib/onboarding";
import {readPreferences, writePreferences} from "@/lib/project-settings/preferences";
import {SettingsUnreadableError} from "@/lib/settings";
import {locateEngine, useEngineMissing} from "@/lib/engine-missing";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Field, TextInput} from "@/components/studio/fields";
import {cn} from "@/lib/utils";

// Where the engine is: the setting on Home (before any project is open) and
// the dialog Play, Check and Ship open when no engine can be found
// (lib/engine-missing.ts). Preferences holds the same setting.

/** The engine folder field; `onSaved` runs after the setting was written. */
function EngineLocationField({open, found, onSaved}: {open: boolean; found?: string | null; onSaved(): void}) {
  const t = useT(common);
  const tp = useT(projectMessages);
  const [value, setValue] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (open) void readPreferences().then((prefs) => setValue(prefs.engineRoot ?? ""));
  }, [open]);

  const save = async (engineRoot: string) => {
    setValue(engineRoot);
    try {
      await writePreferences({engineRoot: engineRoot || null});
      onSaved();
    } catch (error) {
      showError(error instanceof SettingsUnreadableError ? t("settings.unreadable") : tp("prefs.saveFailed", {message: errorText(error)}), error);
    }
  };

  return (
    <Field
      label={tp("prefs.engineRoot")}
      stacked
      hint={tp("prefs.engineRoot.hint")}
    >
      <div className="flex gap-1.5">
        <TextInput value={value} mono placeholder={tp("prefs.engineRoot.auto")} onCommit={(next) => void save(next.trim())} />
        {isTauri() && (
          <Button variant="secondary" size="sm" className="h-7" onClick={async () => {
            const picked = await pickFolder(tp("prefs.engineRoot"));
            if (picked) await save(picked);
          }}>
            {tp("prefs.choose")}
          </Button>
        )}
      </div>
      {/* Which engine was found is the answer this dialog gives: on screen, not behind the info mark. */}
      {found !== undefined && (
        <p className={cn("selectable mt-1.5 font-mono text-xs break-all", found ? "text-muted-foreground" : "text-warning")}>
          {found ? t("home.engine", {path: found}) : t("home.engineMissing")}
        </p>
      )}
    </Field>
  );
}

/** Where the engine is, settable before any project is open. */
export function EngineDialog({open, onOpenChange, found, onSaved}: {open: boolean; onOpenChange(open: boolean): void; found: string | null; onSaved(): void}) {
  const t = useT(common);
  const tp = useT(projectMessages);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-strong max-w-lg border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle>{t("home.engineSettings")}</DialogTitle>
          <DialogDescription>{tp("prefs.engineRoot.hint")}</DialogDescription>
        </DialogHeader>
        <EngineLocationField open={open} found={found} onSaved={() => {
          toast.success(tp("prefs.saved"));
          onSaved();
        }} />
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>{t("action.done")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What Play, Check and Ship show when the open project has no engine to run. */
export function EngineMissingDialog() {
  const t = useT(common);
  const wants = useEngineMissing((state) => state.open);
  // In the launch queue (lib/onboarding.ts): never over another question or What's new.
  const open = useQuestionTurn("engineMissing", wants) && wants;
  const setOpen = useEngineMissing((state) => state.setOpen);
  const [looking, setLooking] = useState(false);

  const lookAgain = async () => {
    setLooking(true);
    const found = await locateEngine();
    setLooking(false);
    if (found) {
      toast.success(t("engine.missing.found"));
      setOpen(false);
    } else toast.error(t("engine.missing.still"));
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="glass-strong max-w-lg border-white/10 bg-popover">
        <DialogHeader>
          <DialogTitle>{t("engine.missing.title")}</DialogTitle>
          <DialogDescription>{t("engine.missing.body")}</DialogDescription>
        </DialogHeader>
        <EngineLocationField open={open} onSaved={() => void lookAgain()} />
        <details className="group text-sm text-muted-foreground">
          <summary className="cursor-pointer select-none text-faint-foreground hover:text-muted-foreground">{t("engine.missing.other")}</summary>
          <p className="mt-1.5">{t("engine.missing.install")}</p>
          <code className="selectable mt-1 block rounded-md bg-white/[0.05] px-2 py-1 font-mono text-xs text-foreground">pnpm install</code>
        </details>
        <DialogFooter>
          <Button variant="secondary" onClick={() => setOpen(false)}>{t("action.close")}</Button>
          <Button disabled={looking} onClick={() => void lookAgain()}>{t("engine.missing.retry")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
