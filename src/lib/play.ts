import {create} from "zustand";
import {cli, on} from "@/lib/host/bridge";
import {useProject} from "@/lib/project/store";
import {appendEntries, LineSplitter, type ConsoleEntry} from "@/lib/play/console";

// Playing the game from anywhere in the Studio. Two kinds:
// - "game": the real Player (`prismatix run`), exactly what players get: every
//   button, the project's own Save/Load/Settings screens, real saves.
// - "live": the engine's safe Preview (`prismatix dev`), which reloads on every
//   edit and can start at a line or show one screen, but only handles start,
//   choices and its own checkpoint save/load (other buttons do nothing).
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
   * Plays the real game from the title by default. `at` starts at a Story line
   * or label and `route` shows one registered screen; both use the live Preview
   * (as does `mode: "live"`), which can jump there.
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
    if (get().processId) await get().stop();
    await useProject.getState().saveAll();
    const mode: PlayMode = options.mode ?? (options.at || options.route ? "live" : "game");
    const args = mode === "game"
      // The real Player, packed into the project's private build folder.
      ? ["run", root, "--output", `${root}/.prismatix/run`]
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
});
