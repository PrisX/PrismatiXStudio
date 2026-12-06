import {create} from "zustand";
import {BridgeError, project as bridgeProject, type EngineRefsPlan} from "@/lib/host/bridge";
import {getPref, setPrefEntry} from "@/lib/prefs";
import {toast} from "sonner";
import {t} from "@/lib/i18n";
import {common} from "@/lib/i18n/messages/common";

/** Why npm was not run in the project (bridge `package-settings`: it has its own .npmrc), in the author's words. */
export function packageSettingsLine(error: BridgeError): string {
  const files = Array.isArray(error.data?.files) ? error.data.files.join(", ") : ".npmrc";
  return t(common, "engine.project.settings", {files});
}

// What the Studio keeps in order in a project once the author trusts it
// (lib/project/store.ts calls this when a trusted project opens, trust.ts when
// a project becomes trusted):
// - the launcher file `<folder>.pxstudio` that opens the project from the
//   file manager (bridge/launcher.ts), written once per project: one the
//   author removed or renamed is not written again;
// - the engine packages the project's package.json names point at the
//   tarballs this Studio carries (bridge/engine-refs.ts): the same version
//   is repointed without asking; another version asks first
//   (EngineSetup.tsx ProjectEngineDialog), and a "keep" is remembered for
//   that pair of versions.

const keptLimit = 500;

function projectKey(root: string): string {
  return root.replaceAll("\\", "/").replace(/\/+$/u, "").toLowerCase();
}

interface Upkeep {
  /** When the launcher was written (or found). */
  launcher?: number;
  /** "<project version>><studio version>" the author chose to keep. */
  engineKept?: string;
}

function upkeepOf(root: string): Upkeep {
  const all = getPref("projectUpkeep");
  const entry = all?.[projectKey(root)];
  return entry && typeof entry === "object" ? entry as Upkeep : {};
}

function remember(root: string, change: Upkeep): Promise<void> {
  return setPrefEntry("projectUpkeep", projectKey(root), {...upkeepOf(root), ...change}, keptLimit);
}

/** The engine version question for the open project, while it waits for an answer. */
export const useProjectEngine = create<{root: string | null; plan: EngineRefsPlan | null; busy: boolean}>(() => ({root: null, plan: null, busy: false}));

export function versionPair(plan: Pick<EngineRefsPlan, "projectVersion" | "studioVersion">): string {
  return `${plan.projectVersion ?? "?"}>${plan.studioVersion ?? "?"}`;
}

/** Whether the version question should be asked for `plan` (not when the author kept this pair before). */
export function asksAboutVersion(plan: EngineRefsPlan, kept: string | undefined): boolean {
  return plan.state === "version" && kept !== versionPair(plan);
}

async function ensureLauncher(root: string): Promise<void> {
  if (upkeepOf(root).launcher) return;
  try {
    await bridgeProject.writeLauncher(root);
    await remember(root, {launcher: Date.now()});
  } catch (error) {
    // A folder that cannot be written (read-only media): opened from the Studio, as before.
    console.warn("PrismatiX Studio: no launcher file for", root, error);
  }
}

async function checkEngineRefs(root: string): Promise<void> {
  const plan = await bridgeProject.engineRefs(root).catch(() => null);
  if (!plan) return;
  if (plan.state === "relink") {
    await bridgeProject.relinkEngine(root).catch((error) => {
      // A project with its own .npmrc: the Studio does not run npm there; the author is told why and what to run.
      if (error instanceof BridgeError && error.code === "package-settings") toast.warning(packageSettingsLine(error));
      else console.warn("PrismatiX Studio: engine packages not repointed in", root, error);
    });
    return;
  }
  if (asksAboutVersion(plan, upkeepOf(root).engineKept)) useProjectEngine.setState({root, plan, busy: false});
}

/** A trusted project is open: its launcher file and its engine references. */
export async function trustedProjectOpened(root: string): Promise<void> {
  await Promise.all([ensureLauncher(root), checkEngineRefs(root)]);
}

/** The open project left: its question goes with it. */
export function projectClosed() {
  useProjectEngine.setState({root: null, plan: null, busy: false});
}

/** Keeps the project on the engine version it names; not asked again for this pair of versions. */
export async function keepProjectEngine(): Promise<void> {
  const {root, plan} = useProjectEngine.getState();
  useProjectEngine.setState({root: null, plan: null, busy: false});
  if (root && plan) await remember(root, {engineKept: versionPair(plan)});
}

/**
 * Moves the project to the engine version this Studio carries (its
 * package.json and lock, then its installed packages). Throws what failed,
 * with npm's output as the details.
 */
export async function moveProjectEngine(): Promise<{version: string | null; installed: boolean}> {
  const {root, plan} = useProjectEngine.getState();
  if (!root || !plan) return {version: null, installed: false};
  useProjectEngine.setState({busy: true});
  try {
    const result = await bridgeProject.relinkEngine(root, {version: true});
    useProjectEngine.setState({root: null, plan: null, busy: false});
    return {version: result.plan.studioVersion, installed: result.installed};
  } catch (error) {
    // package.json already names the new packages when only npm was refused: nothing left to ask.
    useProjectEngine.setState(error instanceof BridgeError && error.code === "package-settings" ? {root: null, plan: null, busy: false} : {busy: false});
    const output = error instanceof BridgeError && typeof error.data?.output === "string" ? error.data.output : "";
    if (output && error instanceof Error) throw Object.assign(new Error(`${error.message}\n\n${output}`), {cause: error});
    throw error;
  }
}
