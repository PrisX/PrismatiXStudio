// One live engine drawing into one canvas: spawns the host (a worker with the
// canvas transferred to it, or this thread when that is impossible), loads the
// Preview module and the compiled game, applies it, and keeps it current when
// the game is rebuilt. Views share the module and the build (runtime.ts).

import {PreviewClient, localPort, type PreviewPort} from "./client.ts";
import {PreviewCore, type CoreReply, type CoreRequest} from "./core.ts";
import {debugMessages, type PreviewDiagnostic, type PreviewEvent, type RuntimeFocus} from "./protocol.ts";
import {gameFiles, loadGame, loadRuntime, PreviewUnavailable, storyFiles, type LoadedGame} from "./runtime.ts";
import type {VersionNotice, VersionProblem} from "./version.ts";
import {seekProblemOf, type SeekProblem} from "./seek.ts";

export type ViewStatus =
  | {kind: "loading"; step: "runtime" | "build" | "files" | "apply"}
  | {kind: "ready"}
  | {kind: "unavailable"; problem: VersionProblem}
  | {kind: "error"; message: string; diagnostics: PreviewDiagnostic[]};

export interface ViewTarget {
  /** Seek to a Story line (project-relative path) and stop there, or play on from it. */
  story?: {sourceUri: string; line: number; play?: boolean};
  /**
   * Show a UI scene (a compiled screen document) instead of the story. With
   * `uiScreen` (a stock screen or a project route) it is that screen, holding
   * still on `sampleData` in the UI language `locale` (an engine whose
   * preview reads sample data; an older one shows the scene as before).
   */
  screen?: {document: unknown; components?: unknown[]; uiScreen?: string; sampleData?: unknown; locale?: string;
    /** Asked for instead when the module does not list `uiScreen` among its screens (a HUD state an older engine lacks). */
    uiScreenFallback?: string};
  /** Without a story line or screen: play the story from its start. */
  play?: boolean;
}

/** Where the time of the first frame went, for the Studio's own measurements. */
export interface ViewTiming {
  runtimeMs: number;
  buildMs: number;
  filesMs: number;
  applyMs: number;
  seekMs: number;
  firstFrameMs: number;
  cold: boolean;
  worker: boolean;
  fetchedBytes: number;
}

declare global {
  interface Window {
    /** The engine views' timings (Studio diagnostics; read in devtools or e2e checks). */
    __pxPreview?: {views: ViewTiming[]; seeks: number[]; frame?: CoreReply["frame"]};
  }
}

function record(timing: ViewTiming) {
  window.__pxPreview ??= {views: [], seeks: []};
  window.__pxPreview.views.push(timing);
}

function recordSeek(ms: number) {
  window.__pxPreview ??= {views: [], seeks: []};
  window.__pxPreview.seeks.push(ms);
  if (window.__pxPreview.seeks.length > 200) window.__pxPreview.seeks.shift();
}

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

/** Whether the OS asks for less motion (the Studio follows it; it has no setting of its own). */
export function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(reducedMotionQuery).matches;
  } catch {
    return false;
  }
}

/** The most pixels one frame may have (about 1440p). */
const maxFramePixels = 2560 * 1440;

export function workerDrawing(): boolean {
  // The same-thread fallback, on request (to compare, or to debug the host).
  try {
    if (localStorage.getItem("prismatix.preview.worker") === "off") return false;
  } catch {
    // Storage is optional.
  }
  return typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" && "transferControlToOffscreen" in HTMLCanvasElement.prototype;
}

export class EngineView {
  private client: PreviewClient | null = null;
  private generation = -1;
  private target: ViewTarget = {};
  private status: ViewStatus = {kind: "loading", step: "runtime"};
  private readonly statusListeners = new Set<(status: ViewStatus) => void>();
  private readonly eventListeners = new Set<(events: PreviewEvent[]) => void>();
  private disposed = false;
  private size = {width: 0, height: 0, dpr: 1};
  private chain: Promise<unknown> = Promise.resolve();
  private readonly worker = workerDrawing();
  /** The story's position after the last step. */
  focus: RuntimeFocus | null = null;
  /** Problems of the last build, shown while the last good game keeps drawing. */
  buildDiagnostics: LoadedGame["build"]["diagnostics"] = [];
  /** What the version rule says of this preview, when it draws with something to say. */
  notice: VersionNotice | null = null;
  /**
   * Why the last Story line asked for is not on the canvas (null: it is).
   * "blocked": a line before it is an animation the engine cannot replay
   * while jumping (PXPREVIEW1704/1705: a [camera], [depth], [tween]…).
   * "notInGame": its file is not in the compiled game (a scene the story
   * index does not list, or a project without an index plays only
   * Story/main.pxstory), so there is nothing to seek to and nothing drawn.
   */
  seekProblem: SeekProblem = null;
  /** The project's engine version, sent with each apply (the module checks the rule too). */
  private projectEngineVersion: string | null = null;
  /** Whether the module shows one screen with sample data and follows reduced motion (engine df796dae on). */
  private screenPreview = false;
  private readonly appliedListeners = new Set<(diagnostics: PreviewDiagnostic[]) => void>();
  private stopMotionWatch: (() => void) | null = null;
  /** Whether the module has the Story debugger (its contract lists the `debug` control, protocol 1). */
  debuggable = false;
  /** The stock screens the module's `uiScreen` names (its contract's list); null when it does not say. */
  uiScreens: string[] | null = null;
  /**
   * What the Story debugger needs again after each apply of the story
   * (breakpoints, watches): sent before the story seeks or plays, so a
   * breakpoint on its first lines stops it. Their answers go to `onDebug`.
   */
  private debugSetup: (() => object[]) | null = null;
  private readonly debugListeners = new Set<(messages: unknown[]) => void>();

  /** `pseudo`: draw the pseudo-localised build (lib/preview/pseudo.ts). */
  constructor(private readonly root: string, private readonly canvas: HTMLCanvasElement, private readonly logical: {width: number; height: number}, private readonly pseudo = false) {}

  get current(): ViewStatus {
    return this.status;
  }

  /** What it was last asked to show (start or show). */
  get shown(): ViewTarget {
    return this.target;
  }

  onStatus(listener: (status: ViewStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => void this.statusListeners.delete(listener);
  }

  onEvents(listener: (events: PreviewEvent[]) => void): () => void {
    this.eventListeners.add(listener);
    return () => void this.eventListeners.delete(listener);
  }

  /** What the engine said of each apply (sample data, UI language, version problems); [] when it had nothing to say. */
  onApplied(listener: (diagnostics: PreviewDiagnostic[]) => void): () => void {
    this.appliedListeners.add(listener);
    return () => void this.appliedListeners.delete(listener);
  }

  private set(status: ViewStatus) {
    this.status = status;
    for (const listener of this.statusListeners) listener(status);
  }

  /** Runs `task` after the ones before it: each step changes the engine the next one uses. */
  private serial<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task, task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async request(request: CoreRequest, transfer: Transferable[] = []): Promise<CoreReply> {
    if (!this.client) return {ok: false, events: [], diagnostics: [], focus: null, ms: 0, error: "Not started"};
    const reply = await this.client.request(request, transfer);
    // A host failure (not a Preview diagnostic) is a Studio bug: say so in the console.
    if (reply.error && reply.error !== "Disposed") console.warn(`[preview] ${request.op}: ${reply.error}`);
    return reply;
  }

  private fail(message: string, diagnostics: PreviewDiagnostic[] = []) {
    this.set({kind: "error", message, diagnostics});
  }

  /** Starts the engine and draws `target`; later calls of `show` change what it draws. */
  start(target: ViewTarget): Promise<void> {
    this.target = target;
    return this.serial(async () => {
      const started = performance.now();
      const timing: ViewTiming = {runtimeMs: 0, buildMs: 0, filesMs: 0, applyMs: 0, seekMs: 0, firstFrameMs: 0, cold: false, worker: this.worker, fetchedBytes: 0};
      try {
        this.set({kind: "loading", step: "runtime"});
        const runtimeStarted = performance.now();
        const runtime = await loadRuntime(this.root);
        timing.runtimeMs = performance.now() - runtimeStarted;
        timing.cold = runtime.ms > 0;
        if (this.disposed) return;
        this.notice = runtime.notice;
        this.projectEngineVersion = runtime.engineVersion;
        this.screenPreview = typeof runtime.contract.uiSampleDataVersion === "number";
        this.debuggable = runtime.contract.storyDebugProtocol === 1 && (runtime.contract.controls ?? []).includes("debug");
        this.uiScreens = Array.isArray(runtime.contract.uiScreens) ? runtime.contract.uiScreens : null;
        this.client = new PreviewClient(this.spawn());
        this.client.onEvents((events) => {
          for (const listener of this.eventListeners) listener(events);
          this.emitDebug(events);
        });
        const canvas = this.worker ? this.canvas.transferControlToOffscreen() : this.canvas;
        const booted = await this.request({op: "boot", moduleText: runtime.moduleText, wasm: runtime.wasm, logical: this.logical, canvas,
          reducedMotion: this.screenPreview && reducedMotion()}, this.worker ? [canvas as OffscreenCanvas] : []);
        if (!booted.ok) return this.fail(booted.error ?? "The engine did not start");
        if (this.screenPreview) this.watchMotion();
        if (this.size.width > 0) await this.request({op: "resize", ...this.size});
        this.set({kind: "loading", step: "build"});
        const buildStarted = performance.now();
        const game = await loadGame(this.root, this.pseudo);
        timing.buildMs = performance.now() - buildStarted;
        if (this.disposed) return;
        if (!game) return this.fail("build", []);
        const loaded = await this.install(game, timing);
        if (!loaded) return;
        timing.firstFrameMs = performance.now() - started;
        record(timing);
        this.set({kind: "ready"});
      } catch (error) {
        if (error instanceof PreviewUnavailable) this.set({kind: "unavailable", problem: error.problem});
        else this.fail((error as Error).message);
      }
    });
  }

  private spawn(): PreviewPort {
    if (this.worker) return new Worker(new URL("./worker.ts", import.meta.url), {type: "module", name: "prismatix-preview"}) as unknown as PreviewPort;
    let core: PreviewCore | null = null;
    return localPort((request) => core!.handle(request), (emit) => { core = new PreviewCore(emit); });
  }

  /** Puts a build's files in, applies it and draws the target. */
  private async install(game: LoadedGame, timing?: ViewTiming): Promise<boolean> {
    this.buildDiagnostics = game.build.diagnostics;
    this.set({kind: "loading", step: "files"});
    const filesStarted = performance.now();
    const loaded = await this.request({op: "load", files: gameFiles(game), ...storyFiles(game)});
    if (timing) {
      timing.filesMs = performance.now() - filesStarted;
      timing.fetchedBytes = loaded.fetched?.bytes ?? 0;
    }
    if (!loaded.ok) {
      this.fail(loaded.error ?? "The game's files could not be loaded", loaded.diagnostics);
      return false;
    }
    this.generation = game.build.generation;
    this.set({kind: "loading", step: "apply"});
    const applyStarted = performance.now();
    const applied = await this.applyTarget();
    if (timing) timing.applyMs = performance.now() - applyStarted - applied.seekMs;
    if (timing) timing.seekMs = applied.seekMs;
    if (!applied.reply.ok) {
      this.fail(applied.reply.error ?? applied.reply.diagnostics[0]?.message ?? "The engine rejected the game", applied.reply.diagnostics);
      return false;
    }
    return true;
  }

  private async applyTarget(): Promise<{reply: CoreReply; seekMs: number}> {
    const screen = this.target.screen;
    // A HUD state the module does not name (its contract lists the screens it shows): the nearest screen it has.
    const uiScreen = screen?.uiScreen && screen.uiScreenFallback && !(this.uiScreens ?? []).includes(screen.uiScreen) ? screen.uiScreenFallback : screen?.uiScreen;
    const sample = this.screenPreview && screen && uiScreen ? {
      uiScreen,
      ...(screen.sampleData ? {uiSampleData: screen.sampleData} : {}),
      ...(screen.locale ? {uiLocale: screen.locale} : {}),
    } : {};
    const applied = await this.request({op: "apply", ...(screen ? {uiScene: screen.document, uiComponents: screen.components ?? []} : {}), ...sample,
      ...(this.screenPreview && this.projectEngineVersion ? {projectEngineVersion: this.projectEngineVersion} : {})});
    for (const listener of this.appliedListeners) listener(applied.diagnostics);
    if (!applied.ok) return {reply: applied, seekMs: 0};
    // The debugger forgets its breakpoints on an apply: set them again before the story moves.
    if (!screen && this.debuggable && this.debugSetup) {
      // Their answers reach onDebug with every other event of a reply (the client's event listeners).
      for (const request of this.debugSetup()) await this.request({op: "control", command: "debug", payload: {request}});
    }
    const story = this.target.story;
    // A game being played (Live) whose edit changed only Story text keeps
    // its place and progress: draw it as it stands instead of starting over.
    if (applied.inPlace && !screen && (this.target.play || story?.play)) {
      const drawn = await this.request({op: "render"});
      return {reply: drawn.ok ? drawn : {...drawn, ok: true}, seekMs: 0};
    }
    this.seekProblem = null;
    if (story && !screen) {
      const reply = await this.request({op: "seek", ...story});
      this.seekProblem = seekProblemOf(reply);
      // A line before the story's first stop after an in-place apply (the story moved on): applied whole, from its start.
      if (reply.needsStart) return this.applyTarget();
      this.focus = reply.focus ?? this.focus;
      recordSeek(reply.ms);
      return {reply: reply.ok ? reply : {...reply, ok: true}, seekMs: reply.ms};
    }
    const drawn = await this.request(this.target.play && !screen ? {op: "control", command: "play"} : {op: "render"});
    return {reply: drawn.ok ? drawn : {...drawn, ok: true}, seekMs: 0};
  }

  /** Brings the engine up to date with the project (after a save): rebuild, reload, redraw. */
  refresh(): Promise<void> {
    return this.serial(async () => {
      if (!this.client || this.status.kind === "unavailable") return;
      try {
        const game = await loadGame(this.root, this.pseudo);
        if (this.disposed || !game) return;
        this.buildDiagnostics = game.build.diagnostics;
        if (game.build.generation === this.generation) {
          this.set(this.status.kind === "error" ? {kind: "ready"} : this.status);
          return;
        }
        if (await this.install(game)) this.set({kind: "ready"});
      } catch (error) {
        this.fail((error as Error).message);
      }
    });
  }

  /** Changes what the engine shows: another Story line, or another screen. */
  show(target: ViewTarget): Promise<CoreReply | null> {
    const screenChanged = target.screen?.document !== this.target.screen?.document;
    this.target = target;
    return this.serial(async () => {
      if (!this.client || this.status.kind !== "ready") return null;
      if (target.screen || screenChanged || (!target.story && target.play)) {
        const {reply} = await this.applyTarget();
        return reply;
      }
      if (!target.story) return null;
      const reply = await this.request({op: "seek", ...target.story});
      this.seekProblem = seekProblemOf(reply);
      // A line before the story's first stop, the story having moved on: from its start again.
      if (reply.needsStart) {
        const {reply: again} = await this.applyTarget();
        if (window.__pxPreview && again.frame) window.__pxPreview.frame = again.frame;
        return again;
      }
      this.focus = reply.focus ?? this.focus;
      recordSeek(reply.ms);
      if (window.__pxPreview && reply.frame) window.__pxPreview.frame = reply.frame;
      return reply;
    });
  }

  /** Asks for the Story debugger's setup after every apply of the story (null: none). */
  setDebugSetup(setup: (() => object[]) | null) {
    this.debugSetup = setup;
  }

  /** The Story debugger's answers and events (`debug` events' `response` or `event`), whenever the module drains some. */
  onDebug(listener: (messages: unknown[]) => void): () => void {
    this.debugListeners.add(listener);
    return () => void this.debugListeners.delete(listener);
  }

  private emitDebug(events: readonly PreviewEvent[]) {
    const messages = debugMessages(events);
    if (messages.length > 0) for (const listener of this.debugListeners) listener(messages);
  }

  /** One Story debugger request: its answer and any event it caused (they reach `onDebug` too, as every reply's events do). */
  debug(request: object): Promise<unknown[] | null> {
    return this.serial(async () => {
      if (!this.client || this.status.kind !== "ready" || !this.debuggable) return null;
      const reply = await this.request({op: "control", command: "debug", payload: {request}});
      this.focus = reply.focus ?? this.focus;
      return debugMessages(reply.events);
    });
  }

  control(command: string, payload: Record<string, unknown> = {}): Promise<CoreReply | null> {
    return this.serial(async () => {
      if (!this.client || this.status.kind !== "ready") return null;
      const reply = await this.request({op: "control", command, payload});
      this.focus = reply.focus ?? this.focus;
      return reply;
    });
  }

  /** The frame on screen as a PNG (null: the engine is not drawing). */
  capture(): Promise<CoreReply | null> {
    return this.serial(async () => (this.client && this.status.kind === "ready" ? this.request({op: "capture"}) : null));
  }

  pointer(x: number, y: number): Promise<CoreReply | null> {
    return this.serial(async () => (this.client && this.status.kind === "ready" ? this.request({op: "pointer", x, y}) : null));
  }

  animate(on: boolean): void {
    void this.serial(async () => { if (this.client) await this.request({op: "animate", on}); });
  }

  resize(width: number, height: number, dpr: number): void {
    // The engine draws in software: a zoomed-in Screens canvas must not ask
    // for a frame of tens of megapixels. Past the budget, fewer pixels per CSS pixel.
    const budget = maxFramePixels / Math.max(1, width * height);
    const size = {width: Math.round(width), height: Math.round(height), dpr: Math.min(dpr, Math.sqrt(budget))};
    if (size.width === this.size.width && size.height === this.size.height && size.dpr === this.size.dpr) return;
    this.size = size;
    if (size.width <= 0 || size.height <= 0) return;
    void this.serial(async () => { if (this.client) await this.request({op: "resize", ...size}); });
  }

  /** Follows the OS's reduced motion as the Player follows its setting. */
  private watchMotion() {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function" || this.stopMotionWatch) return;
    const query = window.matchMedia(reducedMotionQuery);
    const changed = () => void this.serial(async () => { if (this.client) await this.request({op: "reducedMotion", on: query.matches}); });
    query.addEventListener("change", changed);
    this.stopMotionWatch = () => query.removeEventListener("change", changed);
  }

  dispose(): void {
    this.disposed = true;
    this.stopMotionWatch?.();
    this.stopMotionWatch = null;
    this.appliedListeners.clear();
    this.debugListeners.clear();
    this.debugSetup = null;
    this.client?.dispose();
    this.client = null;
    this.statusListeners.clear();
    this.eventListeners.clear();
  }
}

export type {SeekProblem} from "./seek.ts";
