// The engine host: one instance of the WASM Preview module (PrismatiXPreviewWasm,
// memory surface) with the compiled game in its file system, driven through
// the Preview protocol. It runs in a Web Worker (worker.ts) and, where workers
// cannot draw, on the main thread (client.ts); both talk to it with the same
// messages. Pure of the DOM: it draws into whatever 2D canvas it is given.

import {
  applyEnvelope, controlEnvelope, crashOf, diagnosticsOf, errorCodes, lastFocus, parseEvents, patchEnvelope, patchedInPlace,
  runtimeIdentity, sameStoryStructure, seekRetryable, toLogical, type PreviewEvent, type PreviewIdentity,
} from "./protocol.ts";
import {operationAtLine, seekPlan, type RuntimeIr, type SourceMap} from "./seek.ts";
import type {CoreReply, CoreRequest} from "./messages.ts";
import {FramePacer, sameFrame} from "./pacing.ts";

export type {CoreFile, CoreReply, CoreRequest} from "./messages.ts";

interface EmscriptenModule {
  cwrap(name: string, returns: string | null, args: string[]): (...args: unknown[]) => unknown;
  FS: {
    mkdirTree(path: string): void;
    writeFile(path: string, data: Uint8Array | string): void;
    unlink(path: string): void;
    analyzePath(path: string): {exists: boolean};
  };
  HEAPU8: Uint8Array;
  HEAPU32: Uint32Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
}

const encoder = new TextEncoder();

/**
 * Passes the text argument through the heap: cwrap's "string" copies it onto
 * the 1 MiB wasm stack, and a large game's Runtime IR is bigger than that.
 */
function heapString(module: EmscriptenModule, call: (...args: unknown[]) => unknown): (handle: number, text: string) => number {
  return (handle, text) => {
    const bytes = encoder.encode(text);
    const pointer = module._malloc(bytes.length + 1);
    if (!pointer) throw new Error(`The engine could not allocate ${bytes.length} bytes`);
    try {
      module.HEAPU8.set(bytes, pointer);
      module.HEAPU8[pointer + bytes.length] = 0;
      return call(handle, pointer) as number;
    } finally {
      module._free(pointer);
    }
  };
}

interface Exports {
  create(options: string): number;
  apply(handle: number, envelope: string): number;
  patch(handle: number, envelope: string): number;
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
  return !/\.(pxir|pxmap|pxstory|pxindex|pxids\.json|pxgame|pxproject|pxcharacter|pxui|pxuicomponent|pxmotion|pxtimeline|json|md|txt)$/iu.test(path);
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
  private ir: RuntimeIr | null = null;
  private irText = "";
  private map: SourceMap | null = null;
  private identity: PreviewIdentity | null = null;
  private applied = false;
  private revision = 0;
  /** The story the engine plays (not a screen), at this revision and structure. */
  private appliedStory: {revision: number; ir: RuntimeIr} | null = null;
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
      case "animate": this.animate(request.on); return this.result(true, []);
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
      apply: heapString(module, module.cwrap("px_preview_apply", "number", ["number", "number"])),
      patch: heapString(module, module.cwrap("px_preview_patch", "number", ["number", "number"])),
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
        module.FS.writeFile(target, data);
        this.placed.set(file.path, file.sha256);
      }
    };
    await Promise.all(Array.from({length: Math.min(8, queue.length)}, worker));
    // A build for later packing (`build --artifact-only`) commits revision 0;
    // a Preview applies revisions from 1 up, one per load of this host.
    this.ir = JSON.parse(request.runtimeIr) as RuntimeIr;
    this.revision += 1;
    this.ir.committedRevision = this.revision;
    this.irText = JSON.stringify(this.ir);
    this.map = JSON.parse(request.sourceMap) as SourceMap;
    if (!this.instance) {
      const created = this.create();
      if (!created.ok) return created;
    }
    return this.result(true, [], {fetched: {files: missing.length, bytes}, restart});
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
    }));
    const events = this.drain();
    const crash = crashOf(events);
    if (crash) return this.result(false, events, {error: `${crash.code}: ${crash.message}`});
    exports.resize(this.instance, this.size.width, this.size.height, this.size.dpr, 1);
    return this.result(true, [...events, ...this.drain()]);
  }

  // Protocol -----------------------------------------------------------------

  private apply(request: Extract<CoreRequest, {op: "apply"}>): CoreReply {
    if (!this.exports || !this.instance || !this.irText || !this.ir) return this.result(false, [], {error: "Nothing is loaded"});
    this.identity = runtimeIdentity(this.irText, this.sessionId);
    // The next revision of the story being played, with the same structure:
    // patch it, so an edit of a line's text keeps the story's place.
    const previous = this.appliedStory;
    if (this.applied && !request.uiScene && previous && previous.revision + 1 === this.revision &&
        sameStoryStructure(previous.ir, this.ir)) {
      const patched = this.exports.patch(this.instance, JSON.stringify(patchEnvelope(this.identity, this.irText))) === 1;
      const events = this.drain();
      if (patched) {
        this.appliedStory = {revision: this.revision, ir: this.ir};
        return this.result(true, events, {inPlace: patchedInPlace(events)});
      }
    }
    const accepted = this.exports.apply(this.instance, JSON.stringify(applyEnvelope(this.identity, {
      runtimeIr: this.irText, uiScene: request.uiScene, uiComponents: request.uiComponents,
    }))) === 1;
    this.applied = accepted;
    this.appliedStory = accepted && !request.uiScene ? {revision: this.revision, ir: this.ir} : null;
    const events = this.drain();
    return this.result(accepted, events);
  }

  private send(command: string, payload: Record<string, unknown> = {}): {ok: boolean; events: PreviewEvent[]} {
    if (!this.exports || !this.instance || !this.identity || !this.applied) return {ok: false, events: []};
    const ok = this.exports.control(this.instance, JSON.stringify(controlEnvelope(this.identity, command, payload))) === 1;
    return {ok, events: this.drain()};
  }

  private control(command: string, payload: Record<string, unknown>): CoreReply {
    const sent = this.send(command, payload);
    const drew = this.draw();
    return this.result(sent.ok, [...sent.events, ...this.drain()], drew ? {frame: this.lastFrame} : {});
  }

  /** Seeks to a Story line, trying the choice paths that lead there; draws the frame. */
  private seek(request: Extract<CoreRequest, {op: "seek"}>): CoreReply {
    if (!this.ir || !this.map) return this.result(false, [], {error: "Nothing is loaded"});
    const operationIndex = operationAtLine(this.ir, this.map, request.sourceUri, request.line);
    if (operationIndex < 0) return this.result(false, [], {error: `${request.sourceUri} has no compiled Story operations`, operationIndex});
    const events: PreviewEvent[] = [];
    for (const branchPath of seekPlan(this.ir, operationIndex)) {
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
