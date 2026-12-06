import {create} from "zustand";
import {cli} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {requireTrust} from "@/lib/project/trust";
import {engineHeld, useEngineMatch} from "@/lib/engine-match";

// Play, Check and Ship all run the engine's CLI. When the Studio cannot find
// one for the open project (the status bar's "No CLI found"), those entry
// points ask `requireEngine()` first: instead of a failed run with a technical
// message, one dialog (EngineMissingDialog) says what is missing and how to
// fix it. The CLI is looked for again first, so an engine set up since the
// project opened is picked up without opening the project again.

export const useEngineMissing = create<{open: boolean; setOpen(open: boolean): void}>((set) => ({
  open: false,
  setOpen: (open) => set({open}),
}));

/** Looks for the open project's CLI again and records where it came from; true when one was found. */
export async function locateEngine(): Promise<boolean> {
  const root = useProject.getState().root;
  if (!root) return false;
  const located = await cli.locate(root).catch(() => null);
  if (useProject.getState().root !== root) return false;
  useProject.setState({cliSource: located?.source ?? null});
  return !!located?.cli;
}

/**
 * True when the open project has a CLI to run. Otherwise shows the dialog
 * and answers false, so the caller does nothing more.
 */
export async function requireEngine(): Promise<boolean> {
  const {root, cliSource, loading} = useProject.getState();
  // The Studio's engine is not the one it was built for: the one dialog says so (lib/engine-match.ts).
  if (root && engineHeld(cliSource === "project")) {
    useEngineMatch.getState().setOpen(true);
    return false;
  }
  if (!root || cliSource !== null) return true;
  // Still opening: the project's CLI is being looked for; the run will say.
  if (loading) return true;
  if (await locateEngine()) return true;
  useEngineMissing.getState().setOpen(true);
  return false;
}

/** Check (Ctrl+Shift+B and the Problems button): the project's full check, when there is an engine to run it. */
export async function checkProject(): Promise<void> {
  if (requireTrust(() => void checkProject()) && await requireEngine()) await useProject.getState().validate();
}
