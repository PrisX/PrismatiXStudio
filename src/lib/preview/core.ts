// The engine host: one instance of the WASM Preview module (PrismatiXPreviewWasm,
// memory surface) with the compiled game in its file system, driven through
// the Preview protocol. It runs in a Web Worker (worker.ts) and, where workers
// cannot draw, on the main thread (client.ts); both talk to it with the same
// messages. Pure of the DOM: it draws into whatever 2D canvas it is given.

import {
  applyEnvelope, controlEnvelope, crashOf, diagnosticsOf, errorCodes, lastFocus, parseEvents, patchEnvelope, patchedInPlace,
  seekRetryable, toLogical, type PreviewEvent, type PreviewIdentity,
} from "./protocol.ts";
import {seekPlan} from "./seek.ts";
import {lineOperation, type StoryIndex} from "./story.ts";
import {readCompiledStory, restampStory} from "./compiled.ts";
import {heapString, sendWithRuntimeIr, type StageRuntimeIr} from "./heap.ts";
import {canPack, pack, unpack} from "./pack.ts";
import type {CoreFile, CoreReply, CoreRequest} from "./messages.ts";
import {FramePacer, sameFrame} from "./pacing.ts";

export type {CoreFile, CoreReply, CoreRequest} from "./messages.ts";

interface EmscriptenModule {
  cwrap(name: string, returns: string | null, args: string[]): (...args: unknown[]) => unknown;
  FS: {
    mkdirTree(path: string): void;
    writeFile(path: string, data: Uint8Array | string, options?: {canOwn?: boolean}): void;
    unlink(path: string): void;
    analyzePath(path: string): {exists: boolean};
  };
  HEAPU8: Uint8Array;
  HEAPU32: Uint32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
}

interface Exports {
  create(options: string): number;
  /** px_preview_stage_runtime_ir, in modules that have it. */
  stage: StageRuntimeIr;
  apply(handle: number, envelope: number): number;
  patch(handle: number, envelope: number): number;
  control(handle: number, envelope: string): number;
  resize(handle: number, width: number, height: number, dpr: number, visible: number): number;
  tick(handle: number, now: number): number;
  frame(handle: number): number;
  drain(handle: number): string;
  destroy(handle: number): void;
}

type Draw2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

/** Files the engine keeps decoded once loaded (textures, fonts, sounds): a change needs a fresh instance. */
export function coldFile(path: string): boolean {
  return !/\.(pxir|pxmap|pxstory|pxindex|pxids\.json|pxgame|pxproject|pxcharacter|pxui|pxuicomponent|pxmotion|pxtimeline|pxanim|json|md|txt)$/iu.test(path);
}

/** How long the host waits, idle after an apply, before it packs the Runtime IR it keeps. */
export const packDelayMs = 5000;

/**
 * The loaded story: its binary Runtime IR at `revision` (packed while not in
 * use), and what a seek needs.
 */
interface LoadedStory {
  index: StoryIndex;
  bytes: Uint8Array | null;
  packed: Uint8Array | null;
  /** Where a binary Runtime IR's committedRevision is; null for JSON. */
  revisionAt: number;
  revision: number;
  runtimeIrSha: string;
  sourceMapSha: string;
}

const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** requestAnimationFrame where the host has it (pages, and workers that own a canvas). */
const scope = globalThis as {requestAnimationFrame?: (step: () => void) => number; cancelAnimationFrame?: (id: number) => void};
const frames = typeof scope.requestAnimationFrame === "function" && typeof scope.cancelAnimationFrame === "function"
  ? {request: scope.requestAnimationFrame.bind(globalThis), cancel: scope.cancelAnimationFrame.bind(globalThis)}
  : null;

export class PreviewCore {
  private module: EmscriptenModule | null = null;
  private exports: Exports | null = null;
  private instance = 0;
  private boot: Extract<CoreRequest, {op: "boot"}> | null = null;
  private context: Draw2D | null = null;
  private placed = new Map<string, string>();
  private story: LoadedStory | null = null;
  /** The story's source map as built: the Story debugger reads it from Runtime/main.pxmap after each apply. */
  private sourceMap: {sha: string; bytes: Uint8Array} | null = null;
  private packTimer: ReturnType<typeof setTimeout> | null = null;
  private identity: PreviewIdentity | null = null;
  private applied = false;
  /** Whether the story was just applied and has not moved: `play` starts it from its first line. */
  private atStart = false;
  private revision = 0;
  /** The story the engine plays (not a screen), at this revision and structure. */
  private appliedStory: {revision: number; structure: string | null} | null = null;
  private size = {width: 640, height: 360, dpr: 1};
  private animating = false;
  private timer: ReturnType<typeof setTimeout> | number | null = null;
  private lastFrame: CoreReply["frame"];
  /** The pixels last put on the canvas, to skip a frame that shows the same picture. */
  private shown: Uint8ClampedArray | null = null;
  private changed = true;
  private readonly pacer = new FramePacer();
  private readonly sessionId = `studio-${Math.random().toString(36).slice(2, 10)}`;

  /** Events the host produced on its own (an animated frame's), for the client. */
  private readonly emit: (events: PreviewEvent[], frame?: CoreReply["frame"]) => void;

  constructor(emit: (events: PreviewEvent[], frame?: CoreReply["frame"]) => void = () => {}) {
    this.emit = emit;
  }

  async handle(request: CoreRequest): Promise<CoreReply> {
    const started = now();
    try {
      const reply = await this.run(request);
      return {...reply, ms: now() - started};
    } catch (error) {
      return {ok: false, events: [], diagnostics: [], focus: null, ms: now() - started, error: (error as Error).message ?? String(error)};
    }
  }

  private result(ok: boolean, events: PreviewEvent[], extra: Partial<CoreReply> = {}): CoreReply {
    return {ok, events, diagnostics: diagnosticsOf(events), focus: lastFocus(events), ms: 0, ...extra};
  }

  private async run(request: CoreRequest): Promise<CoreReply> {
    // Anything but a frame of its own is the author at work: draw every frame again.
    if (request.op !== "render" && request.op !== "animate") this.wakeAnimation();
    switch (request.op) {
      case "boot": return this.start(request);
      case "load": return this.load(request);
      case "apply": return this.apply(request);
      case "seek": return this.seek(request);
      case "control": return this.control(request.command, request.payload ?? {});
      case "pointer": return this.pointer(request.x, request.y);
      case "resize": return this.resize(request.width, request.height, request.dpr);
      case "render": return this.result(this.draw(), this.drain(), {frame: this.lastFrame});
      case "capture": return this.capture();
      case "animate": this.animate(request.on); return this.result(true, []);
      case "reducedMotion": return this.reducedMotion(request.on);
      case "dispose": this.dispose(); return this.result(true, []);
    }
  }

  // Module -------------------------------------------------------------------

  private async start(request: Extract<CoreRequest, {op: "boot"}>): Promise<CoreReply> {
    this.boot = request;
    if (request.canvas) this.context = (request.canvas as OffscreenCanvas | HTMLCanvasElement).getContext("2d") as Draw2D | null;
    return this.instantiate();
  }

  /** A fresh module instance (the compiled module is reused, so this is quick). */
  private async instantiate(): Promise<CoreReply> {
    const boot = this.boot!;
    this.release();
    const url = URL.createObjectURL(new Blob([boot.moduleText], {type: "text/javascript"}));
    let factory: (options: Record<string, unknown>) => Promise<EmscriptenModule>;
    try {
      factory = (await import(/* @vite-ignore */ url) as {default: typeof factory}).default;
    } finally {
      URL.revokeObjectURL(url);
    }
    const wasm = boot.wasm as WebAssembly.Module | ArrayBuffer;
    const module = await factory({
      ...(wasm instanceof ArrayBuffer
        ? {wasmBinary: wasm}
        : {instantiateWasm(imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) {
          void WebAssembly.instantiate(wasm, imports).then((instance) => done(instance, wasm));
          return {};
        }}),
      locateFile: (file: string) => file,
      print: () => {},
      printErr: () => {},
    });
    this.module = module;
    this.exports = {
      create: module.cwrap("px_preview_create", "number", ["string"]) as Exports["create"],
      stage: module.cwrap("px_preview_stage_runtime_ir", "number", ["number", "number"]) as Exports["stage"],
      apply: module.cwrap("px_preview_apply", "number", ["number", "number"]) as Exports["apply"],
      patch: module.cwrap("px_preview_patch", "number", ["number", "number"]) as Exports["patch"],
      control: heapString(module, module.cwrap("px_preview_control", "number", ["number", "number"])),
      resize: module.cwrap("px_preview_resize", "number", ["number", "number", "number", "number", "number"]) as Exports["resize"],
      tick: module.cwrap("px_preview_tick", "number", ["number", "number"]) as Exports["tick"],
      frame: module.cwrap("px_preview_frame", "number", ["number"]) as Exports["frame"],
      drain: module.cwrap("px_preview_drain_events", "string", ["number"]) as Exports["drain"],
      destroy: module.cwrap("px_preview_destroy", null, ["number"]) as Exports["destroy"],
    };
    this.placed.clear();
    this.applied = false;
    this.appliedStory = null;
    return this.result(true, []);
  }

  private release() {
    this.animate(false);
    if (this.exports && this.instance) {
      try { this.exports.destroy(this.instance); } catch { /* the instance is dropped anyway */ }
    }
    this.instance = 0;
    this.exports = null;
    this.module = null;
  }

  private dispose() {
    this.release();
    if (this.packTimer !== null) clearTimeout(this.packTimer);
    this.packTimer = null;
    this.story = null;
    this.boot = null;
    this.context = null;
  }

  private drain(): PreviewEvent[] {
    return this.exports && this.instance ? parseEvents(this.exports.drain(this.instance)) : [];
  }

  // Files ----------------------------------------------------------------------

  private async load(request: Extract<CoreRequest, {op: "load"}>): Promise<CoreReply> {
    // A changed picture, sound or font is cached decoded inside the engine:
    // start a fresh instance and put every file in again.
    const restart = this.instance !== 0 && request.files.some((file) => coldFile(file.path) && this.placed.has(file.path) && this.placed.get(file.path) !== file.sha256);
    if (restart || !this.module) await this.instantiate();
    const module = this.module!;
    const wanted = new Set(request.files.map((file) => file.path));
    for (const path of [...this.placed.keys()]) {
      if (wanted.has(path)) continue;
      try { module.FS.unlink(`/project/${path}`); } catch { /* already gone */ }
      this.placed.delete(path);
    }
    const missing = request.files.filter((file) => this.placed.get(file.path) !== file.sha256);
    let bytes = 0;
    // A few at a time: a large game has thousands of files.
    const queue = [...missing];
    const worker = async () => {
      for (let file = queue.shift(); file; file = queue.shift()) {
        const response = await fetch(file.url);
        if (!response.ok) throw new Error(`${file.path}: ${response.status} ${response.statusText}`);
        const data = new Uint8Array(await response.arrayBuffer());
        bytes += data.byteLength;
        const target = `/project/${file.path}`;
        module.FS.mkdirTree(target.slice(0, target.lastIndexOf("/")));
        // The file system keeps this array (no copy of every picture and sound).
        module.FS.writeFile(target, data, {canOwn: true});
        this.placed.set(file.path, file.sha256);
      }
    };
    await Promise.all(Array.from({length: Math.min(8, queue.length)}, worker));
    // A build for later packing (`build --artifact-only`) commits revision 0;
    // a Preview applies revisions from 1 up, one per load of this host.
    this.revision += 1;
    await this.readStory(request.runtimeIr, request.sourceMap);
    this.placeSourceMap();
    if (!this.instance) {
      const created = this.create();
      if (!created.ok) return created;
    }
    return this.result(true, [], {fetched: {files: missing.length, bytes}, restart});
  }

  /**
   * Fetches and reads the compiled story (compiled.ts: binary or JSON),
   * keeping its Runtime IR as bytes and an index for seeks. The same story
   * again (only other files changed) is only given the new revision.
   */
  private async readStory(runtimeIr: CoreFile, sourceMap: CoreFile) {
    const previous = this.story;
    if (previous && previous.runtimeIrSha === runtimeIr.sha256 && previous.sourceMapSha === sourceMap.sha256) {
      this.story = {...previous, bytes: restampStory(await this.storyBytes(previous), previous.revisionAt, this.revision), packed: null, revision: this.revision};
      return;
    }
    this.story = null;
    const read = async (file: CoreFile) => {
      const response = await fetch(file.url);
      if (!response.ok) throw new Error(`${file.path}: ${response.status} ${response.statusText}`);
      return {path: file.path, bytes: new Uint8Array(await response.arrayBuffer())};
    };
    const ir = await read(runtimeIr);
    const map = await read(sourceMap);
    this.sourceMap = {sha: sourceMap.sha256, bytes: map.bytes.slice()};
    const story = readCompiledStory(ir, map, this.revision);
    this.story = {...story, packed: null, revision: this.revision, runtimeIrSha: runtimeIr.sha256, sourceMapSha: sourceMap.sha256};
  }

  /**
   * The source map where the module's Story debugger reads it (engine
   * 967ec80d: Runtime/main.pxmap under /project, read again after each
   * apply), so breakpoints and the call stack know the author's lines.
   */
  private placeSourceMap() {
    if (!this.module || !this.sourceMap) return;
    try {
      this.module.FS.mkdirTree("/project/Runtime");
      this.module.FS.writeFile("/project/Runtime/main.pxmap", this.sourceMap.bytes);
    } catch {
      // A module without a file system there: the debugger says it has no lines.
    }
  }

  /** The story's Runtime IR bytes, unpacked if they were packed (and kept so until packed again). */
  private async storyBytes(story: LoadedStory): Promise<Uint8Array> {
    if (!story.bytes) story.bytes = await unpack(story.packed!);
    return story.bytes;
  }

  /**
   * Packs the Runtime IR once the host has been idle a while after an
   * apply: it is needed again only for another apply of the same build
   * (a screen, Play), while a large story's takes tens of MB unpacked.
   */
  private schedulePack() {
    if (this.packTimer !== null) clearTimeout(this.packTimer);
    this.packTimer = null;
    const story = this.story;
    if (!story?.bytes || !canPack()) return;
    this.packTimer = setTimeout(() => {
      this.packTimer = null;
      const bytes = story.bytes;
      if (!bytes) return;
      // Unpacked to be applied again: the packed copy is still the same bytes.
      if (story.packed) {
        story.bytes = null;
        return;
      }
      void pack(bytes).then((packed) => {
        // Unless the story was replaced, or unpacked and used, meanwhile.
        if (this.story !== story || story.bytes !== bytes || this.packTimer !== null) return;
        story.packed = packed;
        story.bytes = null;
      }, () => undefined);
    }, packDelayMs);
  }

  private create(): CoreReply {
    const exports = this.exports!;
    const logical = this.boot!.logical;
    this.instance = exports.create(JSON.stringify({
      surface: "memory",
      width: Math.max(1, Math.round(this.size.width * this.size.dpr)),
      height: Math.max(1, Math.round(this.size.height * this.size.dpr)),
      logicalWidth: logical.width,
      logicalHeight: logical.height,
      reducedMotion: this.boot!.reducedMotion === true,
    }));
    const events = this.drain();
    const crash = crashOf(events);
    if (crash) return this.result(false, events, {error: `${crash.code}: ${crash.message}`});
    exports.resize(this.instance, this.size.width, this.size.height, this.size.dpr, 1);
    return this.result(true, [...events, ...this.drain()]);
  }

  // Protocol -----------------------------------------------------------------

  private async apply(request: Extract<CoreRequest, {op: "apply"}>): Promise<CoreReply> {
    const story = this.story;
    if (!this.exports || !this.instance || !this.module || !story) return this.result(false, [], {error: "Nothing is loaded"});
    const kept = await this.storyBytes(story);
    if (this.story !== story || !this.exports || !this.instance || !this.module) return this.result(false, [], {error: "Nothing is loaded"});
    this.schedulePack();
    // Staged: the binary Runtime IR goes into the engine as it is.
    const bytes = kept;
    const identity: PreviewIdentity = {sessionId: this.sessionId, documentId: story.index.documentId, revision: story.revision};
    this.identity = identity;
    // The next revision of the story being played, with the same structure:
    // patch it, so an edit of a line's text keeps the story's place.
    const previous = this.appliedStory;
    if (this.applied && !request.uiScene && previous && previous.revision + 1 === story.revision &&
        previous.structure !== null && previous.structure === story.index.structure) {
      const patched = sendWithRuntimeIr(this.module, this.exports.stage, this.exports.patch, this.instance, (runtimeIr) => patchEnvelope(identity, runtimeIr), bytes) === 1;
      const events = this.drain();
      if (patched) {
        this.appliedStory = {revision: story.revision, structure: story.index.structure};
        return this.result(true, events, {inPlace: patchedInPlace(events)});
      }
    }
    const accepted = sendWithRuntimeIr(this.module, this.exports.stage, this.exports.apply, this.instance, (runtimeIr) => applyEnvelope(identity, {
      runtimeIr, uiScene: request.uiScene, uiComponents: request.uiComponents, uiScreen: request.uiScreen, uiSampleData: request.uiSampleData,
      uiLocale: request.uiLocale, projectEngineVersion: request.projectEngineVersion,
    }), bytes) === 1;
    this.applied = accepted;
    this.appliedStory = accepted && !request.uiScene ? {revision: story.revision, structure: story.index.structure} : null;
    this.atStart = accepted && !request.uiScene;
    const events = this.drain();
    return this.result(accepted, events);
  }

  private send(command: string, payload: Record<string, unknown> = {}): {ok: boolean; events: PreviewEvent[]} {
    if (!this.exports || !this.instance || !this.identity || !this.applied) return {ok: false, events: []};
    const ok = this.exports.control(this.instance, JSON.stringify(controlEnvelope(this.identity, command, payload))) === 1;
    return {ok, events: this.drain()};
  }

  private control(command: string, payload: Record<string, unknown>): CoreReply {
    // Anything that may move the story (play, a click, a choice, a debugger step).
    if (command !== "setReducedMotion" && command !== "setAudioLevels") this.atStart = false;
    const sent = this.send(command, payload);
    const drew = this.draw();
    return this.result(sent.ok, [...sent.events, ...this.drain()], drew ? {frame: this.lastFrame} : {});
  }

  /** Seeks to a Story line, trying the choice paths that lead there; draws the frame. */
  private seek(request: Extract<CoreRequest, {op: "seek"}>): CoreReply {
    const story = this.story;
    if (!story) return this.result(false, [], {error: "Nothing is loaded"});
    const operationIndex = lineOperation(story.index.files, request.sourceUri, request.line);
    if (operationIndex < 0) return this.result(false, [], {error: `${request.sourceUri} has no compiled Story operations`, operationIndex});
    const events: PreviewEvent[] = [];
    const atStart = this.atStart;
    this.atStart = false;
    for (const branchPath of seekPlan(story.index, operationIndex)) {
      const sent = this.send("seekStory", {operation: operationIndex, branchPath});
      events.push(...sent.events);
      if (sent.ok) {
        if (request.play) events.push(...this.send("continue").events);
        const drew = this.draw();
        // Only the attempt that worked: earlier ones' rejections are not problems.
        return this.result(true, [...sent.events, ...this.drain()], {operationIndex, branchPath, ...(drew ? {frame: this.lastFrame} : {})});
      }
      if (!seekRetryable(sent.events)) break;
    }
    // Lines before the story's first stop come before every checkpoint the
    // Preview keeps (PXPREVIEW1103 on every path): show the story's start.
    if (errorCodes(events).every((code) => code === "PXPREVIEW1103") && events.length > 0) {
      // `play` goes on from where the story stands; only a story just applied is at its start.
      if (!atStart) return this.result(false, [], {operationIndex, needsStart: true});
      const started = this.send("play");
      if (started.ok) {
        this.draw();
        const ran = [...started.events, ...this.drain()];
        // Stop where it stopped, with the line shown whole (a seek, not the typewriter).
        const stop = lastFocus(ran);
        const settled = stop && stop.operationIndex >= 0 ? this.send("seekStory", {operation: stop.operationIndex, branchPath: []}) : null;
        const drew = this.draw();
        return this.result(true, [...ran, ...(settled?.events ?? []), ...this.drain()], {operationIndex, startedOver: true, ...(drew ? {frame: this.lastFrame} : {})});
      }
    }
    return this.result(false, events, {operationIndex});
  }

  /** The OS's reduced motion changed: kept for the next instance, and told to this one. */
  private reducedMotion(on: boolean): CoreReply {
    if (this.boot) this.boot = {...this.boot, reducedMotion: on};
    if (!this.applied) return this.result(true, []);
    return this.control("setReducedMotion", {value: on});
  }

  private pointer(x: number, y: number): CoreReply {
    const logical = this.boot?.logical ?? {width: 1920, height: 1080};
    const point = toLogical({x, y}, this.size, logical);
    if (!point) return this.result(false, []);
    return this.control("input", {action: "pointerClick", x: point.x, y: point.y});
  }

  private resize(width: number, height: number, dpr: number): CoreReply {
    this.size = {width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)), dpr: dpr > 0 ? dpr : 1};
    if (!this.exports || !this.instance) return this.result(true, []);
    const ok = this.exports.resize(this.instance, this.size.width, this.size.height, this.size.dpr, 1) === 1;
    const drew = this.applied && this.draw();
    return this.result(ok, this.drain(), drew ? {frame: this.lastFrame} : {});
  }

  // Frames -------------------------------------------------------------------

  /** Runs one engine frame and copies it onto the canvas. */
  private draw(): boolean {
    if (!this.exports || !this.instance || !this.module || !this.applied) return false;
    const started = now();
    if (this.exports.tick(this.instance, started) !== 1) return false;
    const header = this.exports.frame(this.instance) >>> 2;
    if (!header) return false;
    const heap = this.module.HEAPU32;
    const serial = heap[header]!;
    const width = heap[header + 1]!;
    const height = heap[header + 2]!;
    const pointer = heap[header + 3]!;
    if (!width || !height || !pointer) return false;
    if (this.context) {
      const canvas = this.context.canvas;
      const resized = canvas.width !== width || canvas.height !== height;
      if (resized) {
        canvas.width = width;
        canvas.height = height;
      }
      const source = this.module.HEAPU8.subarray(pointer, pointer + width * height * 4);
      this.changed = resized || !sameFrame(this.shown, source);
      if (this.changed) {
        // A copy: ImageData does not take a view of growable wasm memory.
        const pixels = new Uint8ClampedArray(source.length);
        pixels.set(source);
        this.context.putImageData(new ImageData(pixels, width, height), 0, 0);
        this.shown = pixels;
      }
    }
    this.lastFrame = {serial, width, height, ms: now() - started};
    return true;
  }

  /** Draws a frame and answers it as PNG bytes (an OffscreenCanvas encodes it, in a worker or on the page). */
  private async capture(): Promise<CoreReply> {
    this.draw();
    const shown = this.shown;
    const frame = this.lastFrame;
    if (!shown || !frame || typeof OffscreenCanvas === "undefined") return this.result(false, this.drain(), {error: "No frame to capture"});
    const canvas = new OffscreenCanvas(frame.width, frame.height);
    const context = canvas.getContext("2d");
    if (!context) return this.result(false, this.drain(), {error: "No canvas to encode the frame"});
    context.putImageData(new ImageData(new Uint8ClampedArray(shown), frame.width, frame.height), 0, 0);
    const png = await (await canvas.convertToBlob({type: "image/png"})).arrayBuffer();
    return this.result(true, this.drain(), {frame, image: {width: frame.width, height: frame.height, png}});
  }

  /** Whether the pending frame waits on a timer (a still picture) rather than the display. */
  private slow = false;

  /** Every frame while the picture changes; a few a second while it stays the same (pacing.ts). */
  private animate(on: boolean) {
    this.animating = on;
    this.cancelFrame();
    if (!on) return;
    this.pacer.wake(now());
    this.step();
  }

  private cancelFrame() {
    if (this.timer === null) return;
    if (frames && !this.slow) frames.cancel(this.timer as number);
    else clearTimeout(this.timer as ReturnType<typeof setTimeout>);
    this.timer = null;
  }

  private readonly step = () => {
    this.timer = null;
    if (!this.animating) return;
    const drew = this.draw();
    const events = this.drain();
    if (events.length > 0) this.emit(events, this.lastFrame);
    const wait = this.pacer.next(drew && this.changed, now());
    this.slow = wait > 0 || !frames;
    this.timer = wait > 0 ? setTimeout(this.step, wait) : frames ? frames.request(this.step) : setTimeout(this.step, 16);
  };

  private wakeAnimation() {
    this.pacer.wake(now());
    if (this.animating && this.slow && this.timer !== null) {
      this.cancelFrame();
      this.slow = false;
      this.timer = frames ? frames.request(this.step) : setTimeout(this.step, 16);
    }
  }
}
