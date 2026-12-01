import {trustCreated} from "./trust";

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
