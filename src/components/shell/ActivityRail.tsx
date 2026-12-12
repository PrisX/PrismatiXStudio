import {ChevronsDown, ChevronsUp} from "lucide-react";
import {t as translateNow} from "@/lib/i18n";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useNav} from "@/lib/nav";
import {usePlay} from "@/lib/play";
import {useWorkspaceMode} from "@/lib/workspace-mode";
import {railWorkspaces, simpleWorkspaces} from "@/lib/workspace-tiers";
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
            "group relative flex w-full flex-col items-center gap-1 rounded-lg py-[0.4375rem] transition-colors duration-150",
            active ? "text-foreground" : "text-faint-foreground hover:text-foreground",
          )}
        >
          {/* The current workspace: a light marker on the window edge and a soft fill, no box. */}
          <span
            aria-hidden
            className={cn(
              "absolute top-[1.4375rem] -left-1 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-foreground transition-[opacity,scale] duration-200 ease-out",
              active ? "opacity-100" : "scale-y-0 opacity-0",
            )}
          />
          <span
            className={cn(
              "flex h-8 w-10 items-center justify-center rounded-lg transition-colors duration-150",
              active ? "bg-white/[0.09]" : "group-hover:bg-white/[0.05]",
            )}
          >
            <Icon className="size-[1.125rem]" strokeWidth={active ? 2 : 1.6} />
          </span>
          {/* A name too long for the rail wraps into two even lines, not one with a lone word or character; a single
              word may use the rail's side padding first ("Extensions" stays whole). */}
          <span className={cn("-mx-1 max-w-[calc(100%+0.5rem)] text-center text-sm leading-tight text-balance [overflow-wrap:anywhere]", active ? "font-medium text-foreground" : "")}>{t(`ws.${entry.id}`)}</span>
          {entry.id === "play" && playing && <span className="absolute top-2 right-3 size-1.5 rounded-full bg-success" />}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="flex flex-col gap-0.5 py-1.5">
        <span className="flex items-center gap-2">
          <span className="font-medium">{t(`ws.${entry.id}`)}</span>
          <ShortcutKeys shortcut={entry.shortcut} />
        </span>
        <span className="text-sm text-muted-foreground">{t(`ws.${entry.id}.hint`)}</span>
      </TooltipContent>
    </Tooltip>
  );
}

function Divider() {
  return <span className="mx-auto my-1 h-px w-6 bg-edge-strong" aria-hidden />;
}

/** Switches between the five workspaces a first game needs and all of them. */
function ModeButton() {
  const t = useT(common);
  const mode = useWorkspaceMode((state) => state.mode);
  const setMode = useWorkspaceMode((state) => state.setMode);
  const full = mode === "full";
  const Icon = full ? ChevronsUp : ChevronsDown;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={t(full ? "mode.simple" : "mode.full")}
          onClick={() => setMode(full ? "simple" : "full")}
          data-tour="mode"
          className="group flex w-full flex-col items-center gap-1 rounded-lg py-[0.4375rem] text-faint-foreground transition-colors duration-150 hover:text-foreground"
        >
          <span className="flex h-8 w-10 items-center justify-center rounded-lg transition-colors duration-150 group-hover:bg-white/[0.05]">
            <Icon className="size-[1.125rem]" strokeWidth={1.6} />
          </span>
          <span className="max-w-full text-center text-sm leading-tight">{t(full ? "mode.less" : "mode.more")}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="flex flex-col gap-0.5 py-1.5">
        <span className="font-medium">{t(full ? "mode.simple" : "mode.full")}</span>
        <span className="max-w-52 text-sm text-muted-foreground">{t(full ? "mode.simple.hint" : "mode.full.hint")}</span>
      </TooltipContent>
    </Tooltip>
  );
}

export function ActivityRail() {
  const mode = useWorkspaceMode((state) => state.mode);
  const active = useNav((state) => state.workspace);
  const shown = railWorkspaces(workspaces, mode, active);
  const primary = shown.filter((entry) => !entry.secondary);
  const secondary = shown.filter((entry) => entry.secondary);
  // Full mode sets the five a first game needs apart from the rest.
  const core = primary.filter((entry) => simpleWorkspaces.includes(entry.id));
  const more = primary.filter((entry) => !simpleWorkspaces.includes(entry.id));
  return (
    <nav aria-label={translateNow(common, "a11y.workspaces")} data-tour="rail" className="flex w-[4.75rem] shrink-0 flex-col items-stretch gap-0.5 overflow-y-auto px-1 pb-2 [scrollbar-width:none]">
      {core.map((entry) => <RailButton key={entry.id} entry={entry} />)}
      {more.length > 0 && <Divider />}
      {more.map((entry) => <RailButton key={entry.id} entry={entry} />)}
      <div className="mt-auto flex flex-col gap-0.5 pt-2">
        <Divider />
        {secondary.map((entry) => <RailButton key={entry.id} entry={entry} />)}
        <ModeButton />
      </div>
    </nav>
  );
}
