import {Bot, Check, Undo2} from "lucide-react";
import {toast} from "sonner";
import {cn} from "@/lib/utils";
import {useT} from "@/lib/i18n";
import {assistant as messages} from "@/lib/i18n/messages/assistant";
import {keepChanges, revertChange, storyMarks, useAiChanges} from "@/lib/mcp/changes";
import {useProject} from "@/lib/project/store";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {TextButton} from "@/components/studio/form-bits";

/** The change an AI assistant made to any of lines `line`..`line + count - 1` (1-based), still waiting for review. */
function useAiChangeOn(path: string, line: number, count: number): string | null {
  const text = useProject((state) => state.documents[path]?.text);
  return useAiChanges((state) => {
    if (text === undefined || state.batches.length === 0) return null;
    const marks = storyMarks(path, text, state);
    for (let at = line - 1; at < line - 1 + count; at += 1) {
      const change = marks.get(at);
      if (change) return change;
    }
    return null;
  });
}

/**
 * The "changed by AI" chip (lib/mcp/changes.ts) of change `id`: its popover
 * says what the assistant did, with Keep and Revert. Story rows and the
 * Screens layer list and canvas place it.
 */
export function AiChangeChip({id, className, side = "left", testId = "ai-mark"}: {id: string; className?: string; side?: "left" | "right" | "top" | "bottom"; testId?: string}) {
  const t = useT(messages);
  const change = useAiChanges((state) => state.changes[id]);
  if (!change || change.status !== "pending") return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-no-select
          data-testid={testId}
          aria-label={t("mark")}
          title={t("mark.tip", {client: change.client, summary: change.summary})}
          // Neither the row nor the canvas takes the click: it only opens the popover.
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          className={cn("inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-edge-strong bg-surface-3 px-1.5 text-xs text-muted-foreground hover:border-edge-hover hover:text-foreground", className)}
        >
          <Bot className="size-3" strokeWidth={1.75} />
          AI
        </button>
      </PopoverTrigger>
      <PopoverContent side={side} align="start" className="w-72 space-y-2 p-3" onClick={(event) => event.stopPropagation()}>
        <p className="text-sm font-semibold text-foreground">{t("mark")}</p>
        <p className="text-sm text-muted-foreground">{t("mark.tip", {client: change.client, summary: change.summary})}</p>
        <div className="flex justify-end gap-1">
          <TextButton icon={Check} onClick={() => keepChanges([id])}>{t("changes.keep")}</TextButton>
          <TextButton icon={Undo2} onClick={() => void revertChange(id).then((outcome) => {
            if (outcome.ok) toast(t("changes.reverted"));
            else if (outcome.reason === "edited") toast.error(t("changes.edited"));
            else toast.error(t("changes.failed"));
          })}>{t("changes.revert")}</TextButton>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * "Changed by AI" on a Story row (lib/mcp/changes.ts): a small chip at the
 * row's right; its popover says what the assistant did, with Keep and Revert.
 */
export function AiMark({path, line, count}: {path: string; line: number; count: number}) {
  const id = useAiChangeOn(path, line, count);
  if (!id) return null;
  return <AiChangeChip id={id} className="absolute top-0.5 right-1" />;
}
