import {Check, CircleAlert, CircleDot, FlaskConical, Loader2, RefreshCw, ShieldAlert, Terminal} from "lucide-react";
import {appBasics} from "@/lib/i18n/messages/app";
import {askTrust} from "@/lib/project/trust";
import {cn} from "@/lib/utils";
import {localeName, useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {play as playMessages} from "@/lib/i18n/messages/play";
import {useDocumentStatus} from "@/lib/project/document-texts";
import {useProject} from "@/lib/project/store";
import {usePlay} from "@/lib/play";
import {useStoryCursor} from "@/lib/story/cursor";
import {useNav} from "@/lib/nav";
import {useStatusSlot} from "./status-slot";
import {ActivityPopover} from "./ActivityPopover";
import {AssistantStrip} from "./AssistantStrip";
import {InfoTip} from "@/components/studio/info-tip";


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
  const sceneId = useStoryCursor((state) => state.sceneId);
  const line = useStoryCursor((state) => state.line);
  const slot = useStatusSlot((state) => state.content);
  const go = useNav((state) => state.go);

  const {saving, unsaved} = useDocumentStatus();
  const ta = useT(appBasics);
  const restricted = useProject((state) => state.codeTrust === "restricted" || state.codeTrust === "ask");

  return (
    <footer className="flex h-7 shrink-0 items-center gap-3 px-3 text-xs text-faint-foreground tabular-nums">
      <span className="flex items-center gap-1" title={t("status.saved.hint")}>
        {saving ? <Loader2 className="size-3 animate-spin" /> : unsaved > 0 ? <CircleDot className="size-3 text-warning" /> : <Check className="size-3" />}
        {saving ? t("status.saving") : unsaved > 0 ? t("status.unsaved", {count: unsaved}) : t("status.saved")}
      </span>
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
      {restricted && (
        // Restricted (not trusted): said here as long as it lasts, with the way to trust it.
        <button
          type="button"
          onClick={() => askTrust()}
          title={ta("restricted.chip.hint")}
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-warning/30 bg-warning/[0.08] px-1.5 text-sm leading-5 text-warning hover:bg-warning/15"
        >
          <ShieldAlert className="size-3.5" strokeWidth={1.75} />
          {ta("restricted.chip")}
          <span className="font-medium text-foreground underline underline-offset-2">{ta("restricted.chipAction")}</span>
        </button>
      )}
      <AssistantStrip />
      <ActivityPopover />
      {cliSource === null && (
        // Only a missing engine is worth a word here; which engine runs is in the details.
        <span className="flex items-center gap-1 text-warning">
          <Terminal className="size-3" />
          {t("status.engine.none")}
        </span>
      )}
      <InfoTip label={t("status.details")} side="top">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t("status.saved")}</dt>
          <dd>{t("status.saved.hint")}</dd>
          {manifest?.resolution && <><dt className="text-muted-foreground">{t("status.details.size")}</dt><dd className="tabular-nums">{manifest.resolution.width}×{manifest.resolution.height}</dd></>}
          {manifest?.defaultLocale && <><dt className="text-muted-foreground">{t("status.details.language")}</dt><dd>{localeName(manifest.defaultLocale)} <span className="font-mono text-xs text-faint-foreground">{manifest.defaultLocale}</span></dd></>}
          {sceneId && <><dt className="text-muted-foreground">{t("status.details.at")}</dt><dd>{line ? t("status.details.atValue", {scene: sceneId, line}) : sceneId}</dd></>}
          <dt className="text-muted-foreground">{t("status.details.engine")}</dt>
          <dd className={cn(cliSource === null && "text-warning")}>{t(cliSource === "project" ? "status.details.engine.project" : cliSource === "engine" ? "status.details.engine.engine" : "status.details.engine.none")}</dd>
        </dl>
      </InfoTip>
    </footer>
  );
}
