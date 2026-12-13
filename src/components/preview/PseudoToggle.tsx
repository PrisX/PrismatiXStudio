import {Languages} from "lucide-react";
import {useT} from "@/lib/i18n";
import {l10n} from "@/lib/i18n/messages/l10n";
import {usePseudoPreview} from "@/lib/preview/pseudo";
import {IconButton} from "@/components/studio/primitives";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {cn} from "@/lib/utils";

// The switch for the pseudo-localised preview (lib/preview/pseudo.ts): an
// icon button in a panel's tools, or a round chip over a canvas.

function Hint() {
  const t = useT(l10n);
  return (
    <span className="flex max-w-64 flex-col gap-0.5">
      <span className="font-medium">{t("pseudo")}</span>
      <span className="text-sm text-muted-foreground">{t("pseudo.hint")}</span>
    </span>
  );
}

export function PseudoToggle({variant = "button"}: {variant?: "button" | "chip"}) {
  const t = useT(l10n);
  const on = usePseudoPreview((state) => state.on);
  const toggle = usePseudoPreview((state) => state.toggle);
  if (variant === "button") return <IconButton icon={Languages} label={t("pseudo")} active={on} onClick={toggle} data-testid="pseudo-toggle" />;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-pressed={on} aria-label={t("pseudo")} onClick={toggle} data-testid="pseudo-toggle"
          className={cn("inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs font-medium backdrop-blur-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue",
            on ? "border-white/25 bg-white/[0.18] text-white" : "border-white/10 bg-black/55 text-white/70 hover:text-white")}>
          <Languages className="size-3.5" strokeWidth={1.75} />
          <span aria-hidden className="font-mono">Ĥé</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom"><Hint /></TooltipContent>
    </Tooltip>
  );
}
