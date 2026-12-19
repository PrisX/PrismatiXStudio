import * as React from "react";
import {Marked} from "marked";
import DOMPurify from "dompurify";
import {ArrowLeft, Cpu, Download, ExternalLink, GitBranch, Loader2, PackageOpen, ShieldCheck} from "lucide-react";
import {formatDate, useLocale, useT} from "@/lib/i18n";
import {extensionPackages as messages} from "@/lib/i18n/messages/extension-packages";
import {shell} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {packageWords, packages, type RegistryDetails} from "@/lib/extensions/packages";
import {Button} from "@/components/ui/button";
import {Callout, IssueLine, TextButton} from "@/components/studio/form-bits";
import {Pill} from "@/components/studio/primitives";
import {ProseStyles} from "@/workspaces/project/ui/Markdown";
import {ExtensionBadges, platformLabel} from "./PackageBadges";

// One registry extension in full (`extension info --json`): what it does,
// what it may do, where it runs, its README, screenshots and versions, the
// version this engine would install, and a link to its page on the registry's
// website. Installing goes through the same inspect-and-confirm dialog as
// everything else.

const readmeRenderer = new Marked({gfm: true});
const external = /^https?:\/\//u;

/** The README as safe HTML: links open in the browser, relative images (which would point nowhere) are dropped. */
function renderReadme(source: string): string {
  const html = readmeRenderer.parse(source, {async: false}) as string;
  const clean = DOMPurify.sanitize(html, {ADD_ATTR: ["target"]});
  const template = document.createElement("template");
  template.innerHTML = clean;
  for (const image of template.content.querySelectorAll("img")) {
    if (!external.test(image.getAttribute("src") ?? "")) image.remove();
  }
  return template.innerHTML;
}

/** The registry's web page for an extension: `<registry>/extensions/<owner>/<name>`. */
export function extensionPageUrl(registry: string, id: string): string {
  return `${registry.replace(/\/+$/u, "")}/extensions/${id.split("/").map(encodeURIComponent).join("/")}`;
}

export function PackageDetails({id, registry, installedVersion, onBack, onInstall}: {
  id: string;
  registry: string;
  installedVersion?: string;
  onBack(): void;
  onInstall(id: string): void;
}) {
  const t = useT(messages);
  const locale = useLocale((state) => state.locale);
  const root = useProject((state) => state.root) ?? "";
  const [details, setDetails] = React.useState<RegistryDetails | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    let cancelled = false;
    setDetails(null);
    setError(null);
    void packages.info(root, id).then((value) => {
      if (!cancelled) setDetails(value);
    }, (failure: Error) => {
      if (!cancelled) setError(failure.message);
    });
    return () => {
      cancelled = true;
    };
  }, [root, id]);
  const readme = React.useMemo(() => (details?.readme ? renderReadme(details.readme) : null), [details?.readme]);
  const open = (url: string) => void shell.openUrl(url);
  const onReadmeClick = (event: React.MouseEvent) => {
    const link = (event.target as HTMLElement).closest("a");
    const href = link?.getAttribute("href");
    if (!href) return;
    event.preventDefault();
    if (external.test(href)) open(href);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-6 py-5">
      <div className="flex items-center justify-between gap-3">
        <TextButton icon={ArrowLeft} onClick={onBack}>{t("details.back")}</TextButton>
        <TextButton icon={ExternalLink} onClick={() => open(extensionPageUrl(registry, id))}>{t("details.website")}</TextButton>
      </div>
      {error && <IssueLine level="error">{error}</IssueLine>}
      {!details && !error && (
        <div className="flex items-center gap-2 text-xs text-faint-foreground"><Loader2 className="size-3.5 animate-spin" />{t("details.loading", {id})}</div>
      )}
      {details && (
        <>
          <header className="flex gap-4">
            <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-edge bg-surface-2">
              {details.icon && external.test(details.icon)
                ? <img src={details.icon} alt="" className="size-full object-cover" />
                : <PackageOpen className="size-6 text-faint-foreground" strokeWidth={1.5} />}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h2 className="text-base font-semibold tracking-tight text-foreground">{packageWords(details, locale).name ?? details.id}</h2>
                <span className="font-mono text-xs text-faint-foreground">{details.latestVersion}</span>
              </div>
              <p className="font-mono text-xs text-faint-foreground">{details.id}</p>
              {packageWords(details, locale).description && <p className="text-sm leading-relaxed text-muted-foreground">{packageWords(details, locale).description}</p>}
              <ExtensionBadges result={details} />
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              {installedVersion
                ? <Pill tone="success">{t("explore.installedVersion", {version: installedVersion})}</Pill>
                : <Button size="sm" disabled={details.compatibleVersion === null} onClick={() => onInstall(details.id)}><Download /> {t("explore.install")}</Button>}
              {details.compatibleVersion
                ? <span className="text-xs text-faint-foreground">{t("details.installs", {version: details.compatibleVersion})}</span>
                : <span className="max-w-56 text-right text-sm text-warning">{details.problem ?? t("details.noCompatible")}</span>}
            </div>
          </header>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg border border-edge bg-surface px-4 py-3 text-sm sm:grid-cols-4">
            <Meta label={t("details.publisher")}>{details.publisher?.name ?? details.publisher?.owner ?? details.owner}</Meta>
            <Meta label={t("details.license")}>{details.license ?? "—"}</Meta>
            <Meta label={t("details.platforms")}>{details.platforms?.length ? details.platforms.map(platformLabel(t)).join(", ") : t("badge.allPlatforms")}</Meta>
            <Meta label={t("details.updated", {date: ""}).trim()}>
              {details.updatedAt ? formatDate(new Date(details.updatedAt), useLocale.getState().locale, {dateStyle: "medium"}) : "—"}
              {typeof details.downloads === "number" && <span className="block text-faint-foreground">{t("details.downloads", {count: details.downloads})}</span>}
            </Meta>
          </dl>

          {details.repository && external.test(details.repository) && (
            <TextButton icon={GitBranch} onClick={() => open(details.repository!)}>{t("details.repository")}: <span className="font-mono">{details.repository}</span></TextButton>
          )}

          {details.native && <Callout tone="danger" icon={Cpu}>{t("details.nativeNote")}</Callout>}

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-foreground">{t("details.sides")}</h3>
            <ul className="space-y-1 text-sm text-muted-foreground">
              {(details.sides ?? ["game"]).includes("game")
                ? <li>{t("details.side.game")}</li>
                : <li>{t("details.studioOnly")}</li>}
              {details.sides?.includes("studio") && <li>{t("details.side.studio", {range: details.requiredStudioVersion ?? "*"})}</li>}
            </ul>
          </section>

          {details.capabilities.length > 0 && (
            <section className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-xs font-medium text-foreground"><ShieldCheck className="size-3.5 text-faint-foreground" />{t("details.permissions")}</h3>
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {details.capabilities.map((capability) => (
                  <li key={capability} title={capability} className="rounded-md border border-edge bg-surface px-2.5 py-1.5">
                    <span className="block text-sm leading-snug text-muted-foreground">{t(`cap.${capability}` as "cap.runtime")}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {details.screenshots && details.screenshots.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-sm font-medium text-foreground">{t("details.screenshots")}</h3>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {details.screenshots.filter((shot) => external.test(shot)).map((shot) => (
                  <img key={shot} src={shot} alt="" className="h-40 shrink-0 rounded-md border border-edge object-cover" />
                ))}
              </div>
            </section>
          )}

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-foreground">{t("details.readme")}</h3>
            {readme
              ? <div className="rounded-lg border border-edge bg-surface px-5 py-4">
                  <ProseStyles />
                  <div className="px-prose selectable" onClick={onReadmeClick} dangerouslySetInnerHTML={{__html: readme}} />
                </div>
              : <p className="text-xs text-faint-foreground">{t("details.noReadme")}</p>}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-medium text-foreground">{t("details.versions")}</h3>
            <ul className="divide-y divide-edge rounded-lg border border-edge bg-surface">
              {details.versions.map((version) => (
                <li key={version.version} className="flex items-center gap-3 px-3 py-1.5 text-sm">
                  <span className="w-20 font-mono text-foreground">{version.version}</span>
                  <span className="flex-1 font-mono text-faint-foreground">{t("explore.engine", {range: version.requiredEngineVersion})}</span>
                  {version.version === details.latestVersion && <Pill tone="blue">{t("details.latest")}</Pill>}
                  {version.version === details.compatibleVersion && version.version !== details.latestVersion && <Pill tone="success">{t("details.installs", {version: ""}).trim()}</Pill>}
                  {version.yanked && <Pill tone="warning">{t("details.yanked")}</Pill>}
                  {version.publishedAt && <span className="text-faint-foreground">{formatDate(new Date(version.publishedAt), useLocale.getState().locale, {dateStyle: "medium"})}</span>}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

function Meta({label, children}: {label: string; children: React.ReactNode}) {
  return (
    <div className="min-w-0">
      <dt className="text-faint-foreground">{label}</dt>
      <dd className="truncate text-foreground">{children}</dd>
    </div>
  );
}
