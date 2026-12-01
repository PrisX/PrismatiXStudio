import {trustCreated} from "./trust";

/**
 * The `prismatix create` arguments for Home's New project. Every project
 * starts on the engine's built-in screens (`--template minimal`); an author
 * makes one of them their own later (Screens → Customize, `prismatix eject ui
 * <route>`). A look from the preset library is applied after the project
 * opens. Without the sample story the project starts empty (`--empty`).
 */
export function createArgs(options: {id: string; name: string; locale: string; width: number | string; height: number | string; sample: boolean}): string[] {
  return [
    "create", options.id,
    "--name", options.name || options.id,
    "--id", options.id,
    "--locale", options.locale,
    "--width", String(options.width),
    "--height", String(options.height),
    "--template", "minimal",
    ...(options.sample ? [] : ["--empty"]),
  ];
}

/**
 * Whether "Include the sample story" starts on: on for someone with no
 * project yet (their first project), otherwise whatever they chose last time
 * (off when they never chose).
 */
export function sampleDefault(recentCount: number, remembered: boolean | undefined): boolean {
  if (recentCount === 0) return true;
  return remembered ?? false;
}

// What happens after `prismatix create` made a project (Home's New project):
// it is trusted first (a folder this Studio's own run made), because the
// starter content already runs the CLI on it (`ids --sync`), and the bridge
// runs nothing for a project that is not trusted. Then the starter content
// (only without the sample story), then the project opens.

export async function finishCreated(options: {
  processId: string | null;
  folder: string;
  /** The sample story brings its own background and characters. */
  sample: boolean;
  starter: () => Promise<void>;
  onStarterFailed: (error: unknown) => void;
  open: () => Promise<unknown>;
  /** Called between the steps (Home shows which one runs). */
  step?: (step: "starter" | "opening") => void;
}): Promise<void> {
  await trustCreated(options.processId, options.folder);
  if (!options.sample) {
    options.step?.("starter");
    await options.starter().catch(options.onStarterFailed);
  }
  options.step?.("opening");
  await options.open();
}
