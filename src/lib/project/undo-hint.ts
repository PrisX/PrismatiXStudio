import {toast} from "sonner";
import {runCommand, useCommands} from "@/lib/commands";
import {t} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";
import {project as messages} from "@/lib/i18n/messages/project";
import {useNav, type WorkspaceId} from "@/lib/nav";
import {recentEdits, undoEdit} from "./history";
import {pickEditElsewhere, type RecentEdit} from "./undo-elsewhere";

// Ctrl+Z with nothing to undo in this workspace: say where the last change
// was made and offer to go there and undo it (history is per workspace).

const commandId = "history.undoElsewhere";
const undoKey = "mod+z";

function workspaceName(scope: string): string {
  return t(common, `ws.${scope}` as "ws.story");
}

/** Goes to the workspace that made the change and undoes it there. */
async function goAndUndo(edit: RecentEdit) {
  const workspace = edit.scope as WorkspaceId;
  if (edit.path) {
    // A Story's own text history: the Story workspace undoes it, once it shows that file.
    useNav.getState().show({workspace, path: edit.path});
    for (let waited = 0; waited < 2500; waited += 100) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const command = useCommands.getState().commands.get("story.undo");
      if (command && waited >= 300 && (!command.enabled || command.enabled())) {
        runCommand(command);
        return;
      }
    }
    return;
  }
  useNav.getState().go(workspace);
  // Let the workspace mount, so it confirms the undo the way it always does.
  await new Promise((resolve) => setTimeout(resolve, 250));
  await undoEdit(edit.scope);
}

/**
 * Shows the pointer to a recent change in another workspace. Returns false
 * (and shows nothing) when there is none.
 */
export function suggestUndoElsewhere(current: string): boolean {
  const edit = pickEditElsewhere(recentEdits(), current, Date.now());
  if (!edit) return false;
  toast(t(messages, "history.elsewhere.title"), {
    id: "undo-elsewhere",
    description: t(messages, "history.elsewhere", {workspace: workspaceName(edit.scope), label: edit.label}),
    duration: 8000,
    action: {label: t(messages, "history.elsewhere.go"), onClick: () => void goAndUndo(edit)},
  });
  return true;
}

/**
 * Binds Ctrl+Z for the workspaces with nothing to undo: it applies only while
 * no other command with that key does (a workspace's own Undo comes first),
 * and a text field keeps its own undo.
 */
export function registerUndoElsewhere(): () => void {
  return useCommands.getState().register([{
    id: commandId,
    title: t(messages, "history.undo"),
    shortcut: undoKey,
    hidden: true,
    enabled: () => {
      const others = [...useCommands.getState().commands.values()].some((command) =>
        command.id !== commandId && command.shortcut === undoKey && (!command.enabled || command.enabled()));
      return !others && pickEditElsewhere(recentEdits(), useNav.getState().workspace, Date.now()) !== null;
    },
    run: () => void suggestUndoElsewhere(useNav.getState().workspace),
  }]);
}
