import {ArrowUpRight, Blocks, CircleAlert, RotateCw} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {studioExtensions as messages} from "@/lib/i18n/messages/studio-extensions";
import {reload, setEnabled, studioVersion, useStudioHost, type SideStatus, type StudioSideState} from "@/lib/extensions/studio/host";
import {Switch} from "@/components/ui/switch";
import {Pill} from "@/components/studio/primitives";
import {TextButton} from "@/components/studio/form-bits";

// Every Studio side of the project's extensions: whether it runs here (and
// why not), what it may touch, what it adds, a switch, and its last error.

const tones: Record<SideStatus, "neutral" | "blue" | "success" | "warning" | "danger"> = {
  loaded: "success",
  loading: "neutral",
  asking: "blue",
  notAllowed: "neutral",
  incompatible: "warning",
  error: "danger",
};

export function StudioSidesView({onOpenExtension}: {onOpenExtension(rel: string): void}) {
  const t = useT(messages);
  const sides = useStudioHost((state) => state.sides);
  const list = Object.values(sides).sort((a, b) => a.id.localeCompare(b.id));
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="hairline-b flex shrink-0 items-center gap-3 px-4 py-3">
        <Blocks className="size-4.5 shrink-0 text-cat-system" strokeWidth={1.75} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium text-foreground">{t("view.title")}</h2>
          <p className="truncate text-2xs text-faint-foreground">{t("view.studio", {version: studioVersion})}</p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl space-y-4 px-6 py-5">
          <p className="text-xs leading-relaxed text-muted-foreground">{t("view.description")}</p>
          {list.length === 0 ? (
            <p className="text-xs text-faint-foreground">{t("view.empty")}</p>
          ) : (
            <div className="well divide-y divide-white/[0.04] rounded-lg">
              {list.map((side) => <SideRow key={side.id} side={side} onOpen={() => onOpenExtension(side.rel)} />)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SideRow({side, onOpen}: {side: StudioSideState; onOpen(): void}) {
  const t = useT(messages);
  const on = side.status === "loaded" || side.status === "loading" || side.status === "error";
  const contributes = side.contributes;
  const adds = [
    {label: t("contrib.assetTypes"), names: (contributes.assetTypes ?? []).map((item) => item?.displayName || item?.id)},
    {label: t("contrib.inspectors"), names: (contributes.inspectors ?? []).map((item) => item?.displayName || item?.assetType)},
    {label: t("contrib.parameterOptions"), names: (contributes.parameterOptions ?? []).map((item) => `${side.id}:${item?.id}`)},
    {label: t("contrib.importers"), names: (contributes.importers ?? []).map((item) => item?.displayName || item?.id)},
  ].filter((item) => item.names.length > 0);
  return (
    <div className="space-y-2 px-3 py-3" data-testid={`studio-side-${side.id}`}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 truncate font-mono text-xs text-foreground">{side.id}</span>
        <span className="shrink-0 font-mono text-2xs text-faint-foreground">v{side.version}</span>
        <Pill tone={tones[side.status]}>{t(`status.${side.status}`)}</Pill>
        <Pill>{side.game ? t("side.alsoGame") : t("side.studioOnly")}</Pill>
        {side.installed && <Pill tone="blue">{t("side.installed")}</Pill>}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {(side.status === "error" || side.status === "loaded") && (
            <button type="button" title={t("side.reload")} aria-label={t("side.reload")} onClick={() => reload(side.id)}
              className="inline-flex size-6 items-center justify-center rounded text-faint-foreground hover:bg-white/[0.08] hover:text-foreground">
              <RotateCw className="size-3" />
            </button>
          )}
          <Switch checked={on} disabled={side.status === "incompatible"} aria-label={t("side.switch")} title={t("side.switch")}
            onCheckedChange={(next) => setEnabled(side.id, next)} />
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="min-w-0 truncate font-mono text-2xs text-faint-foreground" title={side.rel}>{side.rel}</span>
        <TextButton onClick={onOpen}>{t("side.open")}<ArrowUpRight className="size-3" /></TextButton>
      </div>
      <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt className="text-2xs leading-5 text-faint-foreground">{t("side.permissions")}</dt>
        <dd className="font-mono text-2xs leading-5 text-muted-foreground">{side.permissions.length > 0 ? side.permissions.join(", ") : t("side.none")}</dd>
        {adds.map((item) => (
          <div key={item.label} className="contents">
            <dt className="text-2xs leading-5 text-faint-foreground">{item.label}</dt>
            <dd className="truncate text-2xs leading-5 text-muted-foreground" title={item.names.join(", ")}>{item.names.join(", ")}</dd>
          </div>
        ))}
      </dl>
      {side.status === "incompatible" && (
        <p className="text-2xs text-warning">{t("side.incompatible", {range: side.requiredStudioVersion || "—", version: studioVersion})}</p>
      )}
      {side.status === "notAllowed" && <p className="text-2xs text-faint-foreground">{t("side.notAllowed")}</p>}
      {side.error && (
        <div className={cn("flex items-start gap-1.5 rounded-md border px-2.5 py-2 text-2xs leading-relaxed",
          "border-danger/20 bg-danger/[0.06] text-danger")} data-testid="studio-side-error">
          <CircleAlert className="mt-px size-3 shrink-0" strokeWidth={1.75} />
          <span className="min-w-0 font-mono break-words whitespace-pre-wrap">{side.error}</span>
        </div>
      )}
    </div>
  );
}
