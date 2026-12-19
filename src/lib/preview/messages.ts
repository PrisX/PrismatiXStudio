// The messages between the page and the engine host (core.ts), in both
// directions. Types only, so tests and the worker share them without the DOM.

import type {ApplyScreen, PreviewDiagnostic, PreviewEvent, RuntimeFocus} from "./protocol.ts";

/** A file of the compiled game: where it goes under /project and where to fetch it. */
export interface CoreFile {
  path: string;
  url: string;
  sha256: string;
}

export type CoreRequest =
  // wasm: a compiled WebAssembly.Module (or its bytes); canvas: an OffscreenCanvas
  // (in a worker) or an HTMLCanvasElement. Typed loosely so this file needs no DOM types.
  // reducedMotion: the Player's setting, from the OS (stills automatic direction, effects, HUD slides).
  | {op: "boot"; moduleText: string; wasm: object; logical: {width: number; height: number}; canvas?: object; reducedMotion?: boolean}
  // runtimeIr, sourceMap: the compiled story, fetched and read by the host (never
  // a string on the page: a large game's are tens of MB). files: what goes under /project.
  | {op: "load"; files: CoreFile[]; runtimeIr: CoreFile; sourceMap: CoreFile}
  | ({op: "apply"} & ApplyScreen)
  | {op: "reducedMotion"; on: boolean}
  | {op: "seek"; sourceUri: string; line: number; play?: boolean}
  | {op: "control"; command: string; payload?: Record<string, unknown>}
  | {op: "pointer"; x: number; y: number}
  | {op: "resize"; width: number; height: number; dpr: number}
  | {op: "render"}
  | {op: "animate"; on: boolean}
  // The frame last drawn as a PNG (an AI assistant's look at the game, lib/mcp/frame.ts).
  | {op: "capture"}
  | {op: "dispose"};

export interface CoreReply {
  ok: boolean;
  events: PreviewEvent[];
  diagnostics: PreviewDiagnostic[];
  focus: RuntimeFocus | null;
  /** The last frame drawn, when this request drew one. */
  frame?: {serial: number; width: number; height: number; ms: number};
  /** Milliseconds this request took inside the host. */
  ms: number;
  /** Why it failed, when not a Preview diagnostic. */
  error?: string;
  /** seek: the operation and the choices that reached it. */
  operationIndex?: number;
  branchPath?: number[];
  /** seek: the line comes before the story's first stop, so this is the story's start. */
  startedOver?: boolean;
  /**
   * seek: the line comes before the story's first stop and the story has
   * moved on since it was applied: apply it again (the story's start) and
   * seek once more. Playing on from where it stands would show a later line
   * mid-transition (a black Stage).
   */
  needsStart?: boolean;
  /** load: files fetched (not already in place) and their bytes. */
  fetched?: {files: number; bytes: number};
  /** load: whether the game's pictures, sounds or fonts changed (the host must start again). */
  restart?: boolean;
  /** apply: only Story text changed, and the story kept its place and progress. */
  inPlace?: boolean;
  /** capture: the frame as PNG bytes. */
  image?: {width: number; height: number; png: ArrayBuffer};
}

