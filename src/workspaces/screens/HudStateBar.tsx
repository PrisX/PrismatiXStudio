import {EyeOff} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT, type MessageTable, type Translate} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import {hudOverlays, toggleOverlay, type HudMode, type HudOverlay, type HudState} from "@/lib/screens/hud-states";
import {Segmented} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {hudModeKeys, hudOverlayKeys} from "./layer-ui";

type ScreenKey = typeof screens extends MessageTable<infer K> ? K : never;
type T = Translate<ScreenKey>;

/** "Dialogue + Choices + Confirm dialog". */
export function hudStateLabel(t: T, state: HudState): string {
  return [t(`hud.mode.${state.mode}`), ...state.overlays.map((overlay) => t(`hud.overlay.${overlay}`))].join(" + ");
}

/**
 * The Player states a HUD can be in, above the canvas: a mode and the
 * overlays that combine with it. Picking one previews it with sample data.
 */
export function HudStateBar({state, active, onChange}: {state: HudState; active: boolean; onChange(state: HudState): void}) {
  const t = useT(screens);
  return (
    <div className="hairline-b flex h-9 shrink-0 items-center gap-2 overflow-x-auto px-2" title={t("hud.hint")}>
      <span className="shrink-0 pl-1 text-xs font-medium text-faint-foreground">{t("hud.title")}</span>
      <Segmented
        size="xs"
        value={active ? state.mode : undefined}
        options={(["adv", "nvl"] as HudMode[]).map((mode) => ({value: mode, label: t(`hud.mode.${mode}`), title: `${t(`hud.mode.${mode}.hint`)} (${hudModeKeys[mode]})`}))}
        onChange={(mode) => onChange({...state, mode})}
      />
      <span className="h-4 w-px shrink-0 bg-edge" />
      <div className="flex items-center gap-1">
        {hudOverlays.map((overlay) => {
          const on = active && state.overlays.includes(overlay);
          return (
            <button
              key={overlay}
              type="button"
              aria-pressed={on}
              title={`${t(`hud.overlay.${overlay}.hint`)} (${hudOverlayKeys[overlay]})`}
              data-testid={`hud-overlay-${overlay}`}
              onClick={() => onChange(toggleOverlay(state, overlay, !on))}
              className={cn(
                "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border px-2 text-sm whitespace-nowrap transition-colors duration-150",
                on ? "border-edge-strong bg-surface-3 text-foreground" : "border-transparent text-muted-foreground hover:bg-white/[0.05] hover:text-foreground",
              )}
            >
              <span className={cn("size-1.5 rounded-full", on ? overlayDot[overlay] : "bg-white/20")} />
              {t(`hud.overlay.${overlay}`)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const overlayDot: Record<HudOverlay, string> = {
  choices: "bg-blue", input: "bg-blue", confirm: "bg-warning", auto: "bg-success", skip: "bg-success", hidden: "bg-white/60",
};

/** Shown over the canvas when the selected layer is not on screen in the previewed state. */
export function HiddenInStateNotice({name, state, showing, bySample, byPlayer, onSwitch}: {name: string; state: HudState; showing: HudState | null; bySample?: boolean; byPlayer?: boolean; onSwitch(state: HudState): void}) {
  const t = useT(screens);
  return (
    <div className="hairline-b flex shrink-0 items-center gap-2 bg-white/[0.025] px-3 py-1.5 text-sm text-muted-foreground">
      <EyeOff className="size-3.5 shrink-0 text-faint-foreground" strokeWidth={1.75} />
      <span className="min-w-0 flex-1 truncate">{byPlayer ? t("hud.shownByPlayer", {name}) : showing ? t("hud.hiddenIn", {name, state: hudStateLabel(t, state)}) : bySample ? t("hud.hiddenBySample", {name}) : t("hud.hiddenAlways", {name})}</span>
      {showing && <Button size="xs" variant="ghost" onClick={() => onSwitch(showing)}>{t("hud.showIn", {state: hudStateLabel(t, showing)})}</Button>}
    </div>
  );
}
