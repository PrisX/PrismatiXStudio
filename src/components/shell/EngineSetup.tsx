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
import {checkEngineMatch, expectedEngine, shortCommit, useEngineMatch, type EngineIdentity} from "@/lib/engine-match";
import {InfoTip} from "@/components/studio/info-tip";
import {useProject} from "@/lib/project/store";
import {codeRuns} from "@/lib/project/trust";
import {keepProjectEngine, moveProjectEngine, packageSettingsLine, useProjectEngine} from "@/lib/project/upkeep";
import {BridgeError} from "@/lib/host/bridge";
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
      // Another engine location: is it the engine this Studio was built for? (lib/engine-match.ts)
      await checkEngineMatch();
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

/** One engine as the mismatch dialog names it: version and commit, then where it is. */
function EngineLine({label, version, commit, location}: {label: string; version: string | null; commit: string | null; location?: string}) {
  const t = useT(common);
  return (
    <div className="min-w-0">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="text-base text-foreground">
        {version ?? t("engine.mismatch.unknownVersion")}
        {commit && <span className="ml-2 font-mono text-sm text-muted-foreground">{commit}</span>}
      </div>
      {location && <div className="selectable mt-0.5 font-mono text-xs break-all text-faint-foreground">{location}</div>}
    </div>
  );
}

/**
 * The one dialog for an engine that is not the one this Studio was built for
 * (lib/engine-match.ts): which engine was found and where, what is needed,
 * and the way out. Check, Play and Ship wait behind it.
 */
export function EngineMismatchDialog() {
  const t = useT(common);
  const wants = useEngineMatch((state) => state.open);
  const open = useQuestionTurn("engineMismatch", wants) && wants;
  const setOpen = useEngineMatch((state) => state.setOpen);
  const found = useEngineMatch((state) => state.found);
  const bundled = useEngineMatch((state) => state.bundled);
  const differences = useEngineMatch((state) => state.differences);
  const [busy, setBusy] = useState(false);
  // The hold lifted (a matching engine now): the open project's checks run again.
  useEffect(() => {
    let held = useEngineMatch.getState().status === "mismatch";
    return useEngineMatch.subscribe((state) => {
      if (state.status === "mismatch") held = true;
      else if (state.status === "match" && held) {
        held = false;
        if (useProject.getState().root && codeRuns()) void useProject.getState().validate();
      }
    });
  }, []);
  const bundledMatches = bundled !== null && found?.location !== bundled.location;

  const settle = async (change: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await change();
      const matches = await checkEngineMatch();
      await locateEngine();
      if (matches) {
        toast.success(t("engine.mismatch.fixed"));
        setOpen(false);
      } else toast.error(t("engine.mismatch.still"));
    } catch (error) {
      showError(errorText(error), error);
    } finally {
      setBusy(false);
    }
  };

  const shown = (engine: EngineIdentity | null) => engine ?? {version: null, commit: null, location: ""};
  const engine = shown(found);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="glass-strong max-w-lg border-white/10 bg-popover">
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>{t("engine.mismatch.title")}</DialogTitle>
            <InfoTip label={t("engine.mismatch.why")}>
              <ul className="list-disc pl-4">
                {differences.map((difference) => <li key={difference}>{t(`engine.mismatch.diff.${difference}` as const)}</li>)}
              </ul>
            </InfoTip>
          </div>
          <DialogDescription>{t("engine.mismatch.body")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <EngineLine label={t("engine.mismatch.found")} version={engine.version} commit={shortCommit(engine.commit)} location={engine.location} />
          <EngineLine label={t("engine.mismatch.expected")} version={expectedEngine.version} commit={shortCommit(expectedEngine.commit)} />
        </div>
        {bundled === null && <p className="text-sm text-muted-foreground">{t("engine.mismatch.dev")}</p>}
        {/* Without a folder picker (a browser session): the folder is typed. */}
        {!isTauri() && <EngineLocationField open={open} onSaved={() => void settle(async () => {})} />}
        <DialogFooter>
          <Button variant="secondary" onClick={() => setOpen(false)}>{t("action.close")}</Button>
          {isTauri() && (
            <Button variant={bundledMatches ? "secondary" : "default"} disabled={busy} onClick={() => void settle(async () => {
              const picked = await pickFolder(t("engine.mismatch.choose"));
              if (picked) await writePreferences({engineRoot: picked});
            })}>
              {t("engine.mismatch.choose")}
            </Button>
          )}
          {bundledMatches && (
            <Button disabled={busy} onClick={() => void settle(() => writePreferences({engineRoot: null}))}>{t("engine.mismatch.useBundled")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The project names another engine version than the one this Studio carries
 * (lib/project/upkeep.ts; a Studio update, or a project from another
 * computer): the two versions, as the mismatch dialog shows engines, and the
 * choice. Keeping it is remembered for that pair of versions.
 */
export function ProjectEngineDialog() {
  const t = useT(common);
  const root = useProject((state) => state.root);
  const plan = useProjectEngine((state) => (state.root === root ? state.plan : null));
  const busy = useProjectEngine((state) => state.busy);
  const wants = plan !== null;
  const open = useQuestionTurn("projectEngine", wants) && wants;
  if (!plan) return null;

  const move = async () => {
    try {
      const {version} = await moveProjectEngine();
      toast.success(t("engine.project.moved", {version: version ?? ""}));
    } catch (error) {
      // A project with its own .npmrc: the Studio does not run npm there (bridge `package-settings`).
      showError(error instanceof BridgeError && error.code === "package-settings" ? packageSettingsLine(error) : t("engine.project.failed"), error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && void keepProjectEngine()}>
      <DialogContent className="glass-strong max-w-lg border-white/10 bg-popover">
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>{t("engine.project.title")}</DialogTitle>
            <InfoTip label={t("engine.project.what")}>{t("engine.project.whatBody")}</InfoTip>
          </div>
          <DialogDescription>{t("engine.project.body")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <EngineLine label={t("engine.project.found")} version={plan.projectVersion} commit={null} />
          <EngineLine label={t("engine.project.studio")} version={plan.studioVersion} commit={null} />
        </div>
        <DialogFooter>
          <Button variant="secondary" disabled={busy} onClick={() => void keepProjectEngine()}>
            {t("engine.project.keep", {version: plan.projectVersion ?? t("engine.mismatch.unknownVersion")})}
          </Button>
          <Button disabled={busy} onClick={() => void move()}>{t("engine.project.move", {version: plan.studioVersion ?? ""})}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
