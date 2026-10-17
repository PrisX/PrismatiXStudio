import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useNav} from "@/lib/nav";
import {usePlay} from "@/lib/play";
import {workspaces, type WorkspaceEntry} from "@/workspaces/registry";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {ShortcutKeys} from "@/components/studio/primitives";

function RailButton({entry}: {entry: WorkspaceEntry}) {
  const t = useT(common);
  const active = useNav((state) => state.workspace === entry.id);
  const go = useNav((state) => state.go);
  const playing = usePlay((state) => state.status === "running");
  const Icon = entry.icon;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={t(`ws.${entry.id}`)}
          aria-current={active ? "page" : undefined}
          onClick={() => go(entry.id)}
          className={cn(
            "group relative flex w-full flex-col items-center gap-1 rounded-lg py-[7px] transition-colors duration-150",
            active ? "text-foreground" : "text-faint-foreground hover:text-foreground",
          )}
        >
          <span
            className={cn(
              "flex size-8 items-center justify-center rounded-md border transition-colors duration-150",
              active ? "border-edge-strong bg-surface-3 shadow-[0_1px_2px_rgb(0_0_0/0.6)]" : "border-transparent group-hover:bg-white/[0.06]",
            )}
          >
            <Icon className="size-4" strokeWidth={active ? 1.9 : 1.6} />
          </span>
          <span className={cn("text-[11px] leading-none whitespace-nowrap", active && "font-medium")}>{t(`ws.${entry.id}`)}</span>
          {entry.id === "play" && playing && <span className="absolute top-2 right-3 size-1.5 rounded-full bg-success" />}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="flex flex-col gap-0.5 py-1.5">
        <span className="flex items-center gap-2">
          <span className="font-medium">{t(`ws.${entry.id}`)}</span>
          <ShortcutKeys shortcut={entry.shortcut} />
        </span>
        <span className="text-[11px] text-muted-foreground">{t(`ws.${entry.id}.hint`)}</span>
      </TooltipContent>
    </Tooltip>
  );
}

export function ActivityRail() {
  const primary = workspaces.filter((entry) => !entry.secondary);
  const secondary = workspaces.filter((entry) => entry.secondary);
  return (
    <nav aria-label="Workspaces" className="flex w-[60px] shrink-0 flex-col items-stretch gap-0.5 px-1 pb-2">
      {primary.map((entry) => <RailButton key={entry.id} entry={entry} />)}
      <div className="mt-auto flex flex-col gap-0.5 pt-2">
        <span className="mx-auto mb-1 h-px w-6 bg-edge-strong" aria-hidden />
        {secondary.map((entry) => <RailButton key={entry.id} entry={entry} />)}
      </div>
    </nav>
  );
}
