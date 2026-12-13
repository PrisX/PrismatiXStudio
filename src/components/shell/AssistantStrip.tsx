import {Bot, Loader2, Settings2} from "lucide-react";
import {useT} from "@/lib/i18n";
import {assistant as messages, type AssistantKey} from "@/lib/i18n/messages/assistant";
import {pendingChanges, useAiChanges} from "@/lib/mcp/changes";
import {pageId, useAssistant} from "@/lib/mcp/host";
import {useNav} from "@/lib/nav";
import {cn} from "@/lib/utils";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {AiChangesList} from "@/components/studio/AiChanges";
import {TextButton} from "@/components/studio/form-bits";

/** The words for what a tool is doing ("Editing a scene"). */
export function activityWords(t: (key: AssistantKey) => string, tool: string): string {
  return t(`tool.${tool}` as AssistantKey);
}

/**
 * The status bar's AI assistant strip, while it is on: what the assistant is
 * doing now, how many of its changes wait for review; the popover lists them
 * with Keep and Revert.
 */
export function AssistantStrip() {
  const t = useT(messages);
  const enabled = useAssistant((state) => state.status?.enabled === true && state.status.host?.pageId === pageId);
  const current = useAssistant((state) => state.current);
  const pending = useAiChanges((state) => pendingChanges(state).length);
  if (!enabled && pending === 0) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="assistant-strip"
          className={cn("flex max-w-80 shrink-0 items-center gap-1.5 rounded-md px-1.5 text-sm leading-5 hover:bg-white/[0.06]", current ? "text-foreground" : "text-muted-foreground")}
        >
          {current ? <Loader2 className="size-3.5 animate-spin" strokeWidth={1.75} /> : <Bot className="size-3.5" strokeWidth={1.75} />}
          <span className="min-w-0 truncate">{current ? t("strip.working", {client: current.client, activity: activityWords(t, current.tool)}) : t("strip.on")}</span>
          {pending > 0 && <span className="shrink-0 rounded-full border border-edge-strong bg-surface-3 px-1.5 text-xs text-foreground">{t("strip.pending", {count: pending})}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-[26rem] p-2">
        <div className="flex items-center gap-2 px-1 pb-1">
          <Bot className="size-4 text-muted-foreground" strokeWidth={1.75} />
          <span className="flex-1 text-sm font-semibold text-foreground">{t("changes.title")}</span>
          <TextButton icon={Settings2} onClick={() => useNav.getState().show({workspace: "project", item: "assistant"})}>{t("strip.open")}</TextButton>
        </div>
        <div className="max-h-80 overflow-y-auto border-t border-edge pt-1">
          <AiChangesList />
        </div>
      </PopoverContent>
    </Popover>
  );
}
