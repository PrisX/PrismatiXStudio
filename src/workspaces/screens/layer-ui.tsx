import {ArrowLeft, ChevronRight, Focus} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {screens} from "@/lib/i18n/messages/screens";
import type {LayerRole, LayerSection} from "@/lib/screens/layer-roles";
import {ShortcutKeys} from "@/components/studio/primitives";
import {Button} from "@/components/ui/button";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";

// Small pieces the layers panel, the inspector and the canvas share for
// layer roles and focus mode.

const roleTones: Record<LayerRole, string> = {
  base: "border-edge-strong text-muted-foreground",
  overlay: "border-blue/30 text-blue",
  modal: "border-warning/30 text-warning",
  swap: "border-cat-system/30 text-cat-system",
};

/** A layer's role as a quiet tag; a role the author set is filled, a derived one only outlined. */
export function RoleBadge({role, explicit, className}: {role: LayerRole; explicit: boolean; className?: string}) {
  const t = useT(screens);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-role={role}
          className={cn(
            "inline-flex h-4 shrink-0 items-center rounded-[4px] border px-1 text-[10px] leading-none font-medium whitespace-nowrap",
            roleTones[role], explicit ? "bg-white/[0.06]" : "border-dashed",
            className,
          )}
        >
          {t(`layerRole.${role}`)}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right" className="max-w-64">
        <span className="block">{t(`layerRole.${role}.hint`)}</span>
        <span className="mt-0.5 block text-faint-foreground">{explicit ? t("layerRole.explicit") : t("layerRole.derived")}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/** The HUD state keys: 1 and 2 pick the mode, 3–8 toggle the overlays (as the state bar lists them). */
export const hudModeKeys = {adv: "1", nvl: "2"} as const;
export const hudOverlayKeys = {choices: "3", input: "4", confirm: "5", auto: "6", skip: "7", hidden: "8"} as const;
export const clickViewKey = "c";

/** Above the canvas in focus mode: where you are, and the way back. */
export function FocusBar({screen, name, section, onExit}: {screen: string; name: string; section: LayerSection; onExit(): void}) {
  const t = useT(screens);
  return (
    <div className="hairline-b flex h-9 shrink-0 items-center gap-2 bg-blue/[0.06] px-2" data-testid="focus-bar">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="xs" variant="ghost" className="gap-1 text-xs" onClick={onExit}>
            <ArrowLeft />{t("focus.exit")}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="flex items-center gap-2">{t("focus.exitHint")}<ShortcutKeys shortcut="escape" /></TooltipContent>
      </Tooltip>
      <span className="h-4 w-px shrink-0 bg-edge-strong" />
      <nav aria-label={t("focus.hint")} className="flex min-w-0 items-center gap-1 text-xs">
        <button type="button" onClick={onExit} className="shrink-0 truncate text-muted-foreground hover:text-foreground">{screen}</button>
        <ChevronRight className="size-3 shrink-0 text-faint-foreground" strokeWidth={2} />
        <Focus className="size-3.5 shrink-0 text-blue" strokeWidth={1.75} />
        <span className="truncate font-medium text-foreground">{t(`layers.section.${section}`)}</span>
        <span className="truncate font-mono text-2xs text-faint-foreground">{name}</span>
      </nav>
      <span className="ml-auto hidden shrink-0 truncate text-2xs text-faint-foreground lg:block">{t("focus.hint")}</span>
    </div>
  );
}
