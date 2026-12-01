import {ChevronDown, FlaskConical, Loader2, Play, Square, TextCursor} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {play as playMessages} from "@/lib/i18n/messages/play";
import {usePlay} from "@/lib/play";
import {useStoryCursor} from "@/lib/story/cursor";
import {ShortcutKeys} from "@/components/studio/primitives";
import {DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";

/**
 * Play: the real game (F5), from the title. The menu beside it starts it at
 * the Story cursor (Shift+F5), turns following edits on or off (the open game
 * reloads after each save), or opens the live Preview, which reloads on
 * every edit but only handles start, choices and checkpoint saves.
 */
export function PlayButton() {
  const t = useT(common);
  const tp = useT(playMessages);
  const status = usePlay((state) => state.status);
  const following = usePlay((state) => state.follow !== "off");
  const cursor = useStoryCursor((state) => state.at);
  const running = status === "running" || status === "starting";
  const {start, stop} = usePlay.getState();
  const edge = running ? "border border-edge-strong bg-surface text-foreground hover:bg-surface-3" : "bg-primary text-primary-foreground hover:bg-[#cfcfcf]";

  return (
    <div data-tour="play" className="flex items-stretch">
      <button
        type="button"
        onClick={() => void (running ? stop() : start())}
        title={running ? t("action.stop") : `${tp("menu.game")} · ${tp("menu.game.detail")}`}
        className={cn("flex h-7 items-center gap-1.5 rounded-l-md pr-2 pl-2.5 text-xs font-medium transition-colors duration-150", edge)}
      >
        {status === "starting" ? <Loader2 className="size-3.5 animate-spin" /> : running ? <Square className="size-3 fill-current" /> : <Play className="size-3.5 fill-current" />}
        {running ? t("action.stop") : t("action.play")}
        <span className="ml-0.5 font-mono text-2xs opacity-55">F5</span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={tp("menu.label")}
          className={cn("flex h-7 w-6 items-center justify-center rounded-r-md transition-colors duration-150", edge, running ? "border-l-0" : "border-l border-black/20")}
        >
          <ChevronDown className="size-3.5" strokeWidth={1.75} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          <DropdownMenuItem onSelect={() => void start()}>
            <Play /> {tp("menu.game")}
            <span className="ml-auto text-2xs text-faint-foreground">{tp("menu.game.detail")}</span>
            <ShortcutKeys shortcut="f5" />
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!cursor} onSelect={() => cursor && void start({at: cursor})} title={cursor ? undefined : tp("preview.noCursor")}>
            <TextCursor /> {tp("menu.here")}
            {cursor && <span className="ml-auto max-w-28 truncate font-mono text-2xs text-faint-foreground">{cursor}</span>}
            <ShortcutKeys shortcut="shift+f5" className={cursor ? undefined : "ml-auto"} />
          </DropdownMenuItem>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuCheckboxItem checked={following} onCheckedChange={(on) => usePlay.getState().setFollow(on === true)} onSelect={(event) => event.preventDefault()}>
                {tp("follow.toggle")}
              </DropdownMenuCheckboxItem>
            </TooltipTrigger>
            <TooltipContent side="left" className="max-w-64">{tp("follow.tip")}</TooltipContent>
          </Tooltip>
          <DropdownMenuSeparator />
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuItem onSelect={() => void start({mode: "live", at: cursor ?? undefined})}>
                <FlaskConical /> {tp("menu.live")}
                <span className="ml-auto text-2xs text-faint-foreground">{tp("menu.live.detail")}</span>
              </DropdownMenuItem>
            </TooltipTrigger>
            <TooltipContent side="left" className="max-w-64">{tp("menu.live.tip")}</TooltipContent>
          </Tooltip>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
