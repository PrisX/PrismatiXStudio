// Passing data to the WASM Preview through its heap: a text argument, and an
// apply's Runtime IR, which never becomes a JS string. Pure of the DOM (tests
// drive it with a fake module).

import type {PreviewEnvelope} from "./protocol.ts";
import {envelopeParts, escapedLength, writeEscaped} from "./story.ts";

/** What passing data through the wasm heap needs of a module. */
export interface HeapModule {
  HEAPU8: Uint8Array;
  _malloc(size: number): number;
  _free(pointer: number): void;
}

/** px_preview_stage_runtime_ir: where to write the next apply's Runtime IR (0 when refused). */
export type StageRuntimeIr = (handle: number, byteLength: number) => number;

const encoder = new TextEncoder();

/**
 * Passes the text argument through the heap: cwrap's "string" copies it onto
 * the 1 MiB wasm stack, and a large game's Runtime IR is bigger than that.
 */
export function heapString(module: HeapModule, call: (...args: unknown[]) => unknown): (handle: number, text: string) => number {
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

/**
 * Sends an apply or patch whose Runtime IR is `runtimeIr`, never as a JS
 * string (twice its UTF-8 size for CJK text). With
 * px_preview_stage_runtime_ir the bytes (binary, or compact UTF-8 JSON) go
 * straight into the engine's own buffer and the envelope leaves them out;
 * with an older module the envelope is written into the heap around the
 * escaped bytes, which must then be compact JSON.
 */
export function sendWithRuntimeIr(module: HeapModule, stage: StageRuntimeIr | null, call: (handle: number, pointer: number) => unknown,
  handle: number, envelope: (runtimeIr: string) => PreviewEnvelope, runtimeIr: Uint8Array): number {
  if (stage) {
    const target = stage(handle, runtimeIr.length);
    if (!target) throw new Error(`The engine could not take ${runtimeIr.length} bytes of Runtime IR`);
    // After the allocation: it may have grown the heap.
    module.HEAPU8.set(runtimeIr, target);
    const staged = envelope("");
    delete staged.payload.runtimeIr;
    return heapString(module, call as (...args: unknown[]) => unknown)(handle, JSON.stringify(staged));
  }
  const token = `@@px-runtime-ir-${Math.random().toString(36).slice(2)}@@`;
  const {head, tail} = envelopeParts(JSON.stringify(envelope(token)), token);
  const length = head.length + escapedLength(runtimeIr) + tail.length;
  const pointer = module._malloc(length + 1);
  if (!pointer) throw new Error(`The engine could not allocate ${length} bytes`);
  try {
    // After the allocation: it may have grown the heap.
    const heap = module.HEAPU8;
    heap.set(head, pointer);
    let at = writeEscaped(heap, pointer + head.length, runtimeIr);
    heap.set(tail, at);
    at += tail.length;
    heap[at] = 0;
    return call(handle, pointer) as number;
  } finally {
    module._free(pointer);
  }
}
