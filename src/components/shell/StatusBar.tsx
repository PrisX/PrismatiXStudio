import {Check, CircleAlert, CircleDot, FlaskConical, Loader2, RefreshCw, Terminal} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {play as playMessages} from "@/lib/i18n/messages/play";
import {useDocumentStatus} from "@/lib/project/document-texts";
import {useProject} from "@/lib/project/store";
import {usePlay} from "@/lib/play";
import {useStoryCursor} from "@/lib/story/cursor";
import {useNav} from "@/lib/nav";
import {useStatusSlot} from "./status-slot";

/**
 * How the open game follows edits, beside "Game running": reloading, up to
 * date, or failed (the click opens the first problem, or the Play console).
 */
function FollowIndicator() {
  const tp = useT(playMessages);
  const follow = usePlay((state) => state.follow);
  const failure = usePlay((state) => state.followFailure);
  const status = usePlay((state) => state.status);
  const root = useProject((state) => state.root);
  if (follow === "off") return null;
  if (follow === "failed") {
    const open = () => {
      if (failure?.file?.endsWith(".pxstory") && root) useNav.getState().show({workspace: "story", path: `${root}/${failure.file}`, line: failure.line});
      else useNav.getState().go("play");
    };
    return (
      <button type="button" onClick={open} title={[tp("follow.failed.tip"), failure?.message].filter(Boolean).join("\n")} className="flex items-center gap-1 text-danger hover:underline">
        <CircleAlert className="size-3" /> {tp("follow.failed")}
      </button>
    );
  }
  const busy = follow === "waiting" || follow === "reloading";
  // A Play being started by hand is not a follow reload.
  if (!busy && status !== "running") return null;
  return (
    <span title={tp("follow.tip")} className="flex items-center gap-1">
      {busy ? <RefreshCw className="size-3 animate-spin" /> : <Check className="size-3" />}
      {busy ? tp("follow.reloading") : tp("follow.current")}
    </span>
  );
}

export function StatusBar() {
  const t = useT(common);
  const tp = useT(playMessages);
  const cliSource = useProject((state) => state.cliSource);
  const manifest = useProject((state) => state.manifest);
  const play = usePlay((state) => state.status);
  const live = usePlay((state) => state.mode === "live");
  const at = useStoryCursor((state) => state.at);
  const slot = useStatusSlot((state) => state.content);
  const go = useNav((state) => state.go);

  const {saving, unsaved} = useDocumentStatus();

  return (
    <footer className="flex h-7 shrink-0 items-center gap-3 px-3 text-2xs text-faint-foreground tabular-nums">
      <span className="flex items-center gap-1">
        {saving ? <Loader2 className="size-3 animate-spin" /> : unsaved > 0 ? <CircleDot className="size-3 text-warning" /> : <Check className="size-3" />}
        {saving ? t("status.saving") : unsaved > 0 ? t("status.unsaved", {count: unsaved}) : t("status.saved")}
      </span>
      {manifest?.resolution && (
        <span className="tabular-nums">{manifest.resolution.width}×{manifest.resolution.height}</span>
      )}
      {manifest?.defaultLocale && <span>{manifest.defaultLocale}</span>}
      {at && <span className="font-mono">{at}</span>}
      <div className="min-w-0 flex-1 truncate">{slot}</div>
      {play === "running" && live && (
        // The live Preview answers only start, choices and checkpoint saves: say so, and offer the real game.
        <span className="flex items-center gap-1.5 text-warning">
          <FlaskConical className="size-3" />
          {tp("live.status")}
          <button type="button" onClick={() => void usePlay.getState().start()} className="font-medium text-foreground underline underline-offset-2 hover:text-foreground/80">
            {tp("live.playReal")}
          </button>
        </span>
      )}
      {(play === "running" || play === "starting") && !live && (
        <>
          {play === "running" && (
            <button type="button" onClick={() => go("play")} className="flex items-center gap-1 text-success hover:underline">
              <span className="size-1.5 rounded-full bg-success" /> {tp("status.game")}
            </button>
          )}
          <FollowIndicator />
        </>
      )}
      <span className={cn("flex items-center gap-1", cliSource === null && "text-warning")}>
        <Terminal className="size-3" />
        {cliSource === "project" ? t("status.cli.project") : cliSource === "engine" ? t("status.cli.engine") : t("status.cli.none")}
      </span>
    </footer>
  );
}
