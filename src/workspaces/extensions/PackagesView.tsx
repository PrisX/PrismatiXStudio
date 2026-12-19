import * as React from "react";
import {errorText, showError} from "@/components/studio/error-toast";
import {Compass, Database, Download, FileKey, FileUp, Loader2, PackageOpen, RefreshCw, Search, ShieldCheck, Trash2} from "lucide-react";
import {toast} from "sonner";
import {useLocale, useT} from "@/lib/i18n";
import {commandLabel, story as storyMessages} from "@/lib/i18n/messages/story";
import {packMessages} from "@/lib/i18n/messages/packs";
import {useExtensions} from "@/lib/extensions/discover";
import {openPackData} from "@/workspaces/packs/state";
import {extensionPackages as messages} from "@/lib/i18n/messages/extension-packages";
import {nativeFiles as nativeFileMessages} from "@/lib/i18n/messages/native-files";
import {isTauri, pickFiles} from "@/lib/host/native";
import {useProject} from "@/lib/project/store";
import {appBasics} from "@/lib/i18n/messages/app";
import {PausedState} from "@/components/studio/paused-state";
import {loadRegistry, officialRegistry, packageWords, packages, type InstalledPackage, type OutdatedEntry, type RegistryLocation, type SearchResult} from "@/lib/extensions/packages";
import {Button} from "@/components/ui/button";
import {Callout, IssueLine, TextButton} from "@/components/studio/form-bits";
import {Picker, TextInput} from "@/components/studio/fields";
import {Pill, SearchInput, Segmented} from "@/components/studio/primitives";
import {cn} from "@/lib/utils";
import {InfoTip} from "@/components/studio/info-tip";
import {LockPill, RemovePackageDialog, useSourceLabel, type useInstallFlow} from "./PackageDialogs";
import {PackageDetails} from "./PackageDetails";
import {ExtensionBadges, platformLabel} from "./PackageBadges";
import {useMissingHere} from "./UserFiles";
import {OfficialPacksSection} from "./OfficialPacks";

type Tab = "installed" | "explore";

/** 共享擴充: installed packages (update, remove, verify) and the registry's Explore tab. */
export function PackagesView({installed, loading, paused = false, refresh, flow, onOpenExtension, focus}: {
  installed: InstalledPackage[];
  loading: boolean;
  /** The project is not trusted: the list was not read (lib/extensions/packages.ts loadInstalled). */
  paused?: boolean;
  refresh(): void;
  flow: ReturnType<typeof useInstallFlow>;
  onOpenExtension(manifestRel: string): void;
  /** Open this registry extension's details (a prismatix:// link); a new nonce opens it again. */
  focus?: {id: string; nonce: number};
}) {
  const t = useT(messages);
  const tc = useT(appBasics);
  const root = useProject((state) => state.root) ?? "";
  const [tab, setTab] = React.useState<Tab>("installed");
  const [registry, setRegistry] = React.useState<RegistryLocation | null>(null);
  const [registryNonce, setRegistryNonce] = React.useState(0);
  React.useEffect(() => {
    if (!root) return;
    let cancelled = false;
    // Not trusted: no registry is known, so Explore and the registry setting stay hidden (paused, not "off").
    void loadRegistry(root).then((value) => {
      if (!cancelled) setRegistry(value === "paused" ? null : value);
    });
    return () => {
      cancelled = true;
    };
  }, [root, registryNonce]);
  const hasRegistry = Boolean(registry?.url);
  const current = hasRegistry ? tab : "installed";
  React.useEffect(() => {
    if (focus) setTab("explore");
  }, [focus]);

  const pick = async () => {
    const [file] = await pickFiles({title: t("installFile"), extensions: ["pxext"], name: "PrismatiX extension"});
    if (file) void flow.request(file, file.split("/").pop() ?? file);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="hairline-b flex shrink-0 items-center gap-3 px-4 py-3">
        <PackageOpen className="size-4.5 shrink-0 text-cat-system" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium text-foreground">{t("view.title")}</h2>
          <p className="truncate text-xs text-faint-foreground">{t("dropHint")}</p>
        </div>
        {hasRegistry && (
          <Segmented<Tab>
            value={current}
            onChange={setTab}
            options={[
              {value: "installed", label: t("tab.installed"), icon: PackageOpen},
              {value: "explore", label: t("tab.explore"), icon: Compass},
            ]}
          />
        )}
        {isTauri() && <Button size="sm" variant="secondary" onClick={() => void pick()}><FileUp /> {t("installFile")}</Button>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {paused ? (
          <PausedState message={tc("restricted.packages")} className="py-12" />
        ) : current === "installed" ? (
          <Installed installed={installed} loading={loading} refresh={refresh} flow={flow} onOpenExtension={onOpenExtension}
            registry={registry} onRegistryChanged={() => setRegistryNonce((value) => value + 1)} />
        ) : (
          <Explore registry={registry!.url!} installed={installed} flow={flow} focus={focus} />
        )}
      </div>
    </div>
  );
}

function Installed({installed, loading, refresh, flow, onOpenExtension, registry, onRegistryChanged}: {
  installed: InstalledPackage[];
  loading: boolean;
  refresh(): void;
  flow: ReturnType<typeof useInstallFlow>;
  onOpenExtension(manifestRel: string): void;
  registry: RegistryLocation | null;
  onRegistryChanged(): void;
}) {
  const t = useT(messages);
  const ts = useT(storyMessages);
  const tpk = useT(packMessages);
  // Which installed packs declare data files (manifest data): their content opens as forms.
  const extensions = useExtensions();
  const withData = new Set(extensions.filter((entry) => (entry.manifest?.data?.length ?? 0) > 0).map((entry) => entry.rel));
  const root = useProject((state) => state.root) ?? "";
  const tn = useT(nativeFileMessages);
  const sourceLabel = useSourceLabel();
  const missingHere = useMissingHere();
  const [outdated, setOutdated] = React.useState<Map<string, OutdatedEntry> | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [verified, setVerified] = React.useState<{valid: boolean; problems: string[]} | null>(null);

  const guard = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    try {
      await work();
    } catch (error) {
      showError(t("failed", {message: errorText(error)}), error);
    } finally {
      setBusy(null);
    }
  };
  const checkUpdates = () => guard("outdated", async () => {
    const entries = await packages.outdated(root);
    setOutdated(new Map(entries.map((entry) => [entry.id, entry])));
  });
  const verify = () => guard("verify", async () => {
    const result = await packages.verify(root);
    const problems = [
      ...result.entries.filter((entry) => entry.status !== "ok").map((entry) => `${entry.id}: ${entry.details ?? entry.status}`),
      ...result.conflicts.map((conflict) => t("conflict", {kind: conflict.kind, id: conflict.id, with: conflict.with})),
    ];
    setVerified({valid: result.valid, problems});
    refresh();
  });
  /**
   * `to` moves the lock to a new range: the newest version when the locked
   * one leaves it out (`^0.2.1` never reaches 0.3.0, a 0.x minor may break).
   */
  const update = (item: InstalledPackage, to?: string) => {
    if (!item.source.startsWith("registry+") && !item.source.startsWith("npm:")) {
      toast(t("cannotUpdate"));
      return;
    }
    // A registry update shows the same capability prompt as an install, for
    // the version the locked (or new) range resolves to; confirming runs
    // `update`, which keeps the range unless `to` replaces it.
    if (item.source.startsWith("registry+")) {
      const range = to ?? item.range;
      void flow.request(range ? `${item.id}@${range}` : item.id, item.id, async (consent) => {
        const [result] = await packages.update(root, item.id, {...(consent === undefined ? {} : {consent}), ...(to ? {to} : {})});
        refresh();
        return result?.status === "updated" ? {id: item.id, version: result.to ?? "", previous: result.from} : null;
      });
      return;
    }
    void guard(item.id, async () => {
      await useProject.getState().saveAll();
      const [result] = await packages.update(root, item.id, to ? {to} : {});
      await useProject.getState().reload();
      if (result?.status === "updated") toast.success(t("updated", {id: item.id, version: result.to ?? ""}));
      else toast(t("noUpdate", {id: item.id}));
      refresh();
    });
  };
  const reinstall = (item: InstalledPackage) => {
    if (!item.source.startsWith("registry+") && !item.source.startsWith("npm:")) {
      toast(t("cannotUpdate"));
      return;
    }
    void guard(item.id, async () => {
      await useProject.getState().saveAll();
      await packages.update(root, item.id, {reinstall: true});
      await useProject.getState().reload();
      toast.success(t("installed", {id: item.id, version: item.version}));
      setVerified(null);
      refresh();
    });
  };
  const [removing, setRemoving] = React.useState<InstalledPackage | null>(null);
  const remove = (item: InstalledPackage) => {
    setRemoving(null);
    void guard(item.id, async () => {
      await useProject.getState().saveAll();
      await packages.remove(root, item.id);
      await useProject.getState().reload();
      toast.success(t("removed", {id: item.id}));
      refresh();
    });
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-6 py-5">
      <RemovePackageDialog id={removing?.id ?? null} onCancel={() => setRemoving(null)} onConfirm={() => removing && remove(removing)} />
      <OfficialPacksSection installed={installed} flow={flow} paused={false} onRemoved={refresh} />
      <div className="flex items-center gap-1 pt-2">
        <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("tab.installed")}</h3>
        <InfoTip label={t("view.title")}>{t("view.description")}</InfoTip>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <TextButton icon={busy === "outdated" ? Loader2 : RefreshCw} disabled={installed.length === 0 || busy !== null} onClick={() => void checkUpdates()}>{t("checkUpdates")}</TextButton>
        <TextButton icon={busy === "verify" ? Loader2 : ShieldCheck} disabled={installed.length === 0 || busy !== null} onClick={() => void verify()}>{t("verify")}</TextButton>
      </div>
      {verified && (verified.valid
        ? <Callout tone="success">{t("verified")}</Callout>
        : (
          <Callout tone="danger">
            <p>{t("verifyFailed", {count: verified.problems.length})}</p>
            <ul className="mt-1 space-y-0.5 font-mono text-xs">{verified.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          </Callout>
        ))}

      {loading && installed.length === 0 ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /></div>
      ) : installed.length === 0 ? (
        <div className="well rounded-lg px-4 py-6 text-center text-xs text-faint-foreground">{t("empty")}</div>
      ) : (
        <div className="well divide-y divide-white/[0.04] rounded-lg">
          <div className="grid grid-cols-[minmax(0,1.4fr)_6rem_minmax(0,1fr)_6.875rem_auto] gap-3 px-3 py-1.5 text-xs text-faint-foreground">
            <span>{t("col.extension")}</span><span>{t("col.version")}</span><span>{t("col.source")}</span><span>{t("col.status")}</span><span />
          </div>
          {installed.map((item) => {
            const entry = outdated?.get(item.id);
            const newer = entry?.wanted && entry.wanted !== item.version ? entry.wanted : undefined;
            const latest = entry?.latest && entry.latest !== item.version && entry.latest !== newer ? entry.latest : undefined;
            return (
              <div key={item.id} className="grid grid-cols-[minmax(0,1.4fr)_6rem_minmax(0,1fr)_6.875rem_auto] items-center gap-3 px-3 py-2">
                <button type="button" onClick={() => onOpenExtension(item.manifest)} className="min-w-0 text-left">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-mono text-xs text-foreground hover:underline">{item.id}</span>
                    {item.sides?.includes("studio") && <span title={t("list.studioBadge.hint")}><Pill>{t("list.studioBadge")}</Pill></span>}
                    {missingHere.has(item.manifest) && (
                      <span title={tn("list.missing", {count: missingHere.get(item.manifest)!})}>
                        <FileKey className="size-3 shrink-0 text-warning" strokeWidth={1.75} />
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-faint-foreground" title={[...item.commands, ...item.actions].join("\n") || undefined}>
                    {item.commands.slice(0, 3).map((name) => commandLabel(ts, name)).join(" · ")
                      || (item.actions.length > 0 ? t("list.actions", {count: item.actions.length}) : item.sides && !item.sides.includes("game") ? t("list.studioOnly") : "—")}
                  </span>
                </button>
                <span className="min-w-0">
                  <span className="block font-mono text-xs text-muted-foreground">{item.version}</span>
                  {newer && <span className="block font-mono text-xs text-blue">→ {newer}</span>}
                  {!newer && latest && <span className="block font-mono text-xs text-blue">→ {latest}</span>}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm text-muted-foreground" title={item.source}>{sourceLabel(item.source)}</span>
                  {item.range && <span className="block truncate font-mono text-xs text-faint-foreground">{t("range", {range: item.range})}</span>}
                </span>
                <span title={item.lock === "modified" ? t("lock.modified.hint") : undefined}><LockPill status={item.lock} /></span>
                <span className="flex items-center justify-end gap-0.5">
                  {busy === item.id && <Loader2 className="size-3.5 animate-spin text-faint-foreground" />}
                  {item.lock === "modified" || item.lock === "missing" ? (
                    <TextButton icon={Download} disabled={busy !== null} onClick={() => reinstall(item)}>{t("reinstall")}</TextButton>
                  ) : newer ? (
                    <TextButton icon={Download} tone="primary" disabled={busy !== null} onClick={() => update(item)}>{t("updateTo", {version: newer})}</TextButton>
                  ) : latest ? (
                    <TextButton icon={Download} tone="primary" disabled={busy !== null} onClick={() => update(item, `^${latest}`)}
                      title={t("upgradeTo.hint", {version: latest, range: item.range ?? "—"})}>{t("upgradeTo", {version: latest})}</TextButton>
                  ) : entry ? (
                    <span className="px-2 text-xs text-faint-foreground">{t("upToDate")}</span>
                  ) : (
                    <TextButton icon={RefreshCw} disabled={busy !== null} onClick={() => update(item)}>{t("update")}</TextButton>
                  )}
                  {withData.has(item.manifest) && (
                    <TextButton icon={Database} onClick={() => openPackData(item.manifest, item.id)} aria-label={tpk("data.edit")} title={tpk("data.edit")} />
                  )}
                  <TextButton icon={Trash2} tone="danger" disabled={busy !== null} onClick={() => setRemoving(item)} aria-label={t("remove")} title={t("remove")} />
                </span>
              </div>
            );
          })}
        </div>
      )}

      <RegistrySetting registry={registry} onChanged={onRegistryChanged} />
    </div>
  );
}

/**
 * Where Explore searches: the official registry unless the project names
 * another one or turns registries off (then Explore is hidden and this says
 * how to turn it back on).
 */
function RegistrySetting({registry, onChanged}: {registry: RegistryLocation | null; onChanged(): void}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  if (registry === null) return null;
  const save = async (url: string) => {
    setError(null);
    try {
      await useProject.getState().saveAll();
      await packages.setRegistry(root, url);
      await useProject.getState().reload();
      setEditing(false);
      onChanged();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };
  const fixed = registry.source === "environment";
  return (
    <div className="space-y-2 pt-2">
      {!registry.url && !editing && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Compass className="size-3.5 text-faint-foreground" strokeWidth={1.75} />
          <span>{t("explore.noRegistry")}</span>
          {!fixed && <TextButton onClick={() => void save("default")}>{t("explore.turnOn")}</TextButton>}
          {!fixed && <TextButton onClick={() => { setValue(""); setEditing(true); }}>{t("explore.setRegistry")}</TextButton>}
        </div>
      )}
      {registry.url && !editing && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-faint-foreground">
          <Compass className="size-3.5" strokeWidth={1.75} />
          <span className="font-mono">{t("explore.from", {url: registry.url})}</span>
          {registry.source === "default" && <span>{t("explore.default")}</span>}
          {fixed ? <span>{t("explore.fromEnvironment")}</span> : (
            <>
              <TextButton onClick={() => { setValue(registry.source === "default" ? "" : registry.url ?? ""); setEditing(true); }}>{t("explore.change")}</TextButton>
              {registry.source === "project" && <TextButton onClick={() => void save("default")}>{t("explore.useDefault")}</TextButton>}
              <TextButton onClick={() => void save("none")}>{t("explore.turnOff")}</TextButton>
            </>
          )}
        </div>
      )}
      {editing && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <TextInput mono value={value} live onCommit={setValue} placeholder={officialRegistry} className="flex-1" autoFocus />
            <Button size="sm" disabled={!/^https?:\/\/\S+$/u.test(value)} onClick={() => void save(value.trim())}>{t("explore.save")}</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>{t("explore.cancel")}</Button>
          </div>
          <p className="text-xs leading-snug text-faint-foreground">{t("explore.registryHint", {url: officialRegistry})}</p>
          {error && <IssueLine level="error">{error}</IssueLine>}
        </div>
      )}
      {error && !editing && <IssueLine level="error">{error}</IssueLine>}
    </div>
  );
}

type Side = "all" | "game" | "studio";
const filterPlatforms = ["win32-x64", "darwin-arm64", "darwin-x64", "linux-x64", "android-arm64", "web"] as const;

function Explore({registry, installed, flow, focus}: {
  registry: string;
  installed: InstalledPackage[];
  flow: ReturnType<typeof useInstallFlow>;
  focus?: {id: string; nonce: number};
}) {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root) ?? "";
  const [query, setQuery] = React.useState("");
  const [platform, setPlatform] = React.useState<string | undefined>(undefined);
  const [side, setSide] = React.useState<Side>("all");
  const [results, setResults] = React.useState<SearchResult[]>([]);
  const [engine, setEngine] = React.useState<string | undefined>(undefined);
  const [page, setPage] = React.useState(1);
  const [more, setMore] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [opened, setOpened] = React.useState<string | null>(focus?.id ?? null);
  const installedVersions = React.useMemo(() => new Map(installed.map((item) => [item.id, item.version])), [installed]);
  const label = platformLabel(t);

  // A prismatix:// link (or another workspace) asks for one extension.
  React.useEffect(() => {
    if (focus) setOpened(focus.id);
  }, [focus]);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      void packages.search(root, query, 1, {platform}).then((result) => {
        if (cancelled) return;
        setResults(result.results);
        setEngine(result.engine);
        setPage(1);
        setMore(result.total > result.page * result.pageSize);
      }).catch((failure: Error) => {
        if (!cancelled) setError(failure.message);
      }).finally(() => {
        if (!cancelled) setLoading(false);
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [root, query, platform, registry]);

  const loadMore = () => {
    setLoading(true);
    void packages.search(root, query, page + 1, {platform}).then((result) => {
      setResults((current) => [...current, ...result.results]);
      setPage(result.page);
      setMore(result.total > result.page * result.pageSize);
    }).catch((failure: Error) => setError(failure.message)).finally(() => setLoading(false));
  };

  if (opened) {
    return <PackageDetails id={opened} registry={registry} installedVersion={installedVersions.get(opened)}
      onBack={() => setOpened(null)} onInstall={(id) => void flow.request(id, id)} />;
  }

  // The registry API has no side filter, so it applies to the results loaded so far.
  const shown = side === "all" ? results : results.filter((result) => (result.sides ?? ["game"]).includes(side));
  return (
    <div className="mx-auto max-w-4xl space-y-4 px-6 py-5">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={query} onChange={setQuery} placeholder={t("explore.search")} className="min-w-56 flex-1" autoFocus />
        <Picker value={platform} onCommit={setPlatform} emptyLabel={t("explore.allPlatforms")} placeholder={t("explore.allPlatforms")} className="w-44"
          options={filterPlatforms.map((value) => ({value, label: label(value)}))} />
        <Segmented<Side> value={side} onChange={setSide} options={[
          {value: "all", label: t("explore.side.all")},
          {value: "game", label: t("explore.side.game")},
          {value: "studio", label: t("explore.side.studio")},
        ]} />
        {loading && <Loader2 className="size-3.5 animate-spin text-faint-foreground" />}
      </div>
      <p className="font-mono text-xs text-faint-foreground">{t("explore.from", {url: registry})}</p>
      {error && <IssueLine level="error">{error}</IssueLine>}
      {!loading && !error && results.length === 0 && (
        <div className="well flex items-center justify-center gap-2 rounded-lg px-4 py-6 text-xs text-faint-foreground"><Search className="size-3.5" />{t("explore.empty")}</div>
      )}
      {!error && results.length > 0 && shown.length === 0 && (
        <p className="text-xs text-faint-foreground">{t("explore.filteredOut", {side: t(`explore.side.${side}` as "explore.side.all")})}</p>
      )}
      <div className="grid gap-2 md:grid-cols-2">
        {shown.map((result) => {
          const have = installedVersions.get(result.id);
          return (
            <div key={result.id} role="button" tabIndex={0} onClick={() => setOpened(result.id)}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpened(result.id); } }}
              title={t("explore.details")}
              className="flex cursor-pointer gap-3 rounded-lg border border-edge bg-surface px-3 py-2.5 text-left transition-colors hover:border-edge-hover hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
              <div className={cn("flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-edge bg-surface-2")}>
                {result.icon && /^https?:/u.test(result.icon)
                  ? <img src={result.icon} alt="" className="size-full object-cover" />
                  : <PackageOpen className="size-4 text-faint-foreground" strokeWidth={1.75} />}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{packageWords(result, locale).name ?? result.id}</span>
                  <span className="font-mono text-xs text-faint-foreground">{result.latestVersion}</span>
                </div>
                <p className="truncate font-mono text-xs text-faint-foreground">{result.id}</p>
                {packageWords(result, locale).description && <p className="line-clamp-2 text-sm leading-snug text-muted-foreground">{packageWords(result, locale).description}</p>}
                <div className="pt-0.5"><ExtensionBadges result={result} engine={engine} /></div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1" onClick={(event) => event.stopPropagation()}>
                {have ? <Pill tone="success">{t("explore.installedVersion", {version: have})}</Pill>
                  : <Button size="sm" variant="secondary" onClick={() => void flow.request(result.id, result.id)}><Download /> {t("explore.install")}</Button>}
              </div>
            </div>
          );
        })}
      </div>
      {more && <TextButton onClick={loadMore} disabled={loading}>{t("explore.more")}</TextButton>}
    </div>
  );
}
