import {create} from "zustand";
import {fs, type CliRecord} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import type {ProjectManifest} from "@/lib/project/types";
import {ensureUserFiles} from "@/lib/extensions/user-files-store";
import {t} from "@/lib/i18n";
import {ship as messages} from "@/lib/i18n/messages/ship";
import {useTasks, type Task, type TaskLine, type TaskProgress} from "./tasks";

// The release pipeline: Check (validate) -> Build (compiled artifact) ->
// Pack (desktop distribution) -> Verify (every archive hash) -> Release
// (the release recorded, ready to ship). Each step can run on its own; the
// one-click Release runs `prismatix release`, whose output is split back
// into the same steps by phase.

export type StageId = "check" | "build" | "pack" | "verify" | "release";
export const stages: StageId[] = ["check", "build", "pack", "verify", "release"];

export interface ShipOptions {
  /** Overrides distribution.output for this session. */
  output: string;
  compression: "" | "none" | "fast" | "balanced" | "maximum";
  archiveShards: number | undefined;
  encrypt: boolean;
  publisherKey: string;
  noTranscode: boolean;
  ignoreDiskSpace: boolean;
}

export const useShipOptions = create<ShipOptions & {set(patch: Partial<ShipOptions>): void; reset(): void}>((set) => ({
  output: "", compression: "", archiveShards: undefined, encrypt: false, publisherKey: "",
  noTranscode: false, ignoreDiskSpace: false,
  set: (patch) => set(patch),
  reset: () => set({output: "", compression: "", archiveShards: undefined, encrypt: false, publisherKey: "", noTranscode: false, ignoreDiskSpace: false}),
}));

export function distribution(manifest: ProjectManifest | null): Record<string, unknown> {
  const value = manifest?.distribution;
  return value && typeof value === "object" ? value : {};
}

function absolute(root: string, path: string): string {
  return /^(?:[A-Za-z]:)?[\\/]/u.test(path) ? path.replaceAll("\\", "/") : join(root, path);
}

/** Where `pack`/`release` write the desktop game. */
export function desktopOutput(root: string, manifest: ProjectManifest | null, options: Pick<ShipOptions, "output">): string {
  if (options.output.trim()) return absolute(root, options.output.trim());
  const configured = distribution(manifest).output;
  if (typeof configured === "string" && configured.trim()) return absolute(root, configured);
  return join(root, "dist", manifest?.id ?? "game");
}

export function artifactOutput(root: string): string {
  return join(root, ".prismatix/artifact");
}

function packFlags(root: string, options: ShipOptions): string[] {
  const flags: string[] = [];
  if (options.output.trim()) flags.push("--output", absolute(root, options.output.trim()));
  if (options.compression) flags.push("--compression", options.compression);
  if (options.archiveShards !== undefined) flags.push("--archive-shards", String(options.archiveShards));
  if (options.encrypt) flags.push("--encrypt");
  if (options.publisherKey.trim()) flags.push("--publisher-key", absolute(root, options.publisherKey.trim()));
  if (options.noTranscode) flags.push("--no-transcode");
  if (options.ignoreDiskSpace) flags.push("--ignore-disk-space");
  return flags;
}

export async function stageArgs(stage: StageId, root: string, manifest: ProjectManifest | null, options: ShipOptions): Promise<string[]> {
  switch (stage) {
    case "check":
      return ["validate", root, "--json"];
    case "build":
      return ["build", root, "--artifact-only", "--output", artifactOutput(root), "--json"];
    case "pack": {
      // The artifact Build wrote, only while it is the project as it is now; otherwise pack compiles first.
      const artifact = artifactOutput(root);
      const built = freshArtifact(root, useTasks.getState().tasks[taskKey("build")], useProject.getState().editedAt) &&
        (await fs.stat(join(artifact, ".prismatix-output.json")).catch(() => null))?.exists;
      return ["pack", root, ...(built ? ["--artifact", artifact] : []), ...packFlags(root, options), "--json"];
    }
    case "verify": {
      const packed = useTasks.getState().tasks["ship.pack"]?.result?.output;
      const output = typeof packed === "string" ? packed.replaceAll("\\", "/") : desktopOutput(root, manifest, options);
      return ["verify-package", output, "--json"];
    }
    case "release":
      return ["release", root, ...packFlags(root, options), "--json"];
  }
}

/**
 * Whether Build's artifact is the project as it is now: built for `root` by
 * this Studio, successfully, and started after the last change to the
 * project (an edit here, a save, a change on disk). `pack --artifact` packs
 * an artifact as it is, without looking at the sources again, so an older
 * one would ship an older game; pack then compiles first instead.
 */
export function freshArtifact(root: string, build: Task | undefined, editedAt: number): boolean {
  if (!build || build.status !== "success" || build.endedAt === null) return false;
  const [command, project, ...rest] = build.args;
  if (command !== "build" || project !== root || !rest.includes("--artifact-only")) return false;
  // Never a Preview's or a playtest's artifact (temporary save IDs, stand-in pictures: the engine refuses them, PXCLI1151).
  if (rest.includes("--placeholder-images") || rest.includes("--provisional-ids")) return false;
  return build.startedAt > editedAt;
}

export function taskKey(stage: StageId): string {
  return `ship.${stage}`;
}

export async function runStage(stage: StageId): Promise<Task | null> {
  // Pack and Release pack for this computer: files native extensions need from the author come first.
  if ((stage === "pack" || stage === "release") && !await ensureUserFiles("host", "ship")) return null;
  if (stage === "release") return release();
  return runOne(stage);
}

/**
 * Story lines whose save identities are not written yet. `validate` only
 * warns about them (checks and playtests give them temporary identities);
 * build, pack and release refuse them, so Ship's Check fails on them.
 */
const unsyncedIdCodes = new Set(["PXSTORY1405", "PXSTORY1408", "PXSTORY1409"]);

export function blocksRelease(task: Task): boolean {
  return task.status === "success" && task.diagnostics.some((record) => unsyncedIdCodes.has(record.code ?? ""));
}

async function runOne(stage: StageId): Promise<Task | null> {
  const {root, manifest} = useProject.getState();
  if (!root) return null;
  await useProject.getState().saveAll();
  const args = await stageArgs(stage, root, manifest, useShipOptions.getState());
  let task = await useTasks.getState().run(taskKey(stage), args, {projectRoot: root});
  if (stage === "check") {
    void useProject.getState().validate();
    if (task && blocksRelease(task)) {
      task = {...task, status: "failed", lines: [...task.lines, {stream: "studio", at: Date.now(), text: t(messages, "ids.unsyncedBlocksRelease")}]};
      const failed = task;
      useTasks.setState((state) => ({tasks: {...state.tasks, [failed.key]: failed}}));
    }
  }
  return task;
}

/** Check -> Build -> Pack -> Verify, stopping at the first failure. */
export async function runSteps(from: StageId = "check"): Promise<boolean> {
  if (stages.indexOf(from) <= stages.indexOf("pack") && !await ensureUserFiles("host", "ship")) return false;
  for (const stage of stages.slice(stages.indexOf(from), stages.indexOf("verify") + 1)) {
    const task = await runOne(stage);
    if (!task || task.status !== "success") return false;
  }
  return true;
}

/** The pack flags a pack task ran with (the ones Ship options set). */
function flagsOf(args: readonly string[]): string {
  const kept: string[] = [];
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--artifact") index++;
    else if (args[index]!.startsWith("--") && args[index] !== "--json") kept.push(args[index]!, ...(args[index + 1] && !args[index + 1]!.startsWith("--") ? [args[++index]!] : []));
  }
  return kept.join("\0");
}

/**
 * The first step a release still has to run: Check, Build, Pack and Verify
 * that succeeded in order since the project last changed (Pack with today's
 * options) are reused. "release" means nothing is left; null that nothing can
 * be reused, so `prismatix release` runs everything at once.
 */
export function releaseResumesAt(tasks: Record<string, Task>, editedAt: number, root: string, options: ShipOptions): StageId | null {
  const fresh = (stage: StageId, after: number) => {
    const task = tasks[taskKey(stage)];
    return task?.status === "success" && task.startedAt >= editedAt && task.startedAt >= after ? task : undefined;
  };
  // Pack validates and builds by itself, so a fresh Pack is enough before Verify.
  const pack = fresh("pack", 0);
  if (pack && flagsOf(pack.args) === flagsOf(packFlags(root, options))) {
    return fresh("verify", pack.endedAt ?? pack.startedAt) ? "release" : "verify";
  }
  const check = fresh("check", 0);
  if (!check) return null;
  return fresh("build", check.endedAt ?? check.startedAt) ? "pack" : "build";
}

/**
 * Release: what `prismatix release` does (pack, then verify every archive),
 * without repeating the steps already run since the last change.
 */
export async function release(): Promise<Task | null> {
  const project = useProject.getState();
  if (!project.root) return null;
  await project.saveAll();
  const root = project.root;
  const options = useShipOptions.getState();
  const from = releaseResumesAt(useTasks.getState().tasks, useProject.getState().editedAt, root, options);
  if (from === null) return runOne("release");
  const startedAt = Date.now();
  const before = useTasks.getState().tasks;
  const editedAt = useProject.getState().editedAt;
  const reused = stages.slice(0, stages.indexOf(from)).filter((stage) => {
    const task = before[taskKey(stage)];
    return task?.status === "success" && task.startedAt >= editedAt;
  });
  if (from !== "release" && !await runSteps(from)) return null;
  const tasks = useTasks.getState().tasks;
  const packed = tasks[taskKey("pack")]?.result ?? {};
  const verified = tasks[taskKey("verify")]?.result ?? {};
  const result: Record<string, unknown> = {released: true, output: packed.output, player: packed.player,
    archives: verified.archives, resources: verified.resources, rawBytes: verified.rawBytes};
  const task: Task = {
    key: taskKey("release"), args: [studioRelease], processId: null, status: "success", startedAt, endedAt: Date.now(), exitCode: 0,
    lines: [{stream: "studio", at: Date.now(), text: reused.length > 0
      ? `Reused ${reused.join(", ")} from earlier runs; nothing changed since.` : "Ran every step."},
    {stream: "studio", at: Date.now(), text: `Release ready: ${String(packed.output ?? "")}`}],
    diagnostics: [], progress: null, result, stdout: "", error: null,
  };
  useTasks.setState((state) => ({tasks: {...state.tasks, [task.key]: task}}));
  return task;
}

/** The `args` of a release Studio put together from its steps (no `prismatix release` ran). */
export const studioRelease = "studio:release";

// Splitting a `release` run back into steps -----------------------------------

const checkPhases = new Set(["load", "story-parse", "story-compile", "compile"]);
const buildPhases = new Set(["publish", "copy", "fingerprint-output", "transcode-scan", "transcode", "clone-existing",
  "compare-unchanged", "reuse-artifact", "verify-reuse-source"]);

export function releaseStageOf(record: CliRecord): StageId | null {
  const code = record.code;
  if (code === "PXCLI1230" || code === "PXCLI1210") return "verify";
  if (record.released) return "release";
  if (code === "PXCLI1212" || code === "PXCLI1211" || code === "PXCLI1223" || code === "PXCLI1224") return "pack";
  if (record.protocolVersion !== undefined) return "pack";
  if (code === "PXCLI1102" || code === "PXCLI1103") {
    const phase = String(record.phase ?? "");
    if (checkPhases.has(phase)) return "check";
    if (buildPhases.has(phase)) return "build";
  }
  if (code === "PXCLI1205") return "check";
  return null;
}

export type StageStatus = "idle" | "running" | "success" | "failed" | "cancelled";

export interface StageView {
  stage: StageId;
  status: StageStatus;
  source: "step" | "release" | null;
  startedAt: number | null;
  endedAt: number | null;
  lines: TaskLine[];
  diagnostics: CliRecord[];
  progress: TaskProgress | null;
  result: Record<string, unknown> | null;
  task: Task | null;
}

function emptyView(stage: StageId): StageView {
  return {stage, status: "idle", source: null, startedAt: null, endedAt: null, lines: [], diagnostics: [], progress: null, result: null, task: null};
}

function splitRelease(task: Task): Record<StageId, StageView> {
  const views = Object.fromEntries(stages.map((stage) => [stage, {...emptyView(stage), source: "release" as const, task}])) as Record<StageId, StageView>;
  let current: StageId = "check";
  let reached = 0;
  for (const line of task.lines) {
    const stage: StageId = line.record ? releaseStageOf(line.record) ?? current : current;
    if (stages.indexOf(stage) >= stages.indexOf(current)) current = stage;
    reached = Math.max(reached, stages.indexOf(current));
    const view = views[current];
    view.lines.push(line);
    view.startedAt ??= line.at;
    view.endedAt = line.at;
    if (line.record?.event === "progress") {
      view.progress = {
        phase: String(line.record.phase ?? ""), current: line.record.current as number | undefined, total: line.record.total as number | undefined,
        message: String(line.record.message ?? ""), done: line.record.done as boolean | undefined,
      };
    }
    if (line.record && (line.record.severity === "error" || line.record.severity === "warning")) view.diagnostics.push(line.record);
  }
  if (task.status === "success") reached = stages.length - 1;
  stages.forEach((stage, index) => {
    const view = views[stage];
    if (index < reached) view.status = "success";
    else if (index === reached) view.status = task.status === "running" ? "running" : task.status;
    else view.status = "idle";
    if (index <= reached && view.startedAt === null) view.startedAt = task.startedAt;
    if (view.status !== "running" && index === reached) view.endedAt = task.endedAt ?? view.endedAt;
  });
  views.release.result = task.result;
  return views;
}

/** What each step card shows: its own last run, or the newer one-click release. */
export function deriveStages(tasks: Record<string, Task>): Record<StageId, StageView> {
  const release = tasks[taskKey("release")];
  // A release made from the steps keeps each step's own run.
  const split = release && release.args[0] !== studioRelease ? splitRelease(release) : null;
  const result = {} as Record<StageId, StageView>;
  for (const stage of stages) {
    const own = stage === "release" ? (release?.args[0] === studioRelease ? release : undefined) : tasks[taskKey(stage)];
    if (split && (!own || release!.startedAt >= own.startedAt)) {
      result[stage] = split[stage];
      continue;
    }
    if (!own) {
      result[stage] = emptyView(stage);
      continue;
    }
    result[stage] = {
      stage, status: own.status, source: "step", startedAt: own.startedAt, endedAt: own.endedAt, lines: own.lines,
      diagnostics: own.diagnostics, progress: own.progress, result: own.result, task: own,
    };
  }
  return result;
}

// Release lineage ---------------------------------------------------------------

/** `.prismatix-release/lineage.json`: what the last release shipped. It no
 * longer decides which saves load (every release loads earlier saves); a file
 * 0.1.0 wrote may still list compatibleSaveFingerprints, which is ignored. */
export interface Lineage {
  format?: string;
  gameId?: string;
  packageFingerprint?: string;
  contentVersion?: string;
  saveVersion?: number;
}

export async function readLineage(root: string): Promise<{path: string; lineage: Lineage | null; mtime: number | null}> {
  const path = join(root, ".prismatix-release/lineage.json");
  try {
    const [text, info] = await Promise.all([fs.read(path), fs.stat(path)]);
    return {path, lineage: JSON.parse(text) as Lineage, mtime: info.mtime ?? null};
  } catch {
    return {path, lineage: null, mtime: null};
  }
}
