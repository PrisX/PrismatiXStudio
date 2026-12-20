import * as React from "react";
import {AlertTriangle, Blocks, Check, ChevronDown, Cpu, FileKey, FolderOpen, Globe, Loader2, PackageCheck, ShieldCheck} from "lucide-react";
import {toast} from "sonner";
import {useLocale, useT} from "@/lib/i18n";
import {placeLabel} from "@/lib/screens/ui-slots";
import {slotLocale} from "@/workspaces/screens/PlacesSection";
import {extensionPackages as messages} from "@/lib/i18n/messages/extension-packages";
import {shell} from "@/lib/host/bridge";
import {dirname, join, useProject} from "@/lib/project/store";
import {ExtensionCliError, apiRefused, packageWords, packages, sidesOf, type NativeConsent, type PackageSummary, type PackResult, type StudioSummary} from "@/lib/extensions/packages";
import {DiagnosticDetails, DiagnosticHintLine, diagnosticHeadline} from "@/components/studio/diagnostic-text";
import {studioExtensions as studioMessages} from "@/lib/i18n/messages/studio-extensions";
import {Button} from "@/components/ui/button";
import {Checkbox} from "@/components/ui/checkbox";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {Field, TextInput} from "@/components/studio/fields";
import {Callout, IssueLine} from "@/components/studio/form-bits";
import {packageIdOf} from "@/lib/packs/declarations";
import {Pill} from "@/components/studio/primitives";
import {cn} from "@/lib/utils";

const capabilities = ["runtime", "ui", "audio", "video", "animation", "persistence", "input", "render",
  "raw.mesh", "raw.texture", "raw.target", "native", "net"] as const;
/** Capabilities of the experimental drawing layer (`@prisx/prismatix-runtime/raw`). */
const experimentalCapabilities = new Set(["raw.mesh", "raw.texture", "raw.target"]);

/** An origin as a person reads it: its host, and the port when it is not the usual one. */
function originHost(origin: string): string {
  try {
    const url = new URL(origin);
    return url.host;
  } catch {
    return origin;
  }
}
type Capability = (typeof capabilities)[number];
const nativePlatforms = ["win32-x64", "linux-x64", "darwin-x64", "darwin-arm64"] as const;
type NativePlatform = (typeof nativePlatforms)[number];
const ownerPattern = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/u;
const namePattern = /^[a-z0-9][a-z0-9._-]{0,63}$/u;

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** A lock `source` in words: registry host, file name, npm package or URL host. */
export function useSourceLabel() {
  const t = useT(messages);
  return React.useCallback((source: string) => {
    if (source.startsWith("registry+")) return t("source.registry", {host: hostOf(source.slice(9))});
    if (source.startsWith("file:")) return t("source.file", {name: source.slice(5).split("/").pop() ?? source});
    if (source.startsWith("npm:")) return t("source.npm", {name: source.slice(4)});
    return t("source.url", {host: hostOf(source)});
  }, [t]);
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * What confirming does: `extension add --yes` by default, or an update.
 * `consent` is set when the user accepted a package's native libraries.
 */
type Apply = (consent?: NativeConsent) => Promise<{id: string; version: string; previous?: string} | null>;

type InstallState =
  | {phase: "idle"}
  | {phase: "inspecting"; label: string}
  | {phase: "confirm"; source: string; summary: PackageSummary; apply?: Apply}
  | {phase: "installing"; source: string; summary: PackageSummary}
  | {phase: "error"; label: string; error: unknown};

/**
 * Install flow: `extension inspect` checks the package (download, SHA-256,
 * archive, manifest, engine range, conflicts) without installing, the dialog
 * shows what it may do, and `extension add --yes` installs it. A package with
 * native libraries also needs the user's explicit consent and platforms,
 * which become `--allow-native --platform <list>`.
 */
export function useInstallFlow(onInstalled: () => void) {
  const root = useProject((state) => state.root) ?? "";
  const [state, setState] = React.useState<InstallState>({phase: "idle"});
  const t = useT(messages);
  /** `words`: the package's name and line in the interface language when the caller has them (an official pack's pxext.json). */
  const request = React.useCallback(async (source: string, label: string, apply?: Apply, words?: {displayName?: string; description?: string}) => {
    if (!root) return;
    setState({phase: "inspecting", label});
    try {
      const inspected = await packages.inspect(root, source);
      // The package's own words per language win; the caller's are for a package that has none.
      const summary = inspected.displayNames || inspected.descriptions ? inspected
        : {...inspected, ...(words?.displayName ? {displayName: words.displayName} : {}), ...(words?.description ? {description: words.description} : {})};
      setState({phase: "confirm", source, summary, ...(apply ? {apply} : {})});
    } catch (error) {
      setState({phase: "error", label, error});
    }
  }, [root]);
  const confirm = React.useCallback(async (consent?: NativeConsent) => {
    if (state.phase !== "confirm") return;
    // Native code installs only with the consent the dialog collected.
    if (state.summary.native !== undefined && consent === undefined) return;
    setState({phase: "installing", source: state.source, summary: state.summary});
    try {
      const store = useProject.getState();
      await store.saveAll();
      const result = state.apply ? await state.apply(consent) : await packages.add(root, state.source, consent);
      await store.reload();
      if (result === null) toast(t("noUpdate", {id: state.summary.id}));
      else toast.success(result.previous ? t("updated", {id: result.id, version: result.version}) : t("installed", {id: result.id, version: result.version}));
      setState({phase: "idle"});
      onInstalled();
    } catch (error) {
      setState({phase: "error", label: state.summary.id, error});
    }
  }, [state, root, t, onInstalled]);
  const close = React.useCallback(() => setState({phase: "idle"}), []);
  return {state, request, confirm, close};
}

/**
 * A failed extension command: what is wrong, what to do, and the CLI's
 * details one click away (every CLI record has a hint, so the hint is not
 * the whole story).
 */
function CliIssue({error}: {error: unknown}) {
  const record = error instanceof ExtensionCliError ? error.records.find((item) => item.severity === "error") : undefined;
  if (!record) return <IssueLine level="error">{error instanceof Error ? error.message : String(error)}</IssueLine>;
  return (
    <div className="space-y-0.5">
      <IssueLine level="error">{diagnosticHeadline(record)}</IssueLine>
      <DiagnosticHintLine record={record} className="pl-[1.125rem]" />
      <DiagnosticDetails record={record} className="pl-[1.125rem]" />
    </div>
  );
}

export function InstallDialog({flow}: {flow: ReturnType<typeof useInstallFlow>}) {
  const t = useT(messages);
  const {state} = flow;
  const open = state.phase !== "idle";
  const summary = state.phase === "confirm" || state.phase === "installing" ? state.summary : null;
  const native = summary?.native;
  // Native libraries: which platforms to fetch (this computer's by default)
  // and an explicit acknowledgement, both reset for every package shown.
  const [platforms, setPlatforms] = React.useState<string[]>([]);
  const [accepted, setAccepted] = React.useState(false);
  React.useEffect(() => {
    setPlatforms(native?.installing ?? []);
    setAccepted(false);
  }, [native]);
  const nativeReady = native === undefined || (accepted && platforms.length > 0);
  const blocked = summary !== null && (!summary.compatible || apiRefused(summary.api) || summary.conflicts.length > 0 || !nativeReady);
  const sides = summary ? sidesOf(summary) : [];
  const studioOnly = summary !== null && !sides.includes("game");
  const update = summary?.installed !== undefined;
  const locale = useLocale((state) => state.locale);
  const words = summary ? packageWords(summary, locale) : {};
  const togglePlatform = (platform: string, on: boolean) =>
    setPlatforms((current) => on ? [...new Set([...current, platform])] : current.filter((item) => item !== platform));
  return (
    <Dialog open={open} onOpenChange={(next) => !next && state.phase !== "installing" && flow.close()}>
      <DialogContent className="glass-strong max-h-[86vh] max-w-lg grid-rows-[auto_minmax(0,1fr)_auto] border-white/10">
        <DialogHeader>
          <DialogTitle className="text-base">{update ? t("install.titleUpdate") : t("install.title")}</DialogTitle>
          {summary ? (
            <DialogDescription className="text-sm">
              <span className="font-mono text-foreground">{summary.id}</span> {summary.version}
              {summary.author && <> · {t("install.by", {author: summary.author})}</>}
            </DialogDescription>
          ) : (
            <DialogDescription className="text-sm">{state.phase === "inspecting" || state.phase === "error" ? state.label : ""}</DialogDescription>
          )}
        </DialogHeader>

        {/* A long summary (native code, files to supply, a Studio side) scrolls; the buttons stay. */}
        <div className="-mx-6 min-h-0 space-y-4 overflow-y-auto px-6">

        {state.phase === "inspecting" && (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {t("inspecting", {name: state.label})}
          </div>
        )}
        {state.phase === "error" && <CliIssue error={state.error} />}

        {summary && (
          <div className="space-y-3">
            {(words.name || words.description) && (
              <div className="space-y-0.5">
                {words.name && <p className="text-sm font-medium text-foreground">{words.name}</p>}
                {words.description && <p className="text-sm leading-relaxed text-muted-foreground">{words.description}</p>}
              </div>
            )}
            <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              <dt className="text-faint-foreground">{t("install.source")}</dt>
              <dd className="truncate font-mono text-xs leading-5 text-muted-foreground" title={summary.source}>{summary.source}</dd>
              <dt className="text-faint-foreground">{t("install.size")}</dt>
              <dd className="truncate font-mono text-xs leading-5 text-muted-foreground" title={summary.sha256}>{formatSize(summary.size)} · SHA-256 {summary.sha256.slice(0, 16)}…</dd>
              {summary.license && <>
                <dt className="text-faint-foreground">{t("install.license")}</dt>
                <dd className="text-muted-foreground">{summary.license}</dd>
              </>}
            </dl>

            {studioOnly ? (
              <Callout>{t("studio.only")}</Callout>
            ) : (
            <div className="well rounded-lg px-3 py-2.5">
              <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
                <ShieldCheck className="size-3.5 text-faint-foreground" strokeWidth={1.75} /> {t("install.capabilities")}
              </p>
              {summary.capabilities.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("install.noCapabilities")}</p>
              ) : (
                <ul className="space-y-1">
                  {summary.capabilities.map((capability) => (
                    <li key={capability} className="flex items-baseline gap-2 text-sm" title={capability}>
                      <span className={cn("size-1.5 shrink-0 translate-y-[-1px] rounded-full", capability === "native" || capability === "net" ? "bg-danger" : "bg-cat-system")} />
                      <span className={capability === "native" ? "text-danger" : "text-muted-foreground"}>
                        {(capabilities as readonly string[]).includes(capability) ? t(`cap.${capability as Capability}`) : capability}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {summary.netOrigins && summary.netOrigins.length > 0 && (
                <div className="mt-2" data-testid="install-net">
                  <p className="flex items-center gap-1.5 text-sm text-foreground"><Globe className="size-3.5 text-faint-foreground" strokeWidth={1.75} />{t("install.net")}</p>
                  <ul className="mt-1 flex flex-wrap gap-1">
                    {summary.netOrigins.map((origin) => (
                      <li key={origin} title={origin} className="rounded-[5px] border border-edge bg-surface px-1.5 text-sm text-muted-foreground">{originHost(origin)}</li>
                    ))}
                  </ul>
                  <p className="mt-1 text-xs text-faint-foreground">{t("install.netHint")}</p>
                </div>
              )}
              {summary.experimental && summary.experimental.length > 0 ? (
                <ExperimentalUses uses={summary.experimental} />
              ) : summary.capabilities.some((capability) => experimentalCapabilities.has(capability)) && (
                <IssueLine level="warning">{t("install.experimental")}</IssueLine>
              )}
              {summary.slots && summary.slots.length > 0 && (
                <p className="mt-2 text-sm text-muted-foreground" data-testid="install-slots">
                  {t("install.slots", {places: summary.slots.map((slot) => placeLabel(slot, slotLocale(locale))).join(t("install.listSeparator"))})}
                </p>
              )}
              <p className="mt-2 text-xs text-faint-foreground" title={[...summary.commands, ...summary.actions].join("\n") || undefined}>
                {t("install.adds", {commands: summary.commands.length, actions: summary.actions.length})}
                {summary.commands.length + summary.actions.length > 0 && <span className="underline decoration-dotted underline-offset-2"> · {t("install.addsHint")}</span>}
              </p>
            </div>
            )}
            {summary.studio && <StudioSideSummary studio={summary.studio} />}

            {/* "Fits" would contradict an API line this engine refuses, said just below. */}
            {!(summary.compatible && apiRefused(summary.api)) && (
              <p className={cn("text-xs", summary.compatible ? "text-faint-foreground" : "text-danger")} title={t("install.engine", {range: summary.requiredEngineVersion, engine: summary.engineVersion})}>
                {summary.compatible ? t("install.engineFits") : t("install.engine", {range: summary.requiredEngineVersion, engine: summary.engineVersion})}
              </p>
            )}
            {!summary.compatible && <IssueLine level="error">{t("install.incompatible")}</IssueLine>}
            {summary.api && apiRefused(summary.api) && <IssueLine level="error">{t(`install.api.${summary.api.status as "tooNew"}`)}</IssueLine>}
            {summary.api?.status === "unspecified" && <p className="text-xs text-faint-foreground">{t("install.api.unspecified")}</p>}
            {summary.conflicts.length > 0 && (
              <Callout tone="danger">
                <p>{t("install.conflicts")}</p>
                <ul className="mt-1 text-sm">
                  {summary.conflicts.map((conflict) => (
                    <li key={`${conflict.kind}-${conflict.id}-${conflict.with}`} title={conflict.with}>
                      {t("install.conflictLine", {kind: t(`install.conflict.${conflict.kind}`), id: conflict.id, pack: packageIdOf(conflict.with) ?? conflict.with})}
                    </li>
                  ))}
                </ul>
              </Callout>
            )}
            {native && (
              <Callout tone="danger" icon={Cpu}>
                <p className="font-medium text-foreground">{t("native.title")}</p>
                <p className="mt-1 leading-relaxed">{t("native.warning")}</p>
                <dl className="mt-2 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1">
                  <dt className="text-faint-foreground">{t("native.services")}</dt>
                  <dd className="font-mono text-xs leading-5 text-muted-foreground">{native.services.join(", ")}</dd>
                  <dt className="text-faint-foreground">{t("native.key")}</dt>
                  <dd className="truncate font-mono text-xs leading-5 text-muted-foreground" title={native.keyFingerprint}>
                    {native.keyFingerprint ? `SHA-256 ${native.keyFingerprint.slice(0, 16)}…` : t("native.unsigned")}
                  </dd>
                  <dt className="pt-0.5 text-faint-foreground">{t("native.platforms")}</dt>
                  <dd className="flex flex-wrap gap-x-3 gap-y-1.5 pt-0.5">
                    {native.platforms.map((platform) => (
                      <label key={platform} className="flex items-center gap-1.5 text-sm text-muted-foreground">
                        <Checkbox checked={platforms.includes(platform)} disabled={state.phase === "installing"}
                          onCheckedChange={(value) => togglePlatform(platform, value === true)} />
                        {(nativePlatforms as readonly string[]).includes(platform) ? t(`platform.${platform as NativePlatform}`) : platform}
                      </label>
                    ))}
                  </dd>
                </dl>
                {native.installing.length === 0 && <p className="mt-1.5 text-sm">{t("native.notThisComputer")}</p>}
                {native.userFiles && native.userFiles.length > 0 && (
                  <div className="mt-2.5">
                    <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                      <FileKey className="size-3.5" strokeWidth={1.75} /> {t("native.userFiles")}
                    </p>
                    <p className="mt-1 text-sm leading-relaxed">{t("native.userFilesNote")}</p>
                    <ul className="mt-1.5 space-y-1.5">
                      {native.userFiles.map((file) => (
                        <li key={`${file.platform}/${file.name}`}
                          className={cn("text-sm", !platforms.includes(file.platform) && "opacity-60")}>
                          <span className="font-mono text-foreground">{file.name}</span>
                          <span className="text-faint-foreground"> · {(nativePlatforms as readonly string[]).includes(file.platform)
                            ? t(`platform.${file.platform as NativePlatform}`) : file.platform}</span>
                          <span className="block font-mono text-faint-foreground">NativeUserFiles/{file.platform}/{file.name}</span>
                          {file.hint && <span className="block leading-relaxed text-muted-foreground">{file.hint}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {native.previousKey && (
                  <p className="mt-1.5 text-sm font-medium">{t("native.keyChanged", {key: native.previousKey.slice(0, 16)})}</p>
                )}
                <label className="mt-2.5 flex items-start gap-2 text-sm text-foreground">
                  <Checkbox className="mt-px" checked={accepted} disabled={state.phase === "installing"}
                    onCheckedChange={(value) => setAccepted(value === true)} />
                  <span>{t("native.consent")}</span>
                </label>
              </Callout>
            )}
            {summary.yanked && <IssueLine level="warning">{t("install.yanked", {reason: summary.yanked})}</IssueLine>}
            {summary.installed && <p className="text-sm text-muted-foreground">{t("install.replaces", {version: summary.installed.version})}</p>}
            <p className="text-xs leading-relaxed text-faint-foreground">{native ? t("install.safeNative") : studioOnly ? t("install.safeStudio") : t("install.safe")}</p>
          </div>
        )}

        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" disabled={state.phase === "installing"} onClick={flow.close}>{t("install.cancel")}</Button>
          {summary && (
            <Button size="sm" variant={native ? "destructive" : "default"} disabled={blocked || state.phase === "installing"}
              onClick={() => void flow.confirm(native ? {platforms} : undefined)}>
              {state.phase === "installing" ? <Loader2 className="animate-spin" /> : <PackageCheck />}
              {update ? t("install.confirmUpdate") : t("install.confirm")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * 匯出擴充: `prismatix extension pack <manifest> [--owner]`. The first export
 * asks for the registry owner (it creates pxext.json); later ones pack directly.
 */
export function ExportDialog({open, onOpenChange, manifestPath, manifestRel, extensionId}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  manifestPath: string;
  manifestRel: string;
  extensionId: string;
}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const metadataPath = join(dirname(manifestPath), "pxext.json");
  const hasMetadata = useProject((state) => state.files.some((file) => file.path === metadataPath));
  const [owner, setOwner] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<unknown>(null);
  const [result, setResult] = React.useState<PackResult | null>(null);
  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setResult(null);
    setBusy(false);
  }, [open]);
  const validName = namePattern.test(extensionId);
  const validOwner = hasMetadata || ownerPattern.test(owner);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await useProject.getState().saveAll();
      const packed = await packages.pack(root, manifestRel, hasMetadata ? undefined : owner);
      setResult(packed);
      if (packed.created.length > 0) await useProject.getState().refreshFiles();
      toast.success(t("export.done", {name: packed.file.split(/[\\/]/u).pop() ?? packed.file}));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="glass-strong max-w-lg border-white/10">
        <DialogHeader>
          <DialogTitle className="text-base">{t("export.title")}</DialogTitle>
          <DialogDescription className="text-sm">{t("export.description", {id: extensionId})}</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="space-y-3">
            <div className="well space-y-1 rounded-lg px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Check className="size-3.5 text-success" /> {result.id}@{result.version}
              </p>
              <p className="truncate font-mono text-xs text-muted-foreground" title={result.file}>{result.file}</p>
              <p className="font-mono text-xs text-faint-foreground">{t("export.files", {count: result.files.length, size: formatSize(result.size)})} · SHA-256 {result.sha256.slice(0, 16)}…</p>
            </div>
            {result.warnings.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs text-faint-foreground">{t("export.warnings")}</p>
                {result.warnings.map((warning) => (
                  <IssueLine key={`${warning.code}-${warning.message}`} level="warning">
                    <span className="font-mono">{warning.code}</span> {warning.message}
                  </IssueLine>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {!validName && <IssueLine level="error">{t("export.name.invalid")}</IssueLine>}
            {!hasMetadata && validName && (
              <>
                <Field label={t("export.owner")} hint={t("export.owner.hint", {owner: owner || "owner", name: extensionId})}>
                  <TextInput mono value={owner} live onCommit={(value) => setOwner(value.trim())} placeholder="your-name" autoFocus />
                </Field>
                {owner.length > 0 && !validOwner && <IssueLine level="error">{t("export.owner.invalid")}</IssueLine>}
                <Callout>{t("export.firstTime")}</Callout>
              </>
            )}
            {hasMetadata && <p className="font-mono text-xs text-faint-foreground">{metadataPath.slice(root.length + 1)}</p>}
            {error !== null && <CliIssue error={error} />}
          </div>
        )}
        <DialogFooter>
          {result ? (
            <>
              <Button variant="ghost" size="sm" onClick={() => void shell.reveal(result.file)}><FolderOpen /> {t("export.reveal")}</Button>
              <Button size="sm" onClick={() => onOpenChange(false)}>{t("export.close")}</Button>
            </>
          ) : (
            <>
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>{t("install.cancel")}</Button>
              <Button size="sm" disabled={!validName || !validOwner || busy} onClick={() => void run()}>
                {busy ? <Loader2 className="animate-spin" /> : null} {busy ? t("export.running") : t("export.run")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The Studio side a package brings: what it may touch and what it adds to Studio. */
/** The experimental runtime members a package uses: how many in plain words, which ones behind a toggle. */
function ExperimentalUses({uses}: {uses: {member: string; path: string; line?: number}[]}) {
  const t = useT(messages);
  const [open, setOpen] = React.useState(false);
  const members = [...new Set(uses.map((use) => use.member))];
  return (
    <div className="mt-2" data-testid="install-experimental">
      <IssueLine level="warning">
        {t("install.experimentalUses", {count: members.length})}{" "}
        <button type="button" className="inline-flex items-center gap-0.5 text-foreground underline decoration-dotted underline-offset-2" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t("install.experimental.hide") : t("install.experimental.show")}
          <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} />
        </button>
      </IssueLine>
      {open && (
        <ul className="mt-1 space-y-0.5 pl-5">
          {members.map((member) => {
            const where = uses.filter((use) => use.member === member).map((use) => `${use.path}${use.line ? `:${use.line}` : ""}`);
            return <li key={member} className="truncate font-mono text-xs leading-5 text-muted-foreground" title={where.join("\n")}>{member}</li>;
          })}
        </ul>
      )}
    </div>
  );
}

function StudioSideSummary({studio}: {studio: StudioSummary}) {
  const t = useT(messages);
  const ts = useT(studioMessages);
  const contributes = studio.contributes ?? {assetTypes: [], inspectors: [], parameterOptions: []};
  const rows = [
    {label: ts("contrib.assetTypes"), names: (contributes.assetTypes ?? []).map((item) => item.displayName || item.id)},
    // An inspector is named by the asset type it inspects (its name, not its id).
    {label: ts("contrib.inspectors"), names: (contributes.inspectors ?? []).map((item) => (contributes.assetTypes ?? []).find((type) => type.id === item.assetType)?.displayName || item.assetType)},
    {label: ts("contrib.parameterOptions"), names: (contributes.parameterOptions ?? []).map((item) => item.displayName || item.id)},
    {label: ts("contrib.importers"), names: (contributes.importers ?? []).map((item) => item.displayName || item.id)},
  ].filter((row) => row.names.length > 0);
  const permissions = studio.permissions ?? [];
  return (
    <div className="well rounded-lg px-3 py-2.5" data-testid="install-studio-side">
      <p className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
        <Blocks className="size-3.5 text-faint-foreground" strokeWidth={1.75} /> {t("studio.title")}
        <span className="ml-auto font-mono text-xs font-normal text-faint-foreground">Studio {studio.requiredStudioVersion}</span>
      </p>
      {permissions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("studio.noPermissions")}</p>
      ) : (
        <ul className="space-y-1">
          {permissions.map((permission) => (
            // In words; the permission's own name is its tooltip.
            <li key={permission} className="flex items-baseline gap-2 text-sm" title={permission}>
              <span className="size-1.5 shrink-0 translate-y-[-1px] rounded-full bg-cat-system" />
              <span className="text-muted-foreground">
                {permission === "project.read" || permission === "project.write" ? ts(`perm.${permission}`) : permission}
              </span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 0 && (
        <dl className="mt-2 grid grid-cols-[5.25rem_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-sm">
          {rows.map((row) => (
            <div key={row.label} className="contents">
              <dt className="text-faint-foreground">{row.label}</dt>
              <dd className="truncate text-muted-foreground" title={row.names.join(", ")}>{row.names.join(", ")}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-2 text-xs leading-relaxed text-faint-foreground">{t("studio.consentNote")}</p>
    </div>
  );
}

export function LockPill({status}: {status: string}) {
  const t = useT(messages);
  if (status === "ok") return <Pill tone="success"><Check className="size-3" />{t("lock.ok")}</Pill>;
  const key = (["modified", "missing", "unregistered", "unlocked"] as const).find((item) => item === status) ?? "modified";
  return <Pill tone={key === "unregistered" || key === "unlocked" ? "warning" : "danger"}><AlertTriangle className="size-3" />{t(`lock.${key}`)}</Pill>;
}

/** The question before removing an installed package (its card or its row): the Studio's own dialog, never the browser's. */
export function RemovePackageDialog({id, onCancel, onConfirm}: {id: string | null; onCancel(): void; onConfirm(id: string): void}) {
  const t = useT(messages);
  return (
    <AlertDialog open={id !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent className="glass-strong max-w-md border-white/10 bg-popover" data-testid="remove-package-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("removeTitle", {id: id ?? ""})}</AlertDialogTitle>
          <AlertDialogDescription>{t("removeBody")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("install.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => id && onConfirm(id)}>{t("remove")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
