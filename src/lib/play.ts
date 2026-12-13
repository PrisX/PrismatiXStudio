import {isQuickExit, playerStartedAt} from "@/lib/play/quick-exit";
import {create} from "zustand";
import {app, cli, fs, on} from "@/lib/host/bridge";
import {bringToFront} from "@/lib/host/native";
import {syncManyStoryIds, useProject} from "@/lib/project/store";
import {appendEntries, LineSplitter, type ConsoleEntry} from "@/lib/play/console";
import {canReload, mustAwaitBuild, outputLocked, playArgs, playerProcess, playerStarted, prepareAllowed, reloadArgs, reloadOutcome, windowChange, type PlayMode, type PlayStatus} from "@/lib/play/flow";
import {EditFollower, followTarget, textOnlyEdit, type FollowOutcome, type FollowState} from "@/lib/play/follow";
import {writeSetting} from "@/lib/settings";
import {requireEngine} from "@/lib/engine-missing";
import {requireTrust} from "@/lib/project/trust";
import {toast} from "sonner";
import {translate, useLocale, type MessageTable, type Translate} from "@/lib/i18n";
import {play as playMessages} from "@/lib/i18n/messages/play";
import {useNav} from "@/lib/nav";
import {displayDiagnostic} from "@/lib/project/diagnostic-display";
import {ensureUserFiles} from "@/lib/extensions/user-files-store";
import {debugStartArgs} from "@/lib/debug/start";

// Playing the game from anywhere in the Studio. Two kinds:
// - "game": the real Player (`prismatix run`), exactly what players get: every
//   button, the project's own Save/Load/Settings screens, real saves. It stays
//   open between Plays: closing its window hides it, and the next Play reloads
//   it in place at the cursor (play/flow.ts), which skips starting a Player.
// - "live": the engine's safe Preview (`prismatix dev`), which reloads on every
//   edit and can show one screen, but only handles start, choices and its own
//   checkpoint save/load (other buttons do nothing). An extension's screens play
//   there as in the Player (engine d61b4c56): their buttons run its Actions, and
//   under a story overlay (the phone) a click no control takes advances the Story.
// One runs at a time; its output is kept, line by line and parsed, for the
// Play console.
//
// While the real game is on screen it follows the author's edits: each
// completed save reloads it in place (play/follow.ts decides when and where),
// unless the author turned that off (the `playFollowsEdits` setting).

export type {PlayMode, PlayStatus} from "@/lib/play/flow";
export type {FollowState} from "@/lib/play/follow";

/** The first problem of a follow reload that did not build, for the indicator. */
export interface FollowFailure {
  message: string;
  /** Project-relative, as the CLI prints it. */
  file?: string;
  line?: number;
  count: number;
}

/** One console line; `stream`, `text` and `at` are the raw output. */
export type PlayLine = ConsoleEntry;

interface PlayState {
  processId: string | null;
  status: PlayStatus;
  /** The game run's Player has started: there is a game to reload (play/flow.ts canReload). */
  player: boolean;
  /** `scene:line` or `scene:label` the Preview started at (null: the title). */
  at: string | null;
  mode: PlayMode;
  exitCode: number | null;
  startedAt: number | null;
  exitedAt: number | null;
  /** The last run closed right after it started (the status says so instead of "stopped"). */
  quickExit: boolean;
  log: PlayLine[];
  /** Whether the open game follows edits, and how the last follow went. */
  follow: FollowState;
  followFailure: FollowFailure | null;
  /** Turns following edits on or off (remembered in the Studio settings). */
  setFollow(on: boolean): void;
  /**
   * Plays the real game: from the title, or from `at` (a Story line or label).
   * `route` shows one registered screen in the live Preview, as does `mode: "live"`.
   * `background`: not the author's press of Play (a followed edit that needs a
   * new game): the game's window is not brought to the front.
   */
  start(options?: {at?: string; route?: string; mode?: PlayMode; background?: boolean}): Promise<void>;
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
/** The open game's Player process, from its run's start record; null before it started. */
let playerPid: number | null = null;
/** The game starting now was asked for by the author: its window comes to the front once it opens. */
let raiseOnStart = false;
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
  player: false,
  at: null,
  mode: "game",
  exitCode: null,
  startedAt: null,
  exitedAt: null,
  quickExit: false,
  log: [],
  follow: "idle",
  followFailure: null,

  setFollow(on) {
    followChosen = true;
    follower.setEnabled(on);
    set({followFailure: null});
    void writeSetting(followSetting, on).catch(() => undefined);
  },

  start(options = {}) {
    // One Play at a time: a second press waits for the first to have started its run.
    // A Stop pressed meanwhile cancels the Plays still waiting.
    const generation = stopRequests;
    const next = playQueue.then(() => (generation === stopRequests ? startPlay(options) : undefined));
    playQueue = next.catch(() => undefined);
    return next;
  },

  async stop() {
    stopRequests += 1;
    await stopRun();
  },

  async restart() {
    const {at, mode} = get();
    await get().start(at ? {at, mode} : {mode});
  },

  clear: () => set({log: []}),
}));

let playQueue: Promise<void> = Promise.resolve();
/** How many times the author pressed Stop: a Play queued before a Stop does not start. */
let stopRequests = 0;

/** Ends the game (or the Preview) this Play runs, and waits for its run to end. */
async function stopRun() {
  const id = usePlay.getState().processId;
  stopping = id;
  if (!id) return;
  await cli.kill(id).catch(() => undefined);
  // The game closes with its run; a new one must not pack over it first
  // (the bridge also holds the next run of this project until it has ended).
  await exitOf(id, 15_000);
}
/** What the last Play asked for: "Try again" asks for it again. */
let lastRequest: {at?: string; route?: string; mode?: PlayMode} = {};

/** Settles when the game run `id` has started its Player (true) or has ended (false). */
function playerOrExit(id: string): Promise<boolean> {
  if (ended.has(id)) return Promise.resolve(false);
  if (usePlay.getState().processId === id && usePlay.getState().player) return Promise.resolve(true);
  return new Promise((resolve) => {
    const unsubscribe = usePlay.subscribe((state) => {
      if (state.processId === id && state.player) finish(true);
      else if (state.processId !== id || ended.has(id)) finish(false);
    });
    function finish(started: boolean) {
      unsubscribe();
      resolve(started);
    }
  });
}

async function startPlay(options: {at?: string; route?: string; mode?: PlayMode; background?: boolean}) {
  const get = usePlay.getState;
  const set = usePlay.setState;
  const root = useProject.getState().root;
  // Play runs the project's screens and scripts: only once it is trusted.
  // Trusted from here, Play goes on by itself.
  if (!root || !requireTrust(() => void get().start(options)) || !await requireEngine()) return;
  // Only showing one screen needs the live Preview; everything else is the real game.
  const mode: PlayMode = options.mode ?? (options.route ? "live" : "game");
  const request = {mode, at: options.at, route: options.route};
  // The real game is packed for this computer: a file a native extension
  // needs from the author is asked for here, not reported as a failed build.
  if (mode === "game" && !await ensureUserFiles("host", "play")) return;
  void loadFollowSetting();
  // Play saves and builds everything itself: a follow reload waiting for its pause is not needed.
  follower.reset();
  set({followFailure: null});
  lastRequest = options;
  // The game run started by the Play before is still building: let it finish
  // (its Player up, or ended) rather than race it or stop it half-way.
  const building = get().processId;
  if (mode === "game" && building && mustAwaitBuild(get())) {
    set((state) => ({log: [...state.log, ...studioLine("Waiting for the game that is starting")].slice(-maxLines)}));
    await playerOrExit(building);
  }
  const reuse = canReload(get(), request);
  if (!reuse && get().processId) await stopRun();
  if (mode === "game") preparedRoot = root;
  window.clearTimeout(prepareTimer);
  await useProject.getState().saveAll();
  // Stories edited outside the Studio may have stale save-identity maps.
  await syncManyStoryIds(root, useProject.getState().scenes.flatMap((scene) => Object.values(scene.sources)));
  // A background build of the game is finishing: let it, then start from it.
  if (mode === "game" && preparing) {
    set((state) => ({log: [...state.log, ...studioLine("Waiting for the background build to finish")].slice(-maxLines)}));
    await preparing.done;
  }
  if (mode === "game") void rememberBase(options.at ?? null);
  if (reuse) {
    const reloaded = await reload(root, options.at);
    // Play pressed with the game open: it comes to the front with the change (src-tauri/src/foreground.rs).
    if (reloaded === "reloaded" && !options.background && playerPid !== null) void bringToFront(playerPid);
    if (reloaded !== "restart") return;
    // The open game cannot take this change: start a new one.
    await stopRun();
  }
  // The author's breakpoints go with a new game, so one on its first line stops it (none when nothing is set).
  const args = playArgs(root, {...request, ...(mode === "game" ? {debug: await debugStartArgs(root)} : {})});
  raiseOnStart = mode === "game" && !options.background;
  playerPid = null;
  set((state) => ({
    status: "starting",
    // The previous Preview's exit (if any) no longer concerns this one.
    processId: null,
    player: false,
    at: options.at ?? null,
    mode,
    exitCode: null,
    startedAt: Date.now(),
    exitedAt: null,
    quickExit: false,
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
}

/**
 * Reloads the open game at `at` in its own process (`run --reuse-only`, in
 * the warm CLI worker). "reloaded": the game shows the change; "failed": the
 * build failed and the game stays as it was (the problem is shown, by a
 * toast unless `quiet`); "restart": it cannot take the change and a new game
 * must start.
 */
async function reload(root: string, at: string | undefined, quiet = false): Promise<"reloaded" | "failed" | "restart"> {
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
    usePlay.setState((state) => ({status: before, log: appendEntries(state.log, [`error PXSTUDIO0001: ${(error as Error).message}`], "stderr", maxLines)}));
    return "restart";
  }
  const outcome = reloadOutcome(await done);
  reloading = null;
  // The game ended while it reloaded: proc.exit has said so.
  if (usePlay.getState().processId !== owner) return outcome === "restart" ? "restart" : "failed";
  if (outcome === "reloaded") {
    usePlay.setState({status: "running"});
    return "reloaded";
  }
  usePlay.setState({status: before});
  if (outcome === "failed" && !quiet) reportFailure(false);
  return outcome;
}

// Following edits -------------------------------------------------------------------

const followSetting = "playFollowsEdits";
/** The author chose on or off this session: the stored setting, read later, does not override it. */
let followChosen = false;
let followLoading: Promise<void> | null = null;

/** Reads whether the author turned following off (once; on by default). */
function loadFollowSetting(): Promise<void> {
  followLoading ??= app.readSettings()
    .then((settings) => {
      if (!followChosen) follower.setEnabled(settings[followSetting] !== false);
    })
    .catch(() => undefined);
  return followLoading;
}

/** The scene Play opened at, and its text then: a follow reload compares against it. */
let followBase: {path: string; text: string} | null = null;

function sceneFileOf(at: string | null): string | null {
  if (!at) return null;
  const colon = at.lastIndexOf(":");
  const sceneId = colon < 0 ? at : at.slice(0, colon);
  return useProject.getState().scenes.find((scene) => scene.id === sceneId)?.path ?? null;
}

async function savedText(path: string): Promise<string | null> {
  const document = useProject.getState().documents[path];
  if (document) return document.saved;
  return fs.read(path).catch(() => null);
}

async function rememberBase(at: string | null) {
  const path = sceneFileOf(at);
  const text = path ? await savedText(path) : null;
  followBase = path && text !== null ? {path, text} : null;
}

function followFailure(since: number): FollowFailure | null {
  const errors = usePlay.getState().log.filter((entry) => entry.level === "error" && entry.at >= since && entry.code !== "PXCLI1301");
  const first = errors[0];
  if (!first) return null;
  return {message: causeLine(first), ...(first.file ? {file: first.file} : {}), ...(first.line ? {line: first.line} : {}), count: errors.length};
}

/** Reloads the open game with what was saved, where follow.ts says it opens. */
async function followReload(): Promise<FollowOutcome> {
  const root = useProject.getState().root;
  const {at} = usePlay.getState();
  if (!root || !followCanRun()) return "skipped";
  await useProject.getState().saveAll();
  await syncManyStoryIds(root, useProject.getState().scenes.flatMap((scene) => Object.values(scene.sources)));
  const path = sceneFileOf(at);
  const text = path ? await savedText(path) : null;
  // Unknown either side: start the scene over rather than land on a line that moved.
  const textOnly = !!path && text !== null && followBase?.path === path && textOnlyEdit(followBase.text, text);
  const target = followTarget(at, textOnly);
  const since = Date.now();
  const outcome = await reload(root, target, true);
  if (outcome === "reloaded") {
    followBase = path && text !== null ? {path, text} : null;
    usePlay.setState({followFailure: null});
    return "reloaded";
  }
  if (outcome === "failed") {
    usePlay.setState({followFailure: followFailure(since) ?? {message: "", count: 0}});
    return "failed";
  }
  // The change needs a new Player (another resolution, a native extension):
  // as a press of Play does, start one there.
  if (usePlay.getState().processId === null && usePlay.getState().status === "exited") return "skipped";
  await stopRun();
  await usePlay.getState().start(target ? {at: target, background: true} : {background: true});
  return usePlay.getState().status === "running" ? "reloaded" : "failed";
}

/** The real game, started here and on screen, with nothing else building or reloading it. */
function followCanRun(): boolean {
  const state = usePlay.getState();
  return state.mode === "game" && state.status === "running" && state.processId !== null && reloading === null;
}

const follower = new EditFollower({
  canFollow: followCanRun,
  busy: () => {
    const documents = useProject.getState().documents;
    return preparing !== null || Object.values(documents).some((document) => document.saving || document.text !== document.saved);
  },
  reload: followReload,
  onState: (follow) => usePlay.setState({follow}),
  setTimer: (run, ms) => window.setTimeout(run, ms),
  clearTimer: (timer) => window.clearTimeout(timer as number),
});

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
  if (state.editedAt !== previous.editedAt && state.root === preparedRoot) {
    // A game that follows edits builds them itself when it reloads.
    if (!follower.saved()) schedulePrepare();
  }
  if (state.root !== previous.root) {
    preparedRoot = null;
    follower.reset();
  }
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
  let player = usePlay.getState().player;
  for (const line of lines) {
    const change = windowChange(line);
    if (change === "hidden" && status === "running") status = "ready";
    else if (change === "shown" && status === "ready") status = "running";
    // The game run's Player is up: from now on a Play reloads it.
    if (!reload && playerStarted(line)) {
      player = true;
      playerPid = playerProcess(line);
      // Windows would leave it behind the Studio: the Studio hands it the front (src-tauri/src/foreground.rs).
      if (raiseOnStart && playerPid !== null) void bringToFront(playerPid);
      raiseOnStart = false;
    }
  }
  usePlay.setState((state) => ({status, player, log: appendEntries(state.log, lines, event.stream, maxLines)}));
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
  follower.reset();
  playerPid = null;
  raiseOnStart = false;
  const rest = [...splitter.flush(`${event.id}:stdout`), ...splitter.flush(`${event.id}:stderr`)];
  usePlay.setState((state) => ({
    followFailure: null,
    processId: null,
    player: false,
    status: "exited",
    exitCode: event.code,
    exitedAt: Date.now(),
    log: [...appendEntries(state.log, rest, "stderr", maxLines), ...studioLine(`${usePlay.getState().mode === "game" ? "Game" : "Preview"} exited (${event.code ?? "signal"})`)].slice(-maxLines),
  }));
  const {startedAt, log, mode} = usePlay.getState();
  const stopped = stopping === event.id;
  // A game that closes right after it starts is never a silent "stopped" (lib/play/quick-exit.ts).
  if (mode === "game" && (event.code === 0 || event.code === null) &&
    isQuickExit({startedAt, playerAt: playerStartedAt(log, startedAt ?? 0), exitedAt: Date.now(), stopped, code: event.code})) {
    reportQuickExit();
    return;
  }
  if (stopped || event.code === 0 || event.code === null) return;
  reportFailure(true);
});

/** The game closed right after it started: say so, with the log one click away. */
function reportQuickExit() {
  const t: Translate<PlayKey> = (key, values) => translate(playMessages, useLocale.getState().locale, key, values);
  usePlay.setState({quickExit: true});
  toast.warning(t("quickExit.title"), {
    description: t("quickExit.hint"),
    duration: 15_000,
    action: {label: t("quickExit.log"), onClick: () => showPlayConsole()},
  });
}

/** The errors of the last run (since it started), in order. */
function runErrors(): PlayLine[] {
  const {log, startedAt} = usePlay.getState();
  return log.filter((entry) => entry.level === "error" && entry.at >= (startedAt ?? 0));
}

/**
 * The error a failed run is about: the first real cause. The CLI's closing
 * "Run failed" line (PXCLI1301) repeats it, so it counts only when it is all
 * there is (an output another run holds).
 */
export function runCause(errors: readonly PlayLine[]): PlayLine | undefined {
  return errors.find((entry) => entry.code !== "PXCLI1301") ?? errors[0];
}

/** One console entry's cause in the author's language (the Studio's wording of the engine's diagnostic). */
export function causeLine(entry: PlayLine, locale = useLocale.getState().locale): string {
  return displayDiagnostic({code: entry.code, message: entry.message, hint: entry.detail, details: entry.details}, locale).headline;
}

/** Opens Play's console at `entry` (scrolled to it and marked), else at its end. */
export function showPlayConsole(entry?: number) {
  useNav.getState().show({workspace: "play", item: "console", ...(entry !== undefined ? {entry} : {})});
}

/** Opens Play's console at the cause of the last run's failure, if it failed. */
export function showLastFailure() {
  showPlayConsole(runCause(runErrors())?.id);
}

/** A run that ended on its own with errors: say what went wrong and where. */
function reportFailure(ended: boolean) {
  const {log, startedAt} = usePlay.getState();
  const all = runErrors();
  const errors = all.filter((entry) => entry.code !== "PXCLI1301");
  const first = runCause(all);
  const t: Translate<PlayKey> = (key, values) => translate(playMessages, useLocale.getState().locale, key, values);
  // Another run still holds the game's output (the engine names its process; one that ended
  // without letting go is taken over): nothing is wrong with the project, and once that run
  // has ended the same Play works.
  if (errors.length === 0 && all.some(outputLocked)) {
    toast.error(t("fail.locked"), {
      description: t("fail.lockedHint"),
      duration: 15_000,
      action: {label: t("fail.retry"), onClick: () => void usePlay.getState().start(lastRequest)},
      cancel: first ? {label: t("fail.console"), onClick: () => showPlayConsole(first.id)} : undefined,
    });
    return;
  }
  const started = ended && log.some((entry) => entry.at >= (startedAt ?? 0) && /run\.player|PXCLI1313/u.test(entry.text));
  const root = useProject.getState().root;
  const where = first?.file && root ? `${first.file}${first.line ? `:${first.line}` : ""}` : null;
  const count = errors.length > 0 ? errors.length : all.length;
  const toConsole = {label: t("fail.console"), onClick: () => showPlayConsole(first?.id)};
  toast.error(started ? t("fail.crash") : t("fail.build"), {
    description: [first ? causeLine(first) : null, where, count > 1 ? t("fail.more", {count: count - 1}) : null].filter(Boolean).join(" · ") || undefined,
    duration: 15_000,
    action: first?.file?.endsWith(".pxstory") && root
      ? {label: t("fail.open"), onClick: () => useNav.getState().show({workspace: "story", path: `${root}/${first.file}`, line: first.line})}
      : toConsole,
    // The line in the Story is one button; the output around it is the other.
    cancel: first?.file?.endsWith(".pxstory") && root ? toConsole : undefined,
  });
}
