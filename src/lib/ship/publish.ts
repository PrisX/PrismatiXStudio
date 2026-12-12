import {create} from "zustand";
import type {CliRecord} from "@/lib/host/bridge";
import {join, useProject} from "@/lib/project/store";
import {readStudioSetting, shipHost} from "./host";
import {useTasks, type Task} from "./tasks";

// Ship → 上線: from a game that works to something players can open (the
// engine's docs/publishing.md). `prismatix publish web` builds the web
// version (as `pack --target web`), checks it for hosting (itch.io's limits
// among them) and zips it; `publish web --from <folder> --serve` serves that
// exact folder for a try, until the task is stopped. Authors upload the
// folder or the .zip to their host themselves; the Studio uploads nothing.
// `publish` runs as a process (bridge/cli-workers.ts), so Cancel and leaving
// stop the server with it. No React here.

export const publishTask = {
  web: "ship.publish.web",
  serve: "ship.publish.serve",
} as const;

// The web version -------------------------------------------------------------------------

export interface PublishProblem {
  code: string;
  message: string;
  hint?: string;
}

export type ContentKind = "fonts" | "video" | "audio" | "images" | "other";

/** What `publish web --json` answers (docs/publishing.md "For editors: the JSON"). */
export interface WebPublishResult {
  output: string;
  zip?: string;
  zipBytes?: number;
  title: string;
  gameId: string;
  renderer: string;
  files: number;
  bytes: number;
  runtimeBytes: number;
  videoRenditionBytes: number;
  content: Record<ContentKind, {bytes: number; share: number}>;
  largestContent: {path: string; bytes: number}[];
  largestFiles: {path: string; bytes: number}[];
  notices: {ok: boolean; files: number; missing: string[]};
  hosts: {itch: {ok: boolean; problems: PublishProblem[]}; staticHost?: {ok: boolean; notes: string[]}};
  warnings: PublishProblem[];
}

const kinds: ContentKind[] = ["fonts", "images", "audio", "video", "other"];
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const problems = (value: unknown): PublishProblem[] => (Array.isArray(value) ? value : []).map(object)
  .filter((item) => typeof item.code === "string" && typeof item.message === "string")
  .map((item) => ({code: item.code as string, message: item.message as string, ...(typeof item.hint === "string" ? {hint: item.hint} : {})}));

/** A `publish web` result, read defensively; null when it is not one. */
export function webResultOf(value: unknown): WebPublishResult | null {
  const result = object(value);
  if (typeof result.output !== "string" || typeof result.bytes !== "number") return null;
  const content = object(result.content);
  const hosts = object(result.hosts);
  const itch = object(hosts.itch);
  const notices = object(result.notices);
  return {
    output: result.output.replaceAll("\\", "/"),
    ...(typeof result.zip === "string" ? {zip: result.zip.replaceAll("\\", "/")} : {}),
    ...(typeof result.zipBytes === "number" ? {zipBytes: result.zipBytes} : {}),
    title: typeof result.title === "string" ? result.title : "",
    gameId: typeof result.gameId === "string" ? result.gameId : "",
    renderer: typeof result.renderer === "string" ? result.renderer : "",
    files: number(result.files),
    bytes: result.bytes,
    runtimeBytes: number(result.runtimeBytes),
    videoRenditionBytes: number(result.videoRenditionBytes),
    content: Object.fromEntries(kinds.map((kind) => {
      const part = object(content[kind]);
      return [kind, {bytes: number(part.bytes), share: number(part.share)}];
    })) as WebPublishResult["content"],
    largestContent: (Array.isArray(result.largestContent) ? result.largestContent : []).map(object)
      .map((item) => ({path: String(item.path ?? ""), bytes: number(item.bytes)})),
    largestFiles: (Array.isArray(result.largestFiles) ? result.largestFiles : []).map(object)
      .map((item) => ({path: String(item.path ?? ""), bytes: number(item.bytes)})),
    notices: {ok: notices.ok !== false, files: number(notices.files), missing: Array.isArray(notices.missing) ? notices.missing.map(String) : []},
    hosts: {itch: {ok: itch.ok !== false, problems: problems(itch.problems)}},
    warnings: problems(result.warnings),
  };
}

export type SizeKind = "player" | ContentKind;

/**
 * The web version's size as a bar: the Player (the engine's own files), and
 * the rest split by what the game's content is made of. The content shares
 * are of the content's own sizes (inside its archives), so each part is the
 * folder's size in that proportion; movies add the copies browsers play.
 */
export function sizeParts(result: Pick<WebPublishResult, "bytes" | "runtimeBytes" | "videoRenditionBytes" | "content">): {kind: SizeKind; bytes: number}[] {
  const player = Math.min(result.runtimeBytes, result.bytes);
  const renditions = Math.min(result.videoRenditionBytes, result.bytes - player);
  const rest = Math.max(0, result.bytes - player - renditions);
  const total = kinds.reduce((sum, kind) => sum + result.content[kind].share, 0);
  const parts: {kind: SizeKind; bytes: number}[] = [{kind: "player", bytes: player}];
  for (const kind of kinds) {
    const share = total > 0 ? result.content[kind].share / total : kind === "other" ? 1 : 0;
    parts.push({kind, bytes: Math.round(rest * share) + (kind === "video" ? renditions : 0)});
  }
  return parts.filter((part) => part.bytes > 0);
}

/** The warnings of a web version, as records the Studio words (size, licences, what itch.io refuses). */
export function webWarnings(result: WebPublishResult): CliRecord[] {
  return [...result.warnings, ...result.hosts.itch.problems].map((problem) => ({severity: "warning", ...problem}));
}

export type WebStep = "build" | "check" | "zip" | "serve";

/** Where a running `publish web` is: its step, and how far a zip has come. */
export function webStep(task: Task | undefined): {step: WebStep; current?: number; total?: number} | null {
  if (task?.status !== "running") return null;
  const phase = task.progress?.phase;
  if (phase === "web-zip") return {step: "zip", current: task.progress?.current, total: task.progress?.total};
  if (phase === "web-check") return {step: "check"};
  if (phase === "serve") return {step: "serve"};
  return {step: "build"};
}

/** The address a `publish web --serve` task serves the game on, once it does. */
export function serveUrl(task: Task | undefined): string | null {
  if (task?.status !== "running") return null;
  for (let index = task.lines.length - 1; index >= 0; index -= 1) {
    const record = task.lines[index]!.record;
    if (record?.phase === "serve" && typeof record.url === "string") return record.url;
  }
  return null;
}

/** Why the port asked for could not be used: taken by another program, reserved by the system (EACCES, as Windows' excluded ranges), or something else. */
export type PortProblem = "inUse" | "reserved" | "other";

/**
 * The port the try was asked on, when the CLI served it on another one (engine
 * c3e3be03: PXCLI1823 carries requestedPort and portProblem): saves a browser
 * kept for the old address do not show at the new one.
 */
export function servedPortMove(task: Task | undefined): {requested: number; port: number | null; problem: PortProblem} | null {
  if (task?.status !== "running") return null;
  for (let index = task.lines.length - 1; index >= 0; index -= 1) {
    const record = task.lines[index]!.record;
    if (record?.phase !== "serve") continue;
    if (typeof record.requestedPort !== "number") return null;
    const said = typeof record.portProblem === "string" ? record.portProblem : "";
    const port = typeof record.url === "string" ? Number(/:(\d+)\/?$/u.exec(record.url)?.[1] ?? NaN) : NaN;
    return {
      requested: record.requestedPort,
      port: Number.isInteger(port) ? port : null,
      problem: /in use/u.test(said) ? "inUse" : /may not be used|reserves/u.test(said) ? "reserved" : "other",
    };
  }
  return null;
}

/** This session's choice of a packed desktop build to make the web version from (Targets → Web → Reuse). */
export const useWebOptions = create<{webPackage: string; setWebPackage(value: string): void}>((set) => ({
  webPackage: "",
  setWebPackage: (webPackage) => set({webPackage}),
}));

/** The web version's settings this computer keeps (Ship → Targets → Web). */
async function webSettings(): Promise<string[]> {
  const webPackage = useWebOptions.getState().webPackage.trim();
  const [renderer, player, ffmpeg] = await Promise.all([
    readStudioSetting<string>("ship.webRenderer"), readStudioSetting<string>("ship.webPlayer"), readStudioSetting<string>("ship.ffmpeg"),
  ]);
  return [
    ...(renderer === "webgpu" ? ["--web-renderer", "webgpu"] : []),
    ...(typeof player === "string" && player.trim() ? ["--web-player", player.trim()] : []),
    ...(typeof ffmpeg === "string" && ffmpeg.trim() ? ["--ffmpeg", ffmpeg.trim()] : []),
    ...(webPackage ? ["--web-package", webPackage] : []),
  ];
}

export function publishWebArgs(root: string, settings: readonly string[]): string[] {
  return ["publish", "web", "--project", root, ...settings, "--json"];
}

/** Serves `output` as it is (no new .zip) until stopped; on 8080 (the CLI's choice, so saves stay between tries) or `port`. */
export function serveArgs(root: string, output: string, port?: number): string[] {
  return ["publish", "web", "--project", root, "--from", output, "--no-zip", "--serve", ...(port === undefined ? [] : ["--port", String(port)]), "--json"];
}

/** Builds, checks and zips the web version (a try that serves the old one stops first). */
export async function publishWeb(): Promise<Task | null> {
  const root = useProject.getState().root;
  if (!root) return null;
  await stopServing();
  await useProject.getState().saveAll();
  return useTasks.getState().run(publishTask.web, publishWebArgs(root, await webSettings()), {projectRoot: root});
}

/** Serves the web version at `output` for a try; the task runs until stopServing (leaving the view stops it). */
export function serveWeb(output: string): void {
  const root = useProject.getState().root;
  if (!root) return;
  void (async () => {
    const first = await useTasks.getState().run(publishTask.serve, serveArgs(root, output), {projectRoot: root});
    // 8080 refused by a CLI before engine c3e3be03, which moved on only when it was taken: any free port.
    // A newer CLI moves on by itself and says so (servedPortMove); when it fails too, so would this.
    if (first.status === "failed" && first.diagnostics.some((record) => record.code === "PXCLI1828"))
      await useTasks.getState().run(publishTask.serve, serveArgs(root, output, 0), {projectRoot: root});
  })();
}

export async function stopServing(): Promise<void> {
  await useTasks.getState().cancel(publishTask.serve);
}

/**
 * The web version this project has: the one built this session, else one a
 * previous session left in dist/ (its folder holds web-export.json).
 */
export async function existingWebBuild(root: string): Promise<string | null> {
  const built = webResultOf(useTasks.getState().tasks[publishTask.web]?.result)?.output;
  if (built) return built;
  for (const folder of [join(root, "dist/web"), join(root, "dist/web-webgpu")]) {
    if ((await shipHost.probe([join(folder, "web-export.json")]).catch(() => [])).length > 0) return folder;
  }
  return null;
}
