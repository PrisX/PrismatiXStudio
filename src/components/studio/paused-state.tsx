import {ShieldAlert} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {appBasics} from "@/lib/i18n/messages/app";
import {askTrust} from "@/lib/project/trust";
import {Button} from "@/components/ui/button";

// What a screen shows instead of what needs the project's code while the
// project is not trusted (lib/project/trust.ts): one calm line and the one
// action that lifts it. Never an error, never a count from before.
//
//   "block"  centred, in place of a panel's content (a list, a canvas)
//   "inline" one row inside a card or a popover

export function PausedState({message, layout = "block", className}: {
  /** The one line; by default "Checks are paused until you trust this project." */
  message?: string;
  layout?: "block" | "inline";
  className?: string;
}) {
  const t = useT(appBasics);
  const line = message ?? t("restricted.problems");
  if (layout === "inline") {
    return (
      <div data-paused="" className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground", className)}>
        <ShieldAlert className="size-3.5 shrink-0 text-warning" strokeWidth={1.75} />
        <span className="min-w-0">{line}</span>
        <Button size="xs" variant="secondary" onClick={() => askTrust()}>{t("restricted.trust")}</Button>
      </div>
    );
  }
  return (
    <div data-paused="" className={cn("flex flex-col items-center gap-2.5 px-4 py-6 text-center", className)}>
      <ShieldAlert className="size-4.5 text-warning" strokeWidth={1.75} />
      <p className="text-sm text-muted-foreground">{line}</p>
      <Button size="sm" variant="secondary" onClick={() => askTrust()}>{t("restricted.trust")}</Button>
    </div>
  );
}
