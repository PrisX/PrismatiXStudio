import {useState} from "react";
import {ArrowDown, ListPlus, Repeat, X} from "lucide-react";
import {useT} from "@/lib/i18n";
import {story} from "@/lib/i18n/messages/story";
import {useResolveStoryAsset} from "@/lib/project/assets";
import {readParam} from "@/lib/story/edit";
import type {CommandBlock} from "@/lib/story/model";
import {trackWords} from "@/lib/story/staging";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {IconButton} from "@/components/studio/primitives";
import {InfoTip} from "@/components/studio/info-tip";
import {LoopEditor} from "@/components/studio/LoopEditor";
import {AssetField} from "./ParamFields";
import {AudioButton, Chip} from "./media";
import {setParams, setTracks} from "./controller";

// The music row's tracks: one or several (接著播放: each plays once, the last
// loops; `[bgm opening then theme]`), each picked from the project's music
// and played with its button, and the loop points of the track that loops,
// on its waveform. [bgm.queue] takes the same list.

export function MusicFields({block, index}: {block: CommandBlock; index: number}) {
  const t = useT(story);
  const tracks = trackWords(block.args);
  const [adding, setAdding] = useState(false);
  const [looping, setLooping] = useState(false);
  const resolve = useResolveStoryAsset();
  const category = block.name === "ambience" ? "ambience" : "bgm";
  const chained = block.name !== "ambience";
  const last = tracks.at(-1);
  const lastPath = last ? resolve(category, last) : undefined;
  const loops = readParam(block, "loop") !== "false";
  const write = (next: string[]) => setTracks(index, next);
  return (
    <div className="space-y-2">
      {(tracks.length === 0 ? [undefined] : tracks).map((track, at) => (
        <div key={at} className="space-y-1">
          {at > 0 && <span className="flex items-center gap-1 pl-1 text-sm text-muted-foreground"><ArrowDown className="size-3" strokeWidth={1.75} />{t("music.then")}</span>}
          <div className="flex items-start gap-1">
            <span className="min-w-0 flex-1">
              <AssetField category={category} value={track} onChange={(value) => {
                const next = [...tracks];
                if (value === undefined) next.splice(at, 1);
                else next[at] = value;
                write(next);
              }} />
            </span>
            {tracks.length > 1 && <IconButton icon={X} label={t("music.removeTrack")} onClick={() => write(tracks.filter((_, item) => item !== at))} />}
          </div>
        </div>
      ))}
      {adding && (
        <div className="space-y-1">
          <span className="flex items-center gap-1 pl-1 text-sm text-muted-foreground"><ArrowDown className="size-3" strokeWidth={1.75} />{t("music.then")}</span>
          <AssetField category={category} value={undefined} onChange={(value) => {
            if (value) write([...tracks, value]);
            setAdding(false);
          }} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {chained && tracks.length > 0 && !adding && (
          <button type="button" onClick={() => setAdding(true)}
            className="flex h-7 items-center gap-1.5 rounded-md border border-dashed border-edge-strong px-2 text-sm text-muted-foreground hover:text-foreground">
            <ListPlus className="size-3.5" strokeWidth={1.75} />{t("music.thenPlay")}
            <InfoTip>{t("music.thenHint")}</InfoTip>
          </button>
        )}
        {lastPath && loops && (
          <button type="button" onClick={() => setLooping(true)}
            className="flex h-7 items-center gap-1.5 rounded-md border border-edge-strong px-2 text-sm text-muted-foreground hover:text-foreground">
            <Repeat className="size-3.5" strokeWidth={1.75} />{t("music.loopPoints")}
          </button>
        )}
        {(readParam(block, "loop-start") || readParam(block, "loop-end")) && (
          <Chip><Repeat className="size-3" strokeWidth={1.75} />{readParam(block, "loop-start") ?? "0"}–{readParam(block, "loop-end") ?? "∎"}</Chip>
        )}
      </div>
      <Dialog open={looping} onOpenChange={setLooping}>
        <DialogContent className="max-w-[34rem]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">{last && <AudioButton category={category} name={last} />}{t("music.loopTitle", {track: last ?? ""})}</DialogTitle>
            <DialogDescription>{t("music.loopHint")}</DialogDescription>
          </DialogHeader>
          {lastPath && (
            <LoopEditor
              path={lastPath}
              value={{start: readParam(block, "loop-start"), end: readParam(block, "loop-end")}}
              onApply={(value) => {
                setParams(index, {"loop-start": value.start, "loop-end": value.end});
                setLooping(false);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
