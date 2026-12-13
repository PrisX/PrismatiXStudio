import * as React from "react";
import {useT} from "@/lib/i18n";
import {assistant as messages} from "@/lib/i18n/messages/assistant";
import {askSurfaceMounted, useAssistantAsk} from "@/lib/mcp/ask";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * An AI assistant asks before something destructive (lib/mcp/ask.ts): delete
 * a file, remove a pack. The assistant's own words (its reason) are shown as
 * plain text, quoted, never as anything that acts.
 */
export function AssistantAsk() {
  const t = useT(messages);
  const question = useAssistantAsk((state) => state.question);
  const answer = useAssistantAsk((state) => state.answer);
  React.useEffect(() => askSurfaceMounted(), []);
  const deleting = question?.kind === "delete";
  return (
    <AlertDialog open={question !== null} onOpenChange={(open) => !open && answer?.("no")}>
      <AlertDialogContent className="glass-strong max-w-md border-white/10 bg-popover" data-testid="assistant-ask">
        <AlertDialogHeader>
          <AlertDialogTitle>{question ? t(deleting ? "ask.deleteTitle" : "ask.removeTitle", {client: question.client}) : ""}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <code className="selectable block truncate rounded-md bg-black px-2 py-1 font-mono text-sm text-foreground" title={question?.target}>{question?.target}</code>
              {question?.reason && (
                <p className="text-sm text-muted-foreground"><span className="text-foreground">{t("ask.reason")}</span> “{question.reason}”</p>
              )}
              <p className="text-sm text-muted-foreground">{t(deleting ? "ask.deleteBody" : "ask.removeBody")}</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => answer?.("no")}>{t("ask.keep")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => answer?.("yes")}>{t(deleting ? "ask.delete" : "ask.remove")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
