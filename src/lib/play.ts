import {create} from "zustand";
import {cli, on} from "@/lib/host/bridge";
import {syncStoryIds, useProject} from "@/lib/project/store";
import {appendEntries, LineSplitter, type ConsoleEntry} from "@/lib/play/console";
import {toast} from "sonner";
import {translate, useLocale, type MessageTable, type Translate} from "@/lib/i18n";
import {play as playMessages} from "@/lib/i18n/messages/play";
import {useNav} from "@/lib/nav";
import {ensureUserFiles} from "@/lib/extensions/user-files-store";

// Playing the game from anywhere in the Studio. Two kinds:
// - "game": the real Player (`prismatix run`), exactly what players get: every
//   button, the project's own Save/Load/Settings screens, real saves.
// - "live": the engine's safe Preview (`prismatix dev`), which reloads on every
//   edit and can show one screen, but only handles start, choices and its own
//   checkpoint save/load (other buttons do nothing).
// One runs at a time; its output is kept, line by line and parsed, for the
// Play console.

export type PlayMode = "game" | "live";

/** One console line; `stream`, `text` and `at` are the raw output. */
export type PlayLine = ConsoleEntry;

interface PlayState {
  processId: string | null;
  status: "idle" | "starting" | "running" | "exited";
  /** `scene:line` or `scene:label` the Preview started at (null: the title). */
  at: string | null;
  mode: PlayMode;
  exitCode: number | null;
  startedAt: number | null;
  exitedAt: number | null;
  log: PlayLine[];
  /**
   * Plays the real game: from the title, or from `at` (a Story line or label).
   * `route` shows one registered screen in the live Preview, as does `mode: "live"`.
   */
  start(options?: {at?: string; route?: string; mode?: PlayMode}): Promise<void>;
  stop(): Promise<void>;
  /** Stops and starts again at the same place. */
  restart(): Promise<void>;
  clear(): void;
}

const maxLines = 4000;
const previewLabel = "studio-preview";
const splitter = new LineSplitter();
const ended = new Set<string>();
type PlayKey = typeof playMessages extends MessageTable<infer K> ? K : never;
/** The run the author stopped on purpose; its exit is not a failure. */
let stopping: string | null = null;

function studioLine(text: string): PlayLine[] {
  return appendEntries([], [text], "studio", 1);
}

export const usePlay = create<PlayState>((set, get) => ({
  processId: null,
  status: "idle",
  at: null,
  mode: "game",
  exitCode: null,
  startedAt: null,
  exitedAt: null,
  log: [],

  async start(options = {}) {
    const root = useProject.getState().root;
    if (!root) return;
    // Only showing one screen needs the live Preview; everything else is the real game.
    const mode: PlayMode = options.mode ?? (options.route ? "live" : "game");
    // The real game is packed for this computer: a file a native extension
    // needs from the author is asked for here, not reported as a failed build.
    if (mode === "game" && !await ensureUserFiles("host", "play")) return;
    if (get().processId) await get().stop();
    await useProject.getState().saveAll();
    // Stories edited outside the Studio may have stale save-identity maps.
    await Promise.all(useProject.getState().scenes.flatMap((scene) =>
      Object.values(scene.sources).map((path) => syncStoryIds(root, path))));
    const args = mode === "game"
      // The real Player from a dev pack in <project>/.prismatix/run; with `at`
      // the QA Player plays through to that line (prismatix run --at).
      ? ["run", root, ...(options.at ? ["--at", options.at] : ["--dev"]), "--json"]
      : ["dev", root, ...(options.route ? ["--route", options.route] : options.at ? ["--at", options.at] : [])];
    set((state) => ({
      status: "starting",
      // The previous Preview's exit (if any) no longer concerns this one.
      processId: null,
      at: options.at ?? null,
      mode,
      exitCode: null,
      startedAt: Date.now(),
      exitedAt: null,
      log: [...state.log, ...studioLine(`$ prismatix ${args.join(" ")}`)].slice(-maxLines),
    }));
    try {
      const {id} = await cli.run(args, {projectRoot: root, label: previewLabel});
      // The process may already have been claimed (and even ended) by the
      // proc.start event below.
      if (get().processId === id || ended.has(id)) return;
      set({processId: id, status: "running"});
    } catch (error) {
      set((state) => ({
        status: "exited",
        exitedAt: Date.now(),
        log: appendEntries(state.log, [`error PXSTUDIO0001: ${(error as Error).message}`], "stderr", maxLines),
      }));
    }
  },

  async stop() {
    const id = get().processId;
    stopping = id;
    if (id) await cli.kill(id).catch(() => undefined);
  },

  async restart() {
    const {at, mode} = get();
    await get().start(at ? {at, mode} : {mode});
  },

  clear: () => set({log: []}),
}));

// Claim the process as soon as it starts, so its first lines are kept.
on<{id: string; label?: string}>("proc.start", (event) => {
  const state = usePlay.getState();
  if (event.label !== previewLabel || state.status !== "starting" || state.processId) return;
  usePlay.setState({processId: event.id, status: "running"});
});

on<{id: string; stream: "stdout" | "stderr"; chunk: string}>("proc.output", (event) => {
  if (event.id !== usePlay.getState().processId) return;
  const lines = splitter.push(`${event.id}:${event.stream}`, event.chunk);
  if (lines.length === 0) return;
  usePlay.setState((state) => ({log: appendEntries(state.log, lines, event.stream, maxLines)}));
});

on<{id: string; code: number | null}>("proc.exit", (event) => {
  if (event.id !== usePlay.getState().processId) return;
  ended.add(event.id);
  const rest = [...splitter.flush(`${event.id}:stdout`), ...splitter.flush(`${event.id}:stderr`)];
  usePlay.setState((state) => ({
    processId: null,
    status: "exited",
    exitCode: event.code,
    exitedAt: Date.now(),
    log: [...appendEntries(state.log, rest, "stderr", maxLines), ...studioLine(`${usePlay.getState().mode === "game" ? "Game" : "Preview"} exited (${event.code ?? "signal"})`)].slice(-maxLines),
  }));
  if (stopping === event.id || event.code === 0 || event.code === null) return;
  reportFailure();
});

/** A run that ended on its own with errors: say what went wrong and where. */
function reportFailure() {
  const {log, startedAt} = usePlay.getState();
  const errors = log.filter((entry) => entry.level === "error" && entry.at >= (startedAt ?? 0) &&
    // The CLI's closing "Run failed" line repeats the cause; show the cause.
    entry.code !== "PXCLI1301");
  const started = log.some((entry) => entry.at >= (startedAt ?? 0) && /run\.player|PXCLI1313/u.test(entry.text));
  const t: Translate<PlayKey> = (key, values) => translate(playMessages, useLocale.getState().locale, key, values);
  const first = errors[0];
  const root = useProject.getState().root;
  const where = first?.file && root ? `${first.file}${first.line ? `:${first.line}` : ""}` : null;
  toast.error(started ? t("fail.crash") : t("fail.build"), {
    description: [first?.message, where, errors.length > 1 ? t("fail.more", {count: errors.length - 1}) : null].filter(Boolean).join(" · ") || undefined,
    duration: 15_000,
    action: first?.file?.endsWith(".pxstory") && root
      ? {label: t("fail.open"), onClick: () => useNav.getState().show({workspace: "story", path: `${root}/${first.file}`, line: first.line})}
      : {label: t("fail.console"), onClick: () => useNav.getState().go("play")},
  });
}
