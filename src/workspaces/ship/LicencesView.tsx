import {useEffect, useMemo, useState, type ReactNode} from "react";
import {
  AlertTriangle, Check, CheckCircle2, ChevronRight, Clapperboard, Cpu, FileText, Image, Loader2, Music, Puzzle, RefreshCw, Scale, ScrollText,
  Sparkles, Type, type LucideIcon,
} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {licences as messages} from "@/lib/i18n/messages/licences";
import {fileUrl, type CliRecord} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {useExtensions} from "@/lib/extensions/discover";
import {licenceInventory, type Coverage, type InventoryExtension, type InventoryItem, type LicenceInventory} from "@/lib/ship/licence-inventory";
import {withLicenceAsset} from "@/lib/ship/licence-files";
import {showError} from "@/components/studio/error-toast";
import {IconButton, Panel, PanelBody, PanelHeader, Pill} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {DiagnosticRow} from "./parts";
// The documents the answer rests on, shown as they are in the repository.
import licenseText from "../../../LICENSE?raw";
import contentLicenseText from "../../../LICENSE-CONTENT?raw";
import trademarksText from "../../../TRADEMARKS.md?raw";
import noticesText from "../../../THIRD_PARTY_NOTICES.md?raw";

// Ship → 授權: "Can I sell my game?" answered first, in one line, with the
// three facts behind it (each opens the document it comes from); then what
// this project ships that carries licence terms, each with whether the
// game's Licenses screen covers it and, when it does not, the problem as
// the Studio words problems everywhere (what is wrong, what to do, details,
// and the fix). lib/ship/licence-inventory.ts reads the project.

/** A project file's bytes through the bridge: whole, or its first and last part (Range requests). */
async function projectBytes(path: string, range?: {head: number; tail: number}): Promise<Uint8Array[] | null> {
  const url = fileUrl(path);
  const get = async (header?: string) => {
    const response = await fetch(url, header ? {headers: {Range: header}} : undefined);
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
  };
  if (!range) {
    const whole = await get();
    return whole ? [whole] : null;
  }
  const head = await get(`bytes=0-${range.head - 1}`);
  if (!head) return null;
  if (head.length < range.head) return [head];
  const tail = await get(`bytes=-${range.tail}`);
  return tail ? [head, tail] : [head];
}

function useInventory(nonce: number): {inventory: LicenceInventory | null; busy: boolean; error: string | null} {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const entries = useExtensions();
  const extensions = useMemo<InventoryExtension[]>(() => entries
    .filter((entry) => entry.registered && entry.manifest && typeof entry.manifest.id === "string")
    .map((entry) => ({id: entry.manifest!.id, manifest: entry.rel, native: entry.manifest!.native !== undefined})), [entries]);
  const extensionKey = JSON.stringify(extensions);
  const [state, setState] = useState<{inventory: LicenceInventory | null; busy: boolean; error: string | null}>({inventory: null, busy: true, error: null});
  useEffect(() => {
    if (!root || !manifest) return;
    let alive = true;
    setState((previous) => ({...previous, busy: true, error: null}));
    const relative = files.filter((file) => file.kind === "file" && file.path.startsWith(`${root}/`)).map((file) => file.path.slice(root.length + 1));
    // Settles after a burst of file changes before reading anything.
    const timer = window.setTimeout(() => {
      void licenceInventory(manifest, extensions, {
        files: relative,
        text: (path) => useProject.getState().loadText(`${root}/${path}`).catch(() => null),
        bytes: (path, range) => projectBytes(`${root}/${path}`, range).catch(() => null),
      }).then((inventory) => {
        if (alive) setState({inventory, busy: false, error: null});
      }, (error: unknown) => {
        if (alive) setState({inventory: null, busy: false, error: error instanceof Error ? error.message : String(error)});
      });
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [root, manifest, files, extensionKey, nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

export function LicencesView() {
  const t = useT(messages);
  const [nonce, setNonce] = useState(0);
  const {inventory, busy, error} = useInventory(nonce);
  return (
    <Panel className="min-w-0 flex-1">
      <PanelHeader icon={Scale} title={t("title")} subtitle={t("subtitle")}>
        <IconButton icon={busy ? Loader2 : RefreshCw} label={t("recheck")} disabled={busy} className={busy ? "[&_svg]:animate-spin" : undefined} onClick={() => setNonce((value) => value + 1)} />
      </PanelHeader>
      <PanelBody className="p-3">
        <div className="mx-auto max-w-3xl space-y-3">
          <Answer inventory={inventory} busy={busy} error={error} />
          {inventory && <Ships inventory={inventory} />}
          <p className="px-1 text-sm text-faint-foreground">{t("note")}</p>
        </div>
      </PanelBody>
    </Panel>
  );
}

function Answer({inventory, busy, error}: {inventory: LicenceInventory | null; busy: boolean; error: string | null}) {
  const t = useT(messages);
  const facts: {label: string; value: string; about: string; file: string; text: string}[] = [
    {label: t("fact.code"), value: t("fact.code.value"), about: t("fact.code.about"), file: "LICENSE", text: licenseText},
    {label: t("fact.art"), value: t("fact.art.value"), about: t("fact.art.about"), file: "LICENSE-CONTENT", text: contentLicenseText},
    {label: t("fact.credit"), value: t("fact.credit.value"), about: t("fact.credit.about"), file: "TRADEMARKS.md", text: trademarksText},
  ];
  const attention = inventory?.attention ?? 0;
  return (
    <section className="card overflow-hidden rounded-lg">
      <div className="flex items-start gap-3.5 px-5 pt-5 pb-4">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border border-success/25 bg-success/10 text-success">
          <Check className="size-5" strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <h3 className="text-2xl leading-tight font-semibold tracking-[-0.02em] text-foreground">{t("answer")}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{t("answer.sub")}</p>
        </div>
      </div>
      <ul className="border-t border-edge">
        {facts.map((fact) => (
          <li key={fact.file} className="border-b border-edge last:border-b-0">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-2.5 select-none hover:bg-white/[0.03]">
                <span className="w-40 shrink-0 text-sm text-muted-foreground">{fact.label}</span>
                <span className="min-w-0 flex-1 text-sm font-medium text-foreground">{fact.value}</span>
                <ChevronRight className="size-3.5 shrink-0 text-faint-foreground transition-transform group-open:rotate-90" strokeWidth={1.75} />
              </summary>
              <div className="space-y-2 px-5 pb-3.5">
                <p className="text-sm leading-relaxed text-muted-foreground">{fact.about}</p>
                <SourceText file={fact.file} text={fact.text} />
              </div>
            </details>
          </li>
        ))}
      </ul>
      <div className={cn("flex min-h-10 items-center gap-2 border-t border-edge px-5 py-2 text-sm",
        error ? "bg-danger/[0.05] text-danger" : busy && !inventory ? "bg-surface text-muted-foreground" : attention > 0 ? "bg-warning/[0.05] text-warning" : "bg-surface text-success")}>
        {error ? <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.75} />
          : busy && !inventory ? <Loader2 className="size-3.5 shrink-0 animate-spin" />
            : attention > 0 ? <AlertTriangle className="size-3.5 shrink-0" strokeWidth={1.75} /> : <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={1.75} />}
        <span>{error ? t("status.failed", {message: error}) : busy && !inventory ? t("status.checking") : attention > 0 ? t("status.attention", {count: attention}) : t("status.clear")}</span>
      </div>
    </section>
  );
}

function SourceText({file, text}: {file: string; text: string}) {
  const t = useT(messages);
  return (
    <details className="group/source">
      <summary className="-ml-1.5 inline-flex h-7 cursor-pointer list-none items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground select-none hover:bg-white/[0.06] hover:text-foreground">
        <ChevronRight className="size-3.5 transition-transform group-open/source:rotate-90" strokeWidth={1.75} />
        <FileText className="size-3.5" strokeWidth={1.75} />
        {t("fact.source", {file})}
      </summary>
      <pre className="selectable well mt-1.5 max-h-72 overflow-auto rounded-md px-3 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{text.trim()}</pre>
    </details>
  );
}

const coverageTone: Record<Coverage, "success" | "warning" | "danger" | "neutral"> = {shown: "success", missing: "danger", author: "warning", free: "neutral"};

function CoveragePill({coverage}: {coverage: Coverage}) {
  const t = useT(messages);
  return <Pill tone={coverageTone[coverage]}>{t(`cov.${coverage}`)}</Pill>;
}

function Ships({inventory}: {inventory: LicenceInventory}) {
  const t = useT(messages);
  // What needs the author first, then what is covered, then what needs nothing.
  const order: Record<Coverage, number> = {missing: 0, author: 1, shown: 2, free: 3};
  const items = [...inventory.items].sort((a, b) => order[a.coverage] - order[b.coverage]);
  return (
    <>
      <section className="card overflow-hidden rounded-lg">
        <header className="flex items-center gap-2.5 border-b border-edge px-4 py-2.5">
          <ScrollText className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("screen.title")}</h3>
          <span className="ml-auto"><CoveragePill coverage={inventory.screen.reachable ? "shown" : "missing"} /></span>
        </header>
        <div className="px-4 py-2.5">
          {inventory.screen.reachable
            ? <p className="text-sm text-muted-foreground">{t(inventory.screen.via === "own" ? "screen.own" : "screen.stock")}</p>
            : inventory.screen.record && <DiagnosticRow record={inventory.screen.record as CliRecord} />}
        </div>
      </section>
      <section className="card overflow-hidden rounded-lg">
        <header className="border-b border-edge px-4 py-2.5">
          <h3 className="text-sm font-semibold tracking-[-0.01em] text-foreground">{t("ships.title")}</h3>
          <p className="text-sm text-faint-foreground">{t("ships.hint")}</p>
        </header>
        <ul>
          {items.map((item, index) => <ItemRow key={`${item.kind}-${index}`} item={item} />)}
        </ul>
      </section>
    </>
  );
}

const fileName = (path: string) => path.split("/").pop() ?? path;

function FileList({label, paths}: {label: string; paths: string[]}) {
  return (
    <details className="group/files">
      <summary className="-ml-1.5 inline-flex h-7 cursor-pointer list-none items-center gap-1 rounded-md px-1.5 text-sm text-muted-foreground select-none hover:bg-white/[0.06] hover:text-foreground">
        <ChevronRight className="size-3.5 transition-transform group-open/files:rotate-90" strokeWidth={1.75} />
        {label}
        <span className="font-mono text-xs text-faint-foreground tabular-nums">{paths.length}</span>
      </summary>
      <ul className="well mt-1 max-h-48 overflow-auto rounded-md px-3 py-1.5">
        {paths.map((path) => <li key={path} className="selectable truncate font-mono text-xs leading-5 text-muted-foreground" title={path}>{path}</li>)}
      </ul>
    </details>
  );
}

function Row({icon, title, meta, coverage, children, open}: {
  icon: LucideIcon;
  title: ReactNode;
  meta?: ReactNode;
  coverage: Coverage;
  children?: ReactNode;
  open?: boolean;
}) {
  const Icon = icon;
  const head = (
    <>
      <span className="icon-tile size-6 rounded-md"><Icon className="size-3.5" strokeWidth={1.75} /></span>
      <span className="min-w-0 flex-1 truncate text-sm text-foreground">{title}</span>
      {meta}
      <CoveragePill coverage={coverage} />
    </>
  );
  if (!children) return <li className="flex items-center gap-2.5 border-b border-edge px-4 py-2 last:border-b-0">{head}<span className="w-3.5" /></li>;
  return (
    <li className="border-b border-edge last:border-b-0">
      <details className="group" open={open}>
        <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-2 select-none hover:bg-white/[0.03]">
          {head}
          <ChevronRight className="size-3.5 shrink-0 text-faint-foreground transition-transform group-open:rotate-90" strokeWidth={1.75} />
        </summary>
        <div className="space-y-1.5 pr-4 pb-3 pl-[3.25rem] text-sm leading-relaxed text-muted-foreground">{children}</div>
      </details>
    </li>
  );
}

function ItemRow({item}: {item: InventoryItem}) {
  const t = useT(messages);
  const [busy, setBusy] = useState(false);
  switch (item.kind) {
    case "engine":
      return <Row icon={Cpu} title={t("item.engine")} coverage={item.coverage}><p>{t("item.engine.about")}</p><SourceText file="THIRD_PARTY_NOTICES.md" text={noticesText} /></Row>;
    case "starterArt":
      return (
        <Row icon={Sparkles} title={t("item.art")} meta={<span className="font-mono text-xs text-faint-foreground">CC0</span>} coverage={item.coverage}>
          <p>{t("item.art.about")}</p>
          <FileList label={t("item.media.all")} paths={item.paths} />
        </Row>
      );
    case "logo":
      return <Row icon={Image} title={t("item.logo")} coverage={item.coverage}><p>{t("item.logo.about")}</p><p className="font-mono text-xs text-faint-foreground">{item.path}</p>{item.notice && <p className="font-mono text-xs text-faint-foreground">{item.notice}</p>}</Row>;
    case "font":
      return (
        <Row icon={Type} title={<span className="font-mono">{fileName(item.path)}</span>}
          meta={item.names?.family ? <span className="hidden truncate text-sm text-faint-foreground sm:inline">{item.names.family}</span> : undefined}
          coverage={item.coverage} open={item.coverage === "missing"}>
          {item.bundled && <p>{t("item.font.bundled")}</p>}
          {item.licence && <p>{t("item.font.licence", {path: item.licence})}</p>}
          {item.record && <div className="-ml-2"><DiagnosticRow record={item.record as CliRecord} /></div>}
          {item.names?.licence && <p className="text-faint-foreground">{t("item.font.claims", {licence: item.names.licence.slice(0, 160)})}</p>}
          <p className="font-mono text-xs text-faint-foreground">{item.path}</p>
        </Row>
      );
    case "movies":
    case "sounds":
      return (
        <Row icon={item.kind === "movies" ? Clapperboard : Music} title={t(item.kind === "movies" ? "item.movies" : "item.sounds")}
          meta={<span className="hidden gap-1 sm:flex">{item.codecs.slice(0, 4).map((codec) => (
            <span key={codec.name} className={cn("rounded-[4px] border px-1 font-mono text-xs leading-[1.125rem]", codec.patents ? "border-warning/25 text-warning" : "border-edge-strong text-muted-foreground")}>{codec.name}</span>
          ))}</span>}
          coverage={item.coverage}>
          <p>{item.coverage === "author" ? t("item.media.patents") : t("item.media.free")}</p>
          {item.unknown.length > 0 && <p className="text-faint-foreground">{t("item.media.unknown", {count: item.unknown.length})}</p>}
          <FileList label={t(item.coverage === "author" ? "item.media.patented" : "item.media.all")} paths={item.paths} />
        </Row>
      );
    case "extension": {
      const listable = !item.native && item.coverage === "missing";
      const list = async () => {
        setBusy(true);
        try {
          for (const path of item.licenceFiles)
            await useProject.getState().updateManifest((manifest) => withLicenceAsset(manifest, path, `${item.id} ${fileName(path)}`, crypto.randomUUID()));
          toast(t("item.extension.listed", {files: item.licenceFiles.join(", ")}));
        } catch (error) {
          showError(null, error);
        } finally {
          setBusy(false);
        }
      };
      return (
        <Row icon={Puzzle} title={t("item.extension", {id: item.id})}
          meta={<span className="text-sm text-faint-foreground">{t(item.native ? "item.extension.native" : "item.extension.script")}</span>}
          coverage={item.coverage} open={item.coverage === "missing"}>
          {item.record && <div className="-ml-2"><DiagnosticRow record={item.record as CliRecord} /></div>}
          {listable && (
            <>
              <p className="text-warning">{t("item.extension.unlisted", {files: item.licenceFiles.map(fileName).join(", ")})}</p>
              <Button size="xs" variant="secondary" disabled={busy} onClick={() => void list()}>
                {busy ? <Loader2 className="size-3 animate-spin" /> : <ScrollText className="size-3" />} {t("item.extension.list")}
              </Button>
            </>
          )}
          {item.coverage === "free" && <p>{t("item.extension.own")}</p>}
          {item.coverage === "shown" && <p>{item.native ? t("item.extension.shipped") : t("item.licence.about")}</p>}
          <p className="font-mono text-xs text-faint-foreground">{item.manifest}</p>
        </Row>
      );
    }
    case "licence":
      return (
        <Row icon={FileText} title={<span className="font-mono">{item.name ?? fileName(item.path)}</span>} meta={<span className="hidden text-sm text-faint-foreground sm:inline">{t("item.licence")}</span>} coverage={item.coverage}>
          <p>{t("item.licence.about")}</p>
          <p className="font-mono text-xs text-faint-foreground">{item.path}</p>
        </Row>
      );
  }
}
