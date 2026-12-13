import * as React from "react";
import {Check, FileText, Undo2} from "lucide-react";
import {toast} from "sonner";
import {useT} from "@/lib/i18n";
import {assistant as messages} from "@/lib/i18n/messages/assistant";
import {keepBatch, keepChanges, revertBatch, revertChange, useAiChanges, type AiChange, type RevertOutcome} from "@/lib/mcp/changes";
import {useNav} from "@/lib/nav";
import {useProject} from "@/lib/project/store";
import {TextButton} from "@/components/studio/form-bits";

// What an AI assistant changed and the author has not kept or reverted yet,
// by request (batch): each change with Keep and Revert, and both for the
// whole request. Used by the AI assistant panel and the status bar's strip.

function useReport() {
  const t = useT(messages);
  return (outcome: RevertOutcome) => {
    if (outcome.ok) toast(t("changes.reverted"));
    else if (outcome.reason === "edited") toast.error(t("changes.edited"));
    else if (outcome.reason === "failed") toast.error(t("changes.failed"));
  };
}

function open(change: AiChange) {
  const file = change.files[0];
  if (!file) return;
  if (change.kind === "story") useNav.getState().show({workspace: "story", path: file.path});
  else if (change.scope === "screens") useNav.getState().go("screens");
  else if (change.scope === "cast") useNav.getState().go("cast");
  else if (change.scope === "project") useNav.getState().show({workspace: "project", item: "general"});
}

function ChangeRow({change}: {change: AiChange}) {
  const t = useT(messages);
  const report = useReport();
  const rel = useProject((state) => state.rel);
  const file = change.files[0];
  return (
    <li className="flex items-center gap-2 py-1 pr-1 pl-2" data-testid="ai-change">
      <FileText className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
      <button type="button" onClick={() => open(change)} className="min-w-0 flex-1 truncate text-left text-sm text-foreground hover:underline" title={file ? rel(file.path) : undefined}>
        {change.summary}
      </button>
      <TextButton icon={Check} onClick={() => keepChanges([change.id])}>{t("changes.keep")}</TextButton>
      <TextButton icon={Undo2} onClick={() => void revertChange(change.id).then(report)}>{t("changes.revert")}</TextButton>
    </li>
  );
}

/** Pending changes by request, newest request first; `limit` requests at most. */
export function AiChangesList({limit = 10, className}: {limit?: number; className?: string}) {
  const t = useT(messages);
  const report = useReport();
  const batches = useAiChanges((state) => state.batches);
  const changes = useAiChanges((state) => state.changes);
  const shown = React.useMemo(() => batches
    .map((batch) => ({batch, pending: batch.changes.map((id) => changes[id]).filter((change): change is AiChange => change?.status === "pending")}))
    .filter((item) => item.pending.length > 0)
    .reverse()
    .slice(0, limit), [batches, changes, limit]);
  if (shown.length === 0) return <p className="px-1 py-2 text-sm text-muted-foreground">{t("changes.none")}</p>;
  return (
    <div className={className}>
      {shown.map(({batch, pending}) => (
        <section key={batch.id} className="py-1" data-testid="ai-batch">
          <div className="flex items-center gap-2 py-1 pr-1 pl-2">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{t("changes.batch", {client: batch.client, count: pending.length})}</span>
            <TextButton icon={Check} onClick={() => keepBatch(batch.id)}>{t("changes.keepAll")}</TextButton>
            <TextButton icon={Undo2} onClick={() => void revertBatch(batch.id).then(report)} data-testid="ai-revert-batch">{t("changes.revertAll")}</TextButton>
          </div>
          <ul>{pending.map((change) => <ChangeRow key={change.id} change={change} />)}</ul>
        </section>
      ))}
    </div>
  );
}
