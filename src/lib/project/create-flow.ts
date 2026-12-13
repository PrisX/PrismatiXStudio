import {trustCreated} from "./trust";
import {writeAgentsGuide} from "@/lib/mcp/agents-guide";

/**
 * The `prismatix create` arguments for Home's New project. Every project
 * starts on the engine's built-in screens (`--template minimal`); an author
 * makes one of them their own later (Screens → Customize, `prismatix eject ui
 * <route>`). A look from the preset library is applied after the project
 * opens. Without the sample story the project starts empty (`--empty`).
 */
export function createArgs(options: {
  id: string; folder?: string; name: string; locale: string; width: number | string; height: number | string; sample: boolean;
  /** The cast and backgrounds: the sample characters (default) or the engine's CC0 mannequins and stand-in backgrounds. */
  cast?: "sample" | "placeholder";
}): string[] {
  return [
    "create", options.folder ?? options.id,
    "--name", options.name || options.id,
    "--id", options.id,
    "--locale", options.locale,
    "--width", String(options.width),
    "--height", String(options.height),
    "--template", "minimal",
    ...(options.sample ? [] : ["--empty"]),
    ...(options.cast === "placeholder" ? ["--placeholder-art"] : []),
    // The steps as progress records (bridge/create-progress.ts), a failure as a diagnostic record.
    "--json",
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

/**
 * Enter in a field of New project. The fields commit their value when they
 * lose focus, so the field is left first and the form is submitted only once
 * that value is in place (the next task, after React has applied it): the
 * project is always made from what the dialog shows, never from the value
 * the field had before (a location typed and confirmed with Enter).
 */
export function submitAfterCommit(field: {blur(): void}, form: {requestSubmit(): void}, later: (run: () => void) => void = (run) => void setTimeout(run, 0)): void {
  field.blur();
  later(() => form.requestSubmit());
}

// What happens after `prismatix create` made a project (Home's New project):
// it is trusted first (a folder this Studio's own run made), because the
// starter content already runs the CLI on it (`ids --sync`), and the bridge
// runs nothing for a project that is not trusted. Then the starter content
// (newProjectPlan), then the project opens. A starter that fails (after the
// retries its bridge calls make, lib/library/starter-io.ts) leaves the project
// closed and says so: New project shows what failed with Retry, which runs
// the starter again (continueCreated), and a way to open it as it is. It
// never opens a project that silently lacks its starting story.

export type CreatedOutcome = "opened" | "starterFailed";

export async function finishCreated(options: {
  processId: string | null;
  folder: string;
  /** Adds the starter content (newProjectPlan); null when the project brings its own. */
  starter: (() => Promise<void>) | null;
  /** The starter failed: the project stays closed until Retry or Open as it is (continueCreated). */
  onStarterFailed: (error: unknown) => void;
  open: () => Promise<unknown>;
  /** Called between the steps (Home shows which one runs). */
  step?: (step: "starter" | "opening") => void;
}): Promise<CreatedOutcome> {
  await trustCreated(options.processId, options.folder);
  // A page for AI assistants that edit the files directly (lib/mcp/agents-guide.ts); never in the way of opening.
  await writeAgentsGuide(options.folder).catch(() => false);
  return continueCreated(options);
}

/** The steps after the trust: the starter (again, for Retry; or none, to open as it is), then the project opens. */
export async function continueCreated(options: {
  starter: (() => Promise<void>) | null;
  onStarterFailed: (error: unknown) => void;
  open: () => Promise<unknown>;
  step?: (step: "starter" | "opening") => void;
}): Promise<CreatedOutcome> {
  if (options.starter) {
    options.step?.("starter");
    try {
      await options.starter();
    } catch (error) {
      options.onStarterFailed(error);
      return "starterFailed";
    }
  }
  options.step?.("opening");
  await options.open();
  return "opened";
}

// Names -----------------------------------------------------------------------------------

/** The ASCII project ID a name gives ("Rain Stops" → "rain-stops"); "" when it has no ASCII letters or digits. */
export function slugOf(value: string): string {
  return value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 64);
}

/** Six random lowercase letters and digits. */
export function randomSuffix(random: () => number = Math.random): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let out = "";
  for (let at = 0; at < 6; at += 1) out += alphabet[Math.floor(random() * alphabet.length) % alphabet.length];
  return out;
}

/**
 * The project ID (saves and releases are keyed by it, so it is unique per
 * game): the name's ASCII slug when the name has ASCII letters, else
 * `game-` and six random characters (two Chinese-titled games must never
 * share one ID).
 */
export function projectIdFor(name: string, suffix: string = randomSuffix()): string {
  const slug = slugOf(name);
  return /[A-Za-z]/u.test(name) && slug !== "" ? slug : `game-${suffix}`;
}

const reservedWindowsNames = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu;

/**
 * The project's folder name: what the author typed, as the file system allows
 * it (Chinese and Japanese stay as typed); `fallback` when nothing is left.
 */
export function folderNameFor(name: string, fallback: string): string {
  let folder = name.normalize("NFC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(/[. ]+$/u, "");
  if (reservedWindowsNames.test(folder)) folder = `${folder}-game`;
  if ([...folder].length > 64) folder = [...folder].slice(0, 64).join("").trim();
  return folder || fallback;
}

// What `prismatix create` is doing while it runs: the bridge says when it
// enters a step (`proc.phase`, bridge/create-progress.ts): the starter is
// copied first, then the engine packages install (the long part).

export type CreatePhase = "template" | "install";

/** The step a create task is on, from the last phase the bridge reported. */
export function createPhaseOf(task: {phase?: {name: string}} | undefined): CreatePhase {
  return task?.phase?.name === "install" ? "install" : "template";
}

/**
 * What New project does after `prismatix create`, for the options the dialog
 * shows: the starter background and characters (sample characters, no sample
 * story: the sample story and the placeholder art bring their own), drawn
 * behind the stock title only when no library look replaces it; then the look.
 */
export function newProjectPlan(options: {sample: boolean; cast: "sample" | "placeholder"; look: string; template?: string | null}): {
  starter: {titleBackdrop: boolean} | null;
  look: string | null;
  /** A starting point from lib/library/templates.ts, written after the starter content; null for the Starter. */
  template: string | null;
} {
  // A template is the story: no sample story, the sample cast and background it is written for.
  if (options.template) return {starter: {titleBackdrop: options.look === "builtin"}, look: options.look === "builtin" ? null : options.look, template: options.template};
  return {
    starter: options.sample || options.cast === "placeholder" ? null : {titleBackdrop: options.look === "builtin"},
    look: options.look === "builtin" ? null : options.look,
    template: null,
  };
}

/** The steps New project shows, in order: those that run for this project. */
export function createSteps(withStarter: boolean): ("template" | "install" | "starter" | "opening")[] {
  return withStarter ? ["template", "install", "starter", "opening"] : ["template", "install", "opening"];
}
