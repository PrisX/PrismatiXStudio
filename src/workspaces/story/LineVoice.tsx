import * as React from "react";
import {MicOff} from "lucide-react";
import {create} from "zustand";
import {story as storyBridge} from "@/lib/host/bridge";
import {useT} from "@/lib/i18n";
import {voice as messages} from "@/lib/i18n/messages/voice";
import {useProject} from "@/lib/project/store";
import {recordingOf, voiceFolder} from "@/lib/voice/engine";
export {subLine} from "@/lib/voice/engine";
import {Tooltip, TooltipContent, TooltipTrigger} from "@/components/ui/tooltip";
import {AudioButton} from "./media";

// A line's own recording, named by its line ID (engine d61b4c56): the Story
// editor plays it beside the line, and marks a line without one once the
// project has recordings by line ID at all. The IDs are those of the Story
// as saved (its .pxids.json); they are read again a moment after each save.

interface LineIds {
  saved: string;
  /** Line number → line ID. */
  byLine: Map<number, string>;
}

const useLineIds = create<{byPath: Record<string, LineIds | undefined>}>(() => ({byPath: {}}));
const loading = new Map<string, string>();

function load(root: string, path: string, saved: string) {
  if (loading.get(path) === saved) return;
  loading.set(path, saved);
  // The ID file is written just after the Story is saved.
  window.setTimeout(() => {
    void storyBridge.lineIds(root, path).then((found) => {
      if (loading.get(path) !== saved) return;
      const byLine = new Map<number, string>();
      for (const [id, where] of Object.entries(found)) byLine.set(where.line, id);
      useLineIds.setState((state) => ({byPath: {...state.byPath, [path]: {saved, byLine}}}));
    }).catch(() => loading.delete(path));
  }, 600);
}

/** The project's recordings named by line ID (project-relative, lower case). */
function useVoiceFiles(): ReadonlySet<string> {
  const files = useProject((state) => state.files);
  const rel = useProject((state) => state.rel);
  return React.useMemo(() => new Set(files.map((file) => rel(file.path)).filter((path) => path.startsWith(`${voiceFolder}/`)).map((path) => path.toLowerCase())), [files, rel]);
}

export function LineVoice({path, line}: {path: string | undefined; line: number}) {
  const t = useT(messages);
  const root = useProject((state) => state.root);
  const saved = useProject((state) => (path ? state.documents[path]?.saved : undefined));
  const ids = useLineIds((state) => (path ? state.byPath[path] : undefined));
  const files = useVoiceFiles();
  React.useEffect(() => {
    if (root && path && saved !== undefined && ids?.saved !== saved) load(root, path, saved);
  }, [root, path, saved, ids?.saved]);
  if (!root || !path || files.size === 0) return null;
  const id = ids?.byLine.get(line);
  if (!id) return null;
  const recording = recordingOf(files, voiceFolder, id);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span data-no-select data-line-voice={recording ? "recorded" : "missing"} className="inline-flex shrink-0 items-center pt-[3px]">
          {recording ? <AudioButton path={`${root}/${recording}`} />
            : <MicOff aria-label={t("story.missing")} className="size-3.5 text-faint-foreground" strokeWidth={1.75} />}
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom">{recording ? t("story.play") : t("story.missing")}</TooltipContent>
    </Tooltip>
  );
}
