import {useCallback, useEffect, useMemo, useState, type ReactNode} from "react";
import {ChevronRight, FileSearch, FolderOpen, HardDrive, Loader2, RefreshCw, Save, ScanSearch} from "lucide-react";
import {cn} from "@/lib/utils";
import {formatDate, useLocale, useT} from "@/lib/i18n";
import {play as messages} from "@/lib/i18n/messages/play";
import {fs, shell, story, type CliRecord} from "@/lib/host/bridge";
import {landingIds, saveLanding, savedRollbackSteps, type Landing} from "@/lib/play/save-landing";
import {pickFiles} from "@/lib/host/native";
import {basename, join, useProject} from "@/lib/project/store";
import {execJson, formatBytes} from "@/lib/ship/tasks";
import {shipHost, type OutputSummary, type UserData} from "@/lib/ship/host";
import {Button} from "@/components/ui/button";
import {EmptyState, IconButton, Panel, PanelBody, PanelHeader, Pill, Segmented} from "@/components/studio/primitives";
import {InfoTip} from "@/components/studio/info-tip";
import {Picker} from "@/components/studio/fields";
import {DiagnosticList, Facts, PathField, shortHash} from "@/workspaces/ship/parts";
import {useNav} from "@/lib/nav";

type Json = null | boolean | number | string | Json[] | {[key: string]: Json};

function findKey(value: Json, keys: string[], depth = 0): Json | undefined {
  if (!value || typeof value !== "object" || depth > 5) return undefined;
  if (!Array.isArray(value)) {
    for (const key of keys) if (key in value) return value[key];
    for (const child of Object.values(value)) {
      const found = findKey(child, keys, depth + 1);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function formatPlaytime(ms: number): string {
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatTimestamp(value: Json | undefined): string {
  if (typeof value === "number") {
    const ms = value < 1e12 ? value * 1000 : value;
    return formatDate(ms, useLocale.getState().locale);
  }
  return typeof value === "string" ? value : "—";
}

/**
 * Whose saves the list shows: the playtests' (the Studio's Play runs
 * `prismatix run --dev`, which keeps saves, settings and progress in
 * "Game <id> Dev"), or the released game's (a packed build, `run` without
 * --dev, `run --dev --pack-media`). The engine keeps the two apart.
 */
type SaveKind = "dev" | "shipped";

export function SavesView() {
  const t = useT(messages);
  const root = useProject((state) => state.root)!;
  const manifest = useProject((state) => state.manifest);
  const [kind, setKind] = useState<SaveKind>("dev");
  const [userData, setUserData] = useState<UserData | null>(null);
  const [outputs, setOutputs] = useState<OutputSummary[]>([]);
  const [save, setSave] = useState<string>("");
  const [pkg, setPkg] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{value: Json | null; diagnostics: CliRecord[]} | null>(null);
  // The package a playtest save belongs to: the one the last Play ran (run --dev keeps it in .prismatix/run).
  const playtestPackage = join(root, ".prismatix/run");

  const refresh = useCallback(async () => {
    if (manifest?.id) setUserData(await shipHost.userData(manifest.id, {dev: kind === "dev"}).catch(() => null));
    const found = (await shipHost.outputsIn(join(root, "dist")).catch(() => [])).filter((item) => item.kind === "desktop");
    setOutputs(found);
    setPkg((current) => current || (kind === "dev" ? playtestPackage : found.find((item) => item.name === manifest?.id)?.path || found[0]?.path || ""));
  }, [kind, manifest?.id, root, playtestPackage]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const switchKind = (next: SaveKind) => {
    if (next === kind) return;
    setKind(next);
    setUserData(null);
    setSave("");
    setResult(null);
    setPkg("");
  };

  const inspect = async (path = save) => {
    if (!path) return;
    setSave(path);
    setBusy(true);
    setResult(null);
    try {
      // A distribution folder, its Package folder or a manifest: the CLI finds the manifest (Windows keeps it under Engine/).
      const args = ["inspect-save", path, ...(pkg ? ["--package", pkg] : []), "--json"];
      const outcome = await execJson(args, root, 60_000);
      setResult({value: outcome.code === 0 ? (outcome.value as Json) : null, diagnostics: outcome.diagnostics});
    } catch (error) {
      setResult({value: null, diagnostics: [{severity: "error", code: "PXSTUDIO", message: (error as Error).message}]});
    } finally {
      setBusy(false);
    }
  };

  const saves = userData?.saves ?? [];
  const packageInfo = outputs.find((item) => item.path === pkg);

  return (
    <>
      <Panel className="w-[15rem] xl:w-72 shrink-0">
        <PanelHeader icon={HardDrive} title={t("saves.list")}>
          <IconButton icon={RefreshCw} label={t("saves.refresh")} onClick={() => void refresh()} />
          {userData?.exists && <IconButton icon={FolderOpen} label={t("saves.reveal")} onClick={() => void shell.reveal(userData.saveDirectory)} />}
        </PanelHeader>
        <div className="hairline-b flex items-center gap-1.5 px-2.5 py-2">
          <Segmented<SaveKind>
            size="xs"
            value={kind}
            onChange={switchKind}
            options={[{value: "dev", label: t("saves.kind.dev")}, {value: "shipped", label: t("saves.kind.shipped")}]}
          />
          <InfoTip label={t("saves.kind.what")}>{t(kind === "dev" ? "saves.where.dev" : "saves.where.shipped")}</InfoTip>
        </div>
        <PanelBody className="p-1.5">
          {saves.length === 0 ? (
            <EmptyState icon={Save} title={t("saves.none.title")} description={t(kind === "dev" ? "saves.none.dev" : "saves.none.description")} />
          ) : [...saves].sort((a, b) => b.mtime - a.mtime).map((item) => {
            const isSave = item.name.endsWith(".pxsav");
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => void inspect(item.path)}
                title={item.name.endsWith(".prev") ? t("saves.prev") : item.name.endsWith(".unreadable.bak") ? t("saves.unreadable") : undefined}
                className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white/[0.06]", save === item.path && "bg-surface-3 ring-1 ring-inset ring-edge-strong")}
              >
                <Save className={cn("size-3.5 shrink-0", isSave ? "text-cat-system" : "text-faint-foreground")} strokeWidth={1.75} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-foreground">{item.name}</span>
                  <span className="block font-mono text-xs text-faint-foreground">{formatDate(item.mtime, useLocale.getState().locale)} · {formatBytes(item.size)}</span>
                </span>
              </button>
            );
          })}
          <div className="p-1.5">
            <Button size="xs" variant="secondary" className="w-full" onClick={() => void pickFiles({extensions: ["pxsav", "dat"], name: "Save"}).then((paths) => paths[0] && void inspect(paths[0]))}>
              <FileSearch className="size-3" /> {t("saves.choose")}
            </Button>
          </div>
        </PanelBody>
      </Panel>

      <Panel className="min-w-0 flex-1">
        <PanelHeader icon={ScanSearch} title={t("saves.title")} subtitle={save ? basename(save) : undefined} />
        <div className="hairline-b space-y-2 p-3">
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
            <span className="text-sm text-muted-foreground">{t("saves.package")}</span>
            <div className="flex gap-1.5">
              <Picker
                className="flex-1"
                value={pkg}
                allowCustom
                options={kind === "dev"
                  ? [{value: playtestPackage, label: t("saves.playtestPackage")}]
                  : outputs.map((item) => ({value: item.path, label: item.name, detail: shortHash(item.manifest?.packageFingerprint, 8)}))}
                onCommit={(value) => setPkg(value ?? "")}
                placeholder={t("saves.packagePlaceholder")}
              />
              <Button size="sm" className="h-7 text-sm" disabled={!save || busy} onClick={() => void inspect()}>
                {busy ? <Loader2 className="size-3.5 animate-spin" /> : <ScanSearch className="size-3.5" />} {t("saves.inspect")}
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
            <span className="text-sm text-muted-foreground">{t("saves.file")}</span>
            <PathField mode="file" value={save} onChange={setSave} extensions={["pxsav"]} placeholder="…/Save/save_1.pxsav" />
          </div>
          {kind === "shipped" && outputs.length === 0 && (
            <p className="text-xs text-faint-foreground">
              {t("saves.noPackage")}{" "}
              <button type="button" className="text-foreground underline underline-offset-2 hover:text-foreground/80" onClick={() => useNav.getState().go("ship")}>{t("saves.goShip")}</button>
            </p>
          )}
        </div>
        <PanelBody className="p-3">
          {!result && !busy && <EmptyState icon={ScanSearch} title={t("saves.empty.title")} description={t("saves.empty.description")} />}
          {busy && <div className="space-y-2">{[0, 1, 2].map((index) => <div key={index} className="h-10 animate-pulse rounded-md bg-white/[0.04]" />)}</div>}
          {result && !result.value && (
            <div className="space-y-3">
              <DiagnosticList records={result.diagnostics} />
              <p className="text-sm leading-relaxed text-muted-foreground">{t("saves.failHint")}</p>
            </div>
          )}
          {result?.value && <SaveReport value={result.value} packageInfo={packageInfo} />}
        </PanelBody>
      </Panel>
    </>
  );
}

function SaveReport({value, packageInfo}: {value: Json; packageInfo: OutputSummary | undefined}) {
  const t = useT(messages);
  const scenes = useProject((state) => state.scenes);
  const field = (key: string) => findKey(value, [key]);
  const fingerprint = field("packageFingerprint");
  const anchor = field("anchor") as {[key: string]: Json} | undefined;
  // The Story's values: the save's state.values (inspect-save --json prints the whole save).
  const state = value && typeof value === "object" && !Array.isArray(value) ? value.state : undefined;
  const variables = state && typeof state === "object" && !Array.isArray(state) ? state.values : undefined;
  const matches = typeof fingerprint === "string" && packageInfo?.manifest?.packageFingerprint === fingerprint;
  const sourceId = anchor && typeof anchor === "object" ? (anchor.sourceId ?? findKey(anchor, ["sourceId"])) : undefined;

  // Where a load goes on in today's Story (the engine's rule, lib/play/save-landing.ts): the saved line,
  // or, when an update deleted it, the next line of the option's lines, the menu, or after the choice.
  const root = useProject((state) => state.root);
  const [landing, setLanding] = useState<{landing: Landing; at?: {path: string; line: number}} | null>(null);
  useEffect(() => {
    let live = true;
    const ids = landingIds(value);
    const paths = [...new Set(scenes.flatMap((scene) => Object.values(scene.sources)))];
    if (!root || ids.length === 0 || paths.length === 0) return setLanding(null);
    void story.locateIds(root, paths, ids).then((found) => {
      if (!live) return;
      const result = saveLanding(value, (id) => found[id] !== undefined);
      // Nothing found at all: the Stories keep no save-ID files (or are out of step), so nothing can be told.
      if (Object.keys(found).length === 0) return setLanding(null);
      setLanding({landing: result, ...(result.id && found[result.id] ? {at: found[result.id]} : {})});
    }, () => live && setLanding(null));
    return () => {
      live = false;
    };
  }, [root, scenes, value]);

  const findSource = async () => {
    if (landing?.at) {
      useNav.getState().show({workspace: "story", path: landing.at.path, line: landing.at.line});
      return;
    }
    if (typeof sourceId !== "string") return;
    const id = sourceId.replace(/^source:/u, "");
    for (const scene of scenes) {
      for (const path of Object.values(scene.sources)) {
        const sidecar = await fs.read(`${path}.pxids.json`).catch(() => "");
        if (sidecar.includes(id)) {
          useNav.getState().show({workspace: "story", path});
          return;
        }
      }
    }
  };

  const rows: [string, ReactNode][] = [
    [t("saves.field.game"), String(field("gameId") ?? "—")],
    [t("saves.field.engine"), String(field("engineVersion") ?? "—")],
    [t("saves.field.version"), `${String(field("contentVersion") ?? "—")} / ${String(field("saveVersion") ?? "—")}`],
    [t("saves.field.fingerprint"), (
      <span className="flex items-center gap-2">
        <span className="font-mono">{shortHash(typeof fingerprint === "string" ? fingerprint : undefined, 16)}</span>
        {packageInfo && (matches ? <Pill tone="success">{t("saves.matches")}</Pill> : <span title={t("saves.otherBuildHint")}><Pill>{t("saves.otherBuild")}</Pill></span>)}
      </span>
    )],
    [t("saves.field.time"), formatTimestamp(field("timestamp"))],
    [t("saves.field.playtime"), typeof field("playtimeMs") === "number" ? formatPlaytime(field("playtimeMs") as number) : "—"],
    [t("saves.field.chapter"), String(field("chapter") ?? "—")],
  ];
  // How far a player can roll back after loading it (player.rollbackStepsInSaves when it was saved).
  const rollbackSteps = savedRollbackSteps(value);
  if (rollbackSteps !== null) rows.push([t("saves.field.rollback"), rollbackSteps === 0 ? t("saves.rollback.none") : t("saves.rollback.steps", {count: rollbackSteps})]);

  return (
    <div className="space-y-5">
      <Facts rows={rows} />
      {anchor && typeof anchor === "object" && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <p className="text-sm font-medium text-muted-foreground">{t("saves.anchor")}</p>
            {typeof sourceId === "string" && (
              <Button size="xs" variant="ghost" className="ml-auto text-muted-foreground" onClick={() => void findSource()}>{t("saves.findSource")}</Button>
            )}
          </div>
          {landing && landing.landing.kind !== "exact" && (
            <p className="text-sm text-warning">{t(`saves.landing.${landing.landing.kind}`)}</p>
          )}
          <Facts className="font-mono" rows={Object.entries(anchor).map(([key, item]) => [key, typeof item === "object" ? JSON.stringify(item) : String(item)])} />
        </div>
      )}
      {variables && typeof variables === "object" && !Array.isArray(variables) && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-muted-foreground">{t("saves.variables")}</p>
          <Facts className="font-mono" rows={Object.entries(variables).map(([key, item]) => [key, JSON.stringify(item)])} />
        </div>
      )}
      <div className="space-y-1.5">
        <p className="text-sm font-medium text-muted-foreground">{t("saves.raw")}</p>
        <div className="well overflow-x-auto rounded-md p-2 font-mono text-xs leading-[1.125rem]">
          <JsonNode name={null} value={value} depth={0} />
        </div>
      </div>
    </div>
  );
}

function JsonNode({name, value, depth}: {name: string | null; value: Json; depth: number}) {
  const [open, setOpen] = useState(depth < 1);
  const isObject = value !== null && typeof value === "object";
  const entries = useMemo(() => (isObject ? (Array.isArray(value) ? value.map((item, index) => [String(index), item] as const) : Object.entries(value)) : []), [value, isObject]);
  if (!isObject) {
    return (
      <div className="flex gap-1.5" style={{paddingLeft: depth * 12}}>
        {name !== null && <span className="text-muted-foreground">{name}:</span>}
        <span className={cn("selectable break-all", typeof value === "string" ? "text-cat-audio" : typeof value === "number" ? "text-cat-stage" : "text-cat-system")}>{JSON.stringify(value)}</span>
      </div>
    );
  }
  return (
    <div>
      <button type="button" onClick={() => setOpen((current) => !current)} className="flex items-center gap-1 text-left hover:text-foreground" style={{paddingLeft: depth * 12}}>
        <ChevronRight className={cn("size-3 text-faint-foreground transition-transform", open && "rotate-90")} />
        {name !== null && <span className="text-muted-foreground">{name}</span>}
        <span className="text-faint-foreground">{Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}</span>
      </button>
      {open && entries.slice(0, 500).map(([key, item]) => <JsonNode key={key} name={key} value={item} depth={depth + 1} />)}
    </div>
  );
}
