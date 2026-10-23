import * as React from "react";
import {Compass, Download, FileUp, Loader2, PackageOpen, RefreshCw, Search, ShieldCheck, Trash2} from "lucide-react";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {extensionPackages as messages} from "@/lib/i18n/messages/extension-packages";
import {isTauri, pickFiles} from "@/lib/host/native";
import {useProject} from "@/lib/project/store";
import {packages, type InstalledPackage, type OutdatedEntry, type SearchResult} from "@/lib/extensions/packages";
import {Button} from "@/components/ui/button";
import {Callout, IssueLine, TextButton} from "@/components/studio/form-bits";
import {TextInput} from "@/components/studio/fields";
import {Pill, SearchInput, Segmented} from "@/components/studio/primitives";
import {cn} from "@/lib/utils";
import {LockPill, useSourceLabel, type useInstallFlow} from "./PackageDialogs";

type Tab = "installed" | "explore";

/** 共享擴充: installed packages (update, remove, verify) and the registry's Explore tab. */
export function PackagesView({installed, loading, refresh, flow, onOpenExtension}: {
  installed: InstalledPackage[];
  loading: boolean;
  refresh(): void;
  flow: ReturnType<typeof useInstallFlow>;
  onOpenExtension(manifestRel: string): void;
}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const [tab, setTab] = React.useState<Tab>("installed");
  const [registry, setRegistry] = React.useState<{url: string | null; source: string | null} | null>(null);
  const [registryNonce, setRegistryNonce] = React.useState(0);
  React.useEffect(() => {
    if (!root) return;
    let cancelled = false;
    void packages.registry(root).then((value) => {
      if (!cancelled) setRegistry(value);
    }).catch(() => {
      if (!cancelled) setRegistry({url: null, source: null});
    });
    return () => {
      cancelled = true;
    };
  }, [root, registryNonce]);
  const hasRegistry = Boolean(registry?.url);
  const current = hasRegistry ? tab : "installed";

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
          <p className="truncate text-2xs text-faint-foreground">{t("dropHint")}</p>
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
        {current === "installed" ? (
          <Installed installed={installed} loading={loading} refresh={refresh} flow={flow} onOpenExtension={onOpenExtension}
            registry={registry} onRegistryChanged={() => setRegistryNonce((value) => value + 1)} />
        ) : (
          <Explore registry={registry!.url!} fromEnvironment={registry?.source === "environment"} installed={installed} flow={flow}
            onChangeRegistry={() => setTab("installed")} />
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
  registry: {url: string | null; source: string | null} | null;
  onRegistryChanged(): void;
}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const sourceLabel = useSourceLabel();
  const [outdated, setOutdated] = React.useState<Map<string, OutdatedEntry> | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [verified, setVerified] = React.useState<{valid: boolean; problems: string[]} | null>(null);

  const guard = async (key: string, work: () => Promise<void>) => {
    setBusy(key);
    try {
      await work();
    } catch (error) {
      toast.error(t("failed", {message: (error as Error).message}));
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
  const update = (item: InstalledPackage) => {
    if (!item.source.startsWith("registry+") && !item.source.startsWith("npm:")) {
      toast(t("cannotUpdate"));
      return;
    }
    // A registry update shows the same capability prompt as an install, for
    // the version the locked range resolves to; confirming runs `update`,
    // which keeps the range.
    if (item.source.startsWith("registry+")) {
      void flow.request(item.range ? `${item.id}@${item.range}` : item.id, item.id, async (consent) => {
        const [result] = await packages.update(root, item.id, consent === undefined ? {} : {consent});
        refresh();
        return result?.status === "updated" ? {id: item.id, version: result.to ?? "", previous: result.from} : null;
      });
      return;
    }
    void guard(item.id, async () => {
      await useProject.getState().saveAll();
      const [result] = await packages.update(root, item.id);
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
  const remove = (item: InstalledPackage) => {
    if (!window.confirm(t("removeConfirm", {id: item.id}))) return;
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
      <p className="text-xs leading-relaxed text-muted-foreground">{t("view.description")}</p>
      <div className="flex flex-wrap items-center gap-1">
        <TextButton icon={busy === "outdated" ? Loader2 : RefreshCw} disabled={installed.length === 0 || busy !== null} onClick={() => void checkUpdates()}>{t("checkUpdates")}</TextButton>
        <TextButton icon={busy === "verify" ? Loader2 : ShieldCheck} disabled={installed.length === 0 || busy !== null} onClick={() => void verify()}>{t("verify")}</TextButton>
      </div>
      {verified && (verified.valid
        ? <Callout tone="success">{t("verified")}</Callout>
        : (
          <Callout tone="danger">
            <p>{t("verifyFailed", {count: verified.problems.length})}</p>
            <ul className="mt-1 space-y-0.5 font-mono text-2xs">{verified.problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
          </Callout>
        ))}

      {loading && installed.length === 0 ? (
        <div className="flex items-center gap-2 py-6 text-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /></div>
      ) : installed.length === 0 ? (
        <div className="well rounded-lg px-4 py-6 text-center text-xs text-faint-foreground">{t("empty")}</div>
      ) : (
        <div className="well divide-y divide-white/[0.04] rounded-lg">
          <div className="grid grid-cols-[minmax(0,1.4fr)_96px_minmax(0,1fr)_110px_auto] gap-3 px-3 py-1.5 text-2xs text-faint-foreground">
            <span>{t("col.extension")}</span><span>{t("col.version")}</span><span>{t("col.source")}</span><span>{t("col.status")}</span><span />
          </div>
          {installed.map((item) => {
            const entry = outdated?.get(item.id);
            const newer = entry?.wanted && entry.wanted !== item.version ? entry.wanted : undefined;
            const latest = entry?.latest && entry.latest !== item.version && entry.latest !== newer ? entry.latest : undefined;
            return (
              <div key={item.id} className="grid grid-cols-[minmax(0,1.4fr)_96px_minmax(0,1fr)_110px_auto] items-center gap-3 px-3 py-2">
                <button type="button" onClick={() => onOpenExtension(item.manifest)} className="min-w-0 text-left">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-mono text-xs text-foreground hover:underline">{item.id}</span>
                    {item.sides?.includes("studio") && <span title={t("list.studioBadge.hint")}><Pill>{t("list.studioBadge")}</Pill></span>}
                  </span>
                  <span className="block truncate text-2xs text-faint-foreground">
                    {[...item.commands, ...item.actions].slice(0, 3).join(" · ") || (item.sides && !item.sides.includes("game") ? t("list.studioOnly") : "—")}
                  </span>
                </button>
                <span className="min-w-0">
                  <span className="block font-mono text-xs text-muted-foreground">{item.version}</span>
                  {newer && <span className="block font-mono text-2xs text-blue">→ {newer}</span>}
                  {!newer && latest && <span className="block font-mono text-2xs text-faint-foreground">{latest}</span>}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-2xs text-muted-foreground" title={item.source}>{sourceLabel(item.source)}</span>
                  {item.range && <span className="block truncate font-mono text-2xs text-faint-foreground">{t("range", {range: item.range})}</span>}
                </span>
                <span title={item.lock === "modified" ? t("lock.modified.hint") : undefined}><LockPill status={item.lock} /></span>
                <span className="flex items-center justify-end gap-0.5">
                  {busy === item.id && <Loader2 className="size-3.5 animate-spin text-faint-foreground" />}
                  {item.lock === "modified" || item.lock === "missing" ? (
                    <TextButton icon={Download} disabled={busy !== null} onClick={() => reinstall(item)}>{t("reinstall")}</TextButton>
                  ) : newer ? (
                    <TextButton icon={Download} tone="primary" disabled={busy !== null} onClick={() => update(item)}>{t("updateTo", {version: newer})}</TextButton>
                  ) : entry ? (
                    <span className="px-2 text-2xs text-faint-foreground">{t("upToDate")}</span>
                  ) : (
                    <TextButton icon={RefreshCw} disabled={busy !== null} onClick={() => update(item)}>{t("update")}</TextButton>
                  )}
                  <TextButton icon={Trash2} tone="danger" disabled={busy !== null} onClick={() => remove(item)} aria-label={t("remove")} title={t("remove")} />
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

/** Where Explore searches; when none is set, Explore is hidden and this says how to set one. */
function RegistrySetting({registry, onChanged}: {registry: {url: string | null; source: string | null} | null; onChanged(): void}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const [editing, setEditing] = React.useState(false);
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  if (registry === null) return null;
  const save = async (url: string | null) => {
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
  return (
    <div className="space-y-2 pt-2">
      {!registry.url && !editing && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Compass className="size-3.5 text-faint-foreground" strokeWidth={1.75} />
          <span>{t("explore.noRegistry")}</span>
          <TextButton onClick={() => { setValue(""); setEditing(true); }}>{t("explore.setRegistry")}</TextButton>
        </div>
      )}
      {registry.url && !editing && (
        <div className="flex flex-wrap items-center gap-2 text-2xs text-faint-foreground">
          <Compass className="size-3.5" strokeWidth={1.75} />
          <span className="font-mono">{t("explore.from", {url: registry.url})}</span>
          {registry.source === "environment" ? <span>{t("explore.fromEnvironment")}</span>
            : <TextButton onClick={() => { setValue(registry.url ?? ""); setEditing(true); }}>{t("explore.change")}</TextButton>}
        </div>
      )}
      {editing && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <TextInput mono value={value} live onCommit={setValue} placeholder="https://registry.example.com" className="flex-1" autoFocus />
            <Button size="sm" disabled={!/^https?:\/\/\S+$/u.test(value)} onClick={() => void save(value.trim())}>{t("explore.save")}</Button>
            {registry.url && <Button size="sm" variant="ghost" onClick={() => void save(null)}>{t("explore.clear")}</Button>}
          </div>
          <p className="text-2xs leading-snug text-faint-foreground">{t("explore.registryHint")}</p>
          {error && <IssueLine level="error">{error}</IssueLine>}
        </div>
      )}
    </div>
  );
}

function Explore({registry, installed, flow}: {
  registry: string;
  fromEnvironment: boolean;
  installed: InstalledPackage[];
  flow: ReturnType<typeof useInstallFlow>;
  onChangeRegistry(): void;
}) {
  const t = useT(messages);
  const root = useProject((state) => state.root) ?? "";
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<SearchResult[]>([]);
  const [page, setPage] = React.useState(1);
  const [more, setMore] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const installedVersions = React.useMemo(() => new Map(installed.map((item) => [item.id, item.version])), [installed]);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const timer = setTimeout(() => {
      void packages.search(root, query, 1).then((result) => {
        if (cancelled) return;
        setResults(result.results);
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
  }, [root, query, registry]);

  const loadMore = () => {
    setLoading(true);
    void packages.search(root, query, page + 1).then((result) => {
      setResults((current) => [...current, ...result.results]);
      setPage(result.page);
      setMore(result.total > result.page * result.pageSize);
    }).catch((failure: Error) => setError(failure.message)).finally(() => setLoading(false));
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 px-6 py-5">
      <div className="flex items-center gap-3">
        <SearchInput value={query} onChange={setQuery} placeholder={t("explore.search")} className="flex-1" autoFocus />
        {loading && <Loader2 className="size-3.5 animate-spin text-faint-foreground" />}
      </div>
      <p className="font-mono text-2xs text-faint-foreground">{t("explore.from", {url: registry})}</p>
      {error && <IssueLine level="error">{error}</IssueLine>}
      {!loading && !error && results.length === 0 && (
        <div className="well flex items-center justify-center gap-2 rounded-lg px-4 py-6 text-xs text-faint-foreground"><Search className="size-3.5" />{t("explore.empty")}</div>
      )}
      <div className="grid gap-2 md:grid-cols-2">
        {results.map((result) => {
          const have = installedVersions.get(result.id);
          return (
            <div key={result.id} className="flex gap-3 rounded-lg border border-edge bg-surface px-3 py-2.5">
              <div className={cn("flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-edge bg-surface-2")}>
                {result.icon && /^https?:/u.test(result.icon)
                  ? <img src={result.icon} alt="" className="size-full object-cover" />
                  : <PackageOpen className="size-4 text-faint-foreground" strokeWidth={1.75} />}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="truncate text-xs font-medium text-foreground">{result.displayName ?? result.id}</span>
                  <span className="font-mono text-2xs text-faint-foreground">{result.latestVersion}</span>
                </div>
                <p className="truncate font-mono text-2xs text-faint-foreground">{result.id}</p>
                {result.description && <p className="line-clamp-2 text-2xs leading-snug text-muted-foreground">{result.description}</p>}
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  {result.capabilities.map((capability) => <Pill key={capability}>{capability}</Pill>)}
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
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
