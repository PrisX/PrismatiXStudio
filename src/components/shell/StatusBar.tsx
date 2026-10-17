import {Check, CircleDot, Loader2, Terminal} from "lucide-react";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {useProject} from "@/lib/project/store";
import {usePlay} from "@/lib/play";
import {useStoryCursor} from "@/lib/story/cursor";
import {useNav} from "@/lib/nav";
import {useStatusSlot} from "./status-slot";

export function StatusBar() {
  const t = useT(common);
  const documents = useProject((state) => state.documents);
  const cliSource = useProject((state) => state.cliSource);
  const manifest = useProject((state) => state.manifest);
  const play = usePlay((state) => state.status);
  const at = useStoryCursor((state) => state.at);
  const slot = useStatusSlot((state) => state.content);
  const go = useNav((state) => state.go);

  const docs = Object.values(documents);
  const saving = docs.some((doc) => doc.saving);
  const unsaved = docs.filter((doc) => doc.text !== doc.saved).length;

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
      {play === "running" && (
        <button type="button" onClick={() => go("play")} className="flex items-center gap-1 text-success hover:underline">
          <span className="size-1.5 rounded-full bg-success" /> Preview
        </button>
      )}
      <span className={cn("flex items-center gap-1", cliSource === null && "text-warning")}>
        <Terminal className="size-3" />
        {cliSource === "project" ? t("status.cli.project") : cliSource === "engine" ? t("status.cli.engine") : t("status.cli.none")}
      </span>
    </footer>
  );
}
