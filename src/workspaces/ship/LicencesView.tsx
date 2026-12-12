import {useEffect, useState, type ReactNode} from "react";
import {
  AlertTriangle, Check, CheckCircle2, ChevronRight, Clapperboard, Cpu, FileText, Image, Loader2, Music, Puzzle, RefreshCw, Scale, ScrollText,
  Sparkles, Type, type LucideIcon,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {licences as messages} from "@/lib/i18n/messages/licences";
import type {CliRecord} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {
  loadLicenceInventory, mediaGroups, type Coverage, type InventoryItem, type InventoryOutcome, type LicenceInventory, type MediaGroup,
} from "@/lib/ship/licence-inventory";
import {IconButton, Panel, PanelBody, PanelHeader, Pill} from "@/components/studio/primitives";
import {PausedState} from "@/components/studio/paused-state";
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
// and the fix). The project's engine makes the list (`prismatix licenses`,
// lib/ship/licence-inventory.ts); the page only shows it.

type InventoryState = {outcome: InventoryOutcome | null; busy: boolean};

function useInventory(nonce: number): InventoryState {
  const root = useProject((state) => state.root);
  const manifest = useProject((state) => state.manifest);
  const files = useProject((state) => state.files);
  const codeTrust = useProject((state) => state.codeTrust);
  const [state, setState] = useState<InventoryState>({outcome: null, busy: true});
  useEffect(() => {
    if (!root || !manifest) return;
    let alive = true;
    setState((previous) => ({...previous, busy: true}));
    // Settles after a burst of file changes before asking the engine.
    const timer = window.setTimeout(() => {
      void loadLicenceInventory(root).then((outcome) => {
        if (alive) setState({outcome, busy: false});
      });
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [root, manifest, files, codeTrust, nonce]);
  return state;
}

export function LicencesView() {
  const t = useT(messages);
  const [nonce, setNonce] = useState(0);
  const {outcome, busy} = useInventory(nonce);
  const inventory = outcome?.status === "ok" ? outcome.inventory : null;
  return (
    <Panel className="min-w-0 flex-1">
      <PanelHeader icon={Scale} title={t("title")} subtitle={t("subtitle")}>
        <IconButton icon={busy ? Loader2 : RefreshCw} label={t("recheck")} disabled={busy} className={busy ? "[&_svg]:animate-spin" : undefined} onClick={() => setNonce((value) => value + 1)} />
      </PanelHeader>
      <PanelBody className="p-3">
        <div className="mx-auto max-w-3xl space-y-3">
          <Answer inventory={inventory} busy={busy} outcome={outcome} />
          {inventory && <Ships inventory={inventory} />}
          <p className="px-1 text-sm text-faint-foreground">{t("note")}</p>
        </div>
      </PanelBody>
    </Panel>
  );
}

function Answer({inventory, busy, outcome}: {inventory: LicenceInventory | null; busy: boolean; outcome: InventoryOutcome | null}) {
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
      {outcome?.status === "paused" && !busy ? (
        <PausedState layout="inline" message={t("status.paused")} className="min-h-10 border-t border-edge bg-surface px-5 py-2" />
      ) : (
        <StatusLine inventory={inventory} busy={busy} outcome={outcome} attention={attention} />
      )}
    </section>
  );
}

function StatusLine({inventory, busy, outcome, attention}: {inventory: LicenceInventory | null; busy: boolean; outcome: InventoryOutcome | null; attention: number}) {
  const t = useT(messages);
  const checking = busy && !inventory;
  const failed = !checking && (outcome?.status === "failed" || outcome?.status === "unsupported");
  const tone = failed ? "bg-danger/[0.05] text-danger" : checking ? "bg-surface text-muted-foreground" : attention > 0 ? "bg-warning/[0.05] text-warning" : "bg-surface text-success";
  const Icon = checking ? Loader2 : failed || attention > 0 ? AlertTriangle : CheckCircle2;
  const line = checking ? t("status.checking")
    : outcome?.status === "unsupported" ? t("status.unsupported")
      : outcome?.status === "failed" ? t("status.failed", {message: outcome.message})
        : attention > 0 ? t("status.attention", {count: attention}) : t("status.clear");
  return (
    <div className={cn("flex min-h-10 items-center gap-2 border-t border-edge px-5 py-2 text-sm", tone)}>
      <Icon className={cn("size-3.5 shrink-0", checking && "animate-spin")} strokeWidth={1.75} />
      <span>{line}</span>
    </div>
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
  // Movies and sounds show as one row each (the engine lists every file).
  const rows: (InventoryItem | MediaGroup)[] = [
    ...inventory.items.filter((item) => item.kind !== "movie" && item.kind !== "sound"),
    ...mediaGroups(inventory.items),
  ];
  const items = rows.sort((a, b) => order[a.coverage] - order[b.coverage]);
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
            : inventory.screen.diagnostic && <DiagnosticRow record={inventory.screen.diagnostic as CliRecord} />}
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

function ItemRow({item}: {item: InventoryItem | MediaGroup}) {
  const t = useT(messages);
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
          {item.diagnostic && <div className="-ml-2"><DiagnosticRow record={item.diagnostic as CliRecord} /></div>}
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
    case "extension":
      return (
        <Row icon={Puzzle} title={t("item.extension", {id: item.id})}
          meta={<span className="text-sm text-faint-foreground">{t(item.native ? "item.extension.native" : "item.extension.script")}</span>}
          coverage={item.coverage} open={item.coverage === "missing"}>
          {item.diagnostic && <div className="-ml-2"><DiagnosticRow record={item.diagnostic as CliRecord} /></div>}
          {item.coverage === "free" && <p>{t("item.extension.own")}</p>}
          {item.coverage === "shown" && <p>{t("item.extension.shipped")}</p>}
          {item.licenceFiles.length > 0 && <p className="font-mono text-xs text-faint-foreground">{item.licenceFiles.join(", ")}</p>}
          <p className="font-mono text-xs text-faint-foreground">{item.manifest}</p>
        </Row>
      );
    case "licence":
      return (
        <Row icon={FileText} title={<span className="font-mono">{item.name ?? fileName(item.path)}</span>} meta={<span className="hidden text-sm text-faint-foreground sm:inline">{t("item.licence")}</span>} coverage={item.coverage}>
          <p>{t("item.licence.about")}</p>
          <p className="font-mono text-xs text-faint-foreground">{item.path}</p>
        </Row>
      );
  }
}
