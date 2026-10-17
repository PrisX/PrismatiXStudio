import {Redo2, Undo2} from "lucide-react";
import {useT} from "@/lib/i18n";
import {project as messages} from "@/lib/i18n/messages/project";
import {IconButton} from "@/components/studio/primitives";
import type {EditHistoryHandle} from "./history";

/** The Undo and Redo buttons of a workspace toolbar; the tooltip names the step. */
export function HistoryButtons({history, side}: {history: EditHistoryHandle; side?: "top" | "bottom"}) {
  const t = useT(messages);
  return (
    <>
      <IconButton
        icon={Undo2}
        label={history.undoLabel ? t("history.undoLabel", {label: history.undoLabel}) : t("history.undo")}
        shortcut="mod+z"
        side={side}
        disabled={!history.canUndo}
        onClick={history.undo}
      />
      <IconButton
        icon={Redo2}
        label={history.redoLabel ? t("history.redoLabel", {label: history.redoLabel}) : t("history.redo")}
        shortcut="mod+shift+z"
        side={side}
        disabled={!history.canRedo}
        onClick={history.redo}
      />
    </>
  );
}
