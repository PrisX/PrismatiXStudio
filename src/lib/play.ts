import {create} from "zustand";
import {cli, on} from "@/lib/host/bridge";
import {syncStoryIds, useProject} from "@/lib/project/store";
import {appendEntries, LineSplitter, type ConsoleEntry} from "@/lib/play/console";
import {canReload, playArgs, prepareAllowed, reloadArgs, reloadOutcome, windowChange, type PlayMode, type PlayStatus} from "@/lib/play/flow";
import {toast} from "sonner";
import {translate, useLocale, type MessageTable, type Translate} from "@/lib/i18n";
import {play as playMessages} from "@/lib/i18n/messages/play";
import {useNav} from "@/lib/nav";
import {ensureUserFiles} from "@/lib/extensions/user-files-store";

// Playing the game from anywhere in the Studio. Two kinds:
// - "game": the real Player (`prismatix run`), exactly what players get: every
//   button, the project's own Save/Load/Settings screens, real saves. It stays
//   open between Plays: closing its window hides it, and the next Play reloads
//   it in place at the cursor (play/flow.ts), which skips starting a Player.
// - "live": the engine's safe Preview (`prismatix dev`), which reloads on every
//   edit and can show one screen, but only handles start, choices and its own
//   checkpoint save/load (other buttons do nothing).
// One runs at a time; its output is kept, line by line and parsed, for the
// Play console.

export type {PlayMode, PlayStatus} from "@/lib/play/flow";

/** One console line; `stream`, `text` and `at` are the raw output. */
export type PlayLine = ConsoleEntry;

interface PlayState {
  processId: string | null;
  status: PlayStatus;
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
  /** Ends the game (or the Preview), also one kept open. */
  stop(): Promise<void>;
  /** Stops and starts again at the same place. */
  restart(): Promise<void>;
  clear(): void;
}

const maxLines = 4000;
const previewLabel = "studio-preview";
const reloadLabel = "studio-reload";
const splitter = new LineSplitter();
const ended = new Map<string, number | null>();
const exitWaiters = new Map<string, Array<(code: number | null) => void>>();
type PlayKey = typeof playMessages extends MessageTable<infer K> ? K : never;
/** The run the author stopped on purpose; its exit is not a failure. */
let stopping: string | null = null;
/** A reload of the open game in progress: its CLI run's id. */
let reloading: {id: string | null; done: Promise<number | null>; finish(code: number | null): void} | null = null;

function studioLine(text: string): PlayLine[] {
  return appendEntries([], [text], "studio", 1);
}

/** Settles when the process ends (at once if it already has), or after `timeoutMs`. */
function exitOf(id: string, timeoutMs: number): Promise<number | null> {
  if (ended.has(id)) return Promise.resolve(ended.get(id) ?? null);
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    exitWaiters.set(id, [...(exitWaiters.get(id) ?? []), (code) => { window.clearTimeout(timer); resolve(code); }]);
  });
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
    const request = {mode, at: options.at, route: options.route};
    // The real game is packed for this computer: a file a native extension
    // needs from the author is asked for here, not reported as a failed build.
    if (mode === "game" && !await ensureUserFiles("host", "play")) return;
    const reuse = canReload(get(), request);
    if (!reuse && get().processId) await get().stop();
    if (mode === "game") preparedRoot = root;
    window.clearTimeout(prepareTimer);
    await useProject.getState().saveAll();
    // Stories edited outside the Studio may have stale save-identity maps.
    await Promise.all(useProject.getState().scenes.flatMap((scene) =>
      Object.values(scene.sources).map((path) => syncStoryIds(root, path))));
    // A background build of the game is finishing: let it, then start from it.
    if (mode === "game" && preparing) {
      set((state) => ({log: [...state.log, ...studioLine("Waiting for the background build to finish")].slice(-maxLines)}));
      await preparing.done;
    }
    if (reuse) {
      if (await reload(root, options.at)) return;
      // The open game cannot take this change: start a new one.
      await get().stop();
    }
    const args = playArgs(root, request);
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
    if (!id) return;
    await cli.kill(id).catch(() => undefined);
    // The game closes with its run; a new one must not pack over it first.
    await exitOf(id, 5000);
  },

  async restart() {
    const {at, mode} = get();
    await get().start(at ? {at, mode} : {mode});
  },

  clear: () => set({log: []}),
}));

/**
 * Reloads the open game at `at` in its own process (`run --reuse-only`, in
 * the warm CLI worker). True when that settled the Play: the game reloaded,
 * or the build failed and the game stays as it was (the problem is shown).
 * False when it cannot take the change and a new game must start.
 */
async function reload(root: string, at: string | undefined): Promise<boolean> {
  const owner = usePlay.getState().processId;
  const before = usePlay.getState().status;
  const args = reloadArgs(root, at);
  let finish: (code: number | null) => void = () => {};
  const done = new Promise<number | null>((resolve) => { finish = resolve; });
  reloading = {id: null, done, finish: (code) => finish(code)};
  usePlay.setState((state) => ({
    status: "starting",
    at: at ?? null,
    exitCode: null,
    startedAt: Date.now(),
    log: [...state.log, ...studioLine(`$ prismatix ${args.join(" ")}`)].slice(-maxLines),
  }));
  try {
    const {id} = await cli.run(args, {projectRoot: root, label: reloadLabel});
    reloading.id = id;
    if (ended.has(id)) reloading.finish(ended.get(id) ?? null);
  } catch (error) {
    reloading = null;
    usePlay.setState((state) => ({log: appendEntries(state.log, [`error PXSTUDIO0001: ${(error as Error).message}`], "stderr", maxLines)}));
    return false;
  }
  const outcome = reloadOutcome(await done);
  reloading = null;
  // The game ended while it reloaded: proc.exit has said so.
  if (usePlay.getState().processId !== owner) return outcome !== "restart";
  if (outcome === "reloaded") {
    usePlay.setState({status: "running"});
    return true;
  }
  usePlay.setState({status: before});
  if (outcome === "failed") reportFailure(false);
  return outcome === "failed";
}

// Play is brought up to date in the background: a second or so after an edit
// is saved, `prismatix run --dev --prepare` builds what changed, so the next
// Play has nothing to build and starts at once. Only once the project has been
// played this session, and not while a game is being built or reloaded. An
// open game is fine: the CLI leaves its package alone and the next Play
// reloads it with what was built.
const prepareDelayMs = 1500;
const prepareLabel = "studio-prepare";
let preparedRoot: string | null = null;
let prepareTimer: number | undefined;
/** An edit was saved while a game was starting; build it once it has. */
let prepareAfterStart = false;
let preparing: {id: string | null; editedAt: number; done: Promise<void>; finish(): void} | null = null;

function schedulePrepare() {
  window.clearTimeout(prepareTimer);
  prepareTimer = window.setTimeout(() => void prepare(), prepareDelayMs);
}

async function prepare() {
  const root = useProject.getState().root;
  if (!root || root !== preparedRoot || preparing) return;
  if (!prepareAllowed(usePlay.getState().status) || reloading) {
    prepareAfterStart = true;
    return;
  }
  let finish = () => {};
  const done = new Promise<void>((resolve) => { finish = resolve; });
  const current = {id: null as string | null, editedAt: useProject.getState().editedAt, done, finish: () => finish()};
  preparing = current;
  try {
    const {id} = await cli.run(["run", root, "--dev", "--prepare", "--json"], {projectRoot: root, label: prepareLabel});
    current.id = id;
    if (ended.has(id)) endPrepare(id);
  } catch {
    endPrepare(null);
  }
}

function endPrepare(id: string | null) {
  const current = preparing;
  if (!current || current.id !== id) return;
  preparing = null;
  current.finish();
  // Edited again while it was building: bring it up to date once more.
  if (useProject.getState().editedAt !== current.editedAt) schedulePrepare();
}

useProject.subscribe((state, previous) => {
  if (state.editedAt !== previous.editedAt && state.root === preparedRoot) schedulePrepare();
  if (state.root !== previous.root) preparedRoot = null;
});

// A game that has started or reloaded can be brought up to date again.
usePlay.subscribe((state, previous) => {
  if (previous.status !== "starting" || state.status === "starting" || !prepareAfterStart) return;
  if (useProject.getState().root !== preparedRoot) return;
  prepareAfterStart = false;
  schedulePrepare();
});

// Claim the process as soon as it starts, so its first lines are kept.
on<{id: string; label?: string}>("proc.start", (event) => {
  const state = usePlay.getState();
  if (event.label !== previewLabel || state.status !== "starting" || state.processId || reloading) return;
  usePlay.setState({processId: event.id, status: "running"});
});

on<{id: string; stream: "stdout" | "stderr"; chunk: string}>("proc.output", (event) => {
  const reload = reloading?.id === event.id;
  if (event.id !== usePlay.getState().processId && !reload) return;
  const lines = splitter.push(`${event.id}:${event.stream}`, event.chunk);
  if (lines.length === 0) return;
  // The open game's window: closed (kept open for the next Play) or shown.
  let status = usePlay.getState().status;
  for (const line of lines) {
    const change = windowChange(line);
    if (change === "hidden" && status === "running") status = "ready";
    else if (change === "shown" && status === "ready") status = "running";
  }
  usePlay.setState((state) => ({status, log: appendEntries(state.log, lines, event.stream, maxLines)}));
});

on<{id: string; code: number | null}>("proc.exit", (event) => {
  // Kept for every process: one can end before cli.run has returned its id.
  ended.set(event.id, event.code);
  for (const resolve of exitWaiters.get(event.id) ?? []) resolve(event.code);
  exitWaiters.delete(event.id);
  if (preparing?.id === event.id) {
    endPrepare(event.id);
    return;
  }
  if (reloading?.id === event.id) {
    const rest = [...splitter.flush(`${event.id}:stdout`), ...splitter.flush(`${event.id}:stderr`)];
    usePlay.setState((state) => ({log: appendEntries(state.log, rest, "stderr", maxLines)}));
    reloading.finish(event.code);
    return;
  }
  if (event.id !== usePlay.getState().processId) return;
  const rest = [...splitter.flush(`${event.id}:stdout`), ...splitter.flush(`${event.id}:stderr`)];
  usePlay.setState((state) => ({
    processId: null,
    status: "exited",
    exitCode: event.code,
    exitedAt: Date.now(),
    log: [...appendEntries(state.log, rest, "stderr", maxLines), ...studioLine(`${usePlay.getState().mode === "game" ? "Game" : "Preview"} exited (${event.code ?? "signal"})`)].slice(-maxLines),
  }));
  if (stopping === event.id || event.code === 0 || event.code === null) return;
  reportFailure(true);
});

/** A run that ended on its own with errors: say what went wrong and where. */
function reportFailure(ended: boolean) {
  const {log, startedAt} = usePlay.getState();
  const errors = log.filter((entry) => entry.level === "error" && entry.at >= (startedAt ?? 0) &&
    // The CLI's closing "Run failed" line repeats the cause; show the cause.
    entry.code !== "PXCLI1301");
  const started = ended && log.some((entry) => entry.at >= (startedAt ?? 0) && /run\.player|PXCLI1313/u.test(entry.text));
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
